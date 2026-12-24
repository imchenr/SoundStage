package backend

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"os"
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type App struct {
	media      *mediaStorage
	pool       *pgxpool.Pool
	vote       bool
	ctx        context.Context
	cancel     context.CancelFunc
	hub        *hub
	limiter    *limiter
	presenceID string
	lastPages  int
	wg         sync.WaitGroup
}

const audienceIssuePerMinute = 1000

func requestToken(r *http.Request) string {
	v := strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")
	if !regexp.MustCompile(`^[a-f0-9]{64}$`).MatchString(v) {
		return ""
	}
	return v
}
func body(r *http.Request) Object {
	require(strings.HasPrefix(strings.ToLower(r.Header.Get("Content-Type")), "application/json"), "请提交 JSON 对象")
	dec := json.NewDecoder(io.LimitReader(r.Body, 65537))
	var b Object
	err := dec.Decode(&b)
	require(err == nil && b != nil, "请提交 JSON 对象")
	var extra any
	require(dec.Decode(&extra) == io.EOF, "请提交 JSON 对象")
	return b
}
func writeJSON(w http.ResponseWriter, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	must(json.NewEncoder(w).Encode(v))
}
func (a *App) handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/health", func(w http.ResponseWriter, r *http.Request) {
		must(a.pool.Ping(r.Context()))
		service := "judge"
		if a.vote {
			service = "vote"
		}
		writeJSON(w, Object{"ok": true, "service": service})
	})
	mux.HandleFunc("GET /api/appearance", func(w http.ResponseWriter, r *http.Request) {
		s := active(r.Context(), a.pool, false).S
		role := "judge"
		if a.vote {
			role = "vote"
		}
		writeJSON(w, webAppearanceView(s.Config, role))
	})
	mux.HandleFunc("GET /media/{id}", a.media.serve)
	mux.HandleFunc("/ws", a.websocket)
	if a.vote {
		mux.HandleFunc("POST /api/device", func(w http.ResponseWriter, r *http.Request) {
			a.audienceLimit(r, "device", 60)
			body(r)
			key := requestToken(r)
			writeJSON(w, device(r.Context(), a.pool, key, func() {
				// New browsers have no credential yet. Similar phones on shared Wi-Fi
				// cannot be distinguished reliably by their IP, UA or screen size.
				// Only new credential issuance consumes the instance-wide budget.
				require(a.limiter.allow("device-issue:global", audienceIssuePerMinute), "观众入场人数较多，请稍后重试", 429)
			}))
		})
		mux.HandleFunc("POST /api/vote", func(w http.ResponseWriter, r *http.Request) {
			a.audienceLimit(r, "vote", 120)
			writeJSON(w, cast(r.Context(), a.pool, requestToken(r), body(r)))
		})
		mux.HandleFunc("GET /api/choice", func(w http.ResponseWriter, r *http.Request) {
			require(requestToken(r) != "", "设备凭证无效", 401)
			a.audienceLimit(r, "choice", 120)
			var choice string
			e := a.pool.QueryRow(r.Context(), "SELECT b.choice FROM vote.gate g JOIN vote.ballots b USING(epoch,program) WHERE b.device=$1", digest(requestToken(r))).Scan(&choice)
			var out any
			if !noRows(e) {
				must(e)
				out = choice
			}
			writeJSON(w, Object{"choice": out})
		})
	} else {
		mux.HandleFunc("POST /api/login", func(w http.ResponseWriter, r *http.Request) {
			a.limit(r, "login", 80)
			writeJSON(w, login(r.Context(), a.pool, body(r)))
		})
		mux.HandleFunc("POST /api/logout", func(w http.ResponseWriter, r *http.Request) {
			_, e := a.pool.Exec(r.Context(), "DELETE FROM judge.sessions WHERE token=$1", digest(requestToken(r)))
			must(e)
			_, e = a.pool.Exec(r.Context(), "NOTIFY soundstage")
			must(e)
			writeJSON(w, Object{"ok": true})
		})
		for _, path := range []string{"/api/score", "/api/score/cancel"} {
			mux.HandleFunc("POST "+path, func(w http.ResponseWriter, r *http.Request) {
				a.limit(r, "score", 600)
				b := body(r)
				transaction(r.Context(), a.pool, func(db pgx.Tx) {
					record := active(r.Context(), db, true)
					id := auth(r.Context(), db, requestToken(r), "judge", record.Mode)
					action := "scorePending"
					if r.URL.Path == "/api/score/cancel" {
						cancelScore(record.S, id, b, record.Now)
						action = "scoreCancel"
					} else {
						submitScore(record.S, id, b, record.Now)
					}
					detail := id
					if p := current(record.S); p != nil {
						detail = p.Name + " · " + id
					}
					save(r.Context(), db, record, action, detail)
				})
				writeJSON(w, Object{"ok": true})
			})
		}
		mux.HandleFunc("POST /api/control", func(w http.ResponseWriter, r *http.Request) {
			a.adminControl(r.Context(), requestToken(r), body(r))
			writeJSON(w, Object{"ok": true})
		})
		mux.HandleFunc("GET /api/audit", func(w http.ResponseWriter, r *http.Request) {
			auth(r.Context(), a.pool, requestToken(r), "admin", "")
			rows, e := a.pool.Query(r.Context(), "SELECT seq,ts,mode,action,detail FROM judge.history ORDER BY seq DESC LIMIT 200")
			must(e)
			defer rows.Close()
			out := []Object{}
			for rows.Next() {
				var seq int64
				var ts time.Time
				var mode, action, detail string
				must(rows.Scan(&seq, &ts, &mode, &action, &detail))
				out = append(out, Object{"seq": fmt.Sprint(seq), "ts": ts.UTC().Format(time.RFC3339Nano), "mode": mode, "action": action, "detail": detail})
			}
			must(rows.Err())
			writeJSON(w, out)
		})
		mux.HandleFunc("GET /api/export/{type}", func(w http.ResponseWriter, r *http.Request) {
			kind := r.PathValue("type")
			require(contains([]string{"votes", "scores", "lottery"}, kind), "参数无效")
			var data string
			transaction(r.Context(), a.pool, func(db pgx.Tx) {
				auth(r.Context(), db, requestToken(r), "admin", "")
				rec := active(r.Context(), db, false)
				require(rec.S.Epoch == r.URL.Query().Get("epoch"), "场次已切换")
				if kind == "lottery" {
					data = lotteryCSV(rec.S.Lottery)
				} else {
					data = resultCSV(rec.S, totals(r.Context(), db, rec.S), kind)
				}
				record(r.Context(), db, rec, "export", kind)
			})
			w.Header().Set("Content-Type", "text/csv; charset=utf-8")
			w.Header().Set("Content-Disposition", "attachment; filename=\""+kind+".csv\"")
			_, e := io.WriteString(w, data)
			must(e)
		})
		mux.HandleFunc("POST /api/media", func(w http.ResponseWriter, r *http.Request) {
			a.limit(r, "media", 30)
			auth(r.Context(), a.pool, requestToken(r), "admin", "")
			id := a.media.upload(r)
			transaction(r.Context(), a.pool, func(db pgx.Tx) { record(r.Context(), db, active(r.Context(), db, false), "uploadMedia", id) })
			writeJSON(w, Object{"media": "server:" + id})
		})
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		defer func() {
			if v := recover(); v != nil {
				status, message := 500, "服务暂时不可用"
				if e, ok := v.(apiError); ok {
					status, message = e.Status, e.Message
				} else {
					log.Printf("request %s %s: %v", r.Method, r.URL.Path, v)
				}
				w.Header().Set("Content-Type", "application/json; charset=utf-8")
				w.WriteHeader(status)
				_ = json.NewEncoder(w).Encode(Object{"error": message})
			}
		}()
		w.Header().Set("Cache-Control", "no-store")
		if r.Header.Get("Origin") == "null" {
			w.Header().Set("Access-Control-Allow-Origin", "null")
			w.Header().Set("Access-Control-Allow-Headers", "Content-Type,Authorization,X-Media-Id")
			w.Header().Set("Access-Control-Allow-Methods", "GET,POST,OPTIONS")
		}
		if r.Method == "OPTIONS" {
			w.WriteHeader(204)
			return
		}
		if r.Method == "POST" && (a.vote || r.URL.Path != "/api/media") {
			require(strings.HasPrefix(strings.ToLower(r.Header.Get("Content-Type")), "application/json"), "请提交 JSON 对象")
		}
		r.Body = http.MaxBytesReader(w, r.Body, 12000000)
		mux.ServeHTTP(w, r)
	})
}
func (a *App) clientIP(r *http.Request) string {
	host, _, e := net.SplitHostPort(r.RemoteAddr)
	if e != nil {
		host = r.RemoteAddr
	}
	if os.Getenv("TRUST_GATEWAY") == "1" {
		parts := strings.Split(r.Header.Get("X-Forwarded-For"), ",")
		if len(parts) > 0 && strings.TrimSpace(parts[len(parts)-1]) != "" {
			host = strings.TrimSpace(parts[len(parts)-1])
		}
	}
	ip := net.ParseIP(host)
	if ip != nil && ip.To4() == nil {
		host = ip.Mask(net.CIDRMask(56, 128)).String()
	}
	return host
}
func (a *App) limit(r *http.Request, name string, max int) {
	require(a.limiter.allow(name+":"+a.clientIP(r), max), "请求频繁，请稍后重试", 429)
}

func (a *App) audienceLimit(r *http.Request, name string, max int) {
	if key := requestToken(r); key != "" {
		require(a.limiter.allow("audience:"+name+":"+digest(key), max), "操作频繁，请稍后重试", 429)
	}
}

type rateEntry struct {
	count int
	ends  time.Time
}
type limiter struct {
	mu        sync.Mutex
	entries   map[string]rateEntry
	lastClean time.Time
}

func (l *limiter) allow(key string, max int) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := time.Now()
	if now.Sub(l.lastClean) > time.Minute {
		for k, v := range l.entries {
			if now.After(v.ends) {
				delete(l.entries, k)
			}
		}
		l.lastClean = now
	}
	entry := l.entries[key]
	if !now.Before(entry.ends) {
		entry = rateEntry{ends: now.Add(time.Minute)}
	}
	entry.count++
	l.entries[key] = entry
	return entry.count <= max
}

var imageID = regexp.MustCompile(`^[a-f0-9-]{36}\.(jpg|png|webp)$`)

func mediaDirectory() string { return env("MEDIA_DIR", ".local/media") }
func imageExtension(b []byte) string {
	if len(b) >= 3 && b[0] == 255 && b[1] == 216 && b[2] == 255 {
		return "jpg"
	}
	if len(b) >= 8 && string(b[:8]) == "\x89PNG\r\n\x1a\n" {
		return "png"
	}
	if len(b) >= 12 && string(b[:4]) == "RIFF" && string(b[8:12]) == "WEBP" {
		return "webp"
	}
	return ""
}
func (s *mediaStorage) upload(r *http.Request) string {
	require(contains([]string{"image/jpeg", "image/png", "image/webp"}, strings.Split(r.Header.Get("Content-Type"), ";")[0]), "仅支持 JPG、PNG、WebP 图片")
	b, e := io.ReadAll(r.Body)
	var tooLarge *http.MaxBytesError
	if errors.As(e, &tooLarge) {
		panic(apiError{413, "图片不能超过 12 MB"})
	}
	must(e)
	ext := imageExtension(b)
	require(ext != "", "仅支持 JPG、PNG、WebP 图片")
	id := r.Header.Get("X-Media-Id")
	if id == "" {
		id = uuid() + "." + ext
	}
	require(imageID.MatchString(id) && strings.HasSuffix(id, "."+ext), "图片编号或文件格式无效")
	s.put(r.Context(), id, ext, b)
	return id
}
