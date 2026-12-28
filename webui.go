// Package webui 提供官方 WebUI 组件的公开构造入口。
//
// [New] 装配受管 SQLite 存储、统计与用户目录、插件商店缓存及双重验证后台，
// 静态前端构建产物由打包流程随组件一并分发。
package webui

import (
	"context"
	"net/http"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/alonabot-webui/internal/catalog"
	"github.com/AlonaBot/alonabot-webui/internal/stats"
	"github.com/AlonaBot/alonabot-webui/internal/store"
	"github.com/AlonaBot/alonabot-webui/internal/totp"
)

// New 创建独立 WebUI 组件并登记后台存储、统计观测、商店源与双重验证路由。
func New() *sdk.Plugin {
	p := sdk.NewPlugin()
	store.Register(p)
	stats.Register(p)
	totp.Register(p)
	client := &http.Client{Transport: http.DefaultTransport.(*http.Transport).Clone()}
	p.OnStop(func(context.Context) error { client.CloseIdleConnections(); return nil })
	catalog.Register(p, client)
	return p
}
