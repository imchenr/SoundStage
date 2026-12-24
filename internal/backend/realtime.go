package backend

import (
	"context"
	"fmt"
	"log"
	"net/http"
	"sync"
	"time"

	"github.com/coder/websocket"
	"github.com/jackc/pgx/v5"
)

// Snapshot writes use a one-element latest-state queue. The WebSocket library
// serializes clock responses and snapshot writes. The queue
// coalesces snapshots and prevents slow audience connections blocking judges.
type client struct {
	conn            *websocket.Conn
	role, id, key   string
	send            chan []byte
	cancel          context.CancelFunc
	authenticatedAt time.Time
}
type session struct {
	scope, id string
	expires   time.Time
}
type snapshot struct {
	startedAt time.Time
	record    *ActiveRecord
	sessions  map[string]session
	rows      []RankingRow
	cache     map[string][]byte
}
type hub struct {
	mu      sync.Mutex
	clients map[*client]bool
	latest  *snapshot
	refresh chan struct{}
}

func (a *App) trigger() {
	select {
	case a.hub.refresh <- struct{}{}:
	default:
	}
}
func (a *App) loadSnapshot(ctx context.Context) *snapshot {
	startedAt := time.Now()
	r := active(ctx, a.pool, false)
	if !a.vote {
		due := false
		for _, entries := range r.S.Pending {
			for _, p := range entries {
				due = due || p.ConfirmsAt <= r.Now
			}
		}
		if due {
			transaction(ctx, a.pool, func(db pgx.Tx) {
				fresh := active(ctx, db, true)
				save(ctx, db, fresh, "scoreConfirm", "10 秒反悔期结束，成绩生效")
			})
			r = active(ctx, a.pool, false)
		}
	}
	votes := VoteTotals{}
	r.Awards = []Object{}
	r.Rankings = map[string][]RankingRow{}
	rows := []RankingRow{}
	sessions := map[string]session{}
	if !a.vote {
		votes = totals(ctx, a.pool, r.S)
		r.VoteTotals = votes
		must(a.pool.QueryRow(ctx, "SELECT count(*)::bigint FROM vote.participants WHERE epoch=$1", r.S.Epoch).Scan(&r.AudienceRegistered))
		must(a.pool.QueryRow(ctx, "SELECT coalesce(sum(pages),0)::bigint FROM vote.presence WHERE expires>now()").Scan(&r.AudienceOnline))
		for _, award := range r.S.Config.Awards {
			o := asObject(award)
			o["rows"] = awardWinners(r.S, votes, award)
			r.Awards = append(r.Awards, o)
		}
		rows = standings(r.S, votes, r.S.RankingKind)
		for _, k := range []string{"judge", "popular", "configured"} {
			r.Rankings[k] = standings(r.S, votes, k)
		}
		dbRows, e := a.pool.Query(ctx, "SELECT token,scope,id,expires FROM judge.sessions WHERE expires>now()")
		must(e)
		for dbRows.Next() {
			var key string
			var s session
			must(dbRows.Scan(&key, &s.scope, &s.id, &s.expires))
			sessions[key] = s
		}
		must(dbRows.Err())
		dbRows.Close()
	}
	return &snapshot{startedAt: startedAt, record: r, sessions: sessions, rows: rows, cache: map[string][]byte{}}
}
func (a *App) pushLocked(c *client) {
	h := a.hub
	s := h.latest
	if s == nil {
		return
	}
	if c.role == "admin" || c.role == "judge" {
		session, ok := s.sessions[c.key]
		scope := s.record.Mode
		if c.role == "admin" {
			scope = "admin"
		}
		if !ok || session.scope != scope || !session.expires.After(time.Now()) {
			// A refresh that started before database authentication can still lack
			// this newly committed session. Wait for a subsequent refresh before
			// deciding whether the authenticated session has been revoked.
			if s.startedAt.Before(c.authenticatedAt) {
				a.trigger()
				return
			}
			c.cancel()
			go c.conn.Close(4001, "login")
			return
		}
		c.id = session.id
	}
	key := c.role + "-" + c.id
	data := s.cache[key]
	if data == nil {
		data = jsonBytes(view(s.record, c.role, c.id, s.rows))
		s.cache[key] = data
	}
	select {
	case c.send <- data:
	default:
		select {
		case <-c.send:
		default:
		}
		select {
		case c.send <- data:
		default:
		}
	}
}
func (a *App) refreshSnapshot() (next time.Duration, err error) {
	defer catchError(&err)
	ctx, cancel := context.WithTimeout(a.ctx, 12*time.Second)
	defer cancel()
	s := a.loadSnapshot(ctx)
	h := a.hub
	h.mu.Lock()
	h.latest = s
	for c := range h.clients {
		a.pushLocked(c)
	}
	h.mu.Unlock()
	next = 15 * time.Second
	if !a.vote {
		now := s.record.Now
		deadlines := []int64{s.record.S.Ends}
		for _, entries := range s.record.S.Pending {
			for _, p := range entries {
				deadlines = append(deadlines, p.ConfirmsAt)
			}
		}
		for _, d := range deadlines {
			if d > now {
				next = min(next, time.Duration(d-now+20)*time.Millisecond)
			}
		}
	}
	return next, nil
}
func (a *App) runRefresh() {
	defer a.wg.Done()
	timer := time.NewTimer(0)
	defer timer.Stop()
	for {
		select {
		case <-a.ctx.Done():
			return
		case <-timer.C:
		case <-a.hub.refresh:
		}
		next, err := a.refreshSnapshot()
		if err != nil {
			if a.ctx.Err() != nil {
				return
			}
			log.Printf("snapshot: %v", err)
			next = time.Second
			a.hub.mu.Lock()
			a.hub.latest = nil
			for c := range a.hub.clients {
				c.cancel()
			}
			a.hub.mu.Unlock()
		}
		if !timer.Stop() {
			select {
			case <-timer.C:
			default:
			}
		}
		timer.Reset(next)
	}
}
func (a *App) runListen() {
	defer a.wg.Done()
	for a.ctx.Err() == nil {
		func() {
			conn, e := pgx.Connect(a.ctx, env("DATABASE_URL", ""))
			if e != nil {
				log.Printf("listen: %v", e)
				return
			}
			defer conn.Close(context.Background())
			_, e = conn.Exec(a.ctx, "LISTEN soundstage")
			if e != nil {
				return
			}
			a.trigger()
			for {
				_, e = conn.WaitForNotification(a.ctx)
				if e != nil {
					return
				}
				a.trigger()
			}
		}()
		select {
		case <-a.ctx.Done():
			return
		case <-time.After(1500 * time.Millisecond):
		}
	}
}
func (a *App) websocket(w http.ResponseWriter, r *http.Request) {
	conn, e := websocket.Accept(w, r, &websocket.AcceptOptions{InsecureSkipVerify: true, CompressionMode: websocket.CompressionDisabled})
	if e != nil {
		return
	}
	conn.SetReadLimit(2048)
	defer conn.CloseNow()
	ctx, cancel := context.WithCancel(a.ctx)
	defer cancel()
	// The JS clients can send a clock ping immediately after their handshake.
	handshake, cancelHandshake := context.WithTimeout(ctx, 10*time.Second)
	defer cancelHandshake()
	_, raw, e := conn.Read(handshake)
	if e != nil {
		return
	}
	var b Object
	if unmarshal(raw, &b) != nil {
		_ = conn.Close(1011, "")
		return
	}
	role := b.str("role")
	allowed := contains([]string{"admin", "judge", "stage", "side"}, role)
	if a.vote {
		allowed = role == "vote"
	}
	site := r.Header.Get("X-Soundstage-Site")
	if !allowed || (site == "side" && role != "side") || (site == "judge" && role == "side") {
		_ = conn.Close(4003, "")
		return
	}
	c := &client{conn: conn, role: role, key: digest(b.str("token")), send: make(chan []byte, 1), cancel: cancel}
	if role == "admin" || role == "judge" {
		var authErr error
		func() {
			defer catchError(&authErr)
			rec := active(ctx, a.pool, false)
			c.id = auth(ctx, a.pool, b.str("token"), role, rec.Mode)
		}()
		if authErr != nil {
			_ = conn.Close(4001, "login")
			return
		}
		c.authenticatedAt = time.Now()
	}
	a.hub.mu.Lock()
	a.hub.clients[c] = true
	if a.hub.latest != nil {
		if role == "admin" || role == "judge" {
			if _, ok := a.hub.latest.sessions[c.key]; !ok {
				a.trigger()
			} else {
				a.pushLocked(c)
			}
		} else {
			a.pushLocked(c)
		}
	} else {
		a.trigger()
	}
	a.hub.mu.Unlock()
	defer func() {
		cancel()
		a.hub.mu.Lock()
		delete(a.hub.clients, c)
		a.hub.mu.Unlock()
	}()
	done := make(chan struct{})
	go func() {
		defer close(done)
		ticker := time.NewTicker(25 * time.Second)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case data := <-c.send:
				writeCtx, stop := context.WithTimeout(ctx, 5*time.Second)
				e := conn.Write(writeCtx, websocket.MessageText, data)
				stop()
				if e != nil {
					cancel()
					return
				}
			case <-ticker.C:
				pingCtx, stop := context.WithTimeout(ctx, 10*time.Second)
				e := conn.Ping(pingCtx)
				stop()
				if e != nil {
					cancel()
					return
				}
			}
		}
	}()
	for {
		_, raw, e = conn.Read(ctx)
		if e != nil {
			break
		}
		var message Object
		if unmarshal(raw, &message) != nil {
			_ = conn.Close(1011, "")
			break
		}
		if t, ok := message["t"].(float64); ok {
			data := jsonBytes(Object{"pong": t, "now": time.Now().UnixMilli()})
			writeCtx, stop := context.WithTimeout(ctx, 5*time.Second)
			e = conn.Write(writeCtx, websocket.MessageText, data)
			stop()
			if e != nil {
				break
			}
		} else {
			_ = conn.Close(4003, "")
			break
		}
	}
	cancel()
	<-done
}
func (a *App) syncPresence(ctx context.Context) (err error) {
	defer catchError(&err)
	a.hub.mu.Lock()
	pages := len(a.hub.clients)
	a.hub.mu.Unlock()
	_, e := a.pool.Exec(ctx, "INSERT INTO vote.presence VALUES($1,$2,now()+interval '10 seconds') ON CONFLICT(instance) DO UPDATE SET pages=EXCLUDED.pages,expires=EXCLUDED.expires", a.presenceID, pages)
	must(e)
	if pages != a.lastPages {
		_, e = a.pool.Exec(ctx, "NOTIFY soundstage")
		must(e)
		a.lastPages = pages
	}
	_, e = a.pool.Exec(ctx, "DELETE FROM vote.presence WHERE expires<now()")
	must(e)
	return nil
}
func (a *App) runPresence() {
	defer a.wg.Done()
	ticker := time.NewTicker(2 * time.Second)
	defer ticker.Stop()
	for {
		select {
		case <-a.ctx.Done():
			return
		case <-ticker.C:
			if err := a.syncPresence(a.ctx); err != nil && a.ctx.Err() == nil {
				log.Printf("presence: %v", err)
			}
		}
	}
}
func Run(ctx context.Context, role string) (err error) {
	defer catchError(&err)
	require(role == "judge" || role == "vote", "role must be judge or vote")
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	media, e := newMediaStorage()
	must(e)
	pool, e := newPool(ctx)
	must(e)
	defer pool.Close()
	must(pool.Ping(ctx))
	a := &App{media: media, pool: pool, vote: role == "vote", ctx: ctx, cancel: cancel, hub: &hub{clients: map[*client]bool{}, refresh: make(chan struct{}, 1)}, limiter: &limiter{entries: map[string]rateEntry{}}, presenceID: uuid(), lastPages: -1}
	_, e = a.refreshSnapshot()
	must(e)
	a.wg.Add(2)
	go a.runRefresh()
	go a.runListen()
	if a.vote {
		a.wg.Add(1)
		go a.runPresence()
	}
	port := "4300"
	if a.vote {
		port = "4310"
	}
	port = env("PORT", port)
	server := &http.Server{Addr: env("BIND", "0.0.0.0") + ":" + port, Handler: a.handler(), ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 15 * time.Second, WriteTimeout: 15 * time.Second, IdleTimeout: 60 * time.Second, MaxHeaderBytes: 16384}
	done := make(chan error, 1)
	go func() { fmt.Printf("Ready %s-api %s\n", role, port); done <- server.ListenAndServe() }()
	select {
	case <-ctx.Done():
	case e = <-done:
	}
	cancel()
	shutdownCtx, stop := context.WithTimeout(context.Background(), 10*time.Second)
	defer stop()
	_ = server.Shutdown(shutdownCtx)
	a.hub.mu.Lock()
	clients := []*client{}
	for c := range a.hub.clients {
		clients = append(clients, c)
		c.cancel()
	}
	a.hub.mu.Unlock()
	for _, c := range clients {
		_ = c.conn.CloseNow()
	}
	a.wg.Wait()
	if a.vote {
		_, _ = pool.Exec(shutdownCtx, "DELETE FROM vote.presence WHERE instance=$1", a.presenceID)
		_, _ = pool.Exec(shutdownCtx, "NOTIFY soundstage")
	}
	if e == http.ErrServerClosed {
		return nil
	}
	return e
}
