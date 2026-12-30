package catalog

import (
	"archive/tar"
	"bytes"
	"compress/gzip"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"

	"github.com/AlonaBot/AlonaBot/contracts/manifest"
)

var repositoryPattern = regexp.MustCompile(`^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$`)

// 远端内容不可信；限制整个刷新与单次请求，并分别约束传输、展开和实际保留的内容。
const (
	remoteFetchTimeout   = 20 * time.Second
	remoteMetadataBytes  = 1 << 20
	remoteSnapshotBytes  = 32 << 20 // 轻量搜索索引的读取上限
	remoteArchiveBytes   = 64 << 20
	archiveExpandedBytes = 256 << 20
	archiveFileBytes     = 128 << 20
	archiveEntries       = 2048
	manifestBytes        = 256 << 10
	iconBytes            = 1 << 20
)

// storeCheck 是发布插件表单在提交前的只读检查结果。
// 标签不在其中：它们由发布者显式填写，不从缺失字段推测。
type storeCheck struct {
	Repo        string   `json:"repo"`
	Role        string   `json:"role"`
	ID          string   `json:"id"`
	Name        string   `json:"name"`
	Version     string   `json:"version"`
	ReleaseURL  string   `json:"release_url"`
	Description string   `json:"description,omitempty"`
	Author      string   `json:"author,omitempty"`
	Warnings    []string `json:"warnings"`
}

type githubRelease struct {
	Tag    string `json:"tag_name"`
	URL    string `json:"html_url"`
	Body   string `json:"body"`
	Assets []struct {
		Name string `json:"name"`
		URL  string `json:"browser_download_url"`
		Size int64  `json:"size"`
	} `json:"assets"`
}

type upstreamError struct {
	address string
	status  int
	body    string
}

func (e *upstreamError) Error() string {
	return fmt.Sprintf("GET %s: HTTP %d: %s", e.address, e.status, e.body)
}

var githubRepositoryPrefix = regexp.MustCompile(`(?i)^(?:git@github\.com:|(?:(?:https?|git\+https|ssh)://)?(?:git@)?(?:www\.)?github\.com/)`)

// normalizeRepo 将 GitHub 仓库地址转换为商店使用的 owner/repo。
func normalizeRepo(repo string) string {
	repo = githubRepositoryPrefix.ReplaceAllString(strings.TrimSpace(repo), "")
	if i := strings.IndexAny(repo, "?#"); i >= 0 {
		repo = repo[:i]
	}
	repo = strings.TrimRight(repo, "/")
	if strings.HasSuffix(strings.ToLower(repo), ".git") {
		repo = repo[:len(repo)-len(".git")]
	}
	return repo
}

func validRepo(repo string) bool {
	if !repositoryPattern.MatchString(repo) {
		return false
	}
	for _, part := range strings.Split(repo, "/") {
		if part == "." || part == ".." {
			return false
		}
	}
	return true
}

func githubURL(u *url.URL, download bool) bool {
	if u.Scheme != "https" || u.User != nil || u.Fragment != "" {
		return false
	}
	parts := strings.Split(strings.TrimPrefix(u.Path, "/"), "/")
	for _, part := range parts {
		if part == "" || part == "." || part == ".." {
			return false
		}
	}
	switch strings.ToLower(u.Host) {
	case "api.github.com":
		return !download && len(parts) == 5 && parts[0] == "repos" && validRepo(parts[1]+"/"+parts[2]) && parts[3] == "releases" && parts[4] == "latest"
	case "github.com":
		return download && len(parts) == 6 && validRepo(parts[0]+"/"+parts[1]) && parts[2] == "releases" && parts[3] == "download"
	case "release-assets.githubusercontent.com", "objects.githubusercontent.com":
		return download && len(parts) == 3 && (parts[0] == "github-production-release-asset" || parts[0] == "github-production-release-asset-2e65be") && strings.Trim(parts[1], "0123456789") == ""
	}
	return false
}

func (c *service) get(ctx context.Context, address, accept string) ([]byte, error) {
	u, err := url.Parse(address)
	if err != nil {
		return nil, err
	}
	download := strings.EqualFold(u.Host, "github.com")
	if !githubURL(u, download) {
		return nil, fmt.Errorf("unsupported GitHub URL: %s", address)
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, address, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Accept", accept)
	client := *c.client
	client.Timeout = remoteFetchTimeout
	client.CheckRedirect = func(next *http.Request, via []*http.Request) error {
		if !githubURL(next.URL, download) {
			return fmt.Errorf("unsupported GitHub redirect: %s", next.URL)
		}
		if len(via) >= 10 {
			return errors.New("stopped after 10 redirects")
		}
		return nil
	}
	response, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	limit := int64(remoteMetadataBytes)
	if download {
		limit = remoteArchiveBytes
	}
	raw, readErr := readBounded(response.Body, limit, "GET "+address+" response")
	err = errors.Join(readErr, response.Body.Close())
	if err != nil {
		return nil, err
	}
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		return nil, &upstreamError{address: address, status: response.StatusCode, body: string(raw)}
	}
	return raw, nil
}

func readBounded(reader io.Reader, limit int64, label string) ([]byte, error) {
	raw, err := io.ReadAll(io.LimitReader(reader, limit+1))
	if err != nil {
		return nil, err
	}
	if int64(len(raw)) > limit {
		return nil, fmt.Errorf("%s exceeds %d bytes", label, limit)
	}
	return raw, nil
}

func (c *service) download(ctx context.Context, repo, address string) ([]byte, error) {
	u, err := url.Parse(address)
	if err != nil {
		return nil, err
	}
	if !githubURL(u, true) || !strings.EqualFold(u.Host, "github.com") || !strings.HasPrefix(strings.ToLower(u.Path), "/"+strings.ToLower(repo)+"/releases/download/") {
		return nil, fmt.Errorf("asset URL does not match GitHub repository %s: %s", repo, address)
	}
	return c.get(ctx, address, "application/octet-stream")
}

func (c *service) publication(ctx context.Context, repo string) (githubRelease, error) {
	var result githubRelease
	raw, err := c.get(ctx, "https://api.github.com/repos/"+repo+"/releases/latest", "application/vnd.github+json")
	if err != nil {
		return result, err
	}
	if err := json.Unmarshal(raw, &result); err != nil {
		return result, fmt.Errorf("GitHub release %s: %w", repo, err)
	}
	releaseURL, err := url.Parse(result.URL)
	if err != nil || releaseURL.Scheme != "https" || releaseURL.Host != "github.com" || releaseURL.User != nil || releaseURL.RawQuery != "" || releaseURL.Fragment != "" || !strings.EqualFold(strings.TrimSuffix(releaseURL.Path, "/releases/tag/"+result.Tag), "/"+repo) || !strings.HasSuffix(releaseURL.Path, "/releases/tag/"+result.Tag) {
		return result, fmt.Errorf("GitHub release %s: invalid release URL %q", repo, result.URL)
	}
	if !manifest.ValidVersion(strings.TrimPrefix(result.Tag, "v")) {
		return result, fmt.Errorf("GitHub release %s: invalid SemVer tag %q", repo, result.Tag)
	}
	return result, nil
}

// checkHTTP 处理发布前检查；未发布 Release 由 latest 端点的 404 表示，其余错误原样返回。
func (c *service) checkHTTP(w http.ResponseWriter, r *http.Request) {
	repo := normalizeRepo(r.URL.Query().Get("repo"))
	if !validRepo(repo) {
		invalid(w, errors.New("repo must be owner/repo or a GitHub repository URL"))
		return
	}
	value, err := c.inspect(r.Context(), repo)
	var upstream *upstreamError
	if errors.As(err, &upstream) && upstream.status == http.StatusNotFound && strings.HasSuffix(upstream.address, "/releases/latest") {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusNotFound)
		respond(w, map[string]string{"code": "NO_RELEASE", "safe_message": "No release published"}, nil)
		return
	}
	if err != nil {
		respond(w, nil, err)
		return
	}
	respond(w, value, nil)
}

// inspect 从最新 Release 的包内声明返回发布前检查所需的展示身份。
func (c *service) inspect(ctx context.Context, repo string) (storeCheck, error) {
	value := storeCheck{Repo: repo, Warnings: []string{}}
	publication, declaration, _, err := c.packageArchive(ctx, repo)
	if err != nil {
		return value, err
	}
	value.Role = string(declaration.Manifest.Role)
	value.Repo = strings.TrimPrefix(declaration.Manifest.Source, "github.com/")
	value.ID = declaration.Manifest.ID
	value.Name = declaration.Manifest.Name
	value.Version = declaration.Manifest.Version
	value.ReleaseURL = publication.URL
	value.Description = declaration.Manifest.Description
	value.Author = declaration.Manifest.Author
	if declaration.Warnings != nil {
		value.Warnings = declaration.Warnings
	}
	return value, nil
}

// packageArchive 选择唯一的平台归档，展示信息直接取自与仓库和标签一致的包内声明。
func (c *service) packageArchive(ctx context.Context, repo string) (githubRelease, *manifest.Result, []byte, error) {
	publication, err := c.publication(ctx, repo)
	if err != nil {
		return publication, nil, nil, err
	}
	suffixes := []string{"-any.tar.gz"}
	for _, platform := range manifest.Platforms {
		suffixes = append(suffixes, "-"+platform.OS+"-"+platform.Arch+".tar.gz")
	}
	for _, suffix := range suffixes {
		index := -1
		for i, asset := range publication.Assets {
			if !strings.HasSuffix(asset.Name, suffix) {
				continue
			}
			if index >= 0 {
				return publication, nil, nil, fmt.Errorf("multiple component archives match %s", suffix)
			}
			index = i
		}
		if index < 0 {
			continue
		}
		asset := publication.Assets[index]
		u, err := url.Parse(asset.URL)
		if err != nil || u.RawQuery != "" || u.Fragment != "" || !strings.EqualFold(strings.TrimSuffix(u.Path, "/releases/download/"+publication.Tag+"/"+asset.Name), "/"+repo) || !strings.HasSuffix(u.Path, "/releases/download/"+publication.Tag+"/"+asset.Name) {
			return publication, nil, nil, errors.New("asset URL does not match the release tag and archive name")
		}
		archive, err := c.download(ctx, repo, asset.URL)
		if err != nil {
			return publication, nil, nil, err
		}
		if int64(len(archive)) != asset.Size {
			return publication, nil, nil, errors.New("archive size does not match the GitHub asset")
		}
		declaration, icon, err := readManifest(archive)
		if err != nil {
			return publication, nil, nil, err
		}
		m := declaration.Manifest
		if m.Version != strings.TrimPrefix(publication.Tag, "v") {
			return publication, nil, nil, errors.New("package version does not match the GitHub release tag")
		}
		if !strings.EqualFold(m.Source, "github.com/"+repo) {
			return publication, nil, nil, fmt.Errorf("package source %q does not match repository %s", m.Source, repo)
		}
		platform := m.OS + "-" + m.Arch
		if m.OS == "any" && m.Arch == "any" {
			platform = "any"
		}
		if asset.Name != m.ID+"-"+m.Version+"-"+platform+".tar.gz" {
			return publication, nil, nil, errors.New("archive name does not match the package manifest")
		}
		return publication, declaration, icon, nil
	}
	return publication, nil, nil, errors.New("release has no component archive")
}

func readManifest(archive []byte) (*manifest.Result, []byte, error) {
	declaration, err := archiveFile(archive, "plugin.yaml", manifestBytes)
	if err != nil {
		return nil, nil, err
	}
	parsed, err := manifest.Parse(declaration)
	if err != nil {
		return nil, nil, err
	}
	if parsed.Manifest.Icon == "" {
		return parsed, nil, nil
	}
	icon, err := archiveFile(archive, parsed.Manifest.Icon, iconBytes)
	return parsed, icon, err
}

// archiveFile 每轮只保留一个目标文件；第二轮按声明取图标，避免缓存全部图片。
func archiveFile(archive []byte, name string, limit int64) (content []byte, err error) {
	compressed, err := gzip.NewReader(bytes.NewReader(archive))
	if err != nil {
		return nil, err
	}
	defer func() { err = errors.Join(err, compressed.Close()) }()
	expanded := &io.LimitedReader{R: compressed, N: archiveExpandedBytes + 1}
	reader := tar.NewReader(expanded)
	for count := 0; ; count++ {
		header, nextErr := reader.Next()
		if expanded.N == 0 {
			return nil, fmt.Errorf("archive expanded content exceeds %d bytes", archiveExpandedBytes)
		}
		if errors.Is(nextErr, io.EOF) {
			if _, copyErr := io.Copy(io.Discard, expanded); copyErr != nil {
				return nil, copyErr
			}
			if expanded.N == 0 {
				return nil, fmt.Errorf("archive expanded content exceeds %d bytes", archiveExpandedBytes)
			}
			break
		}
		if nextErr != nil {
			return nil, nextErr
		}
		if count >= archiveEntries {
			return nil, fmt.Errorf("archive exceeds %d entries", archiveEntries)
		}
		if header.Size > archiveFileBytes {
			return nil, fmt.Errorf("archive file %s exceeds %d bytes", header.Name, archiveFileBytes)
		}
		if header.Typeflag != tar.TypeReg {
			continue
		}
		if header.Name == name {
			content, err = readBounded(reader, limit, "archive file "+name)
		} else {
			_, err = io.Copy(io.Discard, reader)
		}
		if expanded.N == 0 {
			return nil, fmt.Errorf("archive expanded content exceeds %d bytes", archiveExpandedBytes)
		}
		if err != nil {
			return nil, err
		}
	}
	return content, nil
}
