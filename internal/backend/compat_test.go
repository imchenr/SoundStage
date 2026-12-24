package backend

import (
	"compress/gzip"
	"encoding/json"
	"io"
	"os"
	"strings"
	"testing"
	"time"
)

func readFixture(t *testing.T, name string, v any) {
	t.Helper()
	f, e := os.Open("../../tests/fixtures/" + name)
	if e != nil {
		t.Fatal(e)
	}
	defer f.Close()
	var r io.Reader = f
	if strings.HasSuffix(name, ".gz") {
		gz, e := gzip.NewReader(f)
		if e != nil {
			t.Fatal(e)
		}
		defer gz.Close()
		r = gz
	}
	if e = json.NewDecoder(r).Decode(v); e != nil {
		t.Fatal(e)
	}
}
func expectError(t *testing.T, status int, fn func()) {
	t.Helper()
	var err error
	func() { defer catchError(&err); fn() }()
	if err == nil {
		t.Fatal("expected error")
	}
	if status != 0 {
		e, ok := err.(apiError)
		if !ok || e.Status != status {
			t.Fatalf("expected status %d got %v", status, err)
		}
	}
}
func TestLegacyCompatibility(t *testing.T) {
	var fixtures struct {
		Scores []struct {
			Config Configuration
			Parts  []any
			Result Score
		}
		States []struct {
			State  EventState
			Votes  VoteTotals
			Kind   string
			Result []RankingRow
		}
		Views []struct {
			Record   ActiveRecord
			Role, ID string
			Rows     []RankingRow
			Result   Object
		}
	}
	readFixture(t, "go-compat.json.gz", &fixtures)
	t.Run("800 weighted decimal score cases", func(t *testing.T) {
		for i, f := range fixtures.Scores {
			if got := score(f.Config, f.Parts); !same(got, f.Result) {
				t.Fatalf("case %d got %v expected %v", i, got, f.Result)
			}
		}
	})
	t.Run("18 ranking and tie combinations", func(t *testing.T) {
		for i, f := range fixtures.States {
			if got := standings(&f.State, f.Votes, f.Kind); !same(got, f.Result) {
				t.Fatalf("case %d got %s expected %s", i, jsonBytes(got), jsonBytes(f.Result))
			}
		}
	})
	t.Run("80 role snapshots and privacy", func(t *testing.T) {
		for i, f := range fixtures.Views {
			// New appearance metadata is additive. Compare every legacy field unchanged.
			got := view(&f.Record, f.Role, f.ID, f.Rows)
			for _, key := range []string{"webBackdropFit", "webLeftImage", "webRightImage", "webBottomImage"} {
				delete(got, key)
			}
			if !same(got, f.Result) {
				t.Fatalf("case %d %s got %s expected %s", i, f.Role, jsonBytes(got), jsonBytes(f.Result))
			}
		}
	})
}
func TestLegacyPasswordAndToken(t *testing.T) {
	var fixture struct{ Password, Hash, Device, DeviceDigest string }
	readFixture(t, "legacy-auth.json", &fixture)
	if _, ok := password(fixture.Password, fixture.Hash); !ok {
		t.Fatal("Node password no longer works")
	}
	if _, ok := password("wrong-password", fixture.Hash); ok {
		t.Fatal("wrong password accepted")
	}
	if digest(fixture.Device) != fixture.DeviceDigest {
		t.Fatal("device token changed")
	}
	hash, _ := password("new-password", "")
	if _, ok := password("new-password", hash); !ok {
		t.Fatal("Go password roundtrip failed")
	}
}
func TestPendingScoreAndPrivacy(t *testing.T) {
	s := initial(true)
	normalize(s)
	p := currentID(s)
	b := Object{"epoch": s.Epoch, "program": p, "parts": []any{92.5}}
	entry := submitScore(s, "J01", b, 1000)
	r := &ActiveRecord{Mode: "rehearsal", S: s, Now: 1001}
	for _, role := range []string{"admin", "stage", "side", "vote"} {
		if data := string(jsonBytes(view(r, role, "", []RankingRow{}))); strings.Contains(data, "92.5") || strings.Contains(data, "\"pending\":") {
			t.Fatalf("pending score leaked to %s", role)
		}
	}
	if finalizePending(s, 10999) != 0 {
		t.Fatal("early confirmation")
	}
	cancelScore(s, "J01", Object{"epoch": s.Epoch, "program": p, "pending": entry.ID}, 10999)
	if finalizePending(s, 11000) != 0 {
		t.Fatal("cancelled score confirmed")
	}
	entry = submitScore(s, "J01", b, 12000)
	expectError(t, 409, func() { control(s, Object{"action": "reveal", "on": true, "force": true}, 12001, 0) })
	if finalizePending(s, 22000) != 1 || *average(s, p) != 92.5 {
		t.Fatal("confirmation boundary failed")
	}
	expectError(t, 409, func() { cancelScore(s, "J01", Object{"epoch": s.Epoch, "program": p, "pending": entry.ID}, 22000) })
	expectError(t, 409, func() { submitScore(s, "J01", b, 22000) })
	control(s, Object{"action": "reveal", "on": true, "force": true}, 22000, 0)
	if s.Scoring {
		t.Fatal("scoring remains open")
	}
}
func TestValidationAndIntermission(t *testing.T) {
	s := initial(true)
	c := s.Config
	for _, parts := range [][]any{{-1.0}, {101.0}, {80.01}, {nil}, {90.0, 91.0}} {
		expectError(t, 400, func() { score(c, parts) })
	}
	raw := asObject(c)
	raw["duration"] = 61.0
	expectError(t, 400, func() { validateConfig(raw) })
	raw = asObject(c)
	raw["dimensions"] = []any{Object{"name": "错误", "weight": 90.0}}
	expectError(t, 400, func() { validateConfig(raw) })
	raw = asObject(c)
	raw["webBackdrop"] = "local:12345678-1234-1234-1234-123456789012.jpg"
	expectError(t, 400, func() { validateConfig(raw) })
	control(s, Object{"action": "select", "id": s.Programs[5].ID}, 100, 0)
	for _, action := range []string{"vote", "scoring", "reveal"} {
		expectError(t, 400, func() { control(s, Object{"action": action, "on": true}, 100, 0) })
	}
	expectError(t, 409, func() { manualScore(s, "J01", []any{95.5}) })
	for _, x := range standings(s, VoteTotals{}, "judge") {
		if x.ID == currentID(s) {
			t.Fatal("intermission ranked")
		}
	}
}
func TestLotteryAndPrizes(t *testing.T) {
	l := emptyLottery()
	b := Object{"action": "lotteryPrizeSave", "prize": Object{"title": "幸运奖", "name": "耳机", "image": "", "count": 2.0}}
	editLotteryPrize(&l, b)
	prize := l.Prizes[0]
	request := Object{"prize": prize.ID, "count": 2.0, "repeat": false}
	beginLottery(&l, request, []string{"000001", "000002", "000003", "000003"}, 100)
	if l.Round.Eligible != 3 || len(l.Round.Winners) != 2 || l.Round.Winners[0] == l.Round.Winners[1] {
		t.Fatal("lottery deduplication failed")
	}
	if len(lotteryView(l).(LotteryRound).Winners) != 0 {
		t.Fatal("unpublished winners leaked")
	}
	expectError(t, 409, func() { beginLottery(&l, request, []string{"000001"}, 200) })
	expectError(t, 409, func() {
		editLotteryPrize(&l, Object{"action": "lotteryPrizeDelete", "id": prize.ID, "expected": asObject(prize)})
	})
	finishLottery(&l, l.Round.ID, 300, false)
	expectError(t, 409, func() { beginLottery(&l, request, []string{"000001", "000002", "000003"}, 400) })
	request["repeat"] = true
	beginLottery(&l, request, []string{"000001", "000002", "000003"}, 400)
	finishLottery(&l, l.Round.ID, 500, true)
	if l.Round != nil || len(l.History) != 1 {
		t.Fatal("cancel changes history")
	}
	if !strings.Contains(lotteryCSV(l), "耳机") {
		t.Fatal("CSV lost prize")
	}
}
func TestMediaAndCSV(t *testing.T) {
	for _, x := range []struct {
		data []byte
		ext  string
	}{{[]byte{255, 216, 255}, "jpg"}, {[]byte("\x89PNG\r\n\x1a\n"), "png"}, {[]byte("RIFF1234WEBP"), "webp"}, {[]byte("<svg></svg>"), ""}} {
		if got := imageExtension(x.data); got != x.ext {
			t.Fatalf("got %s expected %s", got, x.ext)
		}
	}
	if imageID.MatchString("../escape.png") {
		t.Fatal("path accepted")
	}
	csv := encodeCSV([][]any{{"=SUM(1)", "a\"b", nil}})
	if !strings.Contains(csv, "'=SUM(1)") || !strings.Contains(csv, "a\"\"b") {
		t.Fatal("CSV escaping failed")
	}
}

// A database read that precedes login must not revoke the new connection.
func TestNewSessionWaitsForFreshSnapshot(t *testing.T) {
	authed := time.Now()
	cancelled := false
	c := &client{role: "admin", id: "admin", key: "new-session", authenticatedAt: authed, send: make(chan []byte, 1), cancel: func() { cancelled = true }}
	s := &snapshot{startedAt: authed.Add(-time.Second), record: &ActiveRecord{Mode: "rehearsal"}, sessions: map[string]session{}, cache: map[string][]byte{"admin-admin": []byte(`{"ready":true}`)}}
	a := &App{hub: &hub{latest: s, refresh: make(chan struct{}, 1)}}
	a.pushLocked(c)
	if cancelled || len(c.send) != 0 || len(a.hub.refresh) != 1 {
		t.Fatal("stale snapshot must request a refresh without revoking the new session")
	}
	<-a.hub.refresh
	s.startedAt = authed.Add(time.Millisecond)
	s.sessions[c.key] = session{scope: "admin", id: "admin", expires: authed.Add(time.Hour)}
	a.pushLocked(c)
	if cancelled || len(c.send) != 1 {
		t.Fatal("fresh snapshot must deliver to the authenticated session")
	}
}
