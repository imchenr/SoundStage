package backend

import "testing"

func TestWebAppearanceLegacyFallback(t *testing.T) {
	c := defaults()
	c.Backdrop = "stars"
	c.WebBackdrop = ""
	c.MainLeftImage = "local:11111111-1111-4111-8111-111111111111.png"
	for _, role := range []string{"side", "vote", "judge"} {
		got := appearanceFor(c, role)
		if got.Backdrop != "stars" || got.Fit != "contain" {
			t.Fatalf("legacy %s appearance changed: %+v", role, got)
		}
		if role == "side" && got.LeftImage != c.MainLeftImage {
			t.Fatal("side legacy decoration missing")
		}
		if role != "side" && got.LeftImage != "" {
			t.Fatal("side decoration leaked to mobile")
		}
	}
	c.WebBackdrop = "sky"
	if appearanceFor(c, "vote").Backdrop != "sky" {
		t.Fatal("shared background precedence changed")
	}
}

func TestIndependentWebAppearances(t *testing.T) {
	s := initial(true)
	s.Config.SideAppearance = &WebAppearance{Backdrop: "sky", Fit: "contain", LeftImage: "server:left.png", RightImage: "server:right.png", BottomImage: "server:bottom.png"}
	s.Config.VoteAppearance = &WebAppearance{Backdrop: "sea", Fit: "height", LeftImage: "server:vote.png"}
	s.Config.JudgeAppearance = &WebAppearance{Backdrop: "hills", Fit: "width"}
	r := &ActiveRecord{S: s}
	for _, tc := range []struct{ role, bg, fit, image string }{{"side", "sky", "contain", "server:left.png"}, {"vote", "sea", "height", "server:vote.png"}, {"judge", "hills", "width", ""}} {
		v := view(r, tc.role, "J01", nil)
		if v["webBackdrop"] != tc.bg || v["webBackdropFit"] != tc.fit || v["webLeftImage"] != tc.image {
			t.Fatalf("%s appearance mismatch: %+v", tc.role, v)
		}
	}
	if view(r, "side", "", nil)["mainRightImage"] != "server:right.png" {
		t.Fatal("side main image not isolated")
	}
	s.Config.VoteAppearance = &WebAppearance{Fit: "width"}
	if view(r, "vote", "", nil)["webBackdrop"] != "" {
		t.Fatal("cleared vote background inherited another background")
	}
	if appearanceFor(s.Config, "side").Backdrop != "sky" {
		t.Fatal("clearing vote background changed side")
	}
}

func TestWebAppearanceValidation(t *testing.T) {
	raw := Object{"backdrop": "server:11111111-1111-4111-8111-111111111111.png", "fit": "height", "leftImage": "", "rightImage": "", "bottomImage": ""}
	got := validateWebAppearance(raw)
	if got.Fit != "height" || got.Backdrop != raw.str("backdrop") {
		t.Fatal("valid appearance changed")
	}
	for _, tc := range []struct {
		key   string
		value any
	}{{"fit", "stretch"}, {"fit", nil}, {"backdrop", "local:11111111-1111-4111-8111-111111111111.png"}, {"backdrop", false}, {"leftImage", "https://other.invalid/x.png"}, {"bottomImage", "local:11111111-1111-4111-8111-111111111111.png"}, {"rightImage", false}} {
		bad := Object{}
		for k, v := range raw {
			bad[k] = v
		}
		bad[tc.key] = tc.value
		expectError(t, 400, func() { validateWebAppearance(bad) })
	}
	cfg := asObject(defaults())
	cfg["voteAppearance"] = raw
	out := validateConfig(cfg)
	if out.VoteAppearance == nil || out.VoteAppearance.Fit != "height" || out.SideAppearance != nil || out.JudgeAppearance != nil {
		t.Fatal("configuration did not preserve independent appearance")
	}
}
