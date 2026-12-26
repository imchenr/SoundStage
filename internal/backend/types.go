package backend

// JSON field names are the existing desktop, H5 and PostgreSQL contract.
type Program struct {
	ID     string `json:"id"`
	Name   string `json:"name"`
	Artist string `json:"artist"`
	BG     string `json:"bg"`
	Type   string `json:"type"`
	Stage  string `json:"stage"`
	Photo  string `json:"photo,omitempty"`
	Video  string `json:"video,omitempty"`
}
type Judge struct {
	ID     string `json:"id"`
	Name   string `json:"name"`
	Avatar int    `json:"avatar,omitempty"`
}
type Score struct {
	Value float64   `json:"value"`
	Parts []float64 `json:"parts"`
}
type PendingScore struct {
	Score
	ID         string `json:"id"`
	ConfirmsAt int64  `json:"confirmsAt"`
}
type Dimension struct {
	Name   string `json:"name"`
	Weight int    `json:"weight"`
}
type AwardConfig struct {
	ID      string `json:"id"`
	Title   string `json:"title"`
	Source  string `json:"source"`
	From    int    `json:"from"`
	Count   int    `json:"count"`
	Enabled bool   `json:"enabled"`
	Names   string `json:"names"`
}
type WebAppearance struct {
	Backdrop    string `json:"backdrop"`
	Fit         string `json:"fit"`
	LeftImage   string `json:"leftImage"`
	RightImage  string `json:"rightImage"`
	BottomImage string `json:"bottomImage"`
}
type Configuration struct {
	Title            string         `json:"title"`
	MainTitle        string         `json:"mainTitle,omitempty"`
	BackgroundEffect string         `json:"backgroundEffect,omitempty"`
	Backdrop         string         `json:"backdrop"`
	WebBackdrop      string         `json:"webBackdrop"`
	SideAppearance   *WebAppearance `json:"sideAppearance,omitempty"`
	VoteAppearance   *WebAppearance `json:"voteAppearance,omitempty"`
	JudgeAppearance  *WebAppearance `json:"judgeAppearance,omitempty"`
	MainLeft         string         `json:"mainLeft"`
	MainRight        string         `json:"mainRight"`
	MainBottom       string         `json:"mainBottom"`
	Subtitle         string         `json:"subtitle"`
	MainLeftImage    string         `json:"mainLeftImage"`
	MainRightImage   string         `json:"mainRightImage"`
	MainBottomImage  string         `json:"mainBottomImage"`
	Duration         int            `json:"duration"`
	VoteChange       bool           `json:"voteChange"`
	Single           bool           `json:"single"`
	ScoreChange      bool           `json:"scoreChange"`
	Scale            int            `json:"scale"`
	Decimals         int            `json:"decimals"`
	Trim             bool           `json:"trim"`
	Detail           bool           `json:"detail"`
	Top              int            `json:"top"`
	Awards           []AwardConfig  `json:"awards"`
	Basis            string         `json:"basis"`
	Weight           int            `json:"weight"`
	Ties             string         `json:"ties"`
	Dimensions       []Dimension    `json:"dimensions"`
}
type Prize struct {
	ID    string `json:"id"`
	Title string `json:"title"`
	Name  string `json:"name"`
	Image string `json:"image"`
	Count int    `json:"count"`
}
type LotteryRound struct {
	ID         string   `json:"id"`
	Title      string   `json:"title"`
	Prize      *Prize   `json:"prize,omitempty"`
	Count      int      `json:"count"`
	Repeat     bool     `json:"repeat"`
	Eligible   int      `json:"eligible"`
	Status     string   `json:"status"`
	StartedAt  int64    `json:"startedAt"`
	FinishedAt int64    `json:"finishedAt,omitempty"`
	Winners    []string `json:"winners"`
}
type LotteryState struct {
	Prizes  []Prize        `json:"prizes"`
	Round   *LotteryRound  `json:"round"`
	History []LotteryRound `json:"history"`
}
type VoteAdjustment struct {
	Likes    int64 `json:"likes"`
	Dislikes int64 `json:"dislikes"`
}
type VoteTotal struct {
	Program     string `json:"program,omitempty"`
	Total       int64  `json:"total"`
	Likes       int64  `json:"likes"`
	RawLikes    int64  `json:"rawLikes"`
	RawDislikes int64  `json:"rawDislikes"`
}
type VoteTotals map[string]VoteTotal
type EventState struct {
	Epoch           string                             `json:"epoch"`
	Config          Configuration                      `json:"config"`
	Programs        []Program                          `json:"programs"`
	Judges          []Judge                            `json:"judges"`
	Scores          map[string]map[string]Score        `json:"scores"`
	Pending         map[string]map[string]PendingScore `json:"pending"`
	VoteAdjustments map[string]VoteAdjustment          `json:"voteAdjustments"`
	Lottery         LotteryState                       `json:"lottery"`
	Current         *string                            `json:"current"`
	Scene           string                             `json:"scene"`
	Scoring         bool                               `json:"scoring"`
	Ends            int64                              `json:"ends"`
	Reveal          bool                               `json:"reveal"`
	Ranking         bool                               `json:"ranking"`
	RankingKind     string                             `json:"rankingKind"`
	Award           *string                            `json:"award,omitempty"`
}
type RankingRow struct {
	ID     string   `json:"id"`
	Order  int      `json:"order"`
	Artist string   `json:"artist"`
	Name   string   `json:"name"`
	Photo  string   `json:"photo,omitempty"`
	Avg    *float64 `json:"avg"`
	Value  float64  `json:"value"`
	Rank   int      `json:"rank"`
}
type ActiveRecord struct {
	Mode               string
	Rev                int64
	Body               map[string]*EventState
	Now                int64
	S                  *EventState
	VoteTotals         VoteTotals
	Awards             []Object
	Rankings           map[string][]RankingRow
	AudienceOnline     int64
	AudienceRegistered int64
}
type Object map[string]any
