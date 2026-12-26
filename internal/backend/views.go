package backend

import (
	"fmt"
	"sort"
	"strings"
	"time"
)

func view(r *ActiveRecord, role, id string, rows []RankingRow) Object {
	s := r.S
	c := s.Config
	p := current(s)
	var program any
	if p != nil {
		order := 0
		for i, q := range s.Programs {
			if q.ID == p.ID {
				order = i + 1
			}
		}
		program = Object{"name": p.Name, "artist": p.Artist, "type": p.Type, "id": p.ID, "stage": p.Stage, "order": order}
	}
	base := Object{"mode": r.Mode, "rev": r.Rev, "epoch": s.Epoch, "title": c.Title, "program": program, "now": r.Now}
	for k, v := range webAppearanceView(c, role) {
		base[k] = v
	}
	if role == "vote" {
		base["ends"] = s.Ends
		base["voteChange"] = c.VoteChange
		base["lottery"] = lotteryView(s.Lottery)
		return base
	}
	if role == "judge" {
		for _, j := range s.Judges {
			if j.ID == id {
				base["judge"] = j
			}
		}
		if own, ok := s.Scores[currentID(s)][id]; ok {
			base["own"] = own
		}
		if pending, ok := s.Pending[currentID(s)][id]; ok {
			base["pending"] = pending
		}
		base["scoring"] = s.Scoring
		base["scale"] = c.Scale
		base["decimals"] = c.Decimals
		base["dimensions"] = c.Dimensions
		base["scoreChange"] = c.ScoreChange
		return base
	}
	base["ends"] = s.Ends
	base["voteUrl"] = env("VOTE_URL", "http://127.0.0.1:5173/vote")
	base["backdrop"] = c.Backdrop
	base["mainLeft"] = c.MainLeft
	base["mainRight"] = c.MainRight
	base["mainBottom"] = c.MainBottom
	base["mainLeftImage"] = c.MainLeftImage
	base["mainRightImage"] = c.MainRightImage
	base["mainBottomImage"] = c.MainBottomImage
	base["subtitle"] = c.Subtitle
	if c.MainTitle != "" {
		base["mainTitle"] = c.MainTitle
	}
	if c.BackgroundEffect != "" {
		base["backgroundEffect"] = c.BackgroundEffect
	}
	if role == "side" {
		a := appearanceFor(c, role)
		base["mainLeftImage"] = a.LeftImage
		base["mainRightImage"] = a.RightImage
		base["mainBottomImage"] = a.BottomImage
		base["main"] = contains([]string{"main", "award", "lottery"}, s.Scene)
		base["voteScene"] = contains([]string{"vote", "scoring"}, s.Scene)
		return base
	}
	base["scene"] = s.Scene
	base["lottery"] = lotteryView(s.Lottery)
	if p != nil {
		base["bg"] = p.BG
		if p.Photo != "" {
			base["photo"] = p.Photo
		}
		if p.Video != "" {
			base["video"] = p.Video
		}
	}
	base["decimals"] = c.Decimals
	base["scoring"] = s.Scoring
	base["reveal"] = s.Reveal
	base["rankingKind"] = s.RankingKind
	scores := []float64{}
	for _, x := range s.Scores[currentID(s)] {
		scores = append(scores, x.Value)
	}
	sort.Float64s(scores)
	if s.Scene == "scoring" && !s.Reveal {
		base["submitted"] = scores
	}
	if contains([]string{"score", "scoring"}, s.Scene) && s.Reveal {
		base["avg"] = average(s, currentID(s))
		if c.Detail {
			details := []Object{}
			for _, v := range scores {
				details = append(details, Object{"score": v})
			}
			base["details"] = details
		}
	}
	if s.Scene == "ranking" && s.Ranking {
		leaders := []RankingRow{}
		for _, x := range rows {
			if c.Top == 0 || x.Rank <= c.Top {
				leaders = append(leaders, x)
			}
		}
		base["leaders"] = leaders
	}
	if s.Scene == "award" && s.Award != nil {
		for _, a := range r.Awards {
			if a.str("id") == *s.Award {
				base["award"] = a
			}
		}
	}
	if role == "stage" {
		return base
	}
	award := base["award"]
	admin := asObject(s)
	delete(admin, "pending")
	delete(admin, "lottery")
	for k, v := range admin {
		base[k] = v
	}
	if award != nil {
		base["award"] = award
	} else {
		delete(base, "award")
	}
	base["lottery"] = lotteryView(s.Lottery)
	base["lotteryHistory"] = s.Lottery.History
	base["lotteryPrizes"] = s.Lottery.Prizes
	base["audienceRegistered"] = r.AudienceRegistered
	base["awards"] = r.Awards
	base["pendingCount"] = len(s.Pending[currentID(s)])
	ids := Object{}
	for j, e := range s.Pending[currentID(s)] {
		ids[j] = e.ID
	}
	base["pendingIds"] = ids
	base["rows"] = rows
	base["voteTotals"] = r.VoteTotals
	base["audienceOnline"] = r.AudienceOnline
	base["rankings"] = r.Rankings
	base["avg"] = average(s, currentID(s))
	base["judgeUrl"] = env("JUDGE_URL", "http://127.0.0.1:5173/judge")
	base["sideUrl"] = env("SIDE_URL", "http://127.0.0.1:5173/side")
	return base
}

func appearanceFor(c Configuration, role string) WebAppearance {
	var appearance *WebAppearance
	switch role {
	case "vote":
		appearance = c.VoteAppearance
	case "judge":
		appearance = c.JudgeAppearance
	case "side":
		appearance = c.SideAppearance
	}
	if appearance != nil {
		return *appearance
	}
	bg := c.WebBackdrop
	if bg == "" {
		bg = c.Backdrop
	}
	a := WebAppearance{Backdrop: bg, Fit: "contain"}
	if role == "side" {
		a.LeftImage, a.RightImage, a.BottomImage = c.MainLeftImage, c.MainRightImage, c.MainBottomImage
	}
	return a
}

func webAppearanceView(c Configuration, role string) Object {
	a := appearanceFor(c, role)
	return Object{"webBackdrop": a.Backdrop, "webBackdropFit": a.Fit, "webLeftImage": a.LeftImage, "webRightImage": a.RightImage, "webBottomImage": a.BottomImage}
}
func encodeCSV(rows [][]any) string {
	lines := []string{}
	for _, row := range rows {
		cells := []string{}
		for _, v := range row {
			s := ""
			if v != nil {
				switch n := v.(type) {
				case *float64:
					if n != nil {
						s = fmt.Sprint(*n)
					}
				default:
					s = fmt.Sprint(v)
				}
			}
			if s != "" && strings.ContainsRune("=+@-\t\r", rune(s[0])) {
				s = "'" + s
			}
			cells = append(cells, "\""+strings.ReplaceAll(s, "\"", "\"\"")+"\"")
		}
		lines = append(lines, strings.Join(cells, ","))
	}
	return "\ufeff" + strings.Join(lines, "\r\n")
}
func lotteryCSV(l LotteryState) string {
	rows := [][]any{{"奖项", "奖品", "观众编号", "开奖时间"}}
	for _, r := range l.History {
		for _, n := range r.Winners {
			name := ""
			if r.Prize != nil {
				name = r.Prize.Name
			}
			rows = append(rows, []any{r.Title, name, n, time.UnixMilli(r.FinishedAt).UTC().Format("2006-01-02T15:04:05.000Z")})
		}
	}
	return encodeCSV(rows)
}
func resultCSV(s *EventState, votes VoteTotals, kind string) string {
	rows := [][]any{}
	header := []any{"序号", "节目", "选手"}
	if kind == "votes" {
		header = append(header, "喜欢", "不感兴趣", "总计", "原始喜欢", "原始不感兴趣", "喜欢调整", "不感兴趣调整")
	} else {
		for _, j := range s.Judges {
			header = append(header, j.Name+" ("+j.ID+")")
		}
		header = append(header, "评委均分", "排名分", "名次")
	}
	rows = append(rows, header)
	rank := map[string]RankingRow{}
	for _, x := range standings(s, votes, "configured") {
		rank[x.ID] = x
	}
	for i, p := range s.Programs {
		if p.Type != "contest" {
			continue
		}
		row := []any{i + 1, p.Name, p.Artist}
		if kind == "votes" {
			t := votes[p.ID]
			row = append(row, t.Likes, t.Total-t.Likes, t.Total, t.RawLikes, t.RawDislikes, t.Likes-t.RawLikes, t.Total-t.Likes-t.RawDislikes)
		} else {
			for _, j := range s.Judges {
				var v any
				if score, ok := s.Scores[p.ID][j.ID]; ok {
					v = score.Value
				}
				row = append(row, v)
			}
			if x, ok := rank[p.ID]; ok {
				row = append(row, x.Avg, x.Value, x.Rank)
			} else {
				row = append(row, nil, nil, nil)
			}
		}
		rows = append(rows, row)
	}
	return encodeCSV(rows)
}
