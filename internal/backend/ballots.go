package backend

import (
	"context"
	"fmt"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

func device(ctx context.Context, pool *pgxpool.Pool, old string, onIssue func()) Object {
	var key string
	var no int64
	transaction(ctx, pool, func(db pgx.Tx) {
		var epoch string
		must(db.QueryRow(ctx, "SELECT epoch::text FROM vote.gate WHERE singleton FOR SHARE").Scan(&epoch))
		key = old
		exists := false
		if old != "" {
			e := db.QueryRow(ctx, "SELECT audience_no FROM vote.devices WHERE token=$1", digest(old)).Scan(&no)
			if !noRows(e) {
				must(e)
				exists = true
			}
		}
		if !exists {
			onIssue()
			key = randomToken()
			must(db.QueryRow(ctx, "INSERT INTO vote.devices(token) VALUES ($1) RETURNING audience_no", digest(key)).Scan(&no))
		}
		tag, e := db.Exec(ctx, "INSERT INTO vote.participants(epoch,device) VALUES ($1,$2) ON CONFLICT DO NOTHING", epoch, digest(key))
		must(e)
		if tag.RowsAffected() > 0 {
			_, e = db.Exec(ctx, "NOTIFY soundstage")
			must(e)
		}
	})
	return Object{"token": key, "number": fmt.Sprintf("%06d", no)}
}
func cast(ctx context.Context, pool *pgxpool.Pool, key string, b Object) Object {
	require(key != "", "设备凭证无效", 401)
	require(contains([]string{"like", "dislike"}, b.str("choice")), "请明确选择喜欢或不感兴趣")
	transaction(ctx, pool, func(db pgx.Tx) {
		var epoch, program *string
		var deadline int64
		var editable bool
		must(db.QueryRow(ctx, "SELECT epoch::text,program::text,deadline,editable FROM vote.gate WHERE singleton FOR SHARE").Scan(&epoch, &program, &deadline, &editable))
		require(program != nil && epoch != nil && *program == b.str("program") && *epoch == b.str("epoch") && float64(deadline) == b.num("ends"), "节目或投票窗口已切换", 409)
		tag, e := db.Exec(ctx, `INSERT INTO vote.ballots(epoch,program,device,choice) SELECT $1,$2,token,$4 FROM vote.devices WHERE token=$3 AND clock_timestamp()<to_timestamp($5::double precision/1000) ON CONFLICT(epoch,program,device) DO UPDATE SET choice=EXCLUDED.choice,ts=clock_timestamp() WHERE $6 AND clock_timestamp()<to_timestamp($5::double precision/1000)`, *epoch, *program, digest(key), b.str("choice"), deadline, editable)
		must(e)
		require(tag.RowsAffected() > 0, "投票已截止、重复提交或设备凭证无效", 409)
	})
	return Object{"choice": b.str("choice")}
}
