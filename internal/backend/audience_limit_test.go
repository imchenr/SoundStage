package backend

import (
	"fmt"
	"net/http/httptest"
	"testing"
)

func TestAudienceSharedWiFi(t *testing.T) {
	a := &App{limiter: &limiter{entries: map[string]rateEntry{}}}
	// 20,000 credentials share the same NAT, phone model, language and display.
	for i := 0; i < 20000; i++ {
		r := httptest.NewRequest("POST", "/api/vote", nil)
		r.RemoteAddr = "192.0.2.1:12345"
		r.Header.Set("User-Agent", "same-phone")
		r.Header.Set("Accept-Language", "zh-CN")
		r.Header.Set("Authorization", fmt.Sprintf("Bearer %064x", i))
		for _, endpoint := range []string{"device", "vote", "choice"} {
			a.audienceLimit(r, endpoint, 2)
			a.audienceLimit(r, endpoint, 2)
		}
	}
}

func TestAudienceCredentialRateLimitIsolation(t *testing.T) {
	a := &App{limiter: &limiter{entries: map[string]rateEntry{}}}
	r := httptest.NewRequest("POST", "/api/vote", nil)
	r.Header.Set("Authorization", fmt.Sprintf("Bearer %064x", 1))
	a.audienceLimit(r, "vote", 2)
	a.audienceLimit(r, "vote", 2)
	expectError(t, 429, func() { a.audienceLimit(r, "vote", 2) })
	// Changing networks cannot reset this credential's rate limit.
	r.RemoteAddr = "198.51.100.1:4321"
	expectError(t, 429, func() { a.audienceLimit(r, "vote", 2) })
	// Other endpoints and other credentials remain available.
	a.audienceLimit(r, "choice", 2)
	r.Header.Set("Authorization", fmt.Sprintf("Bearer %064x", 2))
	a.audienceLimit(r, "vote", 2)
}

func TestAudienceNewBrowserDoesNotShareFingerprintQuota(t *testing.T) {
	a := &App{limiter: &limiter{entries: map[string]rateEntry{}}}
	r := httptest.NewRequest("POST", "/api/device", nil)
	r.RemoteAddr = "192.0.2.1:12345"
	r.Header.Set("User-Agent", "same-phone")
	for i := 0; i < 1000; i++ {
		a.audienceLimit(r, "device", 60)
	}
	if len(a.limiter.entries) != 0 {
		t.Fatal("new browsers must not share an IP or fingerprint quota")
	}
}

func TestAudienceIssueBudget(t *testing.T) {
	a := &App{limiter: &limiter{entries: map[string]rateEntry{}}}
	for i := 0; i < 1000; i++ {
		if !a.limiter.allow("device-issue:global", audienceIssuePerMinute) {
			t.Fatalf("blocked new credential %d", i+1)
		}
	}
	if a.limiter.allow("device-issue:global", audienceIssuePerMinute) {
		t.Fatal("accepted credential beyond the 1,000 per minute budget")
	}
	r := httptest.NewRequest("POST", "/api/device", nil)
	r.Header.Set("Authorization", fmt.Sprintf("Bearer %064x", 1))
	a.audienceLimit(r, "device", 60)
	a.audienceLimit(r, "vote", 120)
	a.audienceLimit(r, "choice", 120)
}
