package backend

func clearState(s *EventState) {
	s.Scoring = false
	s.Ends = 0
	s.Reveal = false
	s.Ranking = false
	s.Scene = "main"
	if s.Current != nil {
		s.Scene = "program"
	}
}
func control(s *EventState, b Object, now int64, rows int) {
	p := current(s)
	c := s.Config
	contest := p != nil && p.Type == "contest"
	requireContest := func() { require(contest, "请先选择比赛节目") }
	requireIdle := func() {
		pending := 0
		for _, entries := range s.Pending {
			pending += len(entries)
		}
		require(s.Ends <= now && pending == 0, "请等待反悔期及投票结束")
	}
	switch b.str("action") {
	case "program":
		index := -1
		for i, q := range s.Programs {
			if q.ID == b.str("id") {
				index = i
			}
		}
		require(b.str("id") == "" || index >= 0, "节目已删除")
		typ, bg := b.str("type"), b.str("bg")
		require(contains([]string{"contest", "intermission"}, typ), "参数无效")
		require(contains(assets, bg) || colorPattern.MatchString(bg) || mediaPattern.MatchString(bg), "素材无效")
		var q *Program
		if index >= 0 {
			v := s.Programs[index]
			q = &v
		}
		if q != nil && q.Type != typ {
			_, scored := s.Scores[q.ID]
			require(!scored && len(s.Pending[q.ID]) == 0 && !b.flag("hasVotes"), "评分中或已有记录的节目不能切换类型")
			if p != nil && q.ID == p.ID {
				requireIdle()
				clearState(s)
			}
		}
		photo, video := "", ""
		if q != nil {
			photo = q.Photo
			video = q.Video
		}
		if b["photo"] != nil {
			v, ok := b["photo"].(string)
			require(ok, "选手照片无效")
			photo = v
		}
		if b["video"] != nil {
			v, ok := b["video"].(string)
			require(ok, "节目视频或图片无效")
			video = v
		}
		require(photo == "" || imagePattern.MatchString(photo), "选手照片无效")
		require(video == "" || mediaPattern.MatchString(video), "节目视频或图片无效")
		item := Program{ID: uuid(), Name: text(b["name"], 40), Artist: text(b["artist"], 40), Type: typ, BG: bg, Photo: photo, Video: video, Stage: "候场"}
		if q != nil {
			item.ID = q.ID
			item.Stage = q.Stage
			s.Programs = append(s.Programs[:index], s.Programs[index+1:]...)
		}
		at := int(integer(b["order"], 1, int64(len(s.Programs)+1))) - 1
		s.Programs = append(s.Programs, Program{})
		copy(s.Programs[at+1:], s.Programs[at:])
		s.Programs[at] = item
		if s.Current == nil {
			s.Current = pointer(item.ID)
		}
	case "delete":
		index := -1
		for i, q := range s.Programs {
			if q.ID == b.str("id") {
				index = i
			}
		}
		_, scored := s.Scores[b.str("id")]
		require(index >= 0 && !scored && len(s.Pending[b.str("id")]) == 0 && !b.flag("hasVotes"), "节目不存在或已有比赛记录")
		s.Programs = append(s.Programs[:index], s.Programs[index+1:]...)
		if currentID(s) == b.str("id") {
			requireIdle()
			s.Current = nil
			if len(s.Programs) > 0 {
				s.Current = pointer(s.Programs[0].ID)
			}
			clearState(s)
		}
	case "next", "select":
		target := ""
		if b.str("action") == "next" {
			i := -1
			for j, q := range s.Programs {
				if q.ID == currentID(s) {
					i = j
				}
			}
			if i+1 < len(s.Programs) {
				target = s.Programs[i+1].ID
			}
		} else {
			for _, q := range s.Programs {
				if q.ID == b.str("id") {
					target = q.ID
				}
			}
		}
		require(target != "", "没有可切换的节目")
		if b.str("action") == "next" && b.str("id") != "" {
			require(target == b.str("id"), "节目顺序已改变，请重新确认", 409)
		}
		if target != currentID(s) {
			if p != nil && (b.str("action") == "next" || p.Stage == "演唱中") {
				p.Stage = "已结束"
			}
			s.Current = pointer(target)
			clearState(s)
		}
	case "stage":
		require(p != nil && contains([]string{"候场", "演唱中", "已结束"}, b.str("value")), "参数无效")
		p.Stage = b.str("value")
		if p.Stage == "演唱中" {
			s.Scene = "program"
		}
	case "scene":
		v := b.str("value")
		require(contains([]string{"main", "program", "video", "scoring", "score", "vote", "ranking", "standby", "award", "lottery"}, v), "参数无效")
		if v == "program" {
			require(p != nil, "参数无效")
		}
		if v == "video" {
			require(p != nil && p.Video != "", "请先为节目导入视频或图片")
		}
		if contains([]string{"scoring", "vote", "score"}, v) {
			requireContest()
		}
		if v == "score" {
			require(s.Reveal, "请先公布分数")
		}
		if v == "award" {
			require(s.Award != nil, "请先选择颁奖画面")
		}
		if v == "ranking" {
			require(s.Ranking, "请先公布排名")
		}
		s.Scene = v
	case "scoring":
		requireContest()
		if b.flag("on") {
			require(len(s.Judges) > 0, "请先添加评委")
			require(!s.Reveal && !s.Ranking, "请先关闭成绩公布")
			missing := false
			for _, j := range s.Judges {
				missing = missing || !hasScore(s, p.ID, j.ID)
			}
			require(c.ScoreChange || missing, "评委已全部提交")
		}
		s.Scoring = b.flag("on")
	case "vote":
		requireContest()
		if b.flag("on") {
			require(s.Ends <= now && !s.Ranking, "投票进行中或已公布排名")
			s.Ends = now + int64(c.Duration)*1000
		} else {
			s.Ends = 0
		}
	case "reveal":
		requireContest()
		if b.flag("on") {
			require(len(s.Pending[p.ID]) == 0, "仍有评分处于 10 秒反悔期，请等待生效后再公布", 409)
			missing := false
			for _, j := range s.Judges {
				missing = missing || !hasScore(s, p.ID, j.ID)
			}
			require(!missing || b.flag("force"), "仍有评委未完成评分，请确认提前公布", 409)
			require(average(s, p.ID) != nil, "暂无已生效评分")
		}
		s.Reveal = b.flag("on")
		if s.Reveal {
			s.Scene = "score"
		} else if s.Scene == "score" {
			s.Scene = "scoring"
		}
	case "ranking":
		kind := b.str("kind")
		if kind == "" {
			kind = s.RankingKind
		}
		require(contains([]string{"judge", "popular", "configured"}, kind), "排名类型无效")
		if b.flag("on") {
			requireIdle()
			require(rows > 0, "暂无成绩")
			s.RankingKind = kind
			s.Scene = "ranking"
		} else if s.Scene == "ranking" {
			s.Scene = "main"
			if s.Current != nil {
				s.Scene = "program"
			}
		}
		s.Ranking = b.flag("on")
	case "awardConfig":
		s.Config.Awards = validateAwards(b["awards"])
	case "award":
		requireIdle()
		found := false
		for _, a := range s.Config.Awards {
			found = found || (a.ID == b.str("id") && a.Enabled)
		}
		require(found, "奖项不存在或未启用")
		require(rows > 0, "暂无获奖名单，请先完成评分、投票或配置集体奖")
		s.Award = pointer(b.str("id"))
		s.Scene = "award"
	case "adjustVotes":
		var target *Program
		for i := range s.Programs {
			if s.Programs[i].ID == b.str("id") {
				target = &s.Programs[i]
			}
		}
		require(target != nil && target.Type == "contest", "只能修改比赛节目的票数")
		likes := integer(b["likes"], 0, 1000000000)
		dislikes := integer(b["dislikes"], 0, 1000000000)
		raw := b.object("raw")
		rawLikes := integer(raw["likes"], 0, 1<<53)
		rawDislikes := integer(raw["dislikes"], 0, 1<<53)
		s.VoteAdjustments[b.str("id")] = VoteAdjustment{likes - rawLikes, dislikes - rawDislikes}
	case "config":
		requireIdle()
		next := validateConfig(b["config"])
		if len(s.Scores) > 0 {
			require(c.Scale == next.Scale && c.Decimals == next.Decimals && same(c.Dimensions, next.Dimensions), "已有成绩，请先重置再修改评分制或维度")
		}
		s.Config = next
	case "reset":
		require(s.Lottery.Round == nil || s.Lottery.Round.Status != "drawing", "请先停止或取消当前抽奖", 409)
		s.Epoch = uuid()
		s.Lottery = LotteryState{Prizes: s.Lottery.Prizes, History: []LotteryRound{}}
		s.Scores = map[string]map[string]Score{}
		s.Pending = map[string]map[string]PendingScore{}
		s.Award = nil
		s.VoteAdjustments = map[string]VoteAdjustment{}
		for i := range s.Programs {
			s.Programs[i].Stage = "候场"
		}
		s.Current = nil
		if len(s.Programs) > 0 {
			s.Current = pointer(s.Programs[0].ID)
		}
		clearState(s)
		s.Scene = "main"
	default:
		require(false, "操作不支持")
	}
	updateScoring(s)
	if contains([]string{"reveal", "ranking", "vote", "scoring"}, b.str("action")) {
		require(isBool(b["on"]), "参数无效")
	}
}
