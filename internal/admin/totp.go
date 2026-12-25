package admin

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha1"
	"crypto/subtle"
	"encoding/base32"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

const (
	totpPeriod    = 30
	secretBytes   = 20
	maxFailures   = 5
	recoveryCount = 8
	setupLifetime = 5 * time.Minute
)

type binding struct {
	Secret string
	Last   int64
}

type pendingBinding struct {
	secret     string
	recovering bool
	until      time.Time
}

type secondFactor struct {
	mu       sync.Mutex
	dir      string
	sessions map[string]int64
	pending  map[string]pendingBinding
	failures int
	retry    time.Time
}

type factorRequest struct {
	Action, Proof, Ticket, Code string
	Expires                     int64
}

type factorReply struct {
	Enabled  bool     `json:"enabled"`
	Verified bool     `json:"verified"`
	Proof    string   `json:"proof,omitempty"`
	Ticket   string   `json:"ticket,omitempty"`
	Secret   string   `json:"secret,omitempty"`
	Codes    []string `json:"codes,omitempty"`
}

type factorStatusReply struct {
	Enabled bool `json:"enabled"`
}

// dynamicCode 按 RFC 6238 的 SHA-1 参数计算六位验证码，保留前导零。
func dynamicCode(key []byte, step int64) string {
	mac := hmac.New(sha1.New, key)
	mac.Write(binary.BigEndian.AppendUint64(nil, uint64(step)))
	sum := mac.Sum(nil)
	offset := sum[len(sum)-1] & 15
	return fmt.Sprintf("%06d", (binary.BigEndian.Uint32(sum[offset:])&0x7fffffff)%1000000)
}

// verify 只接受相邻时间窗口内尚未使用的时间步，成功时推进使用记录。
func (b *binding) verify(code string, now time.Time) bool {
	key, err := base32.StdEncoding.DecodeString(b.Secret)
	if err != nil || len(key) != secretBytes {
		return false
	}
	step := now.Unix() / totpPeriod
	for i := step - 1; i <= step+1; i++ {
		if i > b.Last && subtle.ConstantTimeCompare([]byte(code), []byte(dynamicCode(key, i))) == 1 {
			b.Last = i
			return true
		}
	}
	return false
}

// replacePrivate 在同一目录内提交文件，写入失败时保留旧版本。
func replacePrivate(path string, content []byte) (err error) {
	f, err := os.CreateTemp(filepath.Dir(path), ".pending-")
	if err != nil {
		return err
	}
	defer func() {
		if err != nil {
			err = errors.Join(err, os.Remove(f.Name()))
		}
	}()
	_, err = f.Write(content)
	if err == nil {
		err = f.Sync()
	}
	err = errors.Join(err, f.Close())
	if err != nil {
		return err
	}
	return os.Rename(f.Name(), path)
}

// saveBinding 将密钥和最近一次验证的时间步一起提交。
func saveBinding(dir string, b binding) error {
	content, err := json.Marshal(b)
	if err != nil {
		return err
	}
	return replacePrivate(filepath.Join(dir, "binding.json"), content)
}

// activate 先写齐新绑定和恢复码，再切换当前版本。旧版本仅在提交后清理。
func (s *secondFactor) activate(b binding) (codes []string, err error) {
	dir, err := os.MkdirTemp(s.dir, "binding-")
	if err != nil {
		return nil, err
	}
	defer func() {
		if err != nil {
			err = errors.Join(err, os.RemoveAll(dir))
		}
	}()
	if err = saveBinding(dir, b); err != nil {
		return nil, err
	}
	for range recoveryCount {
		codes = append(codes, rand.Text())
	}
	if err = replacePrivate(filepath.Join(dir, "recovery.txt"), []byte(strings.Join(codes, "\n")+"\n")); err != nil {
		return nil, err
	}
	return codes, replacePrivate(filepath.Join(s.dir, "active"), []byte(filepath.Base(dir)))
}

// load 只读取当前版本，只有明确关闭时才返回空目录。
func (s *secondFactor) load() (string, binding, error) {
	var b binding
	name, err := os.ReadFile(filepath.Join(s.dir, "active"))
	if err != nil {
		return "", b, err
	}
	if string(name) == "off" {
		return "", b, nil
	}
	if !strings.HasPrefix(string(name), "binding-") || !filepath.IsLocal(string(name)) || filepath.Base(string(name)) != string(name) {
		return "", b, errors.New("invalid binding reference")
	}
	dir := filepath.Join(s.dir, string(name))
	content, err := os.ReadFile(filepath.Join(dir, "binding.json"))
	if err != nil {
		return "", b, err
	}
	if err = json.Unmarshal(content, &b); err != nil {
		return "", b, err
	}
	key, err := base32.StdEncoding.DecodeString(b.Secret)
	if err != nil || len(key) != secretBytes {
		return "", b, errors.New("invalid binding secret")
	}
	return dir, b, nil
}

// serveStatus 处理登录前只读状态查询，仅返回双重验证是否开启且禁止缓存。
func (s *secondFactor) serveStatus(w http.ResponseWriter) {
	w.Header().Set("Cache-Control", "no-store")
	enabled, err := s.enabledStatus()
	if err != nil {
		slog.Error("WebUI could not read authentication state", "error", err)
		http.Error(w, "authentication storage unavailable", 500)
		return
	}
	respond(w, factorStatusReply{Enabled: enabled}, nil)
}

// enabledStatus 只读检查当前是否启用了双重验证，未初始化目录时不产生磁盘写入。
func (s *secondFactor) enabledStatus() (bool, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if _, err := os.Stat(s.dir); errors.Is(err, os.ErrNotExist) {
		return false, nil
	} else if err != nil {
		return false, err
	}
	dir, _, err := s.load()
	if err != nil {
		return false, err
	}
	return dir != "", nil
}

// serve 处理已通过管理认证的请求，禁止缓存绑定信息和恢复码。
func (s *secondFactor) serve(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	var in factorRequest
	if json.NewDecoder(r.Body).Decode(&in) != nil {
		http.Error(w, "invalid request", 400)
		return
	}
	out, status, err := s.apply(in, time.Now())
	if err != nil {
		slog.Error("WebUI could not persist or read authentication state", "error", err)
		http.Error(w, "authentication storage unavailable", 500)
		return
	}
	if status != 0 {
		http.Error(w, http.StatusText(status), status)
		return
	}
	respond(w, out, nil)
}

// apply 串行校验和提交，避免并发使用同一时间步或同一组恢复码。
func (s *secondFactor) apply(in factorRequest, now time.Time) (factorReply, int, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	var out factorReply
	// 1. 首次创建时显式记录关闭状态。已有目录缺少版本指针时拒绝放行。
	if err := os.Mkdir(s.dir, 0700); err == nil {
		if err = replacePrivate(filepath.Join(s.dir, "active"), []byte("off")); err != nil {
			return out, 0, errors.Join(err, os.Remove(s.dir))
		}
	} else if !errors.Is(err, os.ErrExist) {
		return out, 0, err
	}
	dir, b, err := s.load()
	if err != nil {
		return out, 0, err
	}
	for k, v := range s.sessions {
		if v <= now.UnixMilli() {
			delete(s.sessions, k)
		}
	}
	for k, v := range s.pending {
		if !now.Before(v.until) {
			delete(s.pending, k)
		}
	}
	out.Enabled = dir != ""
	out.Verified = !out.Enabled || (in.Expires > now.UnixMilli() && s.sessions[in.Proof] == in.Expires)
	if in.Action == "status" {
		return out, 0, nil
	}
	if in.Expires <= now.UnixMilli() {
		return out, http.StatusConflict, nil
	}
	if now.Before(s.retry) {
		return out, 429, nil
	}
	invalid := func() (factorReply, int, error) {
		s.failures++
		if s.failures >= maxFailures {
			s.retry = now.Add(time.Minute)
			s.failures = 0
		}
		return out, 403, nil
	}
	// 2. 恢复码只签发换绑票据，完成换绑前保留原绑定。
	switch in.Action {
	case "setup", "recover":
		if out.Enabled != (in.Action == "recover") {
			return out, 409, nil
		}
		if out.Enabled {
			data, err := os.ReadFile(filepath.Join(dir, "recovery.txt"))
			if err != nil {
				return out, 0, err
			}
			match := 0
			for _, code := range strings.Fields(string(data)) {
				match |= subtle.ConstantTimeCompare([]byte(code), []byte(in.Code))
			}
			if match != 1 {
				return invalid()
			}
		}
		key := make([]byte, secretBytes)
		if _, err = io.ReadFull(rand.Reader, key); err != nil {
			return out, 0, err
		}
		out.Secret = base32.StdEncoding.EncodeToString(key)
		out.Ticket = rand.Text()
		s.pending[out.Ticket] = pendingBinding{out.Secret, out.Enabled, now.Add(setupLifetime)}
		return out, 0, nil
	case "confirm":
		p, ok := s.pending[in.Ticket]
		if !ok || out.Enabled != p.recovering {
			return out, 409, nil
		}
		next := binding{Secret: p.secret}
		if !next.verify(in.Code, now) {
			return invalid()
		}
		out.Codes, err = s.activate(next)
		if err != nil {
			return out, 0, err
		}
		out.Enabled = true
	case "verify", "disable":
		if !out.Enabled || (in.Action == "disable" && !out.Verified) {
			return out, 409, nil
		}
		if !b.verify(in.Code, now) {
			return invalid()
		}
		if in.Action == "disable" {
			err = replacePrivate(filepath.Join(s.dir, "active"), []byte("off"))
			out.Enabled = false
		} else {
			err = saveBinding(dir, b)
		}
		if err != nil {
			return out, 0, err
		}
	default:
		return out, 400, nil
	}
	// 3. 绑定变化使所有旧凭据失效。换绑后回到动态码登录步骤。
	s.failures = 0
	if in.Action != "verify" {
		clear(s.sessions)
		clear(s.pending)
		if dir != "" {
			if err := os.RemoveAll(dir); err != nil {
				slog.Error("WebUI could not remove obsolete authentication files", "error", err)
			}
			out.Verified = !out.Enabled
			return out, 0, nil
		}
	}
	out.Proof = rand.Text()
	s.sessions[out.Proof] = in.Expires
	out.Verified = true
	return out, 0, nil
}
