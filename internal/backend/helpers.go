package backend

import (
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"golang.org/x/crypto/scrypt"
	"math"
	"os"
	"reflect"
	"strconv"
	"strings"
	"unicode/utf16"
)

type apiError struct {
	Status  int
	Message string
}

func (e apiError) Error() string { return e.Message }
func require(ok bool, message string, statuses ...int) {
	if !ok {
		status := 400
		if len(statuses) > 0 {
			status = statuses[0]
		}
		panic(apiError{status, message})
	}
}
func must(err error) {
	if err != nil {
		panic(err)
	}
}
func stringValue(v any) string       { s, _ := v.(string); return s }
func (o Object) str(k string) string { return stringValue(o[k]) }
func obj(v any) Object {
	if o, ok := v.(map[string]any); ok {
		return Object(o)
	}
	if o, ok := v.(Object); ok {
		return o
	}
	return Object{}
}
func (o Object) object(k string) Object { return obj(o[k]) }
func number(v any) float64 {
	switch n := v.(type) {
	case float64:
		return n
	case int:
		return float64(n)
	case int64:
		return float64(n)
	case int32:
		return float64(n)
	case json.Number:
		f, _ := n.Float64()
		return f
	}
	return math.NaN()
}
func (o Object) num(k string) float64 { return number(o[k]) }
func (o Object) flag(k string) bool   { b, _ := o[k].(bool); return b }
func isBool(v any) bool               { _, ok := v.(bool); return ok }
func integer(v any, min, max int64) int64 {
	n := number(v)
	require(!math.IsNaN(n) && !math.IsInf(n, 0) && math.Trunc(n) == n && n >= float64(min) && n <= float64(max), fmt.Sprintf("请输入 %d 至 %d 的整数", min, max))
	return int64(n)
}
func text(v any, max int) string {
	s, ok := v.(string)
	require(ok && strings.TrimSpace(s) != "" && length(s) <= max && !strings.ContainsRune(s, 0), "请检查文本长度及必填项")
	return strings.TrimSpace(s)
}
func length(s string) int { return len(utf16.Encode([]rune(s))) }
func contains(list []string, s string) bool {
	for _, v := range list {
		if v == s {
			return true
		}
	}
	return false
}
func pointer[T any](v T) *T  { return &v }
func jsonBytes(v any) []byte { b, e := json.Marshal(v); must(e); return b }
func decode[T any](v any) T  { var out T; must(json.Unmarshal(jsonBytes(v), &out)); return out }
func same(a, b any) bool {
	var x, y any
	must(json.Unmarshal(jsonBytes(a), &x))
	must(json.Unmarshal(jsonBytes(b), &y))
	return reflect.DeepEqual(x, y)
}
func asObject(v any) Object { return decode[Object](v) }
func randomToken() string {
	b := make([]byte, 32)
	_, e := rand.Read(b)
	must(e)
	return hex.EncodeToString(b)
}
func uuid() string {
	b := make([]byte, 16)
	_, e := rand.Read(b)
	must(e)
	b[6] = (b[6] & 15) | 64
	b[8] = (b[8] & 63) | 128
	return fmt.Sprintf("%x-%x-%x-%x-%x", b[:4], b[4:6], b[6:8], b[8:10], b[10:])
}
func digest(s string) string { b := sha256.Sum256([]byte(s)); return hex.EncodeToString(b[:]) }

// Preserve Node crypto.scrypt defaults and the existing salt:hex database format.
func password(value, stored string) (string, bool) {
	require(length(value) >= 6 && length(value) <= 128, "密码需为 6–128 位")
	salt := randomToken()
	if stored != "" {
		salt = strings.SplitN(stored, ":", 2)[0]
	}
	key, err := scrypt.Key([]byte(value), []byte(salt), 16384, 8, 1, 64)
	must(err)
	if stored == "" {
		return salt + ":" + hex.EncodeToString(key), true
	}
	parts := strings.SplitN(stored, ":", 2)
	if len(parts) != 2 {
		return "", false
	}
	old, err := hex.DecodeString(parts[1])
	return "", err == nil && subtle.ConstantTimeCompare(key, old) == 1
}
func round(v float64, d int) float64 {
	factor := math.Pow10(d)
	return math.Floor((v+(math.Nextafter(1, 2)-1)*math.Max(1, v))*factor+0.5) / factor
}

func unmarshal(b []byte, v any) error { return json.Unmarshal(b, v) }
func fmtInt(v int) string             { return strconv.Itoa(v) }
func env(k, fallback string) string {
	if v := os.Getenv(k); v != "" {
		return v
	}
	return fallback
}

func audienceNumber(v int64) string { return fmt.Sprintf("%06d", v) }
