// Package admin 提供官方 WebUI 的双重验证、统计、用户目录、插件源与更新后台。
//
// 双重验证保存在组件数据目录，统计与用户记录写入受管 SQLite；Core 管理数据由浏览器经 Admin API 读取。
// 除只读的 /totp/status 外，其余后台路由均要求有效的管理会话，连接由 SDK 随 Session 关闭。
package admin

import (
	"cmp"
	"context"
	"database/sql"
	_ "embed"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/AlonaBot/AlonaBot/contracts/manifest"
	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/component"
	eventapi "github.com/AlonaBot/AlonaBot/sdk/event"
	"github.com/AlonaBot/AlonaBot/sdk/message"
	"github.com/AlonaBot/AlonaBot/sdk/permission/request"
	"github.com/AlonaBot/AlonaBot/sdk/sqlitedb"
)

//go:embed schema.sql
var schema string

// Register 登记组件的受管存储、统计观察与管理路由，路由沿用 SDK 默认管理认证。
func Register(p *sdk.Plugin) {
	// 1. 登记受管数据库迁移；就绪后保存实际开始采集的时间，保留已有采集起点。
	sqlitedb.Migrations(p, []sqlitedb.Migration{{ID: 1, Up: func(ctx context.Context, tx *sql.Tx) error { _, err := tx.ExecContext(ctx, schema); return err }}})
	p.OnReady(func(ctx context.Context) error {
		db, err := sqlitedb.Open(ctx)
		if err != nil {
			return err
		}
		_, err = db.ExecContext(ctx, "INSERT OR IGNORE INTO observation(key,value) VALUES('observed_since',?)", time.Now().Format(time.RFC3339Nano))
		return err
	})

	// 2. 在等待与命令截断前观察入站事件，并观察命令结果及出站回执；编辑不计入新增发送。
	p.PreEvent(eventapi.MessageCreated).ID("observe.incoming").Handle(func(c *sdk.PreEventContext, payload *message.CreatedPayload) (*message.CreatedPayload, error) {
		err := recordIncoming(c, c.Event(), c.User())
		if err != nil {
			slog.Error("record incoming statistics failed", "error", err)
		}
		return payload, nil
	})
	p.On(eventapi.CommandInvoked).ID("observe.command").Handle(func(c *sdk.EventContext, payload *message.CommandInvokedPayload) error {
		return recordCommand(c, c.Event(), payload)
	})
	p.AfterSend().ID("observe.outgoing").Handle(func(c *sdk.SendContext, to string, result *message.SendResult, sendErr error) error {
		if c.EditingRef() != "" {
			return nil
		}
		return recordSend(c, result, sendErr)
	})

	// 3. 登记管理路由，首次请求时取得组件数据目录。
	p.HTTP(http.MethodGet, "/stats").Permission(request.WebUI).Handle(http.HandlerFunc(statisticsHTTP))
	p.HTTP(http.MethodGet, "/users").Permission(request.WebUI).Handle(http.HandlerFunc(usersHTTP))
	p.HTTP(http.MethodDelete, "/users").Permission(request.WebUI).Handle(http.HandlerFunc(usersHTTP))
	p.HTTP(http.MethodGet, "/changelog/seen").Permission(request.WebUI).Handle(http.HandlerFunc(seenHTTP))
	p.HTTP(http.MethodPut, "/changelog/seen").Permission(request.WebUI).Handle(http.HandlerFunc(seenHTTP))
	factor := &secondFactor{sessions: make(map[string]int64), pending: make(map[string]pendingBinding)}
	var initialize sync.Once
	initFactor := func(r *http.Request) {
		initialize.Do(func() { factor.dir = filepath.Join(component.DataDir(r.Context()), "auth") })
	}
	p.HTTP(http.MethodGet, "/totp/status").Permission(request.Anyone).Handle(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		initFactor(r)
		factor.serveStatus(w)
	}))
	p.HTTP(http.MethodPost, "/totp").Permission(request.WebUI).Handle(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		initFactor(r)
		factor.serve(w, r)
	}))
	client := &http.Client{Transport: http.DefaultTransport.(*http.Transport).Clone()}
	p.OnStop(func(context.Context) error { client.CloseIdleConnections(); return nil })
	store := &catalog{client: client}
	p.HTTP(http.MethodGet, "/store").Permission(request.WebUI).Handle(http.HandlerFunc(store.storeHTTP))
	p.HTTP(http.MethodGet, "/store/check").Permission(request.WebUI).Handle(http.HandlerFunc(store.checkHTTP))
}

func transaction(ctx context.Context, fn func(*sql.Tx) error) (err error) {
	db, err := sqlitedb.Open(ctx)
	if err != nil {
		return err
	}
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer func() {
		if e := tx.Rollback(); e != nil && !errors.Is(e, sql.ErrTxDone) {
			err = errors.Join(err, e)
		}
	}()
	if err = fn(tx); err != nil {
		return err
	}
	return tx.Commit()
}

func respond(w http.ResponseWriter, value any, err error) {
	w.Header().Set("Content-Type", "application/json")
	if err != nil {
		w.WriteHeader(http.StatusInternalServerError)
		value = map[string]string{"code": "INTERNAL", "safe_message": err.Error()}
	}
	if err := json.NewEncoder(w).Encode(value); err != nil {
		slog.Error("write WebUI response failed", "error", err)
	}
}

func invalid(w http.ResponseWriter, err error) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusBadRequest)
	if err := json.NewEncoder(w).Encode(map[string]string{"code": "INVALID_ARGUMENT", "safe_message": err.Error()}); err != nil {
		slog.Error("write WebUI error failed", "error", err)
	}
}

func seenHTTP(w http.ResponseWriter, r *http.Request) {
	if r.Method == "GET" {
		component := r.URL.Query().Get("component")
		if component == "" {
			invalid(w, errors.New("component is required"))
			return
		}
		db, err := sqlitedb.Open(r.Context())
		if err != nil {
			respond(w, nil, err)
			return
		}
		var version *string
		err = db.QueryRowContext(r.Context(), "SELECT version FROM seen_version WHERE component=?", component).Scan(&version)
		if errors.Is(err, sql.ErrNoRows) {
			err = nil
		}
		respond(w, map[string]*string{"version": version}, err)
		return
	}
	var input struct {
		Component string `json:"component"`
		Version   string `json:"version"`
	}
	decoder := json.NewDecoder(r.Body)
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&input); err != nil {
		invalid(w, err)
		return
	}
	if err := decoder.Decode(new(any)); !errors.Is(err, io.EOF) {
		invalid(w, errors.New("expected a single JSON object"))
		return
	}
	if input.Component == "" || !manifest.ValidVersion(input.Version) {
		invalid(w, fmt.Errorf("component and a SemVer version are required"))
		return
	}
	err := transaction(r.Context(), func(tx *sql.Tx) error {
		var current string
		err := tx.QueryRowContext(r.Context(), "SELECT version FROM seen_version WHERE component=?", input.Component).Scan(&current)
		if err != nil && !errors.Is(err, sql.ErrNoRows) {
			return err
		}
		if err == nil && compareVersions(input.Version, current) <= 0 {
			return nil
		}
		_, err = tx.ExecContext(r.Context(), "INSERT INTO seen_version(component,version) VALUES(?,?) ON CONFLICT(component) DO UPDATE SET version=excluded.version", input.Component, input.Version)
		return err
	})
	respond(w, struct{}{}, err)
}

// compareVersions 比较已经校验的 SemVer；数字按位数比较以保留任意精度。
func compareVersions(a, b string) int {
	left, _, _ := strings.Cut(a, "+")
	right, _, _ := strings.Cut(b, "+")
	left, lp, _ := strings.Cut(left, "-")
	right, rp, _ := strings.Cut(right, "-")
	l, r := strings.Split(left, "."), strings.Split(right, ".")
	numeric := func(a, b string) int {
		if order := cmp.Compare(len(a), len(b)); order != 0 {
			return order
		}
		return strings.Compare(a, b)
	}
	for i := range 3 {
		if order := numeric(l[i], r[i]); order != 0 {
			return order
		}
	}
	if lp == rp {
		return 0
	}
	if lp == "" {
		return 1
	}
	if rp == "" {
		return -1
	}
	l, r = strings.Split(lp, "."), strings.Split(rp, ".")
	for i := range min(len(l), len(r)) {
		ln, rn := strings.Trim(l[i], "0123456789") == "", strings.Trim(r[i], "0123456789") == ""
		var order int
		switch {
		case ln && rn:
			order = numeric(l[i], r[i])
		case ln:
			order = -1
		case rn:
			order = 1
		default:
			order = strings.Compare(l[i], r[i])
		}
		if order != 0 {
			return order
		}
	}
	return cmp.Compare(len(l), len(r))
}
