# CiteFlow

CiteFlow 是一个**确定性的（零 LLM）参考文献核验与引文审计工作台**：导入论文（`.docx` / `.txt` / 粘贴文本），自动切分正文与参考文献、识别引文风格并建立引文—文献链接，再通过 Crossref 与 OpenAlex 双数据源做字段级比对，给出四级判定（Verified / Minor diff / Conflict / Unmatched / Error），支持一键修复、CSV（UTF-8 BOM、防公式注入）/ JSON 导出。前端支持三种传输模式：`local_http`（本地 Node 服务）、`browser_direct`（GitHub Pages 浏览器直连 Crossref / OpenAlex，真实核验）、`static_replay`（仅示例弹窗内的离线回放演练）。

## 目录结构

```
citeflow/
├── pnpm-workspace.yaml
├── packages/core/              # 纯函数领域内核（无 fetch / DOM / fs）
│   ├── src/types/              # 领域实体、插件接口、Zod 边界校验
│   ├── src/segmenter/          # 正文 / 参考文献 / front matter / appendix 切分（精确字符偏移）
│   ├── src/parsers/            # 文档解析注册表（docx/txt/raw-text）与参考文献字段解析
│   ├── src/citation/           # 引文风格插件注册表（numeric、author_year）与链接审计
│   ├── src/matcher/            # 字段归一化、相似度、字段 diff 与四级判定
│   ├── src/engine/             # verifyEntryWith 纯编排（DOI→双源；无 DOI→标题检索→交叉核验）
│   ├── src/providers/          # 共享 Provider 辅助：URL 构建、响应归一化、标题排序（server 与 web 共用）
│   ├── src/exporters/          # 导出注册表（csv、json）
│   └── test/                   # Vitest 单元测试（56 个用例）
├── apps/server/                # 本地 Node HTTP 服务（Express）
│   ├── src/providers/          # MetadataProvider 注册表（crossref、openalex、mock）
│   ├── src/resilience/         # 令牌桶限流、重试、熔断器、TTL 缓存、韧性执行器
│   ├── src/routes/             # /api/v1/health、/verify/batch、/verify/single、/debug/fault
│   ├── src/runtime.ts          # 运行时装配（可注入 providers / logger / config）
│   ├── test/                   # Vitest 单元/集成测试（28 个用例）
│   └── .env.example
├── apps/web/                   # React 18 + TypeScript + Vite + Tailwind 前端
│   ├── src/transports/         # VerificationTransport：httpLocal / browserDirect / staticReplay
│   ├── src/store/              # Zustand 状态与动作（渐进核验、撤销栈、自动下一条、移动详情）
│   ├── src/components/         # 首页/预览、自适应工作台、Diff-First 检查器、移动详情、示例弹窗、监控抽屉、Header 等
│   └── vite.config.ts
├── fixtures/
│   ├── demo-fixtures.json      # 3 个一键演示：Normal / Conflict / Outage
│   ├── static-replay.json      # 静态回放预录 provider 响应（28 个查询键）
│   ├── benchmark-dataset.json  # 30 条标注基准数据集（10/7/8/5，numeric/author-year 各 15）
│   ├── benchmark-report.json   # 最近一次基准运行报告
│   └── sample-*.docx           # 两份样例论文（numeric / author-year）
└── scripts/
    ├── build-static-replay.ts  # 录制静态回放 fixtures
    ├── generate-benchmark.ts   # 用真实 Crossref 元数据生成 30 条标注数据集
    └── benchmark.ts            # 自动化基准：解析、链接、判定 P/R/F1、延迟、API 调用数
```

## 快速开始

环境：Node.js ≥ 20、pnpm（本机使用 pnpm 11）。Windows 下 `pnpm-workspace.yaml` 已配置 hoisted + hardlink + 仅 win32/x64 的 esbuild 构建许可。

```powershell
cd citeflow
pnpm install

# 配置服务端密钥（仅服务端可读，不会被前端打包或日志输出）
Copy-Item appsserver.env.example appsserver.env
# 编辑 appsserver.env：
#   OPENALEX_API_KEY=...        （可选；OpenAlex 匿名也可用但限额更低）
#   CROSSREF_MAILTO=...         （Crossref polite pool 邮箱）
#   HOST=127.0.0.1
#   PORT=18787                  # 默认 18787；如本机端口未被排除可改为 8787 并同步 vite.config.ts 代理

pnpm dev                        # 同时启动 server(18787) 与 web(http://localhost:5173)
```

> 端口说明：本机 Windows 保留了 8732–8831 端口段（`netsh interface ipv4 show excludedportrange protocol=tcp`），8787 监听会报 `EACCES`，因此默认端口设为 **18787**，`apps/web/vite.config.ts` 的 `/api` 代理指向 `http://127.0.0.1:18787`。如更换端口，请同时修改 `apps/server/.env` 与 `vite.config.ts`。

**Windows 双击启动**：直接双击项目根目录的 `start.bat`，会自动检查依赖、启动服务端（18787）与前端（5173），约 6 秒后打开浏览器到 http://localhost:5173/ ；关闭该命令行窗口或按 Ctrl+C 即同时停止两个服务。

也可分别启动：`pnpm dev:server`、`pnpm dev:web`。

## 可用脚本

| 脚本 | 说明 |
| :--- | :--- |
| `pnpm dev` | 并行启动本地服务与 Vite 前端（代理 `/api`） |
| `pnpm test` | 递归运行 core 与 server 的全部 Vitest 测试（当前 56 + 28 = 84 个） |
| `pnpm build` | core/server 类型检查 + web 生产构建（`apps/web/dist`，默认 `local_http`） |
| `pnpm build:pages` | 以 `VITE_TRANSPORT=browser_direct` 构建 Pages 包（`apps/web/dist-pages`，`base: './'`，真实直连） |
| `pnpm fixtures:replay` | 联网调用真实 provider，重新录制 `fixtures/static-replay.json`（约 1–2 分钟） |
| `pnpm fixtures:benchmark` | 用真实 Crossref 元数据重新生成 `fixtures/benchmark-dataset.json` |
| `pnpm benchmark` | 对 30 条数据集运行实时基准，输出表格并写入 `fixtures/benchmark-report.json`（约 1 分钟） |

## 本地服务 API（`/api/v1`）

统一响应包：`{ "ok": boolean, "data"?: T, "error"?: { "code": string, "params"?: Record<string, unknown> } }`。服务端与 `packages/core` 只输出机器可读枚举码与结构化参数（如 `reasonCode` / `reasonParams`、`noteCode` / `noteParams`、`errorCode` / `errorParams`），面向用户的中英文文案统一由 `apps/web/src/i18n/` 渲染。

| 方法与路径 | 说明 |
| :--- | :--- |
| `GET /api/v1/health` | 每个 provider 的连通性、延迟、熔断状态、统计与故障模拟状态 |
| `POST /api/v1/verify/batch` | 请求体 `{ taskId?, entries: BibEntry[], providerIds?, faultInjection? }`；批量并做查询级去重，返回 `VerificationRecord[]`；超过 30 条返回 `TOO_MANY_ENTRIES` |
| `POST /api/v1/verify/single` | 请求体 `{ entry, strategy?: 'auto' | 'title', providerIds?, faultInjection? }`；`strategy: 'title'` 强制走标题检索（对应 UI 右栏的 Re-query 按钮） |
| `GET /api/v1/debug/fault` / `POST /api/v1/debug/fault` | 查看/设置各 provider 故障模拟（`none`、`timeout`、`rate_limit_429`、`server_500`、`schema_drift`）；仅当 `NODE_ENV !== 'production'` 或 `ENABLE_FAULT_SIM=true` 时启用，否则返回 403 |

### 路由与判定

- 有 DOI：并行向所有 active provider 执行 `lookupByDoi`。
- 无 DOI 有标题：先查 OpenAlex 标题检索；若最高候选置信度 ≥ 0.85 且带 DOI，则用该 DOI 去 Crossref 交叉核验，否则 Crossref 也走标题检索。
- 无 DOI 且无标题：不发外部请求，返回 `unmatched`（`insufficient_fields`）。
- 单源故障自动降级：一个 provider 失败而另一个正常返回候选时，按 degraded 单源模式继续评估；若所有 provider 均失败或候选为空且存在失败，则返回 `error`（绝不误标为 `unmatched`）。
- 判定规则实现见 `packages/core/src/matcher/verdict.ts`：`verified` / `minor_diff`（生成 `suggestedFields`）/ `conflict` / `unmatched` / `error`，字段覆盖 `doi,title,authors,year,venue`。

### 韧性策略（`apps/server/src/resilience/`）

- 每 provider：令牌桶 1 req/s + 并发 1；请求超时 6000 ms。
- 仅网络错误/超时/5xx 重试最多 2 次（退避 1s、2s）；404/400 不重试；HTTP 429 遵守 `Retry-After` 并 `penalize` 限流器（不重试）。
- 熔断器：连续 5 次失败打开 60s，随后允许 1 个 half-open 探针。
- TTL 缓存默认 10 分钟；故障模拟与熔断状态优先于缓存，确保路演时切换故障立即可见。
- 安全：`OPENALEX_API_KEY` 只从 `apps/server/.env` 读取；出站 URL 仅允许 `api.crossref.org` 与 `api.openalex.org` 的 HTTPS；日志使用 `redactSecrets`/`sanitizeUrl`，不会输出密钥。

## 前端

- **视觉体系（Spec v2）**：Canvas `#F8F9FB` / Surface `#FFFFFF` / Hairline `#E7E9EE`，Brand `#4338CA`，语义色区分 verified / minor / conflict / error / unmatched；仅使用 `lucide-react` 图标；UI 使用 Inter/system-ui，阅读器正文使用 Georgia/Noto Serif SC；DOI 与数字使用 `font-mono tabular-nums`；全部 UI 文案位于 `apps/web/src/i18n/`，中英文词典均不含中点 U+00B7。
- **顶栏（56px sticky）**：Home 显示 Logo、示例与语言切换；Preview 显示 Logo、文件名、返回、开始核验与语言；Workbench 显示 Logo、文件名（示例模式显示示例徽标）、导出、`...` 菜单（新建核查、导出 JSON、服务状态、退出示例）与语言。仅离线/降级/示例显示状态，不显示本地服务技术徽章。
- **Home 与示例弹窗**：居中 `max-w-[760px]` 单卡片，上传（整卡拖放区 + 选择文件）与粘贴（可选分开正文/参考文献）两个 Tab；示例弹窗提供常规核查、引用纠错、服务异常三个样例，Esc 或点击遮罩关闭，点击样例立即加载并核验。
- **Preview 紧凑摘要**：文件名、书目/引用/待确认数量、调整切分与开始核验；接近或超过 30 条才显示上限提示，超过 30 条阻断核验；仅参考文献/DOI 输入跳过切分 UI 直接进入条目列表。
- **自适应工作台**：`≥1024px` 桌面三栏（`22% / 36% / 42%`，仅参考文献时 `32% / 68%` 隐藏阅读器），各栏独立滚动；左栏搜索、`待处理 / 已处理 / 全部` 筛选、状态下拉、自动下一条开关、处置徽章（已采纳/已保留）、已核验折叠组；中栏阅读器高亮并在点击条目时平滑滚动到首处引用，多处引用显示 `1 / N` 与上下跳转按钮，点击正文引用与左右栏双向联动；右栏 Diff-First 检查器优先展示不符/缺失字段，所有数据源成功且一致时合并为带来源的建议块，相同字段折叠在「查看全部字段」，主修复按钮按字段给出具体动作（如「补全 DOI」「改为 2016」），并提供保留原文、按题名重查、重试。
- **撤销与自动下一条**：采纳或保留原文后将操作压入 `undoStack`，更新处置状态、自动跳到下一条待处理项（可在左栏开关切换），底部显示带「撤销」的简短提示；撤销恢复该条目的字段、动作与备注并将焦点切回该条目。
- **渐进核验与取消**：批量核验逐条返回结果，顶部细进度条与 `核验中 N / M` 实时更新，已完成条目立即渲染且不抢占当前选择；点击取消通过 `AbortController` 中止，保留已完成记录。
- **移动端列表到详情（`<768px`）**：单列卡片列表（筛选顺序：待处理 / 全部 / 已处理）与顶栏导出；点击卡片通过 `history.pushState` 进入全屏详情（返回 + `1 / N` 计数、字段对比 / 原文定位两个 Tab、竖向堆叠字段与底部 sticky 保留原文/采纳建议操作栏），监听 `popstate` 与浏览器/物理返回均回到列表而不离开站点；320–430px 零横向溢出。
- **Service Monitor**：桌面 380px 抽屉、移动端全屏；每 5 秒轮询 health，展示每个数据源的熔断状态、请求/成功/错误/平均延迟、最近错误；故障演练仅在示例模式（或本地开发模式）显示，浏览器直连模式不显示。
- **三种 Transport**：`HttpLocalTransport`（默认本地，串行调用 `/api/v1/verify/single` 并上报进度）；`BrowserDirectTransport`（Pages 默认真实传输，客户端 1 req/s 队列、超时与中止控制、本地熔断统计，OpenAlex 失败或限流时降级为 Crossref 单源）；`StaticReplayTransport`（仅从示例弹窗加载样例时激活，退出示例或进入真实导入/粘贴立即恢复真实传输），使用同一 `packages/core` 引擎与共享 URL/归一化辅助函数。
- **中英双语（zh-CN / en-US）**：默认中文，顶栏 `中文 / EN` 按钮切换，持久化于 `localStorage.citeflow_lang`，同步 `document.documentElement.lang` 与 `document.title`。翻译严格收口在 `apps/web/src/i18n/`：`zh.ts` 为词典源，`en.ts` 以 `typeof zh` 在编译期强制键完整，`index.tsx` 提供 `I18nProvider`、`useI18n()` 与支持 `{{param}}` 插值的 `t(key, params)`。论文原文、参考文献、外部 API 元数据保持原样；枚举状态统一经 `t()` 映射，CSV / JSON 导出按当前语言传入 `labels`。

### 演示 Fixture 说明

- **Normal**：3 条规范 numeric 文献，双源一致，全部 Verified。
- **Conflict**：含错误 DOI（Conflict）、缺 DOI 与标题大小写差异（Minor diff，可一键修复）、venue 大小写差异（Minor diff）、未引用文献 `uncited`、缺失引用 `[7]`（missing_bib）。
- **Outage**：6 个不同 DOI 的文献。示例的静态回放模式下自动模拟 OpenAlex timeout：前 5 次失败后熔断器打开，第 6 次返回 `circuit_open`，Crossref 仍持续返回降级后的 Verified；本地或直连模式下不会自动注入故障，本地开发与示例模式可通过 Service Monitor 的故障按钮现场演示。

## GitHub Pages 直连与示例静态回放（Spec v2）

```powershell
pnpm build:pages
# 产物：apps/web/dist-pages/index.html + assets/*（base 为相对路径 './'，可放在任意子路径）
# 模式：.env.pages 设置 VITE_TRANSPORT=browser_direct，浏览器直连 Crossref 与 OpenAlex
```

**GitHub Pages 自动部署**：工作流 `.github/workflows/deploy-pages.yml` 在推送到 `main` 或手动 `workflow_dispatch` 时，于 Ubuntu runner 执行 `pnpm install --frozen-lockfile` 与 `pnpm build:pages`，再经 `actions/configure-pages` + `actions/upload-pages-artifact` + `actions/deploy-pages` 把 `apps/web/dist-pages` 发布到 https://markjcyaaa.github.io/citeflow/ 。仓库 Settings → Pages 的 Source 必须为 **GitHub Actions**；不要选 `main` 分支根目录——仓库根是 pnpm monorepo 源码，没有可发布的 `index.html`，发布包只能由 `pnpm build:pages` 生成在 `apps/web/dist-pages`。

**Pages 真实传输（browser_direct）**：构建产物的默认传输改为浏览器直接请求 Crossref 与 OpenAlex（两者均支持跨域），共享 `packages/core/src/providers/` 的 URL 构建与响应归一化；客户端以 1 req/s 队列节流，带 6s 超时、AbortController 中止、本地熔断统计（连续 5 次失败打开 60s）与中止后的进度上报；OpenAlex 限流或失败时自动降级为 Crossref 单源评估，并在顶栏显示降级状态。可选的 `VITE_CROSSREF_MAILTO` 用于 Crossref polite pool（默认 `citeflow@example.com`，该值会进入公开前端产物）；**不要**在 Pages 构建中写入任何私密密钥（`VITE_*` 变量会被打包公开）。

**示例静态回放（static_replay）**：`fixtures/static-replay.json` 仅用于示例弹窗中的三个一键样例；点击样例时激活静态回放（显示示例徽标），点击「退出示例」、新建核查、返回首页或导入/粘贴真实文档会立即恢复真实传输。回放文件由 `scripts/build-static-replay.ts` 录制：对 3 个演示与两份样例 docx 的每条文献分别执行自动路由与标题重查（覆盖 Re-query 路径），按 core 的 `queryKey` 存储 provider 响应（去掉 `raw` 负载）。重新录制需联网并使用 `apps/server/.env` 中的密钥。

`StaticReplayTransport` 的行为：命中的查询回放预录响应；未命中返回 `not_found`（判定为 Unmatched）；故障注入优先于回放，连续 5 次失败后熔断并返回 `circuit_open`。故障演练控件仅在示例模式与本地开发模式显示。

## 基准测试（M4）

`fixtures/benchmark-dataset.json` 共 30 条标注样本：verified 10、minor_diff 7、conflict 8、unmatched 5；numeric 15 条、author-year 15 条；每条带预期判定、预期差异字段、正向引文与负向引文（`[99]` / `(Nobody, 2099)`）。数据由真实 Crossref 元数据构造（`pnpm fixtures:benchmark`）；解析准确率对照的 `labels.expectedFields` 来自 Crossref 原始元数据（规范化后），而不是解析器回写结果，`fields` 为解析器产出的验证输入。数据集覆盖年份偏差、venue 大小写/变体、作者数量差异、标题大小写与句末句号、缺失 DOI、错误 DOI、年份重大偏差、作者不符、标题不符、不存在的 DOI 与无结果标题。

`pnpm benchmark` 会真实调用 Crossref/OpenAlex，禁用缓存以统计真实 API 调用数。最近一次运行（2026-12-22，见 `fixtures/benchmark-report.json`）：

| 指标 | 结果 |
| :--- | :--- |
| 解析字段准确率 | 100.0%（150/150 字段，30/30 完整记录） |
| 引文风格识别 | 100.0% |
| 链接准确率 | 100.0%（60/60；numeric 30/30，author-year 30/30） |
| 判定准确率 | 100.0%（30/30） |
| 各类 Precision / Recall / F1 | 四类均 100.0%，macro F1 100.0% |
| 平均延迟 / 条 | 1914 ms（p50 1193 ms，p95 6354 ms） |
| 平均 API 调用 / 条 | 2.0 次（共 60 次） |

实时网络延迟与 Crossref 限流会带来波动；若某个 provider 偶发超时，引擎按规范返回 `error`，基准脚本对 `error` 条目最多重试 3 次以区分瞬时故障。

## 测试与验收摘要

- `pnpm test`：56 个 core 用例 + 28 个 server 用例共 84 个全部通过，覆盖引文抽取与链接、四级判定、共享 provider URL/解析/排序（新增 8 个用例）、CSV 转义与公式注入防护、docx/txt 解析上限、限流/重试/429/熔断/缓存/故障注入/API 校验与去重。
- `pnpm --filter @citeflow/web typecheck`、`pnpm build` 与 `pnpm build:pages` 均通过；`apps/web/src` 全量扫描无中点 U+00B7；`en.ts` 以 `typeof zh` 在编译期约束键完整。
- **Pages 直连（browser_direct）浏览器实测**：上传 `sample-numeric-paper.docx` 后预览摘要为 6 条书目 / 7 处引用 / 2 处待确认，开始核验后逐条流式完成，约 13 秒内完成 6 条，Monitor 显示直连模式下 Crossref 与 OpenAlex 各 6 次成功请求，无控制台异常；10 条粘贴文献流式核验在 `核验中 1 / 10` 时点击取消，已完成条目保留、进度与取消按钮消失且 2.5 秒后状态稳定；通过 CDP 阻断 `api.openalex.org` 后，Crossref 3/3 成功、OpenAlex 记为错误，顶栏显示降级、单源条目仍正常评估且不出现错误页。
- **桌面交互实测**：示例弹窗 Esc 与遮罩关闭正常；引用纠错样例中 Diff-First 字段块、来源展示、采纳建议后提示与自动下一条、撤销恢复字段/处置/焦点、自动下一条开关、已核验折叠组、`1 / 2` 上下跳转、点击正文引用切换选中条目与右栏内容、点击参考文献条目同步左栏均通过；全部待处理条目可在 1 秒内完成处置。
- **移动端实测**：390×844、320×720、430×932 下首页、列表、详情、监控全屏与工作台均满足 `scrollWidth === clientWidth`；点击卡片通过 `history.pushState` 进入详情，详情顶部返回与浏览器返回（`history.back()`）均通过 `popstate` 回到列表且停留在站点内；详情计数、字段对比/原文定位 Tab、竖向字段、48px 底部「保留原文 / 采纳建议」按钮、44×44 及以上的图标与故障按钮、全屏监控均已核对；提示条位于底部操作栏上方不遮挡。
- **本地 local_http 实测**：`pnpm dev` 下上传 `sample-author-year-paper.docx`，通过串行 `/api/v1/verify/single` 逐条完成 7 条核验，工作台与 Monitor 正常，开发模式显示故障演练入口。
- 构建产物 `apps/web/dist` 与 `apps/web/dist-pages` 已扫描，不含 `OPENALEX_API_KEY` 与 `CROSSREF_MAILTO` 的值。

## 扩展方式（插件而非重写）

- 新数据源：实现 `MetadataProvider`（`apps/server/src/providers/types.ts`）并注册到 `MetadataProviderRegistry`；判定与路由不硬编码 provider 数量。
- 新解析器：实现 `DocumentParser` 并注册到 `ParserRegistry`（如 PDF/BibTeX）。
- 新引文风格：实现 `CitationStylePlugin` 并注册到 `CitationStyleRegistry`。
- 新导出格式：实现 `ReportExporter` 并注册到 `ExporterRegistry`。
- 新匹配规则：集中在 `packages/core/src/matcher/`，纯函数、可单测。
