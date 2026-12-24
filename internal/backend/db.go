package backend

import (
	"context"
	_ "embed"
	"errors"
	"fmt"
	"os"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

//go:embed schema.sql
var schemaSQL string

type database interface {
	Query(context.Context, string, ...any) (pgx.Rows, error)
	QueryRow(context.Context, string, ...any) pgx.Row
	Exec(context.Context, string, ...any) (pgconn.CommandTag, error)
}

func newPool(ctx context.Context) (*pgxpool.Pool, error) {
	url := os.Getenv("DATABASE_URL")
	if url == "" {
		return nil, fmt.Errorf("请配置 DATABASE_URL")
	}
	cfg, e := pgxpool.ParseConfig(url)
	if e != nil {
		return nil, e
	}
	size, _ := strconv.Atoi(env("POOL_SIZE", "8"))
	if size < 1 {
		return nil, fmt.Errorf("POOL_SIZE must be positive")
	}
	cfg.MaxConns = int32(size)
	cfg.ConnConfig.ConnectTimeout = 5 * time.Second
	cfg.ConnConfig.RuntimeParams["statement_timeout"] = "8000"
	return pgxpool.NewWithConfig(ctx, cfg)
}
func transaction(ctx context.Context, pool *pgxpool.Pool, fn func(pgx.Tx)) {
	tx, e := pool.Begin(ctx)
	must(e)
	defer tx.Rollback(context.Background())
	fn(tx)
	must(tx.Commit(ctx))
}
func active(ctx context.Context, db database, lock bool) *ActiveRecord {
	q := "SELECT mode,rev,body,floor(extract(epoch from clock_timestamp())*1000)::bigint FROM judge.live WHERE singleton"
	if lock {
		q += " FOR UPDATE"
	}
	r := &ActiveRecord{}
	var body []byte
	must(db.QueryRow(ctx, q).Scan(&r.Mode, &r.Rev, &body, &r.Now))
	must(unmarshal(body, &r.Body))
	r.S = r.Body[r.Mode]
	if r.S == nil {
		panic(fmt.Errorf("missing mode %s", r.Mode))
	}
	normalize(r.S)
	if lock {
		finalizePending(r.S, r.Now)
	}
	return r
}
func record(ctx context.Context, db database, r *ActiveRecord, action, detail string) {
	_, e := db.Exec(ctx, "INSERT INTO judge.history(mode,action,detail) VALUES ($1,$2,$3)", r.Mode, action, detail)
	must(e)
}
func save(ctx context.Context, db database, r *ActiveRecord, action, detail string) {
	record(ctx, db, r, action, detail)
	_, e := db.Exec(ctx, "UPDATE judge.live SET body=$1,mode=$2,rev=rev+1 WHERE singleton", jsonBytes(r.Body), r.Mode)
	must(e)
	s := r.Body[r.Mode]
	_, e = db.Exec(ctx, "UPDATE vote.gate SET epoch=$1,program=$2,deadline=$3,editable=$4 WHERE singleton AND (epoch,program,deadline,editable) IS DISTINCT FROM ($1,$2,$3,$4)", s.Epoch, s.Current, s.Ends, s.Config.VoteChange)
	must(e)
	_, e = db.Exec(ctx, "NOTIFY soundstage")
	must(e)
}
func totals(ctx context.Context, db database, s *EventState) VoteTotals {
	rows, e := db.Query(ctx, "SELECT program::text,count(*)::bigint,count(*) FILTER(WHERE choice='like')::bigint FROM vote.ballots WHERE epoch=$1 GROUP BY program", s.Epoch)
	must(e)
	defer rows.Close()
	out := VoteTotals{}
	for rows.Next() {
		var v VoteTotal
		must(rows.Scan(&v.Program, &v.Total, &v.Likes))
		v.RawLikes = v.Likes
		v.RawDislikes = v.Total - v.Likes
		out[v.Program] = v
	}
	must(rows.Err())
	for id, delta := range s.VoteAdjustments {
		v := out[id]
		v.Program = id
		v.Likes = max(0, v.RawLikes+delta.Likes)
		v.Total = v.Likes + max(0, v.RawDislikes+delta.Dislikes)
		out[id] = v
	}
	return out
}
func Migrate(ctx context.Context) (err error) {
	defer catchError(&err)
	pool, e := newPool(ctx)
	must(e)
	defer pool.Close()
	transaction(ctx, pool, func(db pgx.Tx) {
		_, e := db.Exec(ctx, schemaSQL)
		must(e)
		var exists bool
		must(db.QueryRow(ctx, "SELECT EXISTS(SELECT 1 FROM judge.live)").Scan(&exists))
		if exists {
			return
		}
		rehearsal := initial(os.Getenv("SEED_DEMO") == "1")
		body := map[string]*EventState{"rehearsal": rehearsal, "live": initial(false)}
		_, e = db.Exec(ctx, "INSERT INTO judge.live(mode,body) VALUES ('rehearsal',$1)", jsonBytes(body))
		must(e)
		_, e = db.Exec(ctx, "INSERT INTO vote.gate(epoch,program,deadline,editable) VALUES($1,$2,0,false)", rehearsal.Epoch, rehearsal.Current)
		must(e)
		hash, _ := password(os.Getenv("ADMIN_PASSWORD"), "")
		_, e = db.Exec(ctx, "INSERT INTO judge.accounts VALUES ('admin','admin',$1,0,null)", hash)
		must(e)
		for _, j := range rehearsal.Judges {
			hash, _ = password(os.Getenv("DEMO_JUDGE_PASSWORD"), "")
			_, e = db.Exec(ctx, "INSERT INTO judge.accounts(scope,id,hash) VALUES ('rehearsal',$1,$2)", j.ID, hash)
			must(e)
		}
	})
	return nil
}
func catchError(err *error) {
	if v := recover(); v != nil {
		switch e := v.(type) {
		case error:
			*err = e
		default:
			*err = fmt.Errorf("%v", v)
		}
	}
}
func noRows(err error) bool { return errors.Is(err, pgx.ErrNoRows) }
