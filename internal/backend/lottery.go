package backend

import (
	"crypto/rand"
	"math/big"
	"regexp"
	"strings"
)

func lotteryView(lottery LotteryState) any {
	if lottery.Round == nil {
		return nil
	}
	r := *lottery.Round
	if r.Status != "finished" {
		r.Winners = []string{}
	}
	return r
}
func beginLottery(l *LotteryState, b Object, candidates []string, now int64) {
	require(l.Round == nil || l.Round.Status != "drawing", "当前正在抽奖，请先停止或取消", 409)
	var prize *Prize
	for _, p := range l.Prizes {
		if p.ID == b.str("prize") {
			prize = pointer(p)
		}
	}
	require(prize != nil, "请先配置并选择奖品", 409)
	count := int(integer(b["count"], 1, 100))
	require(isBool(b["repeat"]), "请选择是否允许重复中奖")
	used := map[string]bool{}
	for _, r := range l.History {
		for _, n := range r.Winners {
			used[n] = true
		}
	}
	pool := []string{}
	seen := map[string]bool{}
	for _, n := range candidates {
		if !seen[n] && (b.flag("repeat") || !used[n]) {
			pool = append(pool, n)
			seen[n] = true
		}
	}
	require(len(pool) >= count, "可抽取人数不足，当前 "+fmtInt(len(pool))+" 人", 409)
	eligible := len(pool)
	winners := []string{}
	for range count {
		n, e := rand.Int(rand.Reader, big.NewInt(int64(len(pool))))
		must(e)
		i := int(n.Int64())
		winners = append(winners, pool[i])
		pool[i] = pool[len(pool)-1]
		pool = pool[:len(pool)-1]
	}
	l.Round = &LotteryRound{ID: uuid(), Title: prize.Title, Prize: prize, Count: count, Repeat: b.flag("repeat"), Eligible: eligible, Status: "drawing", StartedAt: now, Winners: winners}
}
func finishLottery(l *LotteryState, id string, now int64, cancel bool) {
	require(l.Round != nil && l.Round.ID == id && l.Round.Status == "drawing", "抽奖轮次已变化或已结束", 409)
	if cancel {
		l.Round = nil
		return
	}
	l.Round.Status = "finished"
	l.Round.FinishedAt = now
	l.History = append(l.History, *l.Round)
}
func editLotteryPrize(l *LotteryState, b Object) {
	index := -1
	for i, p := range l.Prizes {
		if p.ID == b.str("id") {
			index = i
		}
	}
	require(b.str("id") == "" || index >= 0, "奖品已删除，请重新打开配置", 409)
	if index >= 0 {
		require(same(b["expected"], l.Prizes[index]), "奖品已变化，请重新打开配置", 409)
		require(l.Round == nil || l.Round.Status != "drawing" || l.Round.Prize == nil || l.Round.Prize.ID != l.Prizes[index].ID, "此奖品正在抽奖，请先停止或取消", 409)
	}
	if b.str("action") == "lotteryPrizeDelete" {
		require(index >= 0, "奖品不存在", 409)
		l.Prizes = append(l.Prizes[:index], l.Prizes[index+1:]...)
		return
	}
	v := b.object("prize")
	title, ok := v["title"].(string)
	require(ok && strings.TrimSpace(title) != "" && length(title) <= 40, "奖项名称需为 1–40 字")
	name, ok := v["name"].(string)
	require(ok && strings.TrimSpace(name) != "" && length(name) <= 80, "奖品名称需为 1–80 字")
	image, ok := v["image"].(string)
	require(ok && (image == "" || regexp.MustCompile(`^server:[a-f0-9-]{36}\.(jpg|png|webp)$`).MatchString(image)), "奖品图片格式无效")
	count := int(integer(v["count"], 1, 100))
	require(index >= 0 || len(l.Prizes) < 100, "最多配置 100 个奖品")
	prize := Prize{uuid(), strings.TrimSpace(title), strings.TrimSpace(name), image, count}
	if index >= 0 {
		prize.ID = l.Prizes[index].ID
		l.Prizes[index] = prize
	} else {
		l.Prizes = append(l.Prizes, prize)
	}
}
