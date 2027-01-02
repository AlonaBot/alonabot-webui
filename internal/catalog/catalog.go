// Package catalog 提供 WebUI 插件商店快照缓存、镜像抓取与发布前归档检查路由。
package catalog

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"net/url"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/AlonaBot/AlonaBot/contracts/release"
	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/permission/request"
	"github.com/AlonaBot/alonabot-webui/internal/store"
)

// Register 登记 /store 与 /store/check 路由，共用由入口管理的 HTTP 客户端。
func Register(p *sdk.Plugin, client *http.Client) {
	service := &service{client: client}
	p.HTTP(http.MethodGet, "/store").Permission(request.WebUI).Handle(http.HandlerFunc(service.storeHTTP))
	p.HTTP(http.MethodGet, "/store/check").Permission(request.WebUI).Handle(http.HandlerFunc(service.checkHTTP))
}

type service struct{ client *http.Client }

type storeEntry struct {
	AdapterID   string   `json:"adapter_id,omitempty"`
	Repo        string   `json:"repo"`
	Role        string   `json:"role"`
	Tags        []string `json:"tags"`
	ID          string   `json:"id"`
	Name        string   `json:"name"`
	Description string   `json:"description,omitempty"`
	Version     string   `json:"version"`
	Author      string   `json:"author,omitempty"`
	Stars       *int     `json:"stars,omitempty"`
	IconURL     string   `json:"icon_url,omitempty"`
}

type storePage struct {
	Source    string       `json:"source"`
	FetchedAt string       `json:"fetched_at"`
	Stale     bool         `json:"stale"`
	Error     string       `json:"error,omitempty"`
	Items     []storeEntry `json:"items"`
	Total     int          `json:"total"`
	Counts    storeCounts  `json:"counts"`
}

// storeCounts 按当前搜索统计各角色条目数，与角色过滤无关。
type storeCounts struct {
	All     int `json:"all"`
	Plugin  int `json:"plugin"`
	Adapter int `json:"adapter"`
	Agent   int `json:"agent"`
	WebUI   int `json:"webui"`
}

// storeSnapshot 是插件源仓库 index 分支上的 search.json，由插件源的 CI 生成。
type storeSnapshot struct {
	Version int          `json:"version"`
	Items   []storeEntry `json:"items"`
}

// cached 在刷新成功后发布完整结果；刷新失败保留上一次成功结果的时间和原错误。
// 不做整次刷新聚合期限：每个 HTTP 请求各自受 remoteFetchTimeout 约束，刷新仍随调用 ctx 取消。
func (c *service) cached(ctx context.Context, key string, fetch func(context.Context) ([]byte, error)) (raw []byte, at string, stale bool, fetchErr error, err error) {
	raw, fetchErr = fetch(ctx)
	if fetchErr == nil {
		at = time.Now().Format(time.RFC3339Nano)
		return raw, at, false, nil, store.WriteCache(ctx, key, raw, at)
	}
	var found bool
	raw, at, found, err = store.ReadCache(ctx, key)
	if err != nil {
		return nil, "", false, fetchErr, errors.Join(fetchErr, err)
	}
	if !found {
		return nil, "", false, fetchErr, fetchErr
	}
	return raw, at, true, fetchErr, nil
}

// snapshotURLs 返回按镜像设置读取 search.json 的地址；auto 同时尝试 GitHub 与 jsDelivr。
// 自定义镜像是 GitHub 加速前缀，拼在 raw.githubusercontent.com 地址之前。
func snapshotURLs(source, mirror string) ([]string, error) {
	raw := "https://raw.githubusercontent.com/" + source + "/index/search.json"
	jsdelivr := "https://cdn.jsdelivr.net/gh/" + source + "@index/search.json"
	switch mirror {
	case "", "auto":
		return []string{raw, jsdelivr}, nil
	case "github":
		return []string{raw}, nil
	case "jsdelivr":
		return []string{jsdelivr}, nil
	}
	u, err := url.Parse(mirror)
	if err != nil || u.Scheme != "https" || u.Host == "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" {
		return nil, errors.New("mirror must be auto, github, jsdelivr or an https URL prefix")
	}
	return []string{strings.TrimRight(mirror, "/") + "/" + raw}, nil
}

// refreshStore 读取插件源的静态快照；多个地址并发请求，取第一个成功的结果。
// 全部失败时返回所有地址的错误。
func (c *service) refreshStore(ctx context.Context, source, mirror string) ([]byte, error) {
	addresses, err := snapshotURLs(source, mirror)
	if err != nil {
		return nil, err
	}
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	type result struct {
		raw []byte
		err error
	}
	results := make(chan result, len(addresses))
	for _, address := range addresses {
		go func() {
			raw, err := c.fetchSnapshot(ctx, address)
			results <- result{raw, err}
		}()
	}
	var errs []error
	for range addresses {
		r := <-results
		if r.err == nil {
			return r.raw, nil
		}
		errs = append(errs, r.err)
	}
	return nil, errors.Join(errs...)
}

// fetchSnapshot 读取一个镜像的商店快照，返回过滤后的版本 2 JSON。
// 请求随 ctx 取消，网络、HTTP 和解析错误均返回调用方。
func (c *service) fetchSnapshot(ctx context.Context, address string) ([]byte, error) {
	// 1. 在调用期限内读取镜像响应；只有 HTTP 200 进入快照解析。
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, address, nil)
	if err != nil {
		return nil, err
	}
	client := *c.client
	client.Timeout = remoteFetchTimeout
	response, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	raw, readErr := readBounded(response.Body, remoteSnapshotBytes, "GET "+address+" response")
	if err := errors.Join(readErr, response.Body.Close()); err != nil {
		return nil, err
	}
	if response.StatusCode != http.StatusOK {
		return nil, &upstreamError{address: address, status: response.StatusCode, body: string(raw)}
	}

	// 2. 核对快照版本，只保留格式正确、仓库与角色合法的条目。
	var snapshot storeSnapshot
	if err := json.Unmarshal(raw, &snapshot); err != nil {
		return nil, fmt.Errorf("GET %s: parse search.json: %w", address, err)
	}
	if snapshot.Version != 2 {
		return nil, fmt.Errorf("GET %s: unsupported search.json version %d", address, snapshot.Version)
	}
	items := make([]storeEntry, 0, len(snapshot.Items))
	for _, entry := range snapshot.Items {
		switch entry.Role {
		case "plugin", "adapter", "agent", "webui":
		default:
			continue
		}
		if !release.ValidRepository(entry.Repo) || entry.ID == "" {
			continue
		}
		if !strings.HasPrefix(entry.IconURL, "https://raw.githubusercontent.com/"+entry.Repo+"/") {
			entry.IconURL = ""
		}
		if entry.Tags == nil {
			entry.Tags = []string{}
		}
		items = append(items, entry)
	}
	return json.Marshal(storeSnapshot{Version: 2, Items: items})
}

// storeHTTP 按请求的刷新、搜索、角色和分页参数返回商店快照及缓存时间。
// 刷新失败且成功读取旧快照时返回旧快照并附带刷新错误；没有旧快照时返回刷新错误。
// 缓存读取发生其他错误时返回刷新与读取的合并错误。
func (c *service) storeHTTP(w http.ResponseWriter, r *http.Request) {
	// 1. 校验来源、镜像、角色、排序和分页参数。
	q := r.URL.Query()
	source, ok := release.ParseRepository(q.Get("source"))
	if !ok {
		invalid(w, errors.New("source must be owner/repo or a GitHub repository URL"))
		return
	}
	offset, err := strconv.Atoi(q.Get("offset"))
	if err != nil || offset < 0 {
		invalid(w, errors.New("offset must be an explicit nonnegative integer"))
		return
	}
	limit, err := strconv.Atoi(q.Get("limit"))
	if err != nil || limit <= 0 {
		invalid(w, errors.New("limit must be an explicit positive integer"))
		return
	}
	mirror := q.Get("mirror")
	if _, err := snapshotURLs(source, mirror); err != nil {
		invalid(w, err)
		return
	}
	role := q.Get("role")
	switch role {
	case "", "plugin", "adapter", "agent", "webui":
	default:
		invalid(w, errors.New("unknown component role"))
		return
	}
	order := q.Get("sort")
	switch order {
	case "", "stars", "name":
	default:
		invalid(w, errors.New("sort must be stars or name"))
		return
	}

	// 2. 按 refresh 参数选择缓存或抓取快照，并保留刷新错误。
	key := "store:v2:" + strings.ToLower(source)
	var raw []byte
	var at string
	var stale bool
	var fetchErr error
	refresh, present := q["refresh"]
	if !present {
		refresh = []string{"true"}
	}
	switch refresh[0] {
	case "true":
		raw, at, stale, fetchErr, err = c.cached(r.Context(), key, func(ctx context.Context) ([]byte, error) { return c.refreshStore(ctx, source, mirror) })
	case "false":
		var found bool
		raw, at, found, err = store.ReadCache(r.Context(), key)
		if err != nil {
			respond(w, nil, err)
			return
		}
		if !found {
			raw, at, stale, fetchErr, err = c.cached(r.Context(), key, func(ctx context.Context) ([]byte, error) { return c.refreshStore(ctx, source, mirror) })
		}
	default:
		invalid(w, errors.New("refresh must be true or false"))
		return
	}
	if err != nil {
		var upstream *upstreamError
		if errors.As(err, &upstream) && upstream.status == http.StatusNotFound && strings.HasSuffix(upstream.address, "/search.json") {
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusNotFound)
			respond(w, map[string]string{"code": "SOURCE_INDEX_MISSING", "safe_message": err.Error()}, nil)
			return
		}
		respond(w, nil, err)
		return
	}
	var snapshot struct {
		Items []storeEntry `json:"items"`
	}
	if err := json.Unmarshal(raw, &snapshot); err != nil {
		respond(w, nil, err)
		return
	}

	// 3. 先按搜索词、标签与角色过滤，再对同一结果计算总数与分页响应。
	items, total, counts := selectStoreEntries(snapshot.Items, role, q.Get("q"), normalizeStoreTags(q["tag"]), order)
	if offset > total {
		offset = total
	}
	end := total
	if limit < total-offset {
		end = offset + limit
	}
	value := storePage{Source: source, FetchedAt: at, Stale: stale, Items: items[offset:end], Total: total, Counts: counts}
	if fetchErr != nil {
		value.Error = fetchErr.Error()
	}
	respond(w, value, nil)
}

// normalizeStoreTags 归一化商店标签筛选参数：去除首尾空白与前缀 #，统一小写并去重。
func normalizeStoreTags(raw []string) []string {
	if len(raw) == 0 {
		return nil
	}
	seen := make(map[string]struct{}, len(raw))
	tags := make([]string, 0, len(raw))
	for _, value := range raw {
		tag := strings.ToLower(strings.TrimPrefix(strings.TrimSpace(value), "#"))
		if tag == "" {
			continue
		}
		if _, exists := seen[tag]; exists {
			continue
		}
		seen[tag] = struct{}{}
		tags = append(tags, tag)
	}
	return tags
}

// entryHasAllTags 判断条目标签是否包含全部已选筛选标签（大小写不敏感精确匹配）。
func entryHasAllTags(entryTags, required []string) bool {
	if len(required) == 0 {
		return true
	}
	if len(entryTags) == 0 {
		return false
	}
	available := make(map[string]struct{}, len(entryTags))
	for _, tag := range entryTags {
		available[strings.ToLower(strings.TrimSpace(tag))] = struct{}{}
	}
	for _, tag := range required {
		if _, ok := available[tag]; !ok {
			return false
		}
	}
	return true
}

// selectStoreEntries 按搜索词、标签、角色与排序返回待分页的完整结果，以及过滤后的总数与角色计数。
func selectStoreEntries(entries []storeEntry, role, query string, tags []string, order string) ([]storeEntry, int, storeCounts) {
	search := strings.ToLower(query)
	counts := storeCounts{}
	items := []storeEntry{}
	for _, entry := range entries {
		if !entryHasAllTags(entry.Tags, tags) {
			continue
		}
		fields := append([]string{entry.Name, entry.Description, entry.Repo, entry.Author}, entry.Tags...)
		if !strings.Contains(strings.ToLower(strings.Join(fields, " ")), search) {
			continue
		}
		counts.All++
		switch entry.Role {
		case "plugin":
			counts.Plugin++
		case "adapter":
			counts.Adapter++
		case "agent":
			counts.Agent++
		case "webui":
			counts.WebUI++
		}
		if role != "" && entry.Role != role {
			continue
		}
		items = append(items, entry)
	}
	sort.SliceStable(items, func(i, j int) bool {
		if order == "name" {
			return strings.ToLower(items[i].Name) < strings.ToLower(items[j].Name)
		}
		left, right := items[i].Stars, items[j].Stars
		if left == nil || right == nil {
			return right == nil && left != nil
		}
		return *left > *right
	})
	return items, len(items), counts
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
