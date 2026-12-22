package admin

import (
	"bytes"
	"encoding/base32"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"
	"time"
)

// TestWebUILogin 提交绑定后模拟组件重启，检查持久化的绑定和验证码使用记录。
func TestWebUILogin(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "auth")
	start := func() *secondFactor {
		return &secondFactor{dir: dir, sessions: make(map[string]int64), pending: make(map[string]pendingBinding)}
	}
	server := start()
	expires := time.Now().Add(time.Hour).UnixMilli()
	call := func(in factorRequest, want int) factorReply {
		t.Helper()
		in.Expires = expires
		body, err := json.Marshal(in)
		if err != nil {
			t.Fatal(err)
		}
		response := httptest.NewRecorder()
		server.serve(response, httptest.NewRequest(http.MethodPost, "/totp", bytes.NewReader(body)))
		if response.Code != want {
			t.Fatalf("%s returned %d, want %d", in.Action, response.Code, want)
		}
		var reply factorReply
		if want == http.StatusOK {
			if err := json.Unmarshal(response.Body.Bytes(), &reply); err != nil {
				t.Fatal(err)
			}
		}
		return reply
	}
	setup := call(factorRequest{Action: "setup"}, http.StatusOK)
	key, err := base32.StdEncoding.DecodeString(setup.Secret)
	if err != nil {
		t.Fatal(err)
	}
	step := time.Now().Unix() / totpPeriod
	code := dynamicCode(key, step)
	enabled := call(factorRequest{Action: "confirm", Ticket: setup.Ticket, Code: code}, http.StatusOK)
	status := factorRequest{Action: "status", Proof: enabled.Proof}
	if len(enabled.Codes) != recoveryCount || !call(status, http.StatusOK).Verified {
		t.Fatal("setup did not retain the current session")
	}
	server = start()
	if state := call(status, http.StatusOK); !state.Enabled || state.Verified {
		t.Fatal("restart must retain binding and require verification")
	}
	call(factorRequest{Action: "verify", Code: code}, http.StatusForbidden)
	login := call(factorRequest{Action: "verify", Code: dynamicCode(key, step+1)}, http.StatusOK)
	if !login.Verified || login.Proof == "" {
		t.Fatal("fresh code did not verify the login")
	}
}
