package backend

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestStageTitleAndEffects(t *testing.T) {
	legacy := defaults()
	if err := json.Unmarshal([]byte(`{"title":"原有比赛"}`), &legacy); err != nil {
		t.Fatal(err)
	}
	if legacy.MainTitle != "" || legacy.BackgroundEffect != "" {
		t.Fatal("legacy configuration must keep optional title empty")
	}
	for _, effect := range []string{"", "glow", "particles", "none"} {
		raw := asObject(defaults())
		raw["mainTitle"] = "  年度盛典  "
		raw["backgroundEffect"] = effect
		config := validateConfig(raw)
		if config.MainTitle != "年度盛典" || config.BackgroundEffect != effect {
			t.Fatal("stage settings lost during validation")
		}
		s := initial(false)
		s.Config = config
		r := &ActiveRecord{S: s}
		for _, role := range []string{"admin", "stage", "side"} {
			v := view(r, role, "", nil)
			if v["mainTitle"] != config.MainTitle || (effect != "" && v["backgroundEffect"] != effect) {
				t.Fatalf("stage settings missing for %s", role)
			}
		}
		for _, role := range []string{"vote", "judge"} {
			v := view(r, role, "", nil)
			if v["mainTitle"] != nil || v["backgroundEffect"] != nil {
				t.Fatal("stage settings should not change mobile views")
			}
		}
	}
	for _, bad := range []any{"unknown", 1, false} {
		raw := asObject(defaults())
		raw["backgroundEffect"] = bad
		expectError(t, 400, func() { validateConfig(raw) })
	}
	for _, title := range []any{false, strings.Repeat("字", 101), "invalid\x00"} {
		raw := asObject(defaults())
		raw["mainTitle"] = title
		expectError(t, 400, func() { validateConfig(raw) })
	}
}

func TestProgramPresentationMedia(t *testing.T) {
	for _, prefix := range []string{"local:", "server:"} {
		for _, ext := range []string{"jpg", "png", "webp", "mp4", "webm", "mov"} {
			s := initial(false)
			media := prefix + "11111111-1111-4111-8111-111111111111." + ext
			control(s, Object{"action": "program", "name": "节目", "artist": "选手", "type": "contest", "bg": "sky", "video": media, "order": 1}, 0, 0)
			control(s, Object{"action": "scene", "value": "video"}, 0, 0)
			if current(s).Video != media || s.Scene != "video" {
				t.Fatal("presentation media did not persist")
			}
		}
	}
	for _, media := range []string{"https://external.invalid/a.png", "local:../a.png", "local:11111111-1111-4111-8111-111111111111.svg"} {
		s := initial(false)
		expectError(t, 400, func() {
			control(s, Object{"action": "program", "name": "节目", "artist": "选手", "type": "contest", "bg": "sky", "video": media, "order": 1}, 0, 0)
		})
	}
}

func TestConfirmedNextKeepsTarget(t *testing.T) {
	s := initial(true)
	before := currentID(s)
	expectError(t, 409, func() { control(s, Object{"action": "next", "id": s.Programs[4].ID}, 0, 0) })
	if currentID(s) != before {
		t.Fatal("stale confirmation switched program")
	}
	control(s, Object{"action": "next", "id": s.Programs[3].ID}, 0, 0)
	if currentID(s) != s.Programs[3].ID || s.Programs[2].Stage != "已结束" {
		t.Fatal("confirmed next must retain normal stage handling")
	}
}
