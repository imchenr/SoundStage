package backend

import (
	"math"
	"regexp"
	"sort"
	"strings"
)

var assets = []string{"sky", "sea", "dawn", "city", "grove", "hills", "lake", "road", "mist", "stars", "sunset", "band"}
var imagePattern = regexp.MustCompile(`(?i)^(local|server):[a-f0-9-]{36}\.(jpg|png|webp)$`)
var mediaPattern = regexp.MustCompile(`(?i)^(local|server):[a-f0-9-]{36}\.(jpg|png|webp|mp4|webm|mov)$`)
var colorPattern = regexp.MustCompile(`(?i)^#[a-f0-9]{6}$`)

func defaultAwards() []AwardConfig {
	return []AwardConfig{
		{"champion", "冠军", "judge", 1, 1, true, ""}, {"runner", "亚军", "judge", 2, 1, true, ""}, {"third", "季军", "judge", 3, 1, true, ""}, {"topten", "十佳歌手", "judge", 1, 10, true, ""}, {"popular", "最佳人气奖", "popular", 1, 1, true, ""}, {"collective", "集体奖", "manual", 1, 1, true, ""},
	}
}
func defaults() Configuration {
	return Configuration{Title: "声动青春 · 校园歌手大赛", Backdrop: "stars", MainLeft: "声场 · LIVE", MainRight: "校园歌手大赛", MainBottom: "用音乐，记录此刻", Subtitle: "歌唱比赛", Duration: 10, Single: true, Scale: 100, Decimals: 1, Detail: true, Top: 5, Awards: defaultAwards(), Basis: "judge", Weight: 70, Ties: "shared", Dimensions: []Dimension{}}
}
func (c *Configuration) UnmarshalJSON(b []byte) error {
	type plain Configuration
	v := plain(defaults())
	if err := unmarshal(b, &v); err != nil {
		return err
	}
	*c = Configuration(v)
	return nil
}
func emptyLottery() LotteryState { return LotteryState{Prizes: []Prize{}, History: []LotteryRound{}} }
func initial(demo bool) *EventState {
	s := &EventState{Epoch: uuid(), Config: defaults(), Programs: []Program{}, Judges: []Judge{}, Scores: map[string]map[string]Score{}, Pending: map[string]map[string]PendingScore{}, VoteAdjustments: map[string]VoteAdjustment{}, Lottery: emptyLottery(), Scene: "main", RankingKind: "judge"}
	if demo {
		names := [][3]string{{"起风了", "陈亦然", "hills"}, {"海阔天空", "周子航", "sea"}, {"夜空中最亮的星", "林星野", "sky"}, {"晴天", "苏雨晴", "sunset"}, {"光年之外", "许知夏", "stars"}, {"律动青春", "Echo 乐队", "band"}, {"平凡之路", "陆川", "road"}, {"小幸运", "叶可欣", "grove"}, {"后来", "沈一诺", "city"}, {"追梦赤子心", "张远航", "lake"}}
		for i, n := range names {
			p := Program{ID: uuid(), Name: n[0], Artist: n[1], BG: n[2], Type: "contest", Stage: "候场"}
			if i == 5 {
				p.Type = "intermission"
			}
			if i < 2 {
				p.Stage = "已结束"
			}
			if i == 2 {
				p.Stage = "演唱中"
			}
			s.Programs = append(s.Programs, p)
		}
		for i, n := range []string{"陈默", "林晓音", "王哲", "苏雅", "何然"} {
			s.Judges = append(s.Judges, Judge{ID: "J0" + string(rune('1'+i)), Name: n, Avatar: i + 1})
		}
		for i, p := range s.Programs[:2] {
			s.Scores[p.ID] = map[string]Score{}
			for k, j := range s.Judges {
				v := 88 + float64(i)*3 + float64(k)*0.9
				s.Scores[p.ID][j.ID] = Score{v, []float64{v}}
			}
		}
		s.Current = pointer(s.Programs[2].ID)
		s.Scene = "program"
	}
	return s
}
func normalize(s *EventState) {
	if s.RankingKind == "" {
		s.RankingKind = "judge"
	}
	if s.Scores == nil {
		s.Scores = map[string]map[string]Score{}
	}
	if s.Pending == nil {
		s.Pending = map[string]map[string]PendingScore{}
	}
	if s.VoteAdjustments == nil {
		s.VoteAdjustments = map[string]VoteAdjustment{}
	}
	if s.Programs == nil {
		s.Programs = []Program{}
	}
	if s.Judges == nil {
		s.Judges = []Judge{}
	}
	if s.Lottery.Prizes == nil {
		s.Lottery.Prizes = []Prize{}
	}
	if s.Lottery.History == nil {
		s.Lottery.History = []LotteryRound{}
	}
	updateScoring(s)
}
func current(s *EventState) *Program {
	if s.Current != nil {
		for i := range s.Programs {
			if s.Programs[i].ID == *s.Current {
				return &s.Programs[i]
			}
		}
	}
	return nil
}
func currentID(s *EventState) string {
	if s.Current == nil {
		return ""
	}
	return *s.Current
}
func hasScore(s *EventState, p, j string) bool { _, ok := s.Scores[p][j]; return ok }
func updateScoring(s *EventState) {
	p := current(s)
	s.Scoring = false
	if p == nil || p.Type != "contest" || s.Reveal || s.Ranking || s.Scene == "award" {
		return
	}
	for _, j := range s.Judges {
		if !hasScore(s, p.ID, j.ID) {
			s.Scoring = true
			return
		}
	}
}
func finalizePending(s *EventState, now int64) int {
	n := 0
	for p, entries := range s.Pending {
		for j, e := range entries {
			if e.ConfirmsAt <= now {
				if s.Scores[p] == nil {
					s.Scores[p] = map[string]Score{}
				}
				s.Scores[p][j] = e.Score
				delete(entries, j)
				n++
			}
		}
		if len(entries) == 0 {
			delete(s.Pending, p)
		}
	}
	updateScoring(s)
	return n
}
func score(c Configuration, raw any) Score {
	list, ok := raw.([]any)
	require(ok && len(list) == max(1, len(c.Dimensions)), "评分项不完整")
	parts := []float64{}
	sum := 0.0
	for i, v := range list {
		n := number(v)
		require(!math.IsNaN(n) && !math.IsInf(n, 0) && n >= 0 && n <= float64(c.Scale) && round(n, c.Decimals) == n, "请检查分值范围及小数位")
		parts = append(parts, n)
		w := 100
		if len(c.Dimensions) > 0 {
			w = c.Dimensions[i].Weight
		}
		sum += n * float64(w) / 100
	}
	return Score{round(sum, c.Decimals), parts}
}
func submitScore(s *EventState, id string, b Object, now int64) PendingScore {
	p := current(s)
	require(s.Scoring && s.Epoch == b.str("epoch") && p != nil && p.ID == b.str("program") && p.Type == "contest", "当前节目未开放评分", 409)
	require(!hasScore(s, p.ID, id), "评分已生效并锁定", 409)
	_, exists := s.Pending[p.ID][id]
	require(!exists, "评分正在反悔期，可先取消再修改", 409)
	entry := PendingScore{score(s.Config, b["parts"]), uuid(), now + 10000}
	if s.Pending[p.ID] == nil {
		s.Pending[p.ID] = map[string]PendingScore{}
	}
	s.Pending[p.ID][id] = entry
	return entry
}
func manualScore(s *EventState, id string, parts any) Score {
	p := current(s)
	require(p != nil && p.Type == "contest", "当前节目未开放评分", 409)
	found := false
	for _, j := range s.Judges {
		found = found || j.ID == id
	}
	require(found, "评委不存在")
	require(!s.Reveal, "分数已公布，不能修改", 409)
	v := score(s.Config, parts)
	if s.Scores[p.ID] == nil {
		s.Scores[p.ID] = map[string]Score{}
	}
	s.Scores[p.ID][id] = v
	delete(s.Pending[p.ID], id)
	updateScoring(s)
	return v
}
func cancelScore(s *EventState, id string, b Object, now int64) {
	require(s.Epoch == b.str("epoch"), "场次已切换", 409)
	p, ok := s.Pending[b.str("program")][id]
	require(ok && p.ID == b.str("pending") && now < p.ConfirmsAt, "反悔期已结束，成绩已锁定", 409)
	delete(s.Pending[b.str("program")], id)
	updateScoring(s)
}
func average(s *EventState, id string) *float64 {
	list := []float64{}
	for _, x := range s.Scores[id] {
		list = append(list, x.Value)
	}
	if len(list) == 0 {
		return nil
	}
	sort.Float64s(list)
	if s.Config.Trim && len(list) > 2 {
		list = list[1 : len(list)-1]
	}
	sum := 0.0
	for _, v := range list {
		sum += v
	}
	return pointer(round(sum/float64(len(list)), s.Config.Decimals))
}
func standings(s *EventState, votes VoteTotals, kind string) []RankingRow {
	rows := []RankingRow{}
	c := s.Config
	for i, p := range s.Programs {
		if p.Type != "contest" {
			continue
		}
		avg := average(s, p.ID)
		if kind != "popular" && avg == nil {
			continue
		}
		t := votes[p.ID]
		if kind == "popular" && t.Total == 0 {
			continue
		}
		value := float64(t.Likes)
		if kind != "popular" {
			value = *avg
			if kind != "judge" && c.Basis != "judge" {
				ratio := 0.0
				if t.Total != 0 {
					ratio = float64(t.Likes) / float64(t.Total)
				}
				value = round((*avg*float64(c.Weight)+ratio*float64(c.Scale)*float64(100-c.Weight))/100, c.Decimals)
			}
		}
		rows = append(rows, RankingRow{p.ID, i + 1, p.Artist, p.Name, p.Photo, avg, value, 0})
	}
	sort.SliceStable(rows, func(i, j int) bool {
		a, b := rows[i], rows[j]
		if a.Value != b.Value {
			return a.Value > b.Value
		}
		if kind != "popular" && c.Ties == "score" && *a.Avg != *b.Avg {
			return *a.Avg > *b.Avg
		}
		return a.Order < b.Order
	})
	for i := range rows {
		rows[i].Rank = i + 1
		if c.Ties == "shared" && i > 0 && rows[i-1].Value == rows[i].Value {
			rows[i].Rank = rows[i-1].Rank
		}
	}
	return rows
}
func awardWinners(s *EventState, votes VoteTotals, a AwardConfig) []Object {
	out := []Object{}
	if a.Source == "manual" {
		for _, line := range strings.Split(a.Names, "\n") {
			line = strings.TrimSpace(line)
			if line != "" {
				out = append(out, Object{"id": a.ID + "-" + fmtInt(len(out)), "artist": line, "name": ""})
			}
		}
		return out
	}
	for _, x := range standings(s, votes, a.Source) {
		if x.Rank >= a.From && x.Rank < a.From+a.Count {
			o := Object{"id": x.ID, "artist": x.Artist, "name": x.Name}
			if x.Photo != "" {
				o["photo"] = x.Photo
			}
			out = append(out, o)
		}
	}
	return out
}
func validBackground(v any) bool {
	s, ok := v.(string)
	return ok && (contains(assets, s) || colorPattern.MatchString(s) || imagePattern.MatchString(s))
}
func validateAwards(raw any) []AwardConfig {
	list, ok := raw.([]any)
	require(ok && len(list) > 0 && len(list) <= 30, "奖项数量需为 1–30")
	out := []AwardConfig{}
	ids := map[string]bool{}
	pattern := regexp.MustCompile(`^[a-zA-Z0-9-]{1,60}$`)
	for _, item := range list {
		a := obj(item)
		id := a.str("id")
		require(pattern.MatchString(id) && !ids[id], "奖项编号无效或重复")
		ids[id] = true
		require(contains([]string{"judge", "popular", "manual"}, a.str("source")) && isBool(a["enabled"]), "奖项来源无效")
		names, ok := a["names"].(string)
		require(ok && length(names) <= 5000 && !strings.ContainsRune(names, 0), "获奖名单过长")
		count := 0
		for _, l := range strings.Split(names, "\n") {
			if strings.TrimSpace(l) != "" {
				count++
			}
		}
		require(count <= 100, "集体奖最多 100 行")
		out = append(out, AwardConfig{id, text(a["title"], 40), a.str("source"), int(integer(a["from"], 1, 1000)), int(integer(a["count"], 1, 1000)), a.flag("enabled"), strings.TrimSpace(names)})
	}
	return out
}
func validateConfig(raw any) Configuration {
	c := obj(raw)
	require(len(c) > 0, "参数无效")
	out := asObject(defaults())
	for k, v := range out {
		if _, ok := v.(bool); ok {
			require(isBool(c[k]), "参数无效")
			out[k] = c[k]
		}
	}
	for _, k := range []string{"mainTitle", "mainLeft", "mainRight", "mainBottom", "subtitle"} {
		v, ok := c[k]
		if !ok || v == nil {
			v = out[k]
			if v == nil {
				v = ""
			}
		}
		s, ok := v.(string)
		require(ok && length(s) <= 100 && !strings.ContainsRune(s, 0), "展示文案最多 100 字")
		out[k] = strings.TrimSpace(s)
	}
	effect := c["backgroundEffect"]
	if effect == nil {
		effect = ""
	}
	effectName, effectIsString := effect.(string)
	require(effectIsString && contains([]string{"", "glow", "particles", "none"}, effectName), "背景特效无效")
	out["backgroundEffect"] = effect
	for _, k := range []string{"mainLeftImage", "mainRightImage", "mainBottomImage"} {
		v := c[k]
		if v == nil {
			v = ""
		}
		s, ok := v.(string)
		require(ok && length(s) <= 180 && (s == "" || imagePattern.MatchString(s)), "图片地址无效")
		out[k] = s
	}
	out["title"] = text(c["title"], 40)
	require(validBackground(c["backdrop"]), "主页面背景无效")
	out["backdrop"] = c["backdrop"]
	web := c["webBackdrop"]
	if web == nil {
		web = ""
	}
	require(web == "" || (validBackground(web) && !strings.HasPrefix(stringValue(web), "local:")), "网页背景需上传至服务器")
	out["webBackdrop"] = web
	for _, k := range []string{"sideAppearance", "voteAppearance", "judgeAppearance"} {
		if v, exists := c[k]; exists && v != nil {
			out[k] = validateWebAppearance(v)
		}
	}
	for _, r := range []struct {
		k        string
		min, max int64
	}{{"duration", 5, 60}, {"scale", 1, 1000}, {"decimals", 0, 3}, {"weight", 0, 100}, {"top", 0, 10000}} {
		out[r.k] = integer(c[r.k], r.min, r.max)
	}
	require(contains([]string{"judge", "mixed"}, c.str("basis")) && contains([]string{"shared", "order", "score"}, c.str("ties")), "参数无效")
	out["basis"] = c["basis"]
	out["ties"] = c["ties"]
	dims, ok := c["dimensions"].([]any)
	require(ok && len(dims) <= 10, "参数无效")
	dimensions := []Dimension{}
	sum := 0
	for _, v := range dims {
		d := obj(v)
		w := int(integer(d["weight"], 1, 100))
		dimensions = append(dimensions, Dimension{text(d["name"], 16), w})
		sum += w
	}
	require(len(dims) == 0 || sum == 100, "维度权重之和必须为 100%")
	out["dimensions"] = dimensions
	awards := c["awards"]
	if awards == nil {
		awards = decode[[]any](defaultAwards())
	}
	out["awards"] = validateAwards(awards)
	return decode[Configuration](out)
}

func validateWebAppearance(raw any) WebAppearance {
	c := obj(raw)
	bg, ok := c["backdrop"].(string)
	require(ok && (bg == "" || (validBackground(bg) && !strings.HasPrefix(bg, "local:"))), "网页背景需上传至服务器")
	fit := c.str("fit")
	require(contains([]string{"width", "height", "contain"}, fit), "背景填充方式无效")
	images := []string{}
	for _, k := range []string{"leftImage", "rightImage", "bottomImage"} {
		v, ok := c[k].(string)
		require(ok && (v == "" || (imagePattern.MatchString(v) && strings.HasPrefix(v, "server:"))), "网页图片需上传至服务器")
		images = append(images, v)
	}
	return WebAppearance{bg, fit, images[0], images[1], images[2]}
}
