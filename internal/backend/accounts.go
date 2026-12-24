package backend

import (
	"context"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"regexp"
	"strings"
)

func auth(ctx context.Context, db database, token, role, mode string) string {
	require(len(token) == 64, "请重新登录", 401)
	scope := mode
	if role == "admin" {
		scope = "admin"
	}
	var id string
	e := db.QueryRow(ctx, "SELECT id FROM judge.sessions WHERE token=$1 AND scope=$2 AND expires>now()", digest(token), scope).Scan(&id)
	if noRows(e) {
		require(false, "登录已失效，请重新登录", 401)
	}
	must(e)
	return id
}
func login(ctx context.Context, pool *pgxpool.Pool, b Object) Object {
	require(contains([]string{"admin", "judge"}, b.str("role")), "参数无效")
	id := b.str("id")
	if b.str("role") == "admin" {
		id = "admin"
	}
	_, ok := b["id"].(string)
	require((ok || b.str("role") == "admin") && length(id) <= 32, "参数无效")
	token := randomToken()
	failure := ""
	transaction(ctx, pool, func(db pgx.Tx) {
		var mode string
		var config Configuration
		must(db.QueryRow(ctx, "SELECT mode,body->mode->'config' FROM judge.live WHERE singleton").Scan(&mode, &config))
		scope := mode
		if b.str("role") == "admin" {
			scope = "admin"
		}
		var hash string
		var failures int
		var blocked bool
		e := db.QueryRow(ctx, "SELECT hash,failures,coalesce(locked>now(),false) FROM judge.accounts WHERE scope=$1 AND id=$2 FOR UPDATE", scope, id).Scan(&hash, &failures, &blocked)
		if noRows(e) {
			failure = "编号或密码错误"
			return
		}
		must(e)
		if blocked {
			failure = "失败次数过多，请 5 分钟后再试"
			return
		}
		pw := b.str("password")
		valid := false
		if length(pw) >= 6 && length(pw) <= 128 {
			_, valid = password(pw, hash)
		}
		if !valid {
			_, e = db.Exec(ctx, "UPDATE judge.accounts SET failures=(failures+1)%5,locked=CASE WHEN failures>=4 THEN now()+interval '5 min' END WHERE scope=$1 AND id=$2", scope, id)
			must(e)
			record(ctx, db, &ActiveRecord{Mode: mode}, "loginFail", id)
			failure = "编号或密码错误"
			if failures >= 4 {
				failure = "已锁定 5 分钟"
			}
			return
		}
		_, e = db.Exec(ctx, "UPDATE judge.accounts SET failures=0,locked=null WHERE scope=$1 AND id=$2", scope, id)
		must(e)
		if b.str("role") == "judge" && config.Single {
			_, e = db.Exec(ctx, "DELETE FROM judge.sessions WHERE scope=$1 AND id=$2", scope, id)
			must(e)
		}
		_, e = db.Exec(ctx, "INSERT INTO judge.sessions VALUES ($1,$2,$3,now()+interval '12 hours')", digest(token), scope, id)
		must(e)
		record(ctx, db, &ActiveRecord{Mode: mode}, "login", id)
		_, e = db.Exec(ctx, "NOTIFY soundstage")
		must(e)
	})
	require(failure == "", failure, 401)
	return Object{"token": token}
}
func judgeEdit(ctx context.Context, db database, r *ActiveRecord, b Object) {
	id := b.str("id")
	require(regexp.MustCompile(`^[a-zA-Z0-9_-]{1,24}$`).MatchString(id) && !contains([]string{"__proto__", "constructor", "prototype", "toString", "valueOf", "hasOwnProperty", "isPrototypeOf", "propertyIsEnumerable", "toLocaleString", "__defineGetter__", "__defineSetter__", "__lookupGetter__", "__lookupSetter__"}, id), "请使用字母、数字或短横线编号")
	s := r.S
	index := -1
	for i, j := range s.Judges {
		if j.ID == id {
			index = i
		}
	}
	if b.str("action") == "removeJudge" {
		used := false
		for _, row := range s.Pending {
			_, ok := row[id]
			used = used || ok
		}
		for _, row := range s.Scores {
			_, ok := row[id]
			used = used || ok
		}
		require(index >= 0 && !used, "评分中或已有成绩的评委不能删除")
		s.Judges = append(s.Judges[:index], s.Judges[index+1:]...)
		_, e := db.Exec(ctx, "DELETE FROM judge.accounts WHERE scope=$1 AND id=$2", r.Mode, id)
		must(e)
		return
	}
	name, ok := b["name"].(string)
	require(ok && strings.TrimSpace(name) != "" && length(name) <= 24, "请填写评委姓名")
	if index < 0 {
		require(len(s.Judges) < 100, "评委人数已达上限")
		s.Judges = append(s.Judges, Judge{ID: id, Name: strings.TrimSpace(name)})
	} else {
		s.Judges[index].Name = strings.TrimSpace(name)
	}
	if index < 0 || b.str("password") != "" {
		hash, _ := password(b.str("password"), "")
		_, e := db.Exec(ctx, "INSERT INTO judge.accounts(scope,id,hash) VALUES($1,$2,$3) ON CONFLICT(scope,id) DO UPDATE SET hash=EXCLUDED.hash,failures=0,locked=null", r.Mode, id, hash)
		must(e)
		_, e = db.Exec(ctx, "DELETE FROM judge.sessions WHERE scope=$1 AND id=$2", r.Mode, id)
		must(e)
	}
}
