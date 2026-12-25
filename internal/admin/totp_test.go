package admin

import (
	"bytes"
	"encoding/base32"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
	"time"
)

// TestWebUILogin 提交绑定后模拟组件重启，检查公开状态查询、持久化绑定和验证码使用记录。
func TestWebUILogin(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "auth")
	start := func() *secondFactor {
		return &secondFactor{dir: dir, sessions: make(map[string]int64), pending: make(map[string]pendingBinding)}
	}
	server := start()
	expires := time.Now().Add(time.Hour).UnixMilli()
	publicEnabled := func() bool {
		t.Helper()
		response := httptest.NewRecorder()
		server.serveStatus(response)
		if response.Code != http.StatusOK {
			t.Fatalf("status returned %d, want %d", response.Code, http.StatusOK)
		}
		if got := response.Header().Get("Cache-Control"); got != "no-store" {
			t.Fatalf("status Cache-Control = %q, want no-store", got)
		}
		var reply factorStatusReply
		if err := json.Unmarshal(response.Body.Bytes(), &reply); err != nil {
			t.Fatal(err)
		}
		return reply.Enabled
	}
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
	if publicEnabled() {
		t.Fatal("public status must report disabled before setup")
	}
	if _, err := os.Stat(dir); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("public status must not create auth dir, stat err = %v", err)
	}
	setup := call(factorRequest{Action: "setup"}, http.StatusOK)
	key, err := base32.StdEncoding.DecodeString(setup.Secret)
	if err != nil {
		t.Fatal(err)
	}
	step := time.Now().Unix() / totpPeriod
	code := dynamicCode(key, step-1)
	enabled := call(factorRequest{Action: "confirm", Ticket: setup.Ticket, Code: code}, http.StatusOK)
	status := factorRequest{Action: "status", Proof: enabled.Proof}
	if len(enabled.Codes) != recoveryCount || !call(status, http.StatusOK).Verified {
		t.Fatal("setup did not retain the current session")
	}
	if !publicEnabled() {
		t.Fatal("public status must report enabled after setup")
	}
	server = start()
	if !publicEnabled() {
		t.Fatal("public status must remain enabled after restart")
	}
	if state := call(status, http.StatusOK); !state.Enabled || state.Verified {
		t.Fatal("restart must retain binding and require verification")
	}
	call(factorRequest{Action: "verify", Code: code}, http.StatusForbidden)
	login := call(factorRequest{Action: "verify", Code: dynamicCode(key, step)}, http.StatusOK)
	if !login.Verified || login.Proof == "" {
		t.Fatal("fresh code did not verify the login")
	}
	disabled := call(factorRequest{Action: "disable", Proof: login.Proof, Code: dynamicCode(key, step+1)}, http.StatusOK)
	if disabled.Enabled || publicEnabled() {
		t.Fatal("public status must report disabled after disable")
	}
}
