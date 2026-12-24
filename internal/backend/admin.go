package backend

import (
	"context"
	"github.com/jackc/pgx/v5"
	"strings"
)

func (a *App) adminControl(ctx context.Context, key string, b Object) {
	transaction(ctx, a.pool, func(db pgx.Tx) {
		auth(ctx, db, key, "admin", "")
		r := active(ctx, db, true)
		s := r.S
		require(b.str("epoch") == s.Epoch && b.str("current") == currentID(s), "节目已切换，请刷新后重试", 409)
		detail := ""
		if p := current(s); p != nil {
			detail = p.Name
		}
		action := b.str("action")
		switch action {
		case "mode":
			require(contains([]string{"rehearsal", "live"}, b.str("value")) && r.Mode != b.str("value"), "参数无效")
			require(s.Lottery.Round == nil || s.Lottery.Round.Status != "drawing", "请先停止或取消当前抽奖", 409)
			s.Scoring = false
			s.Ends = 0
			r.Mode = b.str("value")
			_, e := db.Exec(ctx, "DELETE FROM judge.sessions WHERE scope<>'admin'")
			must(e)
			detail = r.Mode
			normalize(r.Body[r.Mode])
		case "lotteryPrizeSave", "lotteryPrizeDelete":
			editLotteryPrize(&s.Lottery, b)
			detail = string(jsonBytes(Object{"id": b["id"], "before": b["expected"], "after": b["prize"]}))
		case "lotteryStart":
			rows, e := db.Query(ctx, "SELECT d.audience_no FROM vote.participants p JOIN vote.devices d ON d.token=p.device WHERE p.epoch=$1 ORDER BY d.audience_no", s.Epoch)
			must(e)
			candidates := []string{}
			for rows.Next() {
				var n int64
				must(rows.Scan(&n))
				candidates = append(candidates, audienceNumber(n))
			}
			must(rows.Err())
			rows.Close()
			beginLottery(&s.Lottery, b, candidates, r.Now)
			s.Scene = "lottery"
			round := s.Lottery.Round
			detail = string(jsonBytes(Object{"id": round.ID, "title": round.Title, "prize": round.Prize, "count": b["count"], "repeat": b["repeat"], "eligible": round.Eligible}))
		case "lotteryStop", "lotteryCancel":
			finishLottery(&s.Lottery, b.str("id"), r.Now, action == "lotteryCancel")
			s.Scene = "lottery"
			detail = b.str("id")
			if action == "lotteryStop" {
				detail = string(jsonBytes(s.Lottery.Round))
			}
		case "judge", "removeJudge":
			judgeEdit(ctx, db, r, b)
			detail = b.str("id")
		case "manualScore":
			var before, pending any
			id := b.str("judge")
			if v, ok := s.Scores[currentID(s)][id]; ok {
				before = v
			}
			if v, ok := s.Pending[currentID(s)][id]; ok {
				pending = v
			}
			pendingID := any(nil)
			if v, ok := s.Pending[currentID(s)][id]; ok {
				pendingID = v.ID
			}
			require(same(b["expected"], before) && same(b["pending"], pendingID), "评分已变化，请重新打开录分窗口", 409)
			require((before == nil && pending == nil) || b.flag("overwrite"), "请确认覆盖已有评分", 409)
			after := manualScore(s, id, b["parts"])
			detail = string(jsonBytes(Object{"program": current(s).Name, "judge": id, "before": before, "pendingReplaced": pending != nil, "after": after}))
		default:
			if action == "delete" || action == "program" {
				_, b["hasVotes"] = totals(ctx, db, s)[b.str("id")]
			}
			if action == "reset" {
				require(b.str("confirm") == r.Mode, "请确认当前场次")
				_, e := db.Exec(ctx, "SELECT 1 FROM vote.gate WHERE singleton FOR UPDATE")
				must(e)
				_, e = db.Exec(ctx, "DELETE FROM vote.ballots WHERE epoch=$1", s.Epoch)
				must(e)
			}
			if action == "config" && !s.Config.Single && b.object("config").flag("single") {
				_, e := db.Exec(ctx, "DELETE FROM judge.sessions WHERE scope=$1", r.Mode)
				must(e)
			}
			if action == "adjustVotes" {
				_, e := db.Exec(ctx, "SELECT 1 FROM vote.gate WHERE singleton FOR UPDATE")
				must(e)
				before := totals(ctx, db, s)[b.str("id")]
				expected := b.object("expected")
				require(expected.num("likes") == float64(before.Likes) && expected.num("dislikes") == float64(before.Total-before.Likes), "票数已变化，请重新打开编辑后提交", 409)
				b["raw"] = Object{"likes": before.RawLikes, "dislikes": before.RawDislikes}
				b["before"] = Object{"likes": before.Likes, "dislikes": before.Total - before.Likes}
			}
			rowCount := 0
			if action == "ranking" {
				kind := b.str("kind")
				if kind == "" {
					kind = s.RankingKind
				}
				rowCount = len(standings(s, totals(ctx, db, s), kind))
			}
			if action == "award" {
				award := AwardConfig{ID: "manual", Source: "manual", Enabled: true, From: 1, Count: 1}
				for _, v := range s.Config.Awards {
					if v.ID == b.str("id") {
						award = v
					}
				}
				rowCount = len(awardWinners(s, totals(ctx, db, s), award))
			}
			control(s, b, r.Now, rowCount)
			name := b.str("name")
			if name == "" && current(s) != nil {
				name = current(s).Name
			}
			value := b.str("value")
			if value == "" && isBool(b["on"]) {
				value = "关闭"
				if b.flag("on") {
					value = "开启"
				}
			}
			detail = strings.Trim(strings.Join([]string{name, value}, " · "), " ·")
		}
		if action == "adjustVotes" {
			detail = string(jsonBytes(Object{"id": b["id"], "before": b["before"], "after": Object{"likes": b["likes"], "dislikes": b["dislikes"]}}))
		}
		updateScoring(r.Body[r.Mode])
		save(ctx, db, r, action, detail)
	})
}
