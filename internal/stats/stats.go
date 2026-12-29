// Package stats 负责 WebUI 的消息与命令统计观测、用户目录及更新日志已读状态路由。
package stats

import (
	"cmp"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"strings"
	"time"

	"github.com/AlonaBot/AlonaBot/contracts/manifest"
	"github.com/AlonaBot/AlonaBot/sdk"
	eventapi "github.com/AlonaBot/AlonaBot/sdk/event"
	"github.com/AlonaBot/AlonaBot/sdk/message"
	"github.com/AlonaBot/AlonaBot/sdk/permission/request"
	"github.com/AlonaBot/alonabot-webui/internal/store"
)

// Register 登记统计观测 Hook 以及 /stats、/users、/changelog/seen 管理路由。
func Register(p *sdk.Plugin) {
	// 1. 在等待与命令截断前观察入站事件，并观察命令结果及出站回执；编辑不计入新增发送。
	p.BeforeEvent(eventapi.MessageCreated).ID("observe.incoming").Handle(func(c *sdk.BeforeEventContext, payload *message.CreatedPayload) (*message.CreatedPayload, error) {
		if err := recordIncoming(c, c.Event(), c.User()); err != nil {
			slog.Error("record incoming statistics failed", "error", err)
		}
		return payload, nil
	})
	p.On(eventapi.CommandInvoked).ID("observe.command").Handle(func(c *sdk.EventContext, payload *message.CommandInvokedPayload) error {
		return recordCommand(c, c.Event(), payload)
	})
	p.AfterSend().ID("observe.outgoing").Handle(func(c *sdk.SendContext, _ string, result *message.SendResult, sendErr error) error {
		if c.EditingRef() != "" {
			return nil
		}
		return recordSend(c, result, sendErr)
	})

	// 2. 登记管理界面使用的统计、用户目录与更新已读路由。
	p.HTTP(http.MethodGet, "/stats").Permission(request.WebUI).Handle(http.HandlerFunc(statisticsHTTP))
	p.HTTP(http.MethodGet, "/users").Permission(request.WebUI).Handle(http.HandlerFunc(usersHTTP))
	p.HTTP(http.MethodDelete, "/users").Permission(request.WebUI).Handle(http.HandlerFunc(usersHTTP))
	p.HTTP(http.MethodGet, "/changelog/seen").Permission(request.WebUI).Handle(http.HandlerFunc(seenHTTP))
	p.HTTP(http.MethodPut, "/changelog/seen").Permission(request.WebUI).Handle(http.HandlerFunc(seenHTTP))
}

// hourStart 保留当地小时对应的绝对时刻，夏令时回拨的两个同名小时拥有不同键。
func hourStart(t time.Time) time.Time {
	return t.Add(-time.Duration(t.Minute())*time.Minute - time.Duration(t.Second())*time.Second - time.Duration(t.Nanosecond()))
}

func recordIncoming(ctx context.Context, event *message.Event, user string) error {
	return store.Transaction(ctx, func(tx *sql.Tx) error {
		fresh, err := store.ClaimEvent(ctx, tx, event.ID)
		if err != nil || !fresh {
			return err
		}
		if err := store.IncrementBuckets(ctx, tx, hourStart(event.OccurredAt.In(time.Local)).Unix(), event.AdapterInstanceID, 1, 0, 0); err != nil {
			return err
		}
		if event.Actor == nil || user == "" {
			return nil
		}
		at := event.OccurredAt.UTC().Format("2006-01-02T15:04:05.000000000Z")
		return store.UpsertSeenUser(ctx, tx, user, event.Actor.DisplayName, at)
	})
}

func recordCommand(ctx context.Context, event *message.Event, payload *message.CommandInvokedPayload) error {
	return store.Transaction(ctx, func(tx *sql.Tx) error {
		fresh, err := store.ClaimEvent(ctx, tx, event.ID)
		if err != nil || !fresh {
			return err
		}
		return store.IncrementCommandBucket(ctx, tx, hourStart(event.OccurredAt.In(time.Local)).Unix(), payload.PluginID, payload.RouteID, payload.CommandName, string(payload.Result), int64(payload.DurationMS))
	})
}

// recordSend 按逻辑发送累计统计：整体接受或存在已接受的物理操作时记一次发出。
// 部分成功伴随错误时同时累计发出与发送失败；数据库写入失败时返回事务错误。
func recordSend(ctx context.Context, result *message.SendResult, sendErr error) error {
	// 1. 根据整体状态及物理操作回执确定发出计数，取结果中的账号；无结果时账号为空。
	outgoing, failed := 0, 0
	instance := ""
	at := time.Now()
	if result != nil {
		var err error
		instance, _, _, _, err = message.ParseSID(result.Session)
		if err != nil {
			return fmt.Errorf("read send receipt session: %w", err)
		}
		if !result.ProviderAcceptedAt.IsZero() {
			at = result.ProviderAcceptedAt
		}
		if result.Status == message.SendAccepted {
			outgoing = 1
		}
		for _, part := range result.PartResults {
			if part.Status == message.PartAccepted {
				outgoing = 1
			}
		}
	}

	// 2. 独立累计发送失败，有发出或失败时在同一事务内写入统计。
	if sendErr != nil {
		failed = 1
	}
	if outgoing+failed == 0 {
		return nil
	}
	return store.Transaction(ctx, func(tx *sql.Tx) error {
		return store.IncrementBuckets(ctx, tx, hourStart(at.In(time.Local)).Unix(), instance, 0, outgoing, failed)
	})
}

func statisticsHTTP(w http.ResponseWriter, r *http.Request) {
	ranges := map[string]time.Duration{"24h": 24 * time.Hour, "7d": 7 * 24 * time.Hour, "30d": 30 * 24 * time.Hour}
	span, ok := ranges[r.URL.Query().Get("range")]
	if !ok {
		invalid(w, errors.New("range must be 24h, 7d or 30d"))
		return
	}
	value, err := store.ReadStatistics(r.Context(), time.Now(), span, hourStart)
	respond(w, value, err)
}

func usersHTTP(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodDelete {
		user := strings.TrimSpace(r.URL.Query().Get("user"))
		if user == "" {
			invalid(w, errors.New("user is required"))
			return
		}
		respond(w, struct{}{}, store.DeleteUser(r.Context(), user))
		return
	}
	users, err := store.ListUsers(r.Context())
	respond(w, users, err)
}

func seenHTTP(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodGet {
		component := r.URL.Query().Get("component")
		if component == "" {
			invalid(w, errors.New("component is required"))
			return
		}
		version, err := store.SeenVersion(r.Context(), component)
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
		invalid(w, errors.New("component and a SemVer version are required"))
		return
	}
	err := store.UpdateSeenVersion(r.Context(), input.Component, input.Version, func(current string) bool {
		return compareVersions(input.Version, current) > 0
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
