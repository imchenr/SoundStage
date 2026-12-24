// Load test always creates and drops a random database. It cannot target a running event.
package main

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"runtime"
	"sort"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"syscall"
	"time"

	"github.com/coder/websocket"
	"github.com/jackc/pgx/v5"
)

type object map[string]any
type metric struct {
	mu      sync.Mutex
	Samples []float64      `json:"-"`
	Codes   map[int]int    `json:"statusCodes"`
	Errors  map[string]int `json:"errors"`
	Count   int            `json:"requests"`
	Seconds float64        `json:"durationSeconds"`
	RPS     float64        `json:"requestsPerSecond"`
	P50     float64        `json:"p50Ms"`
	P95     float64        `json:"p95Ms"`
	P99     float64        `json:"p99Ms"`
	Max     float64        `json:"maxMs"`
}

func newMetric() *metric { return &metric{Codes: map[int]int{}, Errors: map[string]int{}} }
func (m *metric) add(start time.Time, code int, err error) {
	ms := float64(time.Since(start).Microseconds()) / 1000
	m.mu.Lock()
	defer m.mu.Unlock()
	m.Samples = append(m.Samples, ms)
	m.Codes[code]++
	if err != nil {
		m.Errors[err.Error()]++
	}
}
func (m *metric) finish(start time.Time) {
	m.Seconds = time.Since(start).Seconds()
	m.Count = len(m.Samples)
	m.RPS = float64(m.Count) / m.Seconds
	sort.Float64s(m.Samples)
	if m.Count > 0 {
		m.P50 = m.Samples[(m.Count-1)*50/100]
		m.P95 = m.Samples[(m.Count-1)*95/100]
		m.P99 = m.Samples[(m.Count-1)*99/100]
		m.Max = m.Samples[m.Count-1]
	}
}
func must(err error) {
	if err != nil {
		panic(err)
	}
}
func check(ok bool, msg string) {
	if !ok {
		panic(msg)
	}
}
func token() string {
	b := make([]byte, 32)
	_, e := rand.Read(b)
	must(e)
	return hex.EncodeToString(b)
}
func digest(s string) string { b := sha256.Sum256([]byte(s)); return hex.EncodeToString(b[:]) }
func encode(v any) []byte    { b, e := json.Marshal(v); must(e); return b }
func integer(v any) int64 {
	if n, ok := v.(float64); ok {
		return int64(n)
	}
	return 0
}
func freePort() int {
	l, e := net.Listen("tcp", "127.0.0.1:0")
	must(e)
	defer l.Close()
	return l.Addr().(*net.TCPAddr).Port
}
func parallel(n, workers int, fn func(int)) {
	var next atomic.Int64
	var wg sync.WaitGroup
	for range min(n, workers) {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for {
				i := int(next.Add(1)) - 1
				if i >= n {
					return
				}
				fn(i)
			}
		}()
	}
	wg.Wait()
}

type server struct {
	cmd  *exec.Cmd
	log  *os.File
	done chan error
	pid  int
}

func startServer(ctx context.Context, binary, role, url string, port, pool int, dir string) *server {
	f, e := os.Create(filepath.Join(dir, role+".log"))
	must(e)
	cmd := exec.Command(binary, role)
	cmd.Env = append(os.Environ(), "DATABASE_URL="+url, "BIND=127.0.0.1", "PORT="+strconv.Itoa(port), "POOL_SIZE="+strconv.Itoa(pool), "MEDIA_DIR="+filepath.Join(dir, "media"))
	cmd.Stdout = f
	cmd.Stderr = f
	must(cmd.Start())
	s := &server{cmd: cmd, log: f, done: make(chan error, 1), pid: cmd.Process.Pid}
	go func() { s.done <- cmd.Wait() }()
	for range 200 {
		req, _ := http.NewRequestWithContext(ctx, "GET", fmt.Sprintf("http://127.0.0.1:%d/api/health", port), nil)
		r, e := http.DefaultClient.Do(req)
		if e == nil {
			_ = r.Body.Close()
			if r.StatusCode == 200 {
				return s
			}
		}
		select {
		case e := <-s.done:
			panic(fmt.Sprintf("%s exited: %v", role, e))
		default:
		}
		time.Sleep(50 * time.Millisecond)
	}
	panic("server health timeout")
}
func (s *server) stop() {
	if s == nil {
		return
	}
	_ = s.cmd.Process.Signal(syscall.SIGTERM)
	select {
	case <-s.done:
	case <-time.After(12 * time.Second):
		_ = s.cmd.Process.Kill()
		<-s.done
	}
	_ = s.log.Close()
}

type httpClient struct{ client *http.Client }

func (c *httpClient) request(ctx context.Context, base, path, key string, b any, m *metric) (object, int) {
	start := time.Now()
	var reader io.Reader
	if b != nil {
		reader = bytes.NewReader(encode(b))
	}
	method := "GET"
	if b != nil {
		method = "POST"
	}
	req, e := http.NewRequestWithContext(ctx, method, base+"/api/"+path, reader)
	if e != nil {
		m.add(start, 0, e)
		return nil, 0
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+key)
	r, e := c.client.Do(req)
	if e != nil {
		m.add(start, 0, e)
		return nil, 0
	}
	data, e := io.ReadAll(r.Body)
	_ = r.Body.Close()
	m.add(start, r.StatusCode, e)
	var out object
	if e == nil {
		_ = json.Unmarshal(data, &out)
	}
	return out, r.StatusCode
}
func main() {
	if code := run(); code != 0 {
		os.Exit(code)
	}
}
func run() (exitCode int) {
	var cleanup []func()
	defer func() {
		for i := len(cleanup) - 1; i >= 0; i-- {
			cleanup[i]()
		}
		if e := recover(); e != nil {
			fmt.Fprintln(os.Stderr, "load test failed:", e)
			exitCode = 1
		}
	}()
	databaseURL := flag.String("database", os.Getenv("TEST_DATABASE_URL"), "maintenance DB URL with CREATE DATABASE permission")
	binary := flag.String("binary", ".local/bin/soundstage", "compiled server")
	clients := flag.Int("connections", 3000, "audience WebSocket connections")
	votesN := flag.Int("votes", 10000, "votes in mixed 10-second window")
	workers := flag.Int("concurrency", 100, "concurrent HTTP workers")
	registrationN := flag.Int("registrations", 2000, "devices issued through API")
	soakSeconds := flag.Int("soak-seconds", 0, "sustained read traffic duration at 200 requests per second")
	output := flag.String("output", ".local/loadtest-go.json", "JSON report")
	flag.Parse()
	check(*databaseURL != "", "Set TEST_DATABASE_URL. A new disposable database will be created.")
	check(*clients >= 0 && *clients <= 20000 && *votesN > 0 && *votesN <= 10000 && *workers > 0 && *workers <= 1000 && *registrationN > 0 && *registrationN <= 10000, "parameters out of range")
	check(*soakSeconds >= 0 && *soakSeconds <= 60, "soak-seconds must be 0–60")
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	ctx, timeout := context.WithTimeout(ctx, 5*time.Minute)
	defer timeout()
	startAll := time.Now()
	report := object{"startedAt": startAll.UTC().Format(time.RFC3339), "go": runtime.Version(), "os": runtime.GOOS, "arch": runtime.GOARCH, "logicalCPUs": runtime.NumCPU(), "connections": *clients, "voteCount": *votesN, "httpConcurrency": *workers, "soakSeconds": *soakSeconds, "poolSizes": object{"judge": 8, "vote": 12}, "passed": false, "notes": []string{"Loopback direct API. Client, APIs and PostgreSQL share one host.", "Only disposable database. No production event writes.", "Vote credentials preseeded for isolated write-path measurement. API registration measured separately.", "Includes PostgreSQL writes and role WebSocket fanout. Excludes TLS and Nginx/OpenResty."}}
	defer func() {
		report["finishedAt"] = time.Now().UTC().Format(time.RFC3339)
		report["totalSeconds"] = time.Since(startAll).Seconds()
		_ = os.MkdirAll(filepath.Dir(*output), 0750)
		b, _ := json.MarshalIndent(report, "", "  ")
		_ = os.WriteFile(*output, b, 0640)
		fmt.Println("Report", *output)
	}()
	source, e := pgx.Connect(ctx, *databaseURL)
	must(e)
	cleanup = append(cleanup, func() { _ = source.Close(context.Background()) })
	dbName := "soundstage_load_" + token()[:20]
	_, e = source.Exec(ctx, "CREATE DATABASE "+dbName)
	must(e)
	cleanup = append(cleanup, func() {
		cleanCtx, c := context.WithTimeout(context.Background(), 10*time.Second)
		defer c()
		_, err := source.Exec(cleanCtx, "DROP DATABASE "+dbName+" WITH (FORCE)")
		if err != nil {
			fmt.Fprintln(os.Stderr, "cleanup database:", err)
		}
	})
	u, e := url.Parse(*databaseURL)
	must(e)
	u.Path = "/" + dbName
	connURL := u.String()
	dir, e := os.MkdirTemp(".local", "go-load-")
	must(e)
	report["serverLogDirectory"] = dir
	cmd := exec.CommandContext(ctx, *binary, "migrate")
	cmd.Env = append(os.Environ(), "DATABASE_URL="+connURL, "ADMIN_PASSWORD=load-admin-password", "DEMO_JUDGE_PASSWORD=load-judge-password", "SEED_DEMO=1")
	data, e := cmd.CombinedOutput()
	if e != nil {
		panic(string(data))
	}
	db, e := pgx.Connect(ctx, connURL)
	must(e)
	cleanup = append(cleanup, func() { _ = db.Close(context.Background()) })
	var version string
	must(db.QueryRow(ctx, "SHOW server_version").Scan(&version))
	report["postgresql"] = version
	var body object
	must(db.QueryRow(ctx, "SELECT body FROM judge.live").Scan(&body))
	state := body["rehearsal"].(map[string]any)
	epoch := state["epoch"].(string)
	program := state["current"].(string)
	config := state["config"].(map[string]any)
	config["duration"] = float64(10)
	// Fixed 20 judge identities and random device credentials are test setup, not timed traffic.
	judges := []any{}
	judgeTokens := []string{}
	for i := 0; i < 20; i++ {
		id := fmt.Sprintf("J%02d", i+1)
		judges = append(judges, object{"id": id, "name": "Load judge " + id})
		judgeTokens = append(judgeTokens, token())
	}
	state["judges"] = judges
	state["scores"] = object{}
	state["pending"] = object{}
	state["scene"] = "scoring"
	state["ranking"] = false
	state["reveal"] = false
	_, e = db.Exec(ctx, "UPDATE judge.live SET body=$1", encode(body))
	must(e)
	for i, key := range judgeTokens {
		id := fmt.Sprintf("J%02d", i+1)
		_, e = db.Exec(ctx, "INSERT INTO judge.accounts(scope,id,hash) SELECT 'rehearsal',$1,hash FROM judge.accounts WHERE scope='admin' AND id='admin' ON CONFLICT DO NOTHING", id)
		must(e)
		_, e = db.Exec(ctx, "INSERT INTO judge.sessions VALUES($1,'rehearsal',$2,now()+interval '1 hour')", digest(key), id)
		must(e)
	}
	admin := token()
	_, e = db.Exec(ctx, "INSERT INTO judge.sessions VALUES($1,'admin','admin',now()+interval '1 hour')", digest(admin))
	must(e)
	tokens := make([]string, *votesN+2000)
	records := make([][]any, len(tokens))
	for i := range tokens {
		tokens[i] = token()
		records[i] = []any{digest(tokens[i])}
	}
	_, e = db.CopyFrom(ctx, pgx.Identifier{"vote", "devices"}, []string{"token"}, pgx.CopyFromRows(records))
	must(e)
	judgePort, votePort := freePort(), freePort()
	judge := startServer(ctx, *binary, "judge", connURL, judgePort, 8, dir)
	cleanup = append(cleanup, judge.stop)
	vote := startServer(ctx, *binary, "vote", connURL, votePort, 12, dir)
	cleanup = append(cleanup, vote.stop)
	report["apiPIDs"] = object{"judge": judge.pid, "vote": vote.pid}
	var resourceMu sync.Mutex
	resourceMax := map[string]int64{}
	resourceStop := make(chan struct{})
	resourceDone := make(chan struct{})
	go func() {
		defer close(resourceDone)
		ticker := time.NewTicker(200 * time.Millisecond)
		defer ticker.Stop()
		for {
			select {
			case <-resourceStop:
				return
			case <-ticker.C:
				out, e := exec.Command("ps", "-o", "rss=,pcpu=", "-p", fmt.Sprintf("%d,%d", judge.pid, vote.pid)).Output()
				if e == nil {
					lines := strings.Split(strings.TrimSpace(string(out)), "\n")
					resourceMu.Lock()
					for i, line := range lines {
						f := strings.Fields(line)
						if len(f) > 0 {
							rss, _ := strconv.ParseInt(f[0], 10, 64)
							name := "judge"
							if i > 0 {
								name = "vote"
							}
							resourceMax[name+"PeakRssKiB"] = max(resourceMax[name+"PeakRssKiB"], rss)
						}
					}
					resourceMu.Unlock()
				}
			}
		}
	}()
	cleanup = append(cleanup, func() { close(resourceStop); <-resourceDone })
	report["resources"] = resourceMax
	transport := &http.Transport{MaxIdleConns: 2000, MaxIdleConnsPerHost: 1000, MaxConnsPerHost: 1000, IdleConnTimeout: 30 * time.Second}
	httpc := &httpClient{&http.Client{Transport: transport, Timeout: 15 * time.Second}}
	cleanup = append(cleanup, transport.CloseIdleConnections)
	judgeURL := fmt.Sprintf("http://127.0.0.1:%d", judgePort)
	voteURL := fmt.Sprintf("http://127.0.0.1:%d", votePort)
	register := newMetric()
	phase := time.Now()
	parallel(*registrationN, min(*workers, 100), func(i int) {
		_, _ = httpc.request(ctx, voteURL, "device", "", object{"display": fmt.Sprintf("load-device-%d", i)}, register)
	})
	register.finish(phase)
	report["deviceRegistration"] = register
	check(register.Codes[200] == *registrationN, "registration requests failed")
	fmt.Printf("Registration %d %.1f req/s p99 %.2fms\n", register.Count, register.RPS, register.P99)
	sockets := make([]*websocket.Conn, *clients)
	var received atomic.Int64
	var disconnects atomic.Int64
	wsMetric := newMetric()
	wsCtx, cancelSockets := context.WithCancel(ctx)
	cleanup = append(cleanup, cancelSockets)
	var readers sync.WaitGroup
	phase = time.Now()
	parallel(*clients, 100, func(i int) {
		start := time.Now()
		conn, _, e := websocket.Dial(wsCtx, strings.Replace(voteURL, "http://", "ws://", 1)+"/ws", nil)
		if e != nil {
			wsMetric.add(start, 0, e)
			return
		}
		conn.SetReadLimit(1 << 20)
		e = conn.Write(wsCtx, websocket.MessageText, encode(object{"role": "vote", "token": tokens[i%len(tokens)]}))
		if e == nil {
			_, _, e = conn.Read(wsCtx)
		}
		if e != nil {
			conn.CloseNow()
			wsMetric.add(start, 0, e)
			return
		}
		sockets[i] = conn
		wsMetric.add(start, 101, nil)
		readers.Add(1)
		go func() {
			defer readers.Done()
			for {
				_, _, e := conn.Read(wsCtx)
				if e != nil {
					if wsCtx.Err() == nil {
						disconnects.Add(1)
					}
					return
				}
				received.Add(1)
			}
		}()
	})
	wsMetric.finish(phase)
	report["websocketConnect"] = wsMetric
	check(wsMetric.Codes[101] == *clients, "WebSocket connections failed")
	fmt.Printf("WebSockets %d connected p99 %.2fms\n", *clients, wsMetric.P99)
	cleanup = append(cleanup, func() {
		cancelSockets()
		for _, c := range sockets {
			if c != nil {
				_ = c.CloseNow()
			}
		}
		readers.Wait()
	})
	samples := []object{}
	openWindow := func() int64 {
		control := newMetric()
		_, code := httpc.request(ctx, judgeURL, "control", admin, object{"epoch": epoch, "current": program, "action": "vote", "on": true}, control)
		check(code == 200, "open vote failed")
		var ends int64
		must(db.QueryRow(ctx, "SELECT deadline FROM vote.gate WHERE singleton").Scan(&ends))
		return ends
	}
	ballot := func(ends int64) object {
		return object{"epoch": epoch, "program": program, "ends": ends, "choice": "like"}
	}
	// Warm baseline uses a small disjoint device set.
	ends := openWindow()
	baseline := newMetric()
	phase = time.Now()
	parallel(200, 10, func(i int) { _, _ = httpc.request(ctx, voteURL, "vote", tokens[*votesN+i], ballot(ends), baseline) })
	baseline.finish(phase)
	report["baselineVoting"] = baseline
	check(baseline.Codes[200] == 200, "baseline votes failed")
	_, e = db.Exec(ctx, "DELETE FROM vote.ballots WHERE epoch=$1", epoch)
	must(e)
	_, code := httpc.request(ctx, judgeURL, "control", admin, object{"epoch": epoch, "current": program, "action": "vote", "on": false}, newMetric())
	check(code == 200, "close baseline failed")
	ends = openWindow()
	mixed := newMetric()
	scoreSubmit, scoreCancel := newMetric(), newMetric()
	scoreStart := time.Now()
	var scoring sync.WaitGroup
	var scoringFailures atomic.Int64
	scoring.Add(1)
	go func() {
		defer scoring.Done()
		scoreDB, err := pgx.Connect(ctx, connURL)
		if err != nil {
			scoringFailures.Add(1)
			return
		}
		defer scoreDB.Close(context.Background())
		for cycle := 0; cycle < 5; cycle++ {
			parallel(20, 20, func(i int) {
				_, code := httpc.request(ctx, judgeURL, "score", judgeTokens[i], object{"epoch": epoch, "program": program, "parts": []float64{90 + float64(i%10)/10}}, scoreSubmit)
				if code != 200 {
					scoringFailures.Add(1)
					return
				}
			})
			var state object
			e := scoreDB.QueryRow(ctx, "SELECT body->'rehearsal' FROM judge.live").Scan(&state)
			if e != nil {
				scoringFailures.Add(1)
				return
			}
			pending, _ := state["pending"].(map[string]any)
			entries, _ := pending[program].(map[string]any)
			parallel(20, 20, func(i int) {
				entry, _ := entries[fmt.Sprintf("J%02d", i+1)].(map[string]any)
				_, code := httpc.request(ctx, judgeURL, "score/cancel", judgeTokens[i], object{"epoch": epoch, "program": program, "pending": entry["id"]}, scoreCancel)
				if code != 200 {
					scoringFailures.Add(1)
				}
			})
			time.Sleep(150 * time.Millisecond)
		}
	}()
	phase = time.Now()
	parallel(*votesN, *workers, func(i int) { _, _ = httpc.request(ctx, voteURL, "vote", tokens[i], ballot(ends), mixed) })
	mixed.finish(phase)
	scoring.Wait()
	scoreSubmit.finish(scoreStart)
	scoreCancel.finish(scoreStart)
	report["mixedVoting"] = mixed
	report["concurrentJudgeSubmit"] = scoreSubmit
	report["concurrentJudgeCancel"] = scoreCancel
	fmt.Printf("Mixed voting %d %.1f req/s p95 %.2fms p99 %.2fms, judge p99 %.2fms\n", mixed.Count, mixed.RPS, mixed.P95, mixed.P99, scoreSubmit.P99)
	var count int64
	must(db.QueryRow(ctx, "SELECT count(*) FROM vote.ballots WHERE epoch=$1 AND program=$2", epoch, program).Scan(&count))
	samples = append(samples, object{"votesInDatabase": count, "expectedVotes": *votesN, "scoreFailures": scoringFailures.Load()})
	report["correctness"] = samples
	check(mixed.Codes[200] == *votesN && count == int64(*votesN), "mixed voting dropped, rejected or miscounted ballots")
	check(scoringFailures.Load() == 0, "judges failed under vote load")
	duplicate := newMetric()
	phase = time.Now()
	parallel(500, min(*workers, 100), func(i int) { _, _ = httpc.request(ctx, voteURL, "vote", tokens[i%*votesN], ballot(ends), duplicate) })
	duplicate.finish(phase)
	report["duplicateRejection"] = duplicate
	check(duplicate.Codes[409] == 500, "duplicate ballot accepted")
	time.Sleep(max(0, time.Until(time.UnixMilli(ends).Add(30*time.Millisecond))))
	late := newMetric()
	phase = time.Now()
	parallel(100, 50, func(i int) { _, _ = httpc.request(ctx, voteURL, "vote", tokens[*votesN+300+i], ballot(ends), late) })
	late.finish(phase)
	report["deadlineRejection"] = late
	check(late.Codes[409] == 100, "late ballot accepted")
	must(db.QueryRow(ctx, "SELECT count(*) FROM vote.ballots WHERE epoch=$1 AND program=$2", epoch, program).Scan(&count))
	check(count == int64(*votesN), "duplicate or deadline rejection changed total")
	report["finalBallots"] = count
	report["websocketMessages"] = received.Load()
	report["unexpectedDisconnects"] = disconnects.Load()
	check(disconnects.Load() == 0, "unexpected websocket disconnects")
	check(*clients == 0 || received.Load() >= int64(*clients), "WebSocket fanout not observed")
	// Sustain traffic long enough to exercise server WebSocket ping/pong and presence expiry.
	if *soakSeconds > 0 {
		soak := newMetric()
		started := time.Now()
		var requests sync.WaitGroup
		tick := time.NewTicker(5 * time.Millisecond)
		for time.Since(started) < time.Duration(*soakSeconds)*time.Second {
			select {
			case <-ctx.Done():
				panic(ctx.Err())
			case <-tick.C:
			}
			requests.Add(1)
			go func() { defer requests.Done(); _, _ = httpc.request(ctx, voteURL, "choice", tokens[0], nil, soak) }()
		}
		tick.Stop()
		requests.Wait()
		soak.finish(started)
		report["sustainedReads"] = soak
		check(soak.Codes[200] == soak.Count, "sustained reads failed")
		report["unexpectedDisconnects"] = disconnects.Load()
		check(disconnects.Load() == 0, "WebSocket disconnected during sustained load")
		fmt.Printf("Sustained reads %d over %.1fs, p99 %.2fms, disconnects %d\n", soak.Count, soak.Seconds, soak.P99, disconnects.Load())
	}
	// Probe transient connection replacement without changing audience identities.
	reconnect := newMetric()
	startedReconnect := time.Now()
	parallel(min(*clients, 500), 100, func(i int) {
		start := time.Now()
		c, _, err := websocket.Dial(wsCtx, strings.Replace(voteURL, "http://", "ws://", 1)+"/ws", nil)
		if err == nil {
			err = c.Write(wsCtx, websocket.MessageText, encode(object{"role": "vote", "token": tokens[i%len(tokens)]}))
			if err == nil {
				_, _, err = c.Read(wsCtx)
			}
			_ = c.CloseNow()
		}
		status := 101
		if err != nil {
			status = 0
		}
		reconnect.add(start, status, err)
	})
	reconnect.finish(startedReconnect)
	report["websocketReconnect"] = reconnect
	check(reconnect.Codes[101] == min(*clients, 500), "reconnect failed")
	var pendingCount int64
	must(db.QueryRow(ctx, "SELECT count(*) FROM judge.live, jsonb_each(body->'rehearsal'->'pending') p, jsonb_each(p.value)").Scan(&pendingCount))
	check(pendingCount == 0, "score cancellation lost under load")
	report["passed"] = true
	fmt.Println("PASS counts, 500 duplicate rejections, 100 late rejections, scoring cancellation and WebSocket fanout")
	resourceMu.Lock()
	snapshot := map[string]int64{}
	for k, v := range resourceMax {
		snapshot[k] = v
	}
	resourceMu.Unlock()
	report["resources"] = snapshot
	return 0
}
