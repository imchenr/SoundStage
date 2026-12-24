package backend

import (
	"bytes"
	"context"
	"hash/crc64"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"

	cos "github.com/tencentyun/cos-go-sdk-v5"
)

const testImageID = "12345678-1234-1234-1234-123456789abc.webp"

var testImageBytes = []byte("RIFF1234WEBPsample")

func TestMediaConfiguration(t *testing.T) {
	for _, key := range []string{"MEDIA_STORAGE", "COS_BUCKET", "COS_REGION", "COS_SECRET_ID", "COS_SECRET_KEY", "COS_SESSION_TOKEN", "COS_PREFIX"} {
		t.Setenv(key, "")
	}
	t.Setenv("MEDIA_DIR", t.TempDir())
	s, err := newMediaStorage()
	if err != nil || s.cos != nil {
		t.Fatalf("default local store: %v", err)
	}
	t.Setenv("MEDIA_STORAGE", "unknown")
	if _, err = newMediaStorage(); err == nil {
		t.Fatal("unknown backend accepted")
	}
	t.Setenv("MEDIA_STORAGE", "cos")
	if _, err = newMediaStorage(); err == nil {
		t.Fatal("missing COS config accepted")
	}
	t.Setenv("COS_BUCKET", "soundstage-1250000000")
	t.Setenv("COS_REGION", "ap-guangzhou")
	if _, err = newMediaStorage(); err == nil {
		t.Fatal("missing credentials accepted")
	}
	t.Setenv("COS_SECRET_ID", "test-id")
	t.Setenv("COS_SECRET_KEY", "test-key")
	t.Setenv("COS_PREFIX", "/events/2026-12/")
	s, err = newMediaStorage()
	if err != nil {
		t.Fatal(err)
	}
	if s.prefix != "events/2026-12/" || s.cos.BaseURL.BucketURL.String() != "https://soundstage-1250000000.cos.ap-guangzhou.myqcloud.com" {
		t.Fatal("incorrect COS endpoint or prefix")
	}
	for _, prefix := range []string{"../secret", "a//b", "a?b", "a\\b"} {
		t.Setenv("COS_PREFIX", prefix)
		if _, err = newMediaStorage(); err == nil {
			t.Fatalf("invalid prefix accepted %q", prefix)
		}
	}
	t.Setenv("COS_PREFIX", "")
	t.Setenv("COS_BUCKET", "https://invalid.example")
	if _, err = newMediaStorage(); err == nil {
		t.Fatal("invalid bucket accepted")
	}
}

func mediaRead(s *mediaStorage, method, id string, headers http.Header) *httptest.ResponseRecorder {
	r := httptest.NewRequest(method, "/media/"+id, nil)
	r.SetPathValue("id", id)
	if headers != nil {
		r.Header = headers
	}
	w := httptest.NewRecorder()
	s.serve(w, r)
	return w
}
func mediaUpload(s *mediaStorage, id string, data []byte) string {
	r := httptest.NewRequest("POST", "/api/media", bytes.NewReader(data))
	r.Header.Set("Content-Type", "image/webp")
	r.Header.Set("X-Media-Id", id)
	return s.upload(r)
}
func TestLocalMediaCompatibility(t *testing.T) {
	s := &mediaStorage{directory: t.TempDir()}
	if id := mediaUpload(s, testImageID, testImageBytes); id != testImageID {
		t.Fatal(id)
	}
	expectError(t, 409, func() { mediaUpload(s, testImageID, testImageBytes) })
	expectError(t, 400, func() { mediaUpload(s, "../file.webp", testImageBytes) })
	expectError(t, 400, func() { mediaUpload(s, testImageID, []byte("invalid")) })
	w := mediaRead(s, "GET", testImageID, nil)
	if w.Code != 200 || !bytes.Equal(w.Body.Bytes(), testImageBytes) {
		t.Fatalf("legacy local read %d %s", w.Code, w.Body.String())
	}
	w = mediaRead(s, "HEAD", testImageID, nil)
	if w.Code != 200 || w.Body.Len() != 0 {
		t.Fatal("local HEAD")
	}
	if w := mediaRead(s, "GET", "bad.webp", nil); w.Code != 404 {
		t.Fatal("invalid ID accepted")
	}
	expectError(t, 404, func() { mediaRead(s, "GET", "00000000-0000-0000-0000-000000000000.webp", nil) })
}

type mediaTestTransport func(*http.Request) (*http.Response, error)

func (f mediaTestTransport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func mockCOSStore(t *testing.T, handler http.HandlerFunc) *mediaStorage {
	t.Helper()
	server := httptest.NewServer(handler)
	t.Cleanup(server.Close)
	endpoint, _ := url.Parse("http://soundstage-1250000000.cos.ap-guangzhou.myqcloud.com")
	local, _ := url.Parse(server.URL)
	client := cos.NewClient(&cos.BaseURL{BucketURL: endpoint}, &http.Client{Transport: &cos.AuthorizationTransport{
		SecretID: "mock-secret-id", SecretKey: "mock-secret-key", SessionToken: "mock-session-token",
		Transport: mediaTestTransport(func(r *http.Request) (*http.Response, error) {
			clone := r.Clone(r.Context())
			clone.URL.Host = local.Host
			clone.URL.Scheme = local.Scheme
			return http.DefaultTransport.RoundTrip(clone)
		}),
	}})
	client.Conf.RetryOpt.Count = 0
	return &mediaStorage{directory: t.TempDir(), cos: client, prefix: "events/images/"}
}
func TestCOSMediaSDKRoundTrip(t *testing.T) {
	var saved []byte
	requests := 0
	s := mockCOSStore(t, func(w http.ResponseWriter, r *http.Request) {
		requests++
		if r.URL.Path != "/events/images/"+testImageID {
			t.Errorf("object path %s", r.URL.Path)
		}
		if r.Header.Get("Authorization") == "" || r.Header.Get("X-Cos-Security-Token") != "mock-session-token" {
			t.Error("SDK authorization missing")
		}
		w.Header().Set("ETag", `"media-etag"`)
		w.Header().Set("Last-Modified", "Wed, 23 Dec 2026 00:00:00 GMT")
		switch r.Method {
		case "PUT":
			if r.Header.Get("X-Cos-Forbid-Overwrite") != "true" || r.Header.Get("Content-Type") != "image/webp" {
				t.Error("upload MIME or overwrite protection missing")
			}
			if saved != nil {
				w.WriteHeader(409)
				return
			}
			saved, _ = io.ReadAll(r.Body)
			w.Header().Set("X-Cos-Hash-Crc64ecma", strconv.FormatUint(crc64.Checksum(saved, crc64.MakeTable(crc64.ECMA)), 10))
		case "GET":
			if r.Header.Get("If-None-Match") != "" {
				w.WriteHeader(304)
				return
			}
			if r.Header.Get("If-Modified-Since") != "" {
				w.WriteHeader(304)
				return
			}
			if r.Header.Get("Range") == "bytes=999-" {
				w.Header().Set("Content-Range", "bytes */18")
				w.WriteHeader(416)
				return
			}
			if r.Header.Get("Range") == "bytes=0-3" {
				w.Header().Set("Content-Range", "bytes 0-3/18")
				w.WriteHeader(206)
				_, _ = w.Write(saved[:4])
				return
			}
			w.Header().Set("X-Cos-Hash-Crc64ecma", strconv.FormatUint(crc64.Checksum(saved, crc64.MakeTable(crc64.ECMA)), 10))
			_, _ = w.Write(saved)
		default:
			t.Errorf("unexpected method %s", r.Method)
		}
	})
	if id := mediaUpload(s, testImageID, testImageBytes); id != testImageID {
		t.Fatal(id)
	}
	if !bytes.Equal(saved, testImageBytes) {
		t.Fatal("uploaded bytes changed")
	}
	expectError(t, 409, func() { mediaUpload(s, testImageID, testImageBytes) })
	w := mediaRead(s, "GET", testImageID, nil)
	if w.Code != 200 || !bytes.Equal(w.Body.Bytes(), saved) || w.Header().Get("Content-Type") != "image/webp" || w.Header().Get("ETag") != `"media-etag"` {
		t.Fatalf("COS read failed %d %v", w.Code, w.Header())
	}
	w = mediaRead(s, "HEAD", testImageID, nil)
	if w.Code != 200 || w.Body.Len() != 0 {
		t.Fatal("COS HEAD returned body")
	}
	w = mediaRead(s, "GET", testImageID, http.Header{"Range": {"bytes=0-3"}})
	if w.Code != 206 || w.Body.String() != "RIFF" || w.Header().Get("Content-Range") == "" {
		t.Fatal("range failed")
	}
	for _, header := range []string{"If-None-Match", "If-Modified-Since"} {
		w = mediaRead(s, "GET", testImageID, http.Header{header: {"test"}})
		if w.Code != 304 || w.Body.Len() != 0 {
			t.Fatalf("%s failed %d", header, w.Code)
		}
	}
	w = mediaRead(s, "GET", testImageID, http.Header{"Range": {"bytes=999-"}})
	if w.Code != 416 || w.Header().Get("Content-Range") == "" {
		t.Fatal("range error failed")
	}
	// Existing files keep their local path and never call COS.
	before := requests
	if err := os.WriteFile(filepath.Join(s.directory, testImageID), []byte("legacy-local"), 0600); err != nil {
		t.Fatal(err)
	}
	if w = mediaRead(s, "GET", testImageID, nil); w.Body.String() != "legacy-local" {
		t.Fatal("legacy local fallback failed")
	}
	expectError(t, 409, func() { mediaUpload(s, testImageID, testImageBytes) })
	if requests != before {
		t.Fatal("legacy file touched COS")
	}
}
func TestCOSMediaFailures(t *testing.T) {
	for _, status := range []int{403, 404, 500} {
		t.Run(http.StatusText(status), func(t *testing.T) {
			s := mockCOSStore(t, func(w http.ResponseWriter, r *http.Request) {
				w.WriteHeader(status)
				_, _ = io.WriteString(w, "upstream-sensitive-detail")
			})
			expected := 502
			if status == 404 {
				expected = 404
			}
			expectError(t, expected, func() { mediaRead(s, "GET", testImageID, nil) })
			expectError(t, 502, func() { s.put(context.Background(), testImageID, "webp", testImageBytes) })
			var err error
			func() { defer catchError(&err); s.put(context.Background(), testImageID, "webp", testImageBytes) }()
			if strings.Contains(err.Error(), "sensitive") || strings.Contains(err.Error(), "mock-secret") {
				t.Fatal("upstream detail exposed")
			}
		})
	}
}
