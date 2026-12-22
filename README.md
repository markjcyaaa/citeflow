# CiteFlow

CiteFlow 是一个**确定性的（零 LLM）参考文献核验与引文审计工作台**：导入论文（`.docx` / `.txt` / 粘贴文本），自动切分正文与参考文献、识别引文风格并建立引文—文献链接，再通过 Crossref 与 OpenAlex 双数据源做字段级比对，给出四级判定（Verified / Minor diff / Conflict / Unmatched / Error），支持一键修复、CSV（UTF-8 BOM、防公式注入）/ JSON 导出，以及本地 Node 服务与 GitHub Pages 静态回放两种部署形态。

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
│   ├── src/exporters/          # 导出注册表（csv、json）
│   └── test/                   # Vitest 单元测试（48 个用例）
├── apps/server/                # 本地 Node HTTP 服务（Express）
│   ├── src/providers/          # MetadataProvider 注册表（crossref、openalex、mock）
│   ├── src/resilience/         # 令牌桶限流、重试、熔断器、TTL 缓存、韧性执行器
│   ├── src/routes/             # /api/v1/health、/verify/batch、/verify/single、/debug/fault
│   ├── src/runtime.ts          # 运行时装配（可注入 providers / logger / config）
│   ├── test/                   # Vitest 单元/集成测试（28 个用例）
│   └── .env.example
├── apps/web/                   # React 18 + TypeScript + Vite + Tailwind 前端
│   ├── src/transports/         # VerificationTransport：httpLocal / staticReplay
│   ├── src/store/              # Zustand 状态与动作
│   ├── src/components/         # 导入预览、三栏工作台、监控抽屉、Header 等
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
| `pnpm test` | 递归运行 core 与 server 的全部 Vitest 测试（当前 48 + 28 = 76 个） |
| `pnpm build` | core/server 类型检查 + web 生产构建（`apps/web/dist`） |
| `pnpm build:pages` | 以 `VITE_TRANSPORT=static` 构建静态回放包（`apps/web/dist-pages`，`base: './'`） |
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

- **View 1 · Import & Segment Preview**：拖拽/选择 `.docx` / `.txt`、双粘贴框（Body / References）、三个一键演示（Normal / Conflict / Outage）；显示分区、引文风格、条目编辑、`Set refs here` 手动切分，然后点击 **Start Verification**。
- **View 2 · 三栏工作台**：左栏按严重度排序与筛选（Conflict → Error → Minor → Unmatched → Verified + Missing refs）；中栏文档阅读器高亮所有引文 span 并随选中条目滚动；右栏字段对比表（User Original vs 每个 provider）、外部链接、**Accept Suggestion**、**Keep Original**、**Re-query**（标题重查）、**Retry**。顶部 **Export CSV** / **JSON** 导出。
- **Service Monitor 抽屉**：每 5 秒轮询 health，展示各 provider 的熔断状态、请求/成功/错误/平均延迟、最近错误，以及五档故障注入按钮。
- **双模式 Transport**：`HttpLocalTransport`（本地服务）与 `StaticReplayTransport`（GitHub Pages 静态回放，头部显示 **Static Replay Mode** 徽标）。静态回放用同一 `packages/core` 引擎从 `fixtures/static-replay.json` 计算判定，并在浏览器内模拟熔断与故障。
- **中英双语（zh-CN / en-US）**：默认中文，顶部右上角 `中文 / EN` 药丸按钮单击切换，持久化于 `localStorage.citeflow_lang`，同步 `document.documentElement.lang` 与 `document.title`。翻译严格收口在 `apps/web/src/i18n/`：`zh.ts` 为词典源，`en.ts` 以 `typeof zh` 在编译期强制键完整，`index.tsx` 提供 `I18nProvider`、`useI18n()` 与支持 `{{param}}` 插值的 `t(key, params)`。论文原文、参考文献、外部 API 返回的元数据与英文演示样稿正文保持原样；枚举状态统一经 `t()` 映射，CSV / JSON 导出按当前语言传入 `labels`。

### 演示 Fixture 说明

- **Normal**：3 条规范 numeric 文献，双源一致，全部 Verified。
- **Conflict**：含错误 DOI（Conflict）、缺 DOI 与标题大小写差异（Minor diff，可一键修复）、venue 大小写差异（Minor diff）、未引用文献 `uncited`、缺失引用 `[7]`（missing_bib）。
- **Outage**：6 个不同 DOI 的文献。**Static Replay Mode** 下自动模拟 OpenAlex timeout：前 5 次失败后熔断器打开，第 6 次返回 `circuit_open`，Crossref 仍持续返回降级后的 Verified；**Local Server Mode** 下演示不会自动注入真实网络故障（避免等待超时），请用 Service Monitor 的故障按钮现场演示熔断。

## Static Replay 与 GitHub Pages

```powershell
pnpm build:pages
# 产物：apps/web/dist-pages/index.html + assets/*（base 为相对路径 './'，可放在任意子路径）
```

**GitHub Pages 自动部署**：工作流 `.github/workflows/deploy-pages.yml` 在推送到 `main` 或手动 `workflow_dispatch` 时，于 Ubuntu runner 执行 `pnpm install --frozen-lockfile` 与 `pnpm build:pages`，再经 `actions/configure-pages` + `actions/upload-pages-artifact` + `actions/deploy-pages` 把 `apps/web/dist-pages` 发布到 https://markjcyaaa.github.io/citeflow/ 。仓库 Settings → Pages 的 Source 必须为 **GitHub Actions**；不要选 `main` 分支根目录——仓库根是 pnpm monorepo 源码，没有可发布的 `index.html`，静态回放包只能由 `pnpm build:pages` 生成在 `apps/web/dist-pages`。

`fixtures/static-replay.json` 由 `scripts/build-static-replay.ts` 录制：对 3 个演示与两份样例 docx 的每条文献分别执行自动路由与标题重查（覆盖 Re-query 路径），按 core 的 `queryKey` 存储 provider 响应（去掉 `raw` 负载）。重新录制需联网并使用 `apps/server/.env` 中的密钥。

`StaticReplayTransport` 的行为：命中的查询回放预录响应；未命中返回 `not_found`（判定为 Unmatched）；故障注入优先于回放，连续 5 次失败后熔断并返回 `circuit_open`。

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

- `pnpm test`：48 个 core 用例 + 28 个 server 用例全部通过，覆盖数字/著者-年份引文抽取与链接、四级判定、CSV 转义与公式注入防护（含 `labels` 本地化与缺省回退）、docx/txt 解析上限、限流/重试/429/熔断/缓存/故障注入/API 校验与去重。
- `packages/core/src` 为纯函数（无 `fetch` / `window` / `document` / `fs`），可被前端与 Node 服务共用。
- 已在浏览器实测：本地模式上传 `sample-numeric-paper.docx` 完成验证并高亮引文、Accept Suggestion 一键修复、Service Monitor 故障切换；静态回放模式（dist-pages）Outage 演示触发 OpenAlex 熔断且 Crossref 仍正常，Keep Original、Re-query 与 Export CSV 均可用；拦截到的 CSV Blob 首字节为 `EF BB BF`（UTF-8 BOM），CRLF 换行，6 条记录 + 表头共 7 行。
- 本地服务实测：`/api/v1/verify/batch` 双源结果、`/verify/single` 标题重查、批量查询去重、31 条超限拒绝、响应不含密钥；通过 `POST /api/v1/debug/fault` 给 OpenAlex 注入 `timeout` 后，6 个不同 DOI 的条目中前 5 条返回 `SIMULATED_TIMEOUT`、第 6 条返回 `CIRCUIT_OPEN`，health 显示 `circuitState=open`，Crossref 保持 `ok` 且 6 条均得到降级 Verified。
- 构建产物 `apps/web/dist` 与 `apps/web/dist-pages` 已扫描，不含 `OPENALEX_API_KEY` 与 `CROSSREF_MAILTO` 的值。

## 扩展方式（插件而非重写）

- 新数据源：实现 `MetadataProvider`（`apps/server/src/providers/types.ts`）并注册到 `MetadataProviderRegistry`；判定与路由不硬编码 provider 数量。
- 新解析器：实现 `DocumentParser` 并注册到 `ParserRegistry`（如 PDF/BibTeX）。
- 新引文风格：实现 `CitationStylePlugin` 并注册到 `CitationStyleRegistry`。
- 新导出格式：实现 `ReportExporter` 并注册到 `ExporterRegistry`。
- 新匹配规则：集中在 `packages/core/src/matcher/`，纯函数、可单测。
