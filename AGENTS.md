# WebUI 官方组件 开发约定

本仓维护 AlonaBot 的 WebUI 官方组件，公开入口是 `webui.go`（`package webui`），后台按领域平铺在 `internal/store/`、`internal/stats/`、`internal/catalog/` 与 `internal/totp/`。SDK、协议与 Core 在 [Core 仓库](https://github.com/AlonaBot/AlonaBot)维护，安装与通用使用文档在[文档站](https://github.com/AlonaBot/alonabot.github.io)。

## 项目背景

本仓是 AlonaBot 官方组件，作为独立进程经 SDK 与 Core 通信；协议、SDK 接口与可调参数由 Core 定义，本仓只使用，不另起别名或常量副本。

## 硬规则

以下摘自[编码规范](docs/coding-standards.zh-CN.md)，写代码时直接遵守，细节以原文为准；修改规范时同步本节。工具已检查的规则（gofmt、golangci-lint、Biome）不在此列。

Go：

1. 校验只放在信任边界（协议输入、插件数据、用户配置、文件系统、外部响应）；包内与包间调用不重复判空，不为不可能的情况写兜底分支。
2. 限额、超时、重试、截断、降级要有契约或可复现故障依据；新依赖先说明必要性并取得维护者批准。
3. 错误用 `%w` 保留原因，只在有处理权的一层记录；部分成功与错误一起返回，不伪造空成功。
4. 日志、错误字符串、CLI 输出用英文，错误小写开头、不加句号；面向用户的文字走 i18n；代码注释用简体中文。
5. 日志正文写成能独立读懂的句子（组件、动作、结果、原因）；用 `slog` 包函数记录，不为日志新增构造参数、结构字段或 context 值。
6. 命名不用 `Kind`、`Info`、`Data`、`Item`、`Manager`、`Helper`、`Util`、`Common` 等泛词，字段与导出符号不缩写（`Cfg`、`Mgr`、`Msg`、`Req`）；包名不用 `util`、`common`、`types`。
7. 有含义的数值和字符串写成命名常量，同一个值只定义一次。
8. 导出符号写文档注释，以标识符开头写它做什么、保证什么，不写「X 是……」「用于……」；多阶段函数用 `// 1. ...` step 注释；注释只写现状，不写计划或进度。
9. 修改内部签名或语义时同步全部调用方；已发布的状态库迁移和公开接口按[版本与兼容性](docs/coding-standards.zh-CN.md#版本与兼容性)维护。
10. 只提交覆盖主路径的集成测试，单元与回归测试写在 `*_local_test.go`，不提交。

前端：

1. 页面与领域模块统一按业务域归位于 `src/features/<domain>/`（`accounts`、`auth`、`conversations`、`errors`、`logs`、`models`、`overview`、`permissions`、`plugins`、`profiles`、`settings`、`users`），基础设计系统原语位于 `src/ui/`，跨领域复合组件位于 `src/components/`，路由与外壳位于 `src/routes.tsx`、`src/shell/`、`src/theme/`。
2. 界面文案全部经 `src/i18n/<语言>/<业务域>.json` 提供，中英同步，顶层 `i18n/` 只放组件元数据，组件里不写死中英文。
3. 样式沿用 Tailwind 工具类（条件类名经 `src/lib/cn.ts`）和 `src/styles/theme.css` 的设计变量；自定义组件类统一放入 `@layer components`，避免覆盖 Tailwind 宽度等工具类；类名表达用途。全局类名以 `alona-` 开头，CSS Modules 不加前缀；默认不修改原生 HTML 标签的样式，例外见[编码规范](docs/coding-standards.zh-CN.md)。
4. 用语义化标签并补齐无障碍属性（ARIA、`label` 关联、键盘焦点）。
5. 对象形状用 `interface`、联合类型用 `type`；导出函数写明返回类型，优先命名导出。

## 先读什么

维护技能位于 `.agents/skills/`，客户端未自动发现时直接读取下表链接；只加载本次任务需要的入口。

| 任务 | 先读 | 完成前检查 |
| --- | --- | --- |
| 实现、诊断或重构代码 | [开发技能](.agents/skills/alonabot-develop/SKILL.md)、[编码规范](docs/coding-standards.zh-CN.md)、[开发指南](docs/development.zh-CN.md) | 入口、调用者与必要相邻修改完整；`golangci-lint run` 无新增问题 |
| 前端页面与界面文案 | [开发技能](.agents/skills/alonabot-develop/SKILL.md)、[编码规范](docs/coding-standards.zh-CN.md#本仓差异)、[开发指南](docs/development.zh-CN.md) | `npm run typecheck`、`npm run lint`、`npm run build` 通过，生成真实 `dist/index.html` |
| 新增或修改代码注释 | [注释技能](.agents/skills/alonabot-code-commenting/SKILL.md) | 包文档、文档注释、字段与 step 注释符合现状 |
| 选择测试或记录验证 | [测试技能](.agents/skills/alonabot-test/SKILL.md)、[开发指南](docs/development.zh-CN.md) | 只提交覆盖真实入口的集成测试；本地测试写在 `*_local_test.go` |
| 审查分支、commit 或 PR | [审查技能](.agents/skills/alonabot-review/SKILL.md) | 行为与规范两轴，问题有位置、影响和修复方案 |
| 准备 PR 或诊断 CI | [PR 技能](.agents/skills/alonabot-pr/SKILL.md)、[贡献指南](CONTRIBUTING.zh-CN.md) | 授权、模板、当前 head 的检查及真实未运行项 |
| 修改文档、changelog、AGENTS 或技能 | [文档技能](.agents/skills/alonabot-docs/SKILL.md) | 权威单一、链接有效、中英同步 |
| 打包与发布 | [发布指南](docs/releasing.zh-CN.md) | 发布授权与版本记录 |

## 工作约定


- 提交消息、PR 标题和 squash 消息采用 `type(scope): 中文摘要`；破坏性变更用 `!` 与独立 `BREAKING CHANGE:` 说明。按 [贡献指南](CONTRIBUTING.zh-CN.md)运行提交校验并完成 PR 模板。
- 沟通、内部维护说明、代码注释和 commit message 使用简体中文；日志、错误、标识符与 CLI 输出使用英文；公开文档中英同步。
- 先读受影响代码、调用方和当前 diff，保留其他维护者改动；Git 写操作在独立 worktree，提交与远端操作按明确授权执行。
- 新依赖先说明必要性与替代方案，取得维护者批准。
- 编码规范同步自 Core：修改规则先改 Core，再同步到本仓；本仓只维护其中的「本仓差异」。
- 不把模拟端、fixture 或交叉编译结果记成真实平台的验证。
- 个人维护资料（ADR、spec、goal）不进入本仓 main，CI 会拒绝；凭据、运行数据和临时文件留在本机。
