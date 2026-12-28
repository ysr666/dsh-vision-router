# Changelog

每个版本的中英双语发布说明（GitHub Release 工作流从这里取对应版本的段落，发布前必须先写好本节）｜
Bilingual (Chinese + English) release notes for every version — the GitHub Release workflow pulls the matching section from this file, so it must be filled in before tagging.

## Unreleased

## v3.8.2

### Model catalog and Settings / 模型目录与设置

- [#1035](https://github.com/ysr666/dsh-vision-router/pull/1035): Preserve accepted model identifiers exactly in live discovery and cache; reject unsupported identifiers rather than truncating or trimming them into different model IDs. / 实时发现与缓存原样保留合法模型标识，跳过超出限制的标识，不通过截断或去除空白伪造新 ID。
- [#1037](https://github.com/ysr666/dsh-vision-router/pull/1037), [#1038](https://github.com/ysr666/dsh-vision-router/pull/1038): Count enumerated models separately from manual-entry placeholders in diagnostics and expose localized labels on advanced numeric controls. / 诊断统计真实枚举模型，不把手工输入占位项计作可选模型；为高级设置数字控件提供本地化无障碍标签。
- [#1036](https://github.com/ysr666/dsh-vision-router/pull/1036), [#1042](https://github.com/ysr666/dsh-vision-router/pull/1042): Refine catalog refresh test isolation and add real Host/Chromium checks of the visible five-stage directory: initial, partial provider failure, changed, successful empty, and recovery. Both changes are test-only; no claim of a new production fix. / 优化目录刷新测试隔离，并新增真实 Host/Chromium 五态目录界面验收：初始、部分供应源失败、目录变化、成功空目录、恢复；两项仅修改测试，不宣称另有产品根修。

### Visual evidence and benchmark reliability / 视觉证据与测评可靠性

- [#1039](https://github.com/ysr666/dsh-vision-router/pull/1039): Map integer grounding-frame boundaries to exact source-pixel edges, avoiding a one-pixel rounding halo. / 将整数定位框边界映射到原图像素精确边界，避免浮点误差造成的单像素外溢。
- [#1040](https://github.com/ysr666/dsh-vision-router/pull/1040): Keep bounded OCR/image-description text valid at Unicode scalar boundaries; compare cached CR/LF variants without rewriting committed evidence or v1 identities. / 图像描述和 OCR 证据截断时保留完整 Unicode 字符，并比较缓存换行变体而不重写已提交证据或 v1 身份。
- [#1041](https://github.com/ysr666/dsh-vision-router/pull/1041): Assemble complete visible benchmark text from ordered blocks, including final snapshots and older anonymous fragments, without counting reasoning or weakening stream-completion checks. / 按文本块顺序汇总测评完整可见答案，包括终态快照与旧适配器匿名分片，不计入推理内容，不放宽流终态验收。

## v3.8.1

### Host compatibility and reliability / Host 兼容与可靠性

- [#1033](https://github.com/ysr666/dsh-vision-router/pull/1033): Admit the bounded DSH 0.4.0 version family, with exact 0.4.0-alpha.2 qualification. The existing minimum and recommended Host, DVR Node and optional OCR resource versions are unchanged. Admission of a future build does not constitute its qualification. / 支持有明确上界的 DSH 0.4.0 版本系列，验收确切的 0.4.0-alpha.2；保留最低及推荐 Host、DVR Node 与可选 OCR 资源版本，准入不等于未来构建均已验收。
- [#1030](https://github.com/ysr666/dsh-vision-router/pull/1030), [#1031](https://github.com/ysr666/dsh-vision-router/pull/1031): Improve artifact replacement, description-stream completion and compatible visual result handling, and require actual benchmark completion before publishing a result. / 改进产物替换、描述流终态与兼容视觉结果处理，并在测评实际完成后才发布结果。
- [#1032](https://github.com/ysr666/dsh-vision-router/pull/1032): Make manual and background benchmark progress and bilingual status text consistent. / 统一手动与后台测评进度、双语状态提示。
- [#1026](https://github.com/ysr666/dsh-vision-router/pull/1026), [#1027](https://github.com/ysr666/dsh-vision-router/pull/1027): Improve transport completion and maintenance lifecycle reliability. / 改进传输结束与维护生命周期的可靠性。

### Previously merged reliability fixes / 已合入的可靠性修复

- Harden grounding and visual evidence: reject ambiguous duplicate model coordinates, missing crop coordinates and detections consisting only of letterbox padding; use one structured-description evidence contract and accept valid native OCR and sparse rounded pixel differences. Align small-image pixel-diff grid boundaries with the streaming path. / 加固视觉定位与证据：拒绝重复坐标、缺失裁剪坐标及仅落在填充区的检测；统一结构化描述有效证据规则，识别有效原生 OCR 和少量像素差异，统一小图与流式像素比较网格边界。
- Preserve full-page OCR evidence when refinement misses observed regions, flag and retain potentially duplicate long-screenshot overlap, reject repeatedly oversized hallucinated chunks, and reject non-regular native OCR archive inputs without blocking on POSIX FIFOs. / 原生 OCR 局部复读无法覆盖整页已观察区域时保留整页证据；长截图重叠的潜在重复文字予以保留并提示，拒绝重复超长的疑似幻觉分片，避免 POSIX FIFO 非普通文件阻塞 OCR 安装。

- Preserve exact opaque Host Session identity without trimming, including delegated policy provenance. A legacy normalized alias is not proof of a padded Session's permission or absence; only explicit authority can write its own independent policy. / 会话身份和委托来源保留宿主提供的原样字符串，不再执行 trim。旧归一化键不能证明带空白会话的权限或记录不存在，需由明确权限写入独立策略。

- [#1023](https://github.com/ysr666/dsh-vision-router/issues/1023): Preserve image-history projection and durable Session Vision policy for Host Session IDs that contain characters not allowed in JSON per-record storage keys (for example IM bridge sessions). Keep existing raw rows readable, isolate newly encoded keys in their own table, and refuse conflicting records instead of guessing permission or history. / 修复宿主会话 ID 含 JSON per-record 存储键不允许的字符（例如 IM 桥接会话）时，图像历史投影和 Session Vision 策略持久化失败的问题；保留既有原始键记录，独立存储新编码键，拒绝冲突记录，不猜测权限或历史格式。
- Keep quoted credentials out of shareable diagnostics and log output, reject invalid `/models` replies rather than reporting a healthy backend, and probe configured local backends without waiting on unrelated Host model metadata. / 修复日志及诊断中带引号的凭据脱敏、无效模型目录被误报连接正常，以及本地连接测试等待无关宿主模型元数据的问题。

- Keep nested model capability diagnostics limited to public metadata, invalidate stale connection verdicts after configuration/catalog changes, and bound Settings discovery through response-body consumption. / 限制模型能力诊断公开字段、配置或目录变化后使旧连接诊断失效，并贯穿响应体读取限制设置页目录请求时长。

## v3.8.0

### New features / 新功能

- [#1015](https://github.com/ysr666/dsh-vision-router/pull/1015): Add `vision_read_pixels`, which samples exact decoded sRGB RGBA 8-bit values from an authorized currently projected user image in stored-raster coordinates, without resizing or another vision-model request. It reuses Host attachment access, rechecks Session authorization, and bounds sampling resources and cancellation. / 新增 `vision_read_pixels`，在当前会话有权读取的用户图片中按原栅格坐标精确采样解码后的 sRGB RGBA 8 位像素值，不缩放，也不额外调用视觉模型。复用 Host 附件读取权限，重新校验会话授权，并限制采样资源及取消边界。

### Host compatibility and reliability / Host 兼容与可靠性

- [#1016](https://github.com/ysr666/dsh-vision-router/pull/1016): Qualify the exact DSH 0.3.0-rc.5 current Host and repair Session-scoped authorization for its nested Inbox queues and model-step tool snapshot. Preserve explicit Vision activation, native image/text route restoration and cross-session isolation. / 验收确切的 DSH 0.3.0-rc.5 当前 Host，修复嵌套 Inbox 队列和模型步骤工具快照下的会话级识图授权，保留显式识图选择、原生图片与文本路由恢复及跨会话隔离。
- [#1017](https://github.com/ysr666/dsh-vision-router/pull/1017): Admit exactly DSH 0.4.0-alpha.1 in addition to the existing supported Host window. This does not admit other 0.4 releases or change the minimum/recommended Host or DVR Node floor. / 在既有 Host 支持范围上仅新增 DSH 0.4.0-alpha.1 的准入，不准入其他 0.4 版本，不改变最低及推荐 Host 或 DVR Node 下限。
- [#1018](https://github.com/ysr666/dsh-vision-router/pull/1018): Clarify and test the existing managed-child authorization boundary. Automatic parent-to-child DVR Vision inheritance requires the public exact runtime ownership contract; hosts without it, including 0.3.0-rc.5 and 0.4.0-alpha.1, do not automatically grant Vision to a fresh child. Authorized child-local choices remain independent and can persist across cold resume where supported. Native image input and Host permissions are unchanged. / 明确并测试既有子智能体授权边界。自动继承依赖 Host 公开的确切运行时归属契约；不提供该契约的 Host（含 0.3.0-rc.5 与 0.4.0-alpha.1）不会让新子智能体自动取得父会话的识图权限。在 Host 支持控制的情况下，授权用户仍可单独选择子会话识图并保留冷恢复策略。模型原生图片能力和 Host 权限不变。

### Local-model controls and runtime stability / 本地模型控制与运行稳定性

- [#1019](https://github.com/ysr666/dsh-vision-router/pull/1019): Expose the existing `localOllama.autoWarmup` switch in Advanced connection settings. Disabling it leaves on-demand inference and post-success residency renewal available. Replace the retired Doctor instruction with a copyable report of active settings and observed status, with sanitized support guidance; it is not a full runtime diagnosis. / 在高级连接设置中提供既有 `localOllama.autoWarmup` 开关，关闭预热不影响按需推理及成功调用后的驻留续期。将退役的 Doctor 指令替换为可复制的生效设置、已观察状态与脱敏反馈提示，不冒充完整运行时诊断。
- [#1020](https://github.com/ysr666/dsh-vision-router/pull/1020): Scope speculative image-step Ollama prewarming to the frozen Session Vision decision and prepared route. When Vision is OFF, no speculative warmup occurs unless an explicitly selected DVR-owned Ollama route needs it. Keep existing startup/settings warmup, opt-out and on-demand inference. Bound pending pixel reads separately (two operations, 40 MiB declared bytes total and 20 MiB each); refuse additional reads before storage access, discard cancelled late data, hold the lease until the actual read settles. This is admission control, not a hard process memory or VRAM guarantee. / 图片步骤的推测性预热遵循冻结的会话识图决策及已准备好的路由；识图关闭且无显式选中的 DVR 自有 Ollama 路由需求时不主动预热。保留全局启动/设置预热、关闭选项及按需推理。待完成像素附件读取单独限流（两项、声明总量 40 MiB、单项 20 MiB），额外请求在存储读取前拒绝，丢弃取消后的迟到结果，实际读取结束才释放名额。这是准入边界，不是进程内存或显存硬上限保证。
- [#1021](https://github.com/ysr666/dsh-vision-router/pull/1021): Display actual PP-OCRv6 download bytes and approved archive size, mirror-retry reset, verification and installation stages. Existing local-only status polling is lightweight and read-only, handles timeouts and unmount, and does not repeat download/install requests or replace archive-integrity checks. Download completion is not installation success. / 显示 PP-OCRv6 实际下载字节与审核归档总量、镜像重试重新计数以及校验和安装阶段。复用既有本地状态查询进行轻量只读轮询，处理超时与设置页卸载，不重复下载或安装请求，不改变归档完整性校验。下载完成不等于安装成功。

### Evidence and limits / 验收与边界

- PR #1021 passed eight workflows, 62 checks and two intentional skips; actual macOS ARM64 and Windows x64 Desktop/Electron UI acceptance verified exact streamed byte counts, mirror reset, corrupt-archive rejection, retry, verified installation, ncnn OCR, and GUI removal. Separate actual public-registry downloads also passed on both platforms. Main `353f56b7` passed all five push workflows (43 checks, three intentional skips). / #1021 的八项工作流通过（62 项成功、两项预期跳过）；macOS ARM64 和 Windows x64 真实 Desktop/Electron 界面验证精确流式字节数、镜像计数重置、坏包拒绝、重试、校验安装、ncnn 识别及界面卸载；两平台也分别通过实际公网 npm 下载。主干 `353f56b7` 的五项 push 工作流通过（43 项成功、三项预期跳过）。
- The release contains exact raster sampling, not the experimental evidence-readback tool. The earlier combined-candidate diagnostic A/B was not a paid-model rerun of the narrowed release; no general accuracy, latency, or cost improvement is claimed. See #1015 for its distinct offline and real-Host evidence. / 本版仅发布精确像素采样，不包含实验性的证据回读工具。此前组合候选的诊断 A/B 并非本版收窄实现的付费模型复测，不宣称通用准确率、耗时或费用提升；独立离线及真实 Host 验证见 #1015。
- Host admission is `>=0.2.1-rc.5 <0.3.1-0 || =0.4.0-alpha.1`; DVR Node.js stays `>=24.9.0`, and optional native OCR resources stay at 1.0.0. Exact Host acceptance is distinct from a guarantee for every published or signed Desktop build. / Host 准入为 `>=0.2.1-rc.5 <0.3.1-0 || =0.4.0-alpha.1`，DVR Node.js 仍为 `>=24.9.0`，可选原生 OCR 资源仍为 1.0.0。确切 Host 验收不等于对所有已发布或签名桌面构建的保证。
- The default cloud vision chain can transmit images; use strict local-only settings for sensitive material. Existing MIT grants, prior external contributions and the documented MITNC licensing scope remain unchanged. / 默认云端识图链路可能传输图像，敏感内容请使用严格纯本地设置。既有 MIT 授权、旧外部贡献和已记录的 MITNC 许可范围均不改变。

## v3.7.0

- Licensing policy: existing MIT grants and earlier external contributions keep their terms. Shirui Ye additionally offers his own rights-held existing originals under MITNC-1.0, without replacing MIT. Future new originals follow the documented scope. / 既有 MIT 授权及旧外部贡献原条款不变；叶石瑞对本人持权的旧原创另行提供 MITNC-1.0，不替代 MIT；后续新增原创适用新贡献规则。

### Fixes / 修复

- #1009 / #1013: Supply both legacy and current image-target fields on DVR-owned compatibility adapters. Existing explicit adapter methods retain authority. / DVR 自有适配器同时补齐旧版与新版图像目标字段；显式适配器方法不变。
- #1003 / #1012: Preserve supported native Chain request controls, and preserve explicit stop sequences even when no hard output cap is supplied. Unsupported cases use the existing refusal or fallback rules; opaque adapters do not guarantee every sampling field. / 修复原生 Chain 参数传递，无显式输出上限时也保留停止序列。不支持的情况按现有规则拒绝或回退；不承诺不透明适配器保留所有采样字段。
- #1010 / #1011: Cancel local image preparation before dispatch and avoid splitting complete tool exchanges during context trimming. / 取消后不继续发出本地图像请求；裁剪上下文不拆散工具调用与结果。
- #999 / #1008: Retire legacy configurable-provider aliases without removing compatibility routes; prepare private local execution behind default-off internal controls. / 退役旧配置别名，保留兼容路由；私有本地执行仍默认关闭。
- #1006: Add `localOllama.autoWarmup`, enabled by default. Set it to `false` to disable proactive warmup without disabling on-demand vision. / 新增 `localOllama.autoWarmup`，默认开启；设为 `false` 仅关闭主动预热，不影响按需视觉调用。
- #997 / #1001: Update the security scanner action and semver dependency. / 更新安全扫描 action 和 semver 依赖。

### Evidence and limits / 验收与边界

- Qualification of base main `d27b05f`: six push workflows passed, and the dependency PR passed all 11 workflows including the minimum Host Chromium path. Fixed Host and Windows source Desktop verified key adapter and replay behavior. / 主线基准六项检查通过；依赖 PR 的 11 项检查通过，包括最低版 Host 的 Chromium。固定 Host 和 Windows 源码 Desktop 验证了关键适配器及回放行为。
- Exact signed Desktop Welcome and historical rc.2 coverage are not claimed. A four-case Account Flash High paired pilot scored 4/4 per arm; it is not a general quality, latency or cost guarantee. / 不宣称已验签名 Desktop Welcome 或历史 rc.2 全矩阵；Account Flash High 四组探索性对照均为 4/4，不代表通用效果、延迟或费用结论。
- Host admission remains `>=0.2.1-rc.5 <0.3.1-0` and DVR Node.js remains `>=24.9.0`; no OCR resource release. / Host 与 DVR Node 准入范围不变，不发布 OCR 资源更新。

## v3.6.2

### Fixes / 修复

- **#991 / #988 — OpenCode Go:** Recognize both official gateway paths, require the exact HTTPS origin without userinfo, preserve native session headers and isolate per-session affinity. The original reporter independently confirmed that changing the DVR path match restored operation in their environment. / 兼容新旧官方网关路径，限定 HTTPS 来源，保留原生会话头和真实会话隔离；反馈者已独立验证路径修复可恢复运行。
- **#992 — dependency security:** Raise puppeteer-core minimum to 25.19.0 (same major), whose ws minimum is 8.23.0; the source lock resolves ws 8.23.1. Addresses [GHSA-37g9-w4hg-h9qr / CVE-2026-140009](https://github.com/advisories/GHSA-37g9-w4hg-h9qr). Existing installations must update their actual dependency tree; the new manifest does not retroactively repair old packages. / 提高 Puppeteer 同大版本依赖下限，锁定 ws 8.23.1，修复内存耗尽漏洞；旧安装仍需实际升级。
- **#990 — engineering security:** Validate and read bounded evidence files through one handle, restore the exact verified CI artifact bytes, pin reviewed development Host source and disable OCR setup caches. This is not a claim that all CodeQL or Scorecard alerts are closed. / 加固文件读取、产物完整性、开发 Host 固定版本和 OCR CI 缓存信任边界，不宣称扫描告警全部关闭。
- **#989 — Host compatibility:** Correct floating-channel Canary runner Node requirements and preserve RC.1 qualification evidence without adding a permanent RC-specific gate. No product compatibility branch or Host recommendation change. / 修正 Canary 运行环境并保留 RC.1 验收证据，不新增永久版本专用 Gate，不改变推荐 Host。
- **#994 — CI trust-boundary convergence:** Retire the obsolete #862 label-triggered OCR export bridge, bind native OCR verification to the event's exact source revision, and reject cross-ref runtime replay. Keep explicit owner-authorized manual export (not publication), consolidate minimum Host impact classification into protected CI, and retain all required native/Host acceptance jobs. No runtime or OCR resource changes. / 退役 #862 历史标签触发导出通道，将原生 OCR 验收绑定到事件对应的精确源码，拒绝跨 ref 回放；保留显式授权的手动导出（非发布），统一由受保护 CI 负责最低 Host 影响分类，保留全部必要的原生 OCR 与 Host 验收，不改变运行时或 OCR 资源。

### Evidence and boundaries / 验收证据与边界

- Integrated candidate `7abc53b0ad21f56c78edeef617e8b931ffdf29a2` passed 15/15 workflows, including [main CI](https://github.com/ysr666/dsh-vision-router/actions/runs/49001786272), [Alpha Host](https://github.com/ysr666/dsh-vision-router/actions/runs/49001786094), [Browser](https://github.com/ysr666/dsh-vision-router/actions/runs/49001786027), and [channel Canary](https://github.com/ysr666/dsh-vision-router/actions/runs/49001786053). Squash merged as `c84766ca7836d241fe95ff99173467d83db911db`. / 集成源码候选 15 项工作流全部通过，正式发布候选仍需独立验收。
- Security follow-up [#994](https://github.com/ysr666/dsh-vision-router/pull/994) passed 7/7 workflows on `6728684dcbd31e7021bbe88113aa5a2125084113` ([CI](https://github.com/ysr666/dsh-vision-router/actions/runs/49054350821)) and merged as `29adb9bcf65f9f1362159c22bd44755f14af1261`. The subsequent release-preparation candidate `7115aba0766513047a7fec411948fdfd6cef62fe` passed 13/13 workflows ([CI](https://github.com/ysr666/dsh-vision-router/actions/runs/49083128925), [Alpha Host](https://github.com/ysr666/dsh-vision-router/actions/runs/49083128792)). The observed post-fix security page showed 3 remaining code-scanning alerts, down from 23, and no open Dependabot alert, down from 1. Remaining findings #160, #184 and #108 were reviewed; see the [security audit](https://github.com/ysr666/dsh-vision-router/blob/29adb9bcf65f9f1362159c22bd44755f14af1261/docs/architecture/remaining-security-findings-2026-12-13.md). These are dated observations, not a claim of zero vulnerabilities or proof of publication. / #994 安全治理候选 7 项工作流全部通过，后续发版准备候选 13 项工作流全部通过。修复后观察到代码扫描告警由 23 降至 3、Dependabot 开放告警由 1 降至 0；剩余三项已审查。这是阶段性扫描证据，不代表零漏洞或正式包已发布。
- [RC.1 qualification](https://github.com/ysr666/dsh-vision-router/actions/runs/48979448858) passed six jobs on the earlier unchanged 3.6.1 product-source candidate, not a direct registry-tarball or every physical-device test. Minimum/recommended Host, DVR Node floor, privacy boundaries, and optional OCR resources remain unchanged. No native OCR release. / RC.1 六项真实 Host 验收对应此前 3.6.1 源码候选，不等于正式 npm 包或所有实机验收；最低和推荐 Host、DVR Node 下限、隐私及原生 OCR 资源版本不变。
- No live provider cache, comprehensive security clearance or user-specific device claim. / 不宣称真实付费供应商缓存命中、全量安全告警清零或所有用户实机通过。

## v3.6.1

### Compatibility and correctness / 兼容性与正确性

- **#985 / #986 — DSH 0.3.0 release train:** Declare `>=0.2.1-rc.5 <0.3.1-0` with the existing legacy optional peer guard. All 0.3.0 prereleases (including Alpha, Beta and RC) and final 0.3.0 are admitted by the supported Host evaluator; 0.3.1 prereleases and later remain excluded. DSH 0.3.0-alpha.1 has actual qualification evidence; future versions are not pre-certified. / 准入覆盖 DSH 0.3.0 全部预发布及正式版，不包含 0.3.1 及后续版本；保留旧 Host 拒绝保护。已实测 0.3.0-alpha.1，不预先认证未来版本。
- **#984 (fixes #983) — explicit Twin routes:** Preserve explicitly configured twin registration through source startup and reload, refresh live metadata atomically, and report missing source adapters without fallback dispatch. Auto-only twins remain tied to live topology. / 修复显式 Twin 路由在源启动、重载时的注册及元数据刷新；源适配器缺失时明确报错，不越权回退。自动 Twin 仍跟随实际拓扑。
- **#986 — offline recovery:** Finish retirement of legacy Doctor internals and its unused private `/_dsh/vision-router/host-capabilities` HTTP endpoint. Keep explicit profile/Session recovery and read-only preflight; scope scan-all writes to DVR-relevant profiles, and stop using shared historical Settings logs as a repair verdict. / 完成 Doctor 内部及旧私有 HTTP 端点退役；保留显式恢复与只读预检，批量修复不再修改无关 Profile，历史日志不再决定恢复结果。

### Qualification and boundaries / 验收及边界

- Reviewed PR #986 head `2ba33e3f8fb3284b9b5fc1cea24ac4918acaab98`: 16/16 workflows passed, main CI 38 passed and one policy skip, exact Alpha Host 6/6 and published-channel Canary 5/5. [Main CI](https://github.com/ysr666/dsh-vision-router/actions/runs/48821082022), [exact Alpha](https://github.com/ysr666/dsh-vision-router/actions/runs/48821081803), [channel Canary](https://github.com/ysr666/dsh-vision-router/actions/runs/48821081805), [Alpha Canary](https://github.com/ysr666/dsh-vision-router/actions/runs/48821081859). / #986 候选源码的 16 项工作流通过，主 CI 38 通过、1 按策略跳过，Alpha 专项 6/6，发布渠道 5/5。上述证据对应具体候选，不等于新版本包已发布。
- Minimum DVR Node remains 24.9.0; DSH 0.3.0-alpha.1 itself requires `^24.22.3 || >=26.13.1`. Host minimum and recommendation remain 0.2.1-rc.5 and 0.2.2-rc.1 respectively. Chat Mode and account import were not separately end-to-end qualified; reporter-specific Windows/ModelScope retest for #983 remains outstanding. / DVR Node 下限、Host 最低及推荐版本不变；上游自身 Node 要求独立。聊天模式、账号历史导入未单独端到端验收；#983 报告者实际 Windows/ModelScope 环境仍未复测。
- Existing privacy boundaries, explicit update confirmation and optional native OCR resource versions remain unchanged. Default cloud vision can transmit images; use strict local-only settings for sensitive material. Back up before upgrading; verify the target reader before downgrading. No native OCR resource release. / 保留隐私边界、显式更新确认和可选原生 OCR 资源版本；默认云端识图可能传图，敏感场景使用严格纯本地配置；升级前备份、降级前核对会话读取能力。不重新发布原生 OCR 资源。

## v3.6.0

### User-facing improvements / 用户可感知改进

- **Native Settings:** Consolidated the Settings interface into its package-owned native component, with model discovery, backend diagnostics, explicit capability checks, grounding benchmark evidence, and lifecycle-safe cancellation. Removed obsolete duplicate decorators and unreachable Settings implementations. / 将设置页归并到插件原生组件，改善模型发现、后端诊断、能力检查、定位基准证据及取消操作，移除废弃的重复设置实现。
- **Desktop Settings and model setup (#981):** Use palette-aware native modal surfaces, a shared per-section save dock, consistent disclosure controls, and a picker that delegates new model setup to DSH Settings → Models instead of accepting arbitrary IDs. Preserve explicit save, privacy and local-backend boundaries. Remove idle guide scroll scheduling. / 统一原生弹窗主题、分区保存栏与折叠入口；添加模型时前往 DSH 原生模型设置，不再手填任意 ID；保留显式保存、隐私及本地连接边界，清理空闲引导滚动调度。
- **Host adapter benchmarking (#981):** Inherit Host model/connection output budgets; explicitly disable reasoning only for `deepseek-account/deepseek-flash` in the benchmark. Retain strict visual proof, direct HTTP budget policy and existing authorization. / DSH Adapter 测评继承 Host 输出预算，仅该 Flash 路由的测评显式关闭思考；保留严格视觉证据、直连 HTTP 预算与原授权规则。
- **Image and Session efficiency:** Reduced repeated image reads, hashing, delivery and history traversal; scope uploaded-image answer reuse to authorized sources and the active Session/Agent context. Preserve existing Session formats, native image authority and privacy policy. Optimize foreground extraction with connected horizontal spans while retaining the original pixel semantics. / 减少重复读图、哈希、传图及历史遍历；上传图片复用受来源授权及会话、Agent 上下文约束；保留既有会话格式和权限，优化前景提取且保持像素语义。
- **Update and maintenance safety:** Use verified ownership of the running DSH profile, avoid guessing an update target, and require affirmative user confirmation. Keep supported recovery and upgrade/downgrade checks. / 更新操作校验实际 DSH profile 归属，不猜测更新对象，要求明确确认，保留支持的修复和升降级检查。
- **Optional OCR (#972, #978):** Bounded progress-aware downloads, fixed integrity-checked mirror fallback for network failures, clearer diagnostics and explicit confirmation before removing plugin-owned files. Public resource identities remain 1.0.0; no automatic installation, native resource republishing, or removal of system OCR. / 支持进度感知的有界下载、网络故障时固定镜像兜底、明确诊断及卸载确认；资源包仍为 1.0.0，不自动安装、不重新发布原生资源、不卸载系统 OCR。

### Engineering and qualification / 工程与验收

- **#975, #976, #977:** Reduce duplicate runtime owners and build/test work; reuse only verified same-run Linux runtime artifacts and preserve independent required Host, Preview, OCR, security and compatibility obligations. Scope changes are classified from immutable trusted main evidence; incomplete evidence retains full verification. No measured end-to-end speedup or CI savings is asserted. / 收敛重复运行时实现与构建验收；仅复用同一 CI 运行中经核验的 Linux 产物，保留必要的 Host、Preview、OCR、安全和兼容性门槛；不宣称尚未量化的整体提速或 CI 节省。
- **#981 qualification:** Candidate `08785d0ab3c3f8723b91f6ddacf87605aa010937` passed 12/12 workflows. Current macOS Desktop captured 82 clean and 83 dirty Settings renderer frames with no detected blank or dropped-shell frames; the same-renderer native General control qualified with 34 frames and no shell dropout. Host Models navigation passed. Evidence: [CI 48089827814](https://github.com/ysr666/dsh-vision-router/actions/runs/48089827814). The maintainer authorized merge without repeating physical-device acceptance; the actual Mac/Wallpaper Engine and live Flash account remain unverified. These renderer captures are not a guarantee of physical-screen continuity. / 候选提交 12 项工作流通过；macOS 实际 Renderer 正常/待保存状态分别捕获 82/83 帧，未检测到白帧或浮层消失；同 Renderer 原生通用设置对照 34 帧有效，未见浮层消失；原生模型跳转通过。维护者授权免除本机复测作为合并门槛，物理 Mac、Wallpaper Engine 和真实 Flash 账户仍未复验，不能据此保证实际屏幕绝不闪白。
- Final source qualification: both Node test versions, packed API, supported Host families, Windows/macOS Desktop and real Chromium, including public OCR download, recognition, canceled removal and confirmed removal, passed at the audited source tree before this release metadata change. / 发布元数据修改前的源码验收覆盖两版 Node、打包 API、支持的 Host、Windows/macOS Desktop、真实 Chromium，以及公开 OCR 下载、识别、取消卸载及确认卸载。

### Compatibility and privacy / 兼容与隐私

- DSH >=0.2.1-rc.5 <0.3.0-0 and Node.js >=24.9.0 remain required. Back up before upgrading and verify the target reader before downgrading. / 兼容下限不变，升级前备份，降级前核对会话读取能力。
- Default cloud vision can transmit images. Strict local-only use requires the appropriate local vision and chat configuration. Native OCR is optional, and existing resource package identities remain unchanged. / 默认云端视觉可能传图；严格纯本地还需正确配置本地视觉及聊天模型。本地 OCR 非必装，资源包身份不变。
- Controlled Host and Desktop acceptance does not establish all user-specific configurations, mainland mirror connectivity, minimum-OS execution, live provider billing/cache hits, or complex OCR accuracy. / 已验收的 Host 与 Desktop 不代表所有用户配置、中国大陆镜像连通性、最低系统版本、实际供应商计费/缓存命中或复杂 OCR 准确率均已验证。

## v3.5.0

### Optional local OCR / 按需本地 OCR

- **#858 / #862:** PP-OCRv6/ncnn can now be downloaded and installed on demand from the Settings page on macOS ARM64 and Windows x64. The pinned platform-specific npm resources (1.0.0) are independently verified; offline import and safe uninstall remain available. No automatic download, no Python, and no modification to system OCR installations. / 两平台设置页可主动一键下载、安装、识别与卸载；固定资源包校验，保留离线导入，不强制安装，不修改系统组件。
- Harden native archive parsing, provenance, reproducibility, file ownership and damaged-install recovery. / 加强原生归档解析、来源校验、可复现构建及损坏安装清理。

### Session continuity and routing / 会话连续性与路由

- **#888 (#865):** Stable-v2 image projection by default only for verified fresh Sessions; retain historical/fork formats, original attachments and append-only evidence. Preserve Session reasoning/Vision authority, exact replay identity and avoid duplicate DVR dispatch. / 符合条件的新会话采用 stable-v2，保留旧会话与分叉格式、原图和追加式证据，修复会话权限、推理强度及重复调用问题。
- Preserve serialized prefixes on the qualified stock PTC path without weakening Vision OFF; no automatic conversion of Native Sessions and no universal cache-hit or billing claim. / 已验收的原生 PTC 路径保持历史前缀，不降低 OFF 权限、不自动转换 Native 会话、不保证实际计费节省。
- **#882 / #883 / #887 / #889 / #899:** Preserve official DeepSeek native image capability, authenticated Alpha Settings, safe reactive teardown, Vision click intent and unified model-directory presentation for stock and third-party consumers. / 修复官方 DeepSeek 原生图片、Alpha 设置鉴权、热重载、识图开关及第三方模型目录展示（含 Claude Style）。

### Startup and recovery / 启动与修复

- **#894 / #896 / #897:** Batch configuration reads, coalesce invalidation and defer unrelated provider discovery until Settings demand. / 批处理配置读取、合并失效事件、按需发现供应商。
- **#879:** Retire the general-purpose Doctor CLI and network health probes/reports. Keep explicit offline `repair`, `repair-sessions`, read-only `--check`, `upgrade-preflight`, and `downgrade-preflight`; retired Doctor invocations fail without mutation. / 退役旧综合 Doctor，保留独立修复、只读检查与升级/降级预检，旧命令不改动用户数据。
- **#887 (#877):** DVR activation repair is independent of the dshmarket post-update HTTP 500 defect. A market error may be a false failure after successful installation; check the actual version and restart. / DVR 激活故障已修复，市场更新后的误报仍需市场修复；核对实际安装版本并重启。

### Boundaries / 边界

- DSH >=0.2.1-rc.5 <0.3.0-0 and Node >=24.9.0 remain unchanged. Back up before upgrading; downgrade requires a compatible Session reader. Real provider-cache hits/billing, minimum-OS native execution and reporter-specific environments are not established. / 兼容下限不变；升级前备份，降级须核对会话读取能力。真实供应商缓存命中/计费、最低系统实机及原报告者环境不作保证。
- Cloud vision egress policy unchanged. Local OCR is opt-in, not a guarantee that an entire conversation is offline. / 云端传图规则不变，按需本地 OCR 不代表全链路离线。

## v3.4.0

### Opt-in local OCR / 按需本地 OCR
- **#856 — user-controlled, not automatically bundled:** Settings → Local & device → Optional local OCR now exposes separate status, install and uninstall controls for Tesseract and PP-OCRv6. No engine/model is installed automatically when the plugin itself is installed. / 新增设置页可选本地 OCR 的独立状态、安装与卸载操作；正常安装插件不额外下载本地 OCR。
- **System Tesseract reuse:** When a system `tesseract` has both `chi_sim` and `eng` language data, the plugin reuses it and disables duplicate installation. It never removes system packages. Otherwise the user may install a **plugin-private Tesseract.js 7.0.0/WASM** and pinned Chinese/English traineddata, with integrity-checked atomic installation, isolated bounded subprocess execution and owner-only uninstall. / 系统版中英文识别可用时不重复安装；否则可主动安装／卸载插件私有 WASM 和语言数据，不修改系统安装。
- **Owner-installed PP-OCRv6/ncnn:** On verified Mac ARM64 / Windows x64, users may select their own trusted local archive for SHA-pinned native installation and remove even a damaged owner-marked installation. **Public native OCR bundles are NOT cleared for redistribution**, so no public download is offered and npm includes no native worker or model weights. / 支持自备可信离线包导入、安全校验、卸载；未放行的原生包不公开下载或塞入 npm。
- **Fallback unchanged:** Without local engines, normal OCR continues through the already-authorized vision-model fallback. The default free cloud fallback can transmit image content unless strict local-only is enabled; neither installing a local engine nor this release changes that policy. / 两个本地引擎均为可选，未安装时维持原有视觉模型兜底及隐私边界。
- **Verification:** Final reviewed #856 head passed 14/14 workflows, 28/28 complete CI jobs and exact DSH Host/Alpha gates; real Mac and Windows temporary-profile Tesseract.js install → recognition → uninstall passed. Chinese sample `你好世界 123` was returned with spaces (`你 好 世界 123`) in the Mac isolated test, so do not promise perfect formatting. / 完整 CI、真实 Host、两平台私有安装／识别／卸载验收通过；中文排版仍可能存在空格。
- **Compatibility:** DSH >=0.2.1-rc.5 <0.3.0-0, Node.js >=24.9.0; no automatic profile migration, no new default local download. Back up, run read-only `doctor --upgrade-preflight`, keep v3.3.0 rollback. / 兼容窗口不变，升级前备份与预检。

## v3.2.1

### Settings and tracing / 设置与图形追踪
- **#823 / #828:** Restore native Settings bridge mount and local/authorized remote settings save/readback/reload, with authentication and redaction protections. / 恢复原生设置桥挂载、本地与授权远程设置读写及回读／重载，保留鉴权与脱敏。
- **#829:** Replace Potrace/Jimp tracing chain with pinned VTracer WASM Worker, audited third-party notices and output-quality tests; SVG geometry may change. / 用隔离的 VTracer WASM 替换 Potrace/Jimp，补齐许可与质量测试；SVG 形状可能变化。

### Exact Host acceptance and maintenance / 实机验收与维护
- **#830:** Pin and qualify DSH 0.2.2-rc.2 using real Session batch semantics, exact three-OS source, browser/Settings, macOS/Windows Desktop and candidate package install; independently diagnose old npm 3.2.0. / 对 RC2 的会话批量事件、三端 Host、浏览器及桌面、候选包安装完成精确验收。
- **#824 / #825:** Upgrade CodeQL SARIF and pnpm Action immutable pins across all relevant workflows. / 更新 CodeQL 与 pnpm Actions 不可变版本。

### Boundaries / 边界
- **Unchanged support floor:** DSH >=0.2.1-rc.5 <0.3.0-0; Node >=24.9.0. Earlier Host versions, including rc.3, remain unsupported. / 不恢复旧 Host 或 Node 支持；切勿强行绕过安装限制。
- The default cloud Vision fallback, local-only choices and profile migration policy are unchanged. Back up and use `doctor --upgrade-preflight` before upgrade. The Dataelem third-party Desktop generation installer has **not** been verified using the newly released package; removal of the Jimp dependency chain does not certify external installers. / 云端图片外发及 Profile 迁移策略不变，升级前预检与备份；第三方 Desktop 新包安装尚未独立验证。

## v3.2.0

### Supported Host / Node transition | Host 与 Node 支持窗口调整
- Require DSH >=0.2.1-rc.5 <0.3.0-0 and Node >=24.9.0; retire DSH 0.1.x / 0.2.0, earlier rc5 Hosts and Node 22 for **this** release. Existing v3.1.5 installations are unaffected until users opt in to upgrade. / 本版最低 DSH 0.2.1-rc.5、Node 24.9；旧 Host、旧 Node 22 不再受本版支持，未升级的 3.1.5 安装不会因此改变。
- Return Connection authentication and trustedHosts ownership to DSH. Preserve minimal webStartup/webServer ordering needed by unrelated third-party plugin RPC; remove private Host-ready integration. / 鉴权与可信主机配置交还 DSH，仅保留第三方 RPC 依赖的最小启动顺序，删除旧私有就绪接入。
- Preserve one optional DSH LLM peer to reject Host 0.2.0-rc.2, whose older admission ignores engines.dsh; strict pnpm installs pass with exact rc5 / rc1 Hosts. / 保留一个可选 LLM peer，避免旧 Host 忽略 engines.dsh 后误装新版；严格依赖安装在已测 Host 下通过。

### Runtime, diagnostics and release hardening | 运行、诊断和发布加固
- Carry forward v3.1.5 visual timeout, abort, routing and deep-tool mount fixes, with further 3.2 grounding and Desktop reliability regressions (#816, #819, #820). / 延续 3.1.5 的视觉超时、取消、路由与深度工具修复，并增加 3.2 定位及 Desktop 稳定性回归保护。
- Read-only `doctor --upgrade-preflight` fails closed for identified legacy profile hazards but never certifies every past Session or custom deployment. No automatic rewrite or deletion of user profile, history, Settings or attachments. / 只读升级预检对已知旧配置危险项阻断，但不担保所有历史数据及部署；不自动改写、删除用户配置、会话、设置或附件。
- Repair the previously failed release publish-channel gate by removing its `semver` dependency (#813), enforce standalone macOS/Windows CLI execution (#817), and retain exact tarball, OIDC, SHA and provenance verification. / 修复发布阶段缺失 semver 导致的失败，保证 macOS/Windows CLI 真正执行，并保留不可变包及来源证明门禁。

### Upgrade limits and known caveats | 升级边界与已知限制
- DSH persistence-reader defects may affect older permission/preset and subagent/descriptor records when migrating a historical profile to a new Host. Read-only target-Host acceptance and rollback are necessary; this plugin does **not** normalize Host-owned history. / 老旧会话的权限和子代理事件可能触发新版 DSH 持久化读取器问题；须单独做只读验证并保留回滚，插件不代修 Host 数据。
- Upstream DSH HMR/Fiber instability and raw JS/CSS field attribution remain separate upstream investigations. Related DVR-triggered defects have mitigation and regression coverage; do not claim unrelated Host defects fixed. / 上游 HMR/Fiber 与源码可见问题仍由上游独立跟进，插件缓解与回归测试不等于修复所有 Host 缺陷。
- The attempted `v3.2.0-rc.0` publication failed **before npm publish** (immutable candidate tag only); the repaired workflow is used directly for the stable `v3.2.0` release. / 此前 rc.0 仅创建源码 Tag，npm 未发布；本次正式版以修复后的受保护流程发布，不补发 RC。

## v3.1.5

### Visual runtime stability / 视觉运行时稳定性

- **#798:** Cancel noncooperative visual iterators in Vision Chain, direct `vision-http` and DVR-owned transparent adapters; bound abort cleanup and stop caching empty recognition. / 取消可中断不合作的视觉流并有界清理；空识图结果不再缓存为成功。
- **#799:** Preserve explicit Host/user abort without recording a provider timeout or poisoning turn memory/circuit breakers. / 主动取消不再误记为后端超时或污染本轮熔断状态。
- **#800:** Weighted timeout sharing across multi-backend image describe, visual OCR and whole-turn remote Vision Chain; preserve single-provider and text-only behavior. / 多视觉后端按权重共享超时预算，覆盖识图、视觉 OCR 与整轮视觉链。
- **#801:** Route picker-listed composite visual models to their live `vision-chain` and preserve images, rather than passing foreign model IDs to `deepseek-official`. / 注入的视觉复合模型正确进入视觉链，避免送入官方文本模型适配器。
- **#804:** Bound noncooperative HTTP vision fallback after repeated server failures, returning a structured result within the shared task budget. / 连续服务端故障后收紧不响应取消的 HTTP 视觉兜底时限，保证有界退出。
- **#805:** Classify unbranded HTTP 5xx errors consistently, including adapter text and nested error forms. / 统一识别适配器文本与嵌套异常中的非品牌化 HTTP 5xx。
- **#810:** Apply the same abort-safe bounded fallback to visual OCR, grounding, pixel diff and shared evidence helpers. / 将取消安全的超时回退扩展到 OCR、视觉定位、像素对比及证据辅助工具。
- **#809 (investigation #808):** Read the Core-owned deep-tool mount state for progressive `vision_activate` instead of inferring mount success from an i18n proxy that deferred Cordis Fibers can bypass. This fixes false “unavailable” status; reporter-specific Vision-ON `UNKNOWN_TOOL` remains unverified. / 渐进式视觉工具状态以 Core 挂载事实为准，不再依赖可能遗漏延迟注册的本地化代理；修复误报未挂载，但原反馈中的工具不可见场景仍待核实。

### Offline diagnostics / 离线诊断

- **#802 (closes #797):** Bounded read-only advisory for possible profile-local DSH Host core shadowing and third-party runtime Host-core dependencies; no automatic mutation or unverified attribution. Shareable reports only expose safe aggregate counts. / 离线 doctor 只读提示可疑核心依赖，不能据此认定真实覆盖；不擅自修改文件，分享报告只输出安全统计。

### Known limitations and compatibility / 已知限制与兼容性

- **#791 / #792 remain open:** Exact origin of the original 550/503 error and Windows startup raw JS/CSS screen is not verified; no claim of user-field recovery. / 用户现场 550/503 与 Windows 启动源码外露根因仍未确认。
- No change to Node/DSH support floors, public API, Settings schema, runtime dependencies, remote permissions or default cloud image-egress policy. / 不更改最低支持版本、接口、配置、依赖、权限或默认图片外发策略。

## v3.1.4

### Runtime stability and third-party plugin isolation / 运行稳定性与第三方插件隔离

- **#793:** Scope Vision Router's client index-script hardening to DVR-owned injection rows and tags; preserve other plugins' JavaScript instead of rewriting unrelated client source. / 将客户端入口脚本加固限定于 DVR 自己的注入行及标签，不再误改写其他插件的 JavaScript。
- **#794 (investigation #791):** Treat empty image descriptions as failed candidates and continue configured fallback instead of caching pseudo-success; preserve textless tool-call handoffs while isolating failed candidates' text and finish state. / 空识图结果不再被缓存成成功，按原有预算继续切换后端；保留合法工具调用交接，隔离失败候选模型的输出及终止状态。
- **#794:** Bound image-bearing whole-turn preflight and stream waits, including uncooperative adapters ignoring cancellation; emit a terminal failure instead of leaving the Agent pending indefinitely. The default tool-only path and legacy text-only behavior remain supported. / 为整轮识图的模型预检查、流式等待及不响应取消信号的适配器建立总时限，避免 Agent 永久等待；默认工具识图及旧版纯文本行为不变。

### Desktop and CI regression coverage / Desktop 与 CI 回归防护

- **#795 (investigation #792):** Fail the real Desktop E2E gate if bootstrap JS/CSS appears as visible document text, including script/style content exposed through a visible `<head>`; verify real Host injection boundaries. **This is a detection gate, not a proven field fix for #792.** / 防止 Desktop 中启动脚本或样式以可见正文形式外露，检测 `<head>` 误显示与 Host 注入边界。**此项仅为检测门禁，不能视为 #792 现场根因修复。**
- **#790:** Maintain upstream DSH latest-canary coverage and the Settings seam drift test; no runtime change. / 更新上游 canary 和 Settings 接缝回归测试，不改运行时代码。

### Known limitations / 已知限制

- **#791:** User-reported `550 → 503` error origin is not yet correlated with real provider/Host responses, even though related fallback and unbounded-wait defects were reproduced and fixed. / 用户实际 550、503 的来源仍待现场证据，虽然相关回退和无限等待缺陷已复现并修复。
- **#792:** Raw JS/CSS Desktop screenshot root cause and multi-plugin attribution remain unverified. Do not claim the issue closed. / Desktop 源码外露截图的实际触发原因及多插件归因仍未确认，不宣称问题已关闭。
- No Settings schema migration, new runtime dependency, broadened remote permissions, or change to Node/DSH support policy. No change to the privacy behavior of built-in free cloud fallbacks. / 不新增配置迁移、运行时依赖或远程权限，不变更 Node/DSH 支持政策及内置免费云端兜底的数据外发行为。

## v3.1.3

### DSH 0.2.2-rc.1 model routing / RC1 模型路由兼容

- #786 (fixes #787) moves optional image-turn model selection from the now-rejected late `agent/request` mutation to the supported, pre-step `agent.model.select()` boundary, while preserving legacy Host routing. / #786（修复 #787）把可选图片整轮分流提前到 RC1 支持的 `agent.model.select()` 时序，不再在已冻结模型的 `agent/request` 阶段切换，同时保留旧版 Host 兼容路径。
- Reverse text routing restores the original user-selected text model without overruling later manual selections. The **default tool-only** vision mode remains unchanged and mounts deep tools before RC1 tool admission. / 后续纯文本可回切用户原先的模型且不覆盖手动选择；**默认工具识图**模式不变，工具提前进入 RC1 许可快照。
- Real immutable-source RC1 Host Gate passed 6/6 across Windows/macOS/Linux, including Chromium and Desktop image→text E2E; queued/steer, manual model changes, offloaded images and failure-path tests were retained. / RC1 精确源码真实 Host 六项验收全过，包含三端、Chromium 与 Desktop 图片→文字往返；保留排队插话、手动切换、图片卸载及故障路径测试。

### Scanner maintenance / 安全扫描器维护

- #788 supersedes #785 by pinning HOL scanner Action v1.2.816 / plugin-scanner 3.59.0 to its immutable SHA, correcting the comment, and keeping the 90-point, fail-on-high gate unchanged. Current scanner score: 92/100, 0 critical/high, 1 medium. / #788 替代 #785，固定 HOL Action v1.2.816（Scanner 3.59.0）的不可变 SHA 并修正注释；90 分且高危阻断门槛不变，实测 92/100，0 严重/高危、1 中危。

### Compatibility and publication limits / 兼容性与发布边界

- DSH 0.2.2-rc.1 requires Node >=24.9; DVR still supports Node22 on earlier compatible Hosts. RC1 default model-switch compaction headroom (65,536 tokens) can block 32K-window destinations; configure model-specific Host policy or use default tool-only mode. Future 0.2.x variants are not implicitly verified. / RC1 本身要求 Node ≥24.9；旧 Host 的 DVR Node22 支持不变。RC1 默认切换模型压缩预留 65,536 token 会阻止 32K 上下文目标，需调整 Host 模型策略或保留默认工具模式；不将当前验收外推至后续 0.2.x。
- No breaking API, settings migration, support-floor rise or permission expansion. Formal publication requires release-commit tests, deterministic npm pack, protected tag and OIDC artifact/provenance checks. / 不破坏 API、不迁移设置、不抬高插件最低支持门槛、不扩大权限；正式发布须通过发布提交测试、可复现 npm 包、受保护 Tag 及 OIDC 来源证明与附件验收。

## v3.1.2

### Native plugin identity / 原生插件图标

- #783 ships the Vision Router icon for DSH Plugin Manager and newer Settings navigation with the native icon slot; Alpha.3 Chromium verifies its visible, decoded rendering. / 插件管理页及支持新插槽的设置导航显示专属 SVG；Alpha.3 浏览器核实显示与解码正常。
- DSH 0.2.1-rc.5 supports the Plugin Manager icon but retains the default Settings navigation glyph; Settings icon customization is verified on 0.2.2-alpha.3. / RC.5 只能显示新的插件管理图标，设置导航仍为默认图标；Alpha.3 已支持新导航图标。

### Upstream compatibility / 上游兼容

- #780 adjusts inherited image size normalization to Alpha.2 defaults without overriding customized constraints. #781 updates additive WebServer resource-route source assertions. / 适配 Alpha.2 的默认图片尺寸，保留自定义限制；更新 WebServer 资源路由源码契约。
- #779 and #782 pin reviewed Alpha.2 and Alpha.3 exact sources; Alpha.3 passed six real Host jobs across Linux/macOS/Windows, Windows Node22/24 and Chromium. / 固定 Alpha.2 与 Alpha.3 的不可变测试源码；Alpha.3 真实 Host 六项跨平台验证通过。

### Security, process, update automation / 安全、进程与自动更新

- #775 resolves the follow-redirects credential redirect advisory. #777 preserves promisified execFile.child for other Host plugins. / 修复依赖凭据重定向告警及其他 Host 插件进程句柄兼容问题。
- #778 fixes Alpha pin updater output and keeps changes in a non-workflow JSON file, without broadening Bot workflow permissions; automated PR creation still needs live validation. / 修复 Alpha Pin 自动更新脚本且不扩大 Bot 权限；自动建 PR 路径仍待真实验证。

### Publication and boundaries / 发布与支持边界

- Node/DSH minimum support, Session format, permissions and public API are unchanged. Candidate release status is not npm publication; only protected release checks establish publication. / Node、DSH 支持范围、会话格式、权限与公共 API 不变，只有受保护发布成功才算正式发布。

## v3.1.1

### Session tools and explicit image rejection / 会话工具与上游拒图

- #761 re-applies retained Agent Vision-OFF tool masks immediately after HMR/recompose; ON Agents remain ON. / 热重载后恢复已有 Agent 的识图关闭遮罩，不影响开启状态的会话。
- #762 resolves same-name tool shadows within the actual Agent scope, preserving unrelated Agent-local tools. / 按 Agent 作用域解析同名工具，避免误删其他插件提供的同名工具。
- #769 (fixes #768) recognizes explicit `not multimodal` image rejection and retries exactly once through the existing text bridge, without conflating image-size/format failures. / 识别明确的非多模态拒图错误，经现有文本桥重试一次，不将图片尺寸或格式错误误判为纯文本模型。

### Build and upstream compatibility / 构建与上游兼容

- #772 (fixes #771) resolves cross-copy Zod type incompatibility at the Storage Domain boundary; runtime validation and storage format remain unchanged. #773 adds a pinned RC3 mixed-Zod source-build gate. / 修复 Host 与插件 Zod 次版本不同引起的编译错误，不改变运行时持久化；新增精确 RC3 回归门禁。
- #763 adds true Agent-scoped Vision tool visibility regression coverage; #770 qualifies DSH 0.2.1-rc.5 exact source, Windows Node 22/24, macOS/Linux, Chromium and upstream reasoning display. / 补充 Agent 实际工具可见性回归测试，并验收 RC5 精确源码、三端真实 Host 和推理展示。
- #764 clarifies Vision tool access; #767 hardens alpha tool-executor acceptance; #765 and #766 update pinned CI security actions. / 澄清识图工具访问条件，增强 Alpha 执行器验收并更新安全 CI Action。

### Known limits and publication / 已知边界与发布

- No new Node/DSH support floor, API breaking change, Host permission, Session migration or global tool-access bypass. / 不抬高 Node/DSH 最低支持版本、不破坏公共 API、不增加 Host 权限、不迁移 Session，也不绕过工具作用域。
- #768 is fixed in source but the original account's live CodeArts gateway was not re-tested. #759 was closed as not-planned, NOT fixed: the original 34-bundle Windows Vision-ON failure was not established. / #768 的代码已修，但未使用报告用户的账号复测 CodeArts 网关；#759 是证据不足后归档，不是已修复。
- The v3.1.1 candidate is not a published package until full candidate CI, reproducible pack, OIDC provenance and immutable release tag verification pass the protected workflow. / 候选版只有通过正常 CI、可复现包体、OIDC 来源证明和受保护标签流程后才能宣称正式发布。

## v3.1.0

### Easier vision setup and understandable cloud privacy / 简化识图配置与云端隐私提醒

- #754: detect explicit text-only Host declarations; guide the user to DSH image-input settings and Recheck, without automatically editing Host metadata. / 在 DSH 明确声明纯文本时提示到模型设置开启图片输入并重新检测，不自动改写 Host 设置。
- #756: show clear Local-only vision → Save steps to prevent Vision Router image uploads, and offer a reversible browser-local “Do not remind again” display preference. Unsaved privacy toggles never claim protection is active. / 明确说明本地视觉开关及保存操作，新增可随时恢复的浏览器「不再提醒」，未保存开关不误报隐私状态。
- Local vision does not guarantee derived text stays offline if the chat model is cloud-based; use a local chat model for fully local handling. / 本地识图不意味着云端聊天模型拿不到识图结果文字；完全本地需同时选本地聊天模型。

### Compatibility, transport and supply chain / 兼容、传输与供应链

- #751 qualifies DSH 0.2.1-rc.3 with exact-source and real-Host checks. / 通过精确源码与真实 Host 门禁验收 DSH 0.2.1-rc.3。
- #745, #747, #748, #750 tighten HTTP/token-ceiling handling, official routes and trusted capability hints. #746 returns vendor catalog ownership to DSH while keeping the Web sidecar. / 修正部分 HTTP 限额解析、官方路由、模型可信提示，供应商目录归还 DSH，保留 Web sidecar。
- #740 improves the safe doctor issue template; #752 and #753 lock patched `follow-redirects@1.16.1` and `zod@4.6.6`. / 优化 doctor Issue 模板，锁定修复后的两个依赖版本。
- #758 updates undici and puppeteer-core within supported majors, removes vulnerable transitive Zod 3, raises the direct Zod minimum to 4.6.6, and passes a production audit against the official npm registry on the combined release candidate. / 更新 Undici 和 Puppeteer 的同大版本安全修复，清除旧 Zod 3 传递依赖，提高直接 Zod 最低版本；合并预演版本的官方 npm 生产审计未发现已知漏洞。
- No planned minimum Node/DSH increase, settings migration, Host privilege increase or public API breaking change. Publication is verified separately through the protected release workflow. / 不抬高最低兼容窗口，不新增配置迁移或 Host 权限。正式可安装版本以发布工作流与 npm 核验为准。


## v3.0.5

### Successful vision continuation / 修复识图成功后助手空输出

- Fix #727: after a successful `vision_describe`, the model now continues to its visible answer rather than treating the injected guidance as a new real user turn. Original producer fix contributed by @kevindawn11-hash (#728; exact authored commit `14c67c7` preserved via #733); #731 preserves the valid `notice` form and `summary` through Session V3/V4 attribution normalization without passing through arbitrary source metadata.
- 修复 #727：`vision_describe` 成功后，注入的纪律提示不再被当成真实用户插话而中断当前回合，助手可以继续生成可见正文。生产者补丁来自 @kevindawn11-hash（原始 #728 提交 `14c67c7` 经 #733 保留并合并）；#731 同时保障 Session V3/V4 消息归属归一化不会丢失合法的 `notice/summary`，其他来源字段仍严格过滤。
- Verification / 验证：#731 final-head 23/23 and #733 final-head 22/22 workflows passed; trusted combined #732 23/23 also exercised a real Desktop PNG → `vision_describe` → rendered assistant reply. These validate the source change, **not a published npm 3.0.5 installation** / 以上是源码及真实 Host 自动化验收，**不是已发布的 npm 3.0.5 实装证明**。

### Latest alpha canary contract / 最新 Alpha Canary 合同

- #730 fixes the canary's DSH JSONL persistence plugin namespace/default import mismatch; the published-alpha lifecycle passes on Node 22/24. Only the CI test harness and workflow triggering changed, not the installed DVR runtime.
- #730 修复最新 DSH Alpha 的 JSONL 持久化插件命名空间/default 导出装载不匹配问题，Node 22/24 Alpha 生命周期验证通过；仅影响兼容测试脚本与触发器，不改 DVR 产品运行时。

### Critical clean-profile activation fix / 修复可选依赖导致的启动故障

- Fix #719: remove two unused eager imports of optional DSH peers that could make DVR 3.0.4 fail with `ERR_MODULE_NOT_FOUND` during module load, preventing Desktop activation. Original contribution from @m4ku1337 (#720), integrated through #722 with isolated activation-entry, missing-peer and negative-control tests.
- 修复 #719：删除两条未使用的可选 DSH 依赖顶层导入，避免正常未安装可选依赖的用户在加载插件时遭遇 `ERR_MODULE_NOT_FOUND`，甚至阻断 Desktop 启动。原始贡献来自 @m4ku1337（#720），经 #722 完整 CI 验收后合并。

### OVH vision request safety / OVH 视觉请求体保护

- #723 enforces the official OVHcloud VLM **10 MB total JSON request** limit on the final outgoing wire, rejecting oversized image batches locally with `INVALID_REQUEST`, without image quality loss or changing other vendors.
- #723 在向官方 OVHcloud 视觉端点发送前校验最终 JSON 请求总体积，超出 10 MB 时安全拒绝，不暗中降低图片质量，不修改其他供应商请求。这是针对潜在 413 的保护，**不代表** #716 所报告的 HTTP 400 已解决。

### DSH 0.2.1-rc.1 acceptance / 精确源码与真实 Host 兼容验收

- #721 pins upstream `dsh-v0.2.1-rc.1@1600d8a1e140dcde43a1a0941940a0480712c011` and qualifies actual Host, Windows/macOS/Linux exact source, Node 22/24 Desktop, Chromium Vision, mixed attachments, Settings round trip and bundle recomposition.
- #721 验证 DSH 0.2.1-rc.1 精确上游源码及真实 Host、三平台 Desktop、浏览器识图、混合附件、设置读写与重组；不引入猜测性适配，也不抬高 Host 支持下限。

### Compatibility, known limits and release / 兼容窗口与发布说明

- No Settings migration, Session format, public API, Host auth/service injection or minimum supported DSH/Node changes. Release candidate must pass its own CI, packed-artifact and trusted publish gates.
- 无配置迁移或 Session 格式变化。历史 Windows Vision 开关偶发问题 #684、billion-context 共存问题 #704，以及多供应商 HTTP 400 #716 仍待独立复现，不能宣称已修复。安装器锁冲突 #703 属于上游问题。
- See `docs/releases/v3.0.5.md` and `docs/development/v305-real-scenario-acceptance.md`. This documentation does not imply a published npm version.

## v3.0.4

### DSH 0.2.1-alpha.5 validation / DSH 0.2.1-alpha.5 验收

- Exact Host qualification on upstream `1517a4dbca0a2789ff1d41ba439600f8547d23fa` (#713): Node 22/24, Windows/macOS/Linux Host-Sharp, native Desktop, real Web+Chromium Vision/mixed attachments/Settings save–reload–readback/bundle recompose and adversarial regression.
- 固定精确上游 commit，完成 Node 22/24、三系统 Host-Sharp、Desktop 和真实 Chromium 识图、混合附件、设置持久化与 bundle 重组验收；旧 Host 范围及行为保持不变。
- `0.2.1-rc.1` 尚未正式发布，发布后需要对精确源码和真实 Host 另做验收，不能提前宣称已验证。

### Release and CI maintenance / 发布与 CI 维护

- Consolidate Dependabot #705–#709: pin setup-node 7.1.0, upload-artifact 7.0.2, Scorecard 2.5.0, CodeQL upload-sarif 4.38.3 and HOL scanner Action 1.2.786. Fix #705's hard-coded `v7.0.1` release-package contract to match the new immutable artifact Action pin.
- 合并依赖 Action 更新并修正发布前工件身份测试的固定版本断言；继续要求精确构建、同一 tarball、OIDC 与来源证明，不放宽发布门禁。
- No production routing, runtime dependency, public API, Session format, Settings schema or Host-floor changes. No automatic package publication.


## v3.0.3

### 图片呈现生命周期修正 / Presented-image lifecycle correction

- **恢复历史不再抢滚动位置（#666）**：`vision_present` 只有在同一工具调用从非 result 进入“带图片的 result”时才请求聚焦；直接以 settled result 挂载的历史卡片保持静默，空结果也不会把读者拉到别的图片卡片。
- **Restored history no longer steals focus (#666):** `vision_present` requests focus only when the same live tool call crosses from a non-result state into an image-bearing result. A restored settled card and an imageless result stay inert.
- **保留 DSH 0.1.5 支持**：新版 Host 优先使用显式 `phase`；受支持的旧 Host 没有 `phase` 时回退到稳定的 `block.kind === 'tool-result'` 判据，不抬高 Host 支持下限。
- **DSH 0.1.5 remains supported:** newer Hosts use the explicit `phase`; older supported Hosts fall back to the durable `block.kind === 'tool-result'` discriminant, preserving the same fresh-result edge without raising the Host floor.

### 代理主机与回归门 / Proxy-host and regression gates

- **`.example.com` 不再静默失效（#665）**：cookie-domain / nginx 风格的 leading-dot host 会归一为裸主机，与 `*.example.com` 一样命中 apex 与点边界子域，但不会放宽到 `evilexample.com` 之类的相似主机。
- **Leading-dot proxy hosts work (#665):** `.example.com` canonicalizes to the same apex/subdomain policy as `*.example.com`, while lookalike hosts remain outside the match.
- **DSH 0.1.7 browser smoke 恢复所有权覆盖（#664）**：精确 0.1.7 浏览器工作流重新监听两个 presentation-boundary 源文件，并由回归测试固定。
- **The exact DSH 0.1.7 browser smoke follows its presentation owners again (#664):** both presentation-boundary carriers are back in the workflow path filters and pinned by regression coverage.

### CI 依赖维护 / CI dependency maintenance

- `actions/download-artifact` 固定到 v8.0.1（#663）；HOL scanner Action 更新到 v1.2.763 / plugin-scanner 3.24.2（#662），并校正工作流中的版本审计注释。
- `actions/download-artifact` is pinned to v8.0.1 (#663); the HOL scanner Action is updated to v1.2.763 / plugin-scanner 3.24.2 (#662), with its audit annotation corrected.
- **无运行时依赖、设置 schema、Session 格式或公共 API 变化；Host 支持范围不变。**
- **No runtime dependency, settings-schema, Session-format or public-API change; the Host support window is unchanged.**

## v3.0.2

### 输入框「识图」按钮与 presented 图片的呈现修复 / The composer Vision control, and how a presented image reaches the reader

- **「识图」按钮不再自绘边框、窄屏下塌缩为图标（#654）**：它过去带 1px 边框、12px 字号与选中时的品牌色描边/填充，在窄屏输入框里比同排的官方 chip 更占位且更抢眼。现在它的尺寸、圆角、hover、focus ring 与选中态全部改用官方 chip 的 token（`ui-plan` 的 PlanChip 与官方 access-mode chip 的同一套），并跟随输入框所在的 size container：行宽 ≤460px（官方 access-mode chip 使用的同一个临界点）时只留 14px 状态图标。实测同一窗口下按钮宽 72px → 30px，标签隐藏、图标保留。
- **The composer Vision chip no longer draws its own chrome and collapses on narrow rows (#654):** it used to carry a 1px border, 12px type and a brand-coloured outline/fill while selected, which took more room and read heavier than its shipped neighbours. Its size, radius, hover, focus ring and selected state now come from the shipped chip tokens (the same ones `ui-plan`'s PlanChip and the access-mode trigger use), and it follows the composer row's size container: below the same 460px cut the shipped access-mode chip uses, only the 14px state glyph remains. Measured in one window: the chip goes from 72px to 30px wide, label hidden, glyph kept.
- **塌缩后保留眼睛**：标签消失后一个孤零零的勾说明不了任何事，而它正是窄屏下唯一还显示着的东西。14px 槽位现在同时带眼睛与勾，由与标签塌缩同一个容器查询切换：`@container (min-width:460.01px)` 时选中态显示勾，低于该临界点始终显示眼睛；两态都是固定 14px 槽位，宽度不随状态变化。引导文案也不再教「出现 ✓ 表示已开启」。
- **The eye stays once the label is gone:** a bare check says nothing about what the chip does, and on a narrow row it is the only thing left on screen. The 14px slot now carries both glyphs and the same container query that collapses the label swaps them: the enabled chip shows the check at `@container (min-width:460.01px)`, and the Vision eye stays below that cut. The slot is a fixed 14px box in both states, so the chip width never changes with the state. The guide copy no longer teaches the check as the on-signal.


### 展示给用户的图片会出现在消息正文里 / A presented image now lands in the message body

- **`vision_present` 的图不再只活在工具卡片里**：工具卡片只给 240px 缩略图，且后续消息会把它顶出视野（真机实测：同一张图几分钟内从视口内漂到视口上方 1692px）。工具结果现在回带 `replyImage`（`![label](<绝对路径>)`）并明确要求放进可见回复——宿主会把消息里的绝对路径渲染成 **640px** 的 `api/file` 图，出现在读者正在读的地方（真机 DOM 实测 `api/file?path=…` 640×200）。工具卡片继续保留，并在它挂载于视口下方时自动滚进视野。
- **A presented image no longer lives only inside the tool card:** the card shows a 240px thumbnail and later messages push it out of view (measured on a real host: the same image drifted from inside the viewport to 1692px above it within minutes). The tool result now returns `replyImage` (`![label](<absolute path>)`) and requires it in the visible reply — the host renders an absolute path inside a message as a full-size **640px** `api/file` image, exactly where the reader is (measured in the DOM: `api/file?path=…` at 640×200). The tool card stays, and it now centres itself when it mounts below the viewport.

### 一轮全仓对抗审查的修复与后续补修 / Fixes from a full-repository adversarial review, plus the follow-up pass

- **instant 本地描述走 Router 的 transport**：instant local describe 现在把 Router 自有的 `providerTransport` 交给它的适配器调用，配置的 `proxy` / `proxyHosts` 与其他 provider 腿一样生效。（#647）
- **Instant local describe keeps the Router transport:** the instant path hands the Router-owned `providerTransport` to its adapter call, so `proxy` / `proxyHosts` covers it like every other leg. (#647)
- **凭据脱敏改为一份共享清单**：日志出口与失败诊断过去各带一份不完整的形态清单，互相漏掉对方覆盖的部分；现在共享一份，覆盖任意 scheme 的 `Authorization`（含 `Proxy-Authorization`）、`Cookie` / `Set-Cookie`、URL userinfo、`Bearer`、厂商密钥（`sk-`、`ghp_`/`github_pat_`、`AKIA`/`ASIA`、`xox…`、`AIza…`）、JWT、PEM 块与 `key=value` 赋值（含 `#token=`）；值里含 `;` 时整段脱敏，PEM 块在 END 之前被截断时脱敏到文本末尾。（#653、#655）
- **One shared credential-shape list:** the log sink and the benchmark-failure diagnostic each carried a partial copy and leaked what the other covered; the shared list now covers any-scheme `Authorization` (including `Proxy-Authorization`), `Cookie` / `Set-Cookie`, URL userinfo, `Bearer`, vendor keys, JWTs, PEM blocks and `key=value` assignments — a value containing `;` is redacted whole, and a PEM block truncated before END redacts to the end of the text. (#653, #655)
- **适配器归属不再接受基本类型标记**：三个模块各自解读同一个归属符号，其中两个把「标记不是 undefined」当作自有；现在只有「对象标记」才算自有，外部模块往符号上写 `'anything'`、`false`、`null`、`0` 不再被当作本插件自己的适配器。（#653）
- **Adapter ownership rejects primitive markers:** ownership now means "an object marker is present", so `'anything'`, `false`, `null` or `0` written onto the shared symbol no longer claims an adapter. (#653)
- **代理主机准入归一**：IPv6 的方括号写法与裸写法归一为同一主机；`*.host` 条目现在命中它所命名的主机及其子域，而不是静默不命中。（#653、#655）
- **Proxy host admission:** bracketed and bare IPv6 spellings canonicalize to one host, and a `*.host` entry matches its host plus subdomains instead of matching nothing. (#653, #655)
- **后台停记录缓存既不残留也不消失**：载入时若丢弃了记录（过期、畸形、被取代）就回写文件；清理写失败不再丢弃已读到的记录。（#653、#655）
- **The background stop cache cannot go stale or vanish:** a load that drops a record rewrites the file, and a failed cleanup write no longer discards what was read. (#653, #655)
- **失败分类与数值设置只认自有键**：`constructor` / `__proto__` 之类的继承值不再被解析；恶意的 `message` / `toString` / `code` / `status` 取值器不再让分类器抛出。（#653）
- **Failure classification and numeric settings resolve own keys only:** inherited values are no longer resolved, and hostile accessors cannot make the classifier throw. (#653)
- **retained-image 遍历加上深度上限**：与 `convertBlocks` 用同一条边界，畸形消息树返回 `false` 而不是栈溢出。（#653）
- **Retained-image walker is depth-bounded:** it shares `convertBlocks`' bound, so a pathological tree returns `false` instead of overflowing. (#653)
- **同一批审查的同类加固**：Session Vision 策略行带原型链字段即视为畸形；四个入口把显式 `null` 选项袋当作「无选项」而不是解构报错；Host 能力证据改为三态，只有显式 `true` 才算证明支持下限；doctor 主机探针在 fetch 忽略 `AbortSignal` 时也有界，且它保存的错误文本已脱敏。（#653）
- **Same-class hardening from the same review:** prototype-carried policy rows are malformed, an explicit `null` options bag means "no options" at four entry points, host capability evidence is tri-state, and the doctor probe is bounded and stores redacted error text. (#653)

### 内部加固（不改变包行为） / Internal hardening (no package behavior change)

- e2e workflow 触发覆盖补齐；alpha Host 构建 gate 与缓存守卫；provider egress 类级守卫（按类而不是单条腿）；DSH 0.2.1-alpha.1 的适配验证与说明文档；CI 风险姿态记录与每个 workflow 写权限收敛到实际需要的 job。
- Completed e2e workflow trigger coverage; an alpha Host build gate and cache-save guard; a class-level provider-egress guard; DSH 0.2.1-alpha.1 adaptation validation and note; the accepted CI risk posture recorded with each workflow grant narrowed to its job.


## v3.0.1

### 五处消费者可见修复 / Five consumer-visible fixes

- **Desktop 设置页显示与写入真实值**：某些 Host 暴露 legacy 形状的 `settingsScope`，其 `vision-router` 视图可能为空而原生 config forms 仍可用。现在该 scope 只作为其他命名空间的委派者，不再绕过本地设置桥 —— Desktop 壳上的 Vision Router 设置面能读到、写入真实值。（#619）
- **Settings values on the Desktop shell:** a legacy-shaped `settingsScope` may return an empty `vision-router` namespace while native config forms keep working; it is now kept only as the delegate for other namespaces instead of bypassing the local settings bridge. (#619)
- **模型选择器不再重复分组**：模型可见性边界现在会补丁它能够触达的每个 loader 实例（包括边界安装之后才发布的 loader），选择器不再把同一模型分成两组。（#620）
- **Model picker catalog:** the model-visibility boundary patches every loader instance it can reach, including one published after the boundary installs, so a model is no longer grouped twice. (#620)
- **后台与本地 provider 腿接入 Router 自己的 transport**：把 provider transport 透传进本地视觉稳定器、Host/安全边界与后台基准，这些腿从此与前台视觉轮次一样遵守 `proxy` / `proxyHosts`。（#623）
- **Background and local provider legs:** the Router-owned provider transport is threaded into the local vision stabilizer, the host/security boundaries and the background benchmark, so those legs honor `proxy` / `proxyHosts` like foreground turns. (#623)
- **「测试连接」探针走真实出口**：探针改为使用 `runtime.providerTransport`，不再依赖只能覆盖非 router-owned provider 的 legacy 配置对 scope —— 这正是 `vision-http` 直连后端（本插件默认形态）过去绕过代理的原因；只配置 legacy scope 的 Host 仍回退到边界 fetch。（#633）
- **Connection probe egress:** the settings "test connection" probe takes the Router-owned transport instead of relying on the legacy configured-pair scope, which cannot cover a `vision-http` direct backend; the legacy boundary fetch stays as the fallback. (#633)
- **LM Studio native 传输不再丢弃 transport**：`callLocalBackend` 的 `format: 'lmstudio'` 分支补上 `providerTransport`，原生 `POST /api/v1/chat` 经 `transport.fetch` 发出，与 openai / anthropic 两条腿一致 —— 远程 LM Studio 与其他 provider 一样可达。（#634）
- **LM Studio native transport:** the `format: 'lmstudio'` branch no longer drops `providerTransport`, and the native request goes through `transport.fetch`, matching the openai and anthropic legs. (#634)

### 内部加固（不改变包行为） / Internal hardening (no package behavior change)

- 精确 Node 运行时缓存与 Playwright 系统包缓存；Desktop 对抗脚本分片与场景并发；Host 契约 gate 改为**从 Host 派生 settings seam**（`auto`），并让 alpha canary 的三条契约全部执行、聚合报告；e2e workflow 触发覆盖补齐。
- Exact Node-runtime and Playwright system-package caches; Desktop adversary sharding and scenario concurrency; the Host contract gate now derives the settings seam from the Host (`auto`) and the alpha canary reports all three contracts; e2e workflow trigger coverage.

## v3.0.0

### Session Vision policy ownership / Session 识图策略归属

- **策略有了持久归属**：新增作用域化策略存储与 Host storage 背书的持久层。识图权威按 Session 持有；子会话发布前完成 hydrate，直接识图检查同样携带该策略，委派绑定 Host Agent 生命周期而不是从环境状态反推。没有持久能力的 Host 回退到作用域化易失后端。
- **Policy survives delegation:** a delegated child session inherits the owner's Vision authority through the policy store, and the Host Agent lifecycle decides when that delegation ends.
- **Added a required peer:** `@deepseek-ai/dsh-storage-domain` (`>=0.1.5-rc.1 <0.2.0-0 || >=0.2.0-rc.2 <0.3.0-0`) backs the durable policy layer.

### Package root / 包根 API

- **根入口改为显式声明的 API**：移除单体 `index.js`，改由精简的 public entry 加声明文件承载，`exports["."]` 增加 `types`；打包公共 API 契约直接加载该入口并校验声明面与运行时一致。
- **The published surface is asserted, not assumed:** the packed contract executes the entry, checks arity and lifecycle preconditions, and type-checks a consumer sample against the shipped declarations.

### Architecture & transport / 架构与传输

- **显式 composition 与传输归属**：运行时装配分成显式阶段；router 自有 provider HTTP 接收显式传入的 `VisionProviderTransport`，Core 不再安装 process-wide proxy fetch。
- **Provider probes follow the scoped proxy path:** live model discovery and the settings connection check run inside the same configured-pair proxy scope as vision turns, taking the transport the proxy boundary owns instead of reading the process global at call time.

### R11 adversarial final audit / R11 对抗终审

- **20 项发现全部关闭**，每项都记录了守护它的产物（lint 规则、契约测试、发布状态机、真实 Host 边界测试），并补齐了防止同类缺陷回归的门。
- **Client stability:** the composer vision chip keeps a constant width, full opacity and no disabled churn while the model directory rebuilds.

### Release integrity / 发布完整性

- **发布状态机 refusal-first、draft-safe**：注册表身份与包内容在发布前后比对；README 公告条与发布说明成为硬门禁；tag 由工作流在验证后的 SHA 上自行固化，已发布的版本不可重放。
- **CI honesty:** the pnpm-free Windows runtime smoke receives built artifacts from a build job instead of installing a package manager, and the packed public-API contract pins the real runtime contract rather than an assumed one.


## v2.3.0

### Architecture & correctness / 架构与正确性

- **2.3 架构收敛完成**：运行时 composition 明确分成五个阶段；VisionProviderTransport 改为显式依赖，删除 process-global current registry；maintenance/diagnostics/Desktop screenshot 等稳定 ownership seam 从 mature Core 中抽出，浏览器维护动作和 Settings permission/risk 逻辑获得真实 source owner。
- **2.3 architecture convergence is complete**: runtime composition is grouped into five explicit phases; VisionProviderTransport is passed explicitly instead of through a process-global current registry; stable maintenance/diagnostics/Desktop-screenshot ownership seams moved out of the mature Core, and browser maintenance plus Settings permission/risk behavior now have real source owners.
- **Session 与模型选择正确性补强**：有界 event-feed overflow 会恢复 still-current repair surface，不再静默丢第 257+ 个待修事件；Core async bootstrap 等 Promise settle 后再结束；Vision toggle 正确识别 DSH `ModelDirectory.select()` resolve 的 `{ ok: false }`，失败不会再被误判成成功。
- **Session and model-selection correctness is stronger**: bounded event-feed overflow now recovers still-current repair surfaces instead of silently losing the 257th+ pending event; async Core bootstrap finishes only after Promise settlement; the Vision toggle now honors DSH `ModelDirectory.select()` resolved `{ ok: false }` failures instead of treating every resolved Promise as success.

### Final pre-release hardening / 发布前最终加固

- **Session v4 source ownership 根修（#606）**：所有真正写入 Session 的 DVR durable message producer 都按 `session.header.version` 直接产生正确 source；v4 使用 producer-owned `plugin:dsh-vision-router`，v3 保留旧格式。最终 normalization boundary 只保留 defense-in-depth，真实 rc.2 admission 直接调用官方断言覆盖。
- **Session v4 source ownership root fix (#606)**: every DVR durable message producer now emits the Session-format source directly from `session.header.version`; v4 uses producer-owned `plugin:dsh-vision-router` while v3 retains the legacy shape. Final normalization remains defense-in-depth, with the upstream rc.2 admission assertion exercised directly.
- **取消链路完成 ownership 收口**：turn/tool cancellation 继续传到 macOS/Linux 截图进程、截图识别、Tesseract、potrace Worker 与 pair/direct-HTTP provider 请求；用户取消是 terminal outcome，不再继续 fallback、污染 breaker 或在失败前先发布 screenshot artifact。
- **Cancellation ownership is end-to-end**: turn/tool cancellation reaches macOS/Linux capture processes, screenshot identification, Tesseract, potrace workers, and pair/direct-HTTP provider calls. User cancellation is terminal, cannot fall through as a backend failure, cannot poison breaker state, and cannot publish a screenshot artifact before a cancelled identification finishes.
- **显式 transport 与 UI/Settings 竞态修复（#610）**：text-projected preflight bridge 与 capability benchmark 继续显式持有 Router-owned `VisionProviderTransport`，不会绕过 `proxy/proxyHosts`，也没有恢复全局 transport registry；Remote Settings authorization 按 live RPC target 隔离，Vision toggle 的旧 selection completion 不再覆盖更新 selection 的 recovery state。
- **Explicit transport and UI/Settings race fixes (#610)**: the text-projected preflight bridge and capability benchmark retain the Router-owned `VisionProviderTransport`, preserving `proxy/proxyHosts` without restoring a global transport registry. Remote Settings authorization is isolated per live RPC target, and stale Vision-toggle completions cannot overwrite newer recovery state.

### Host support & compatibility / Host 支持与兼容

- **公开 Host 支持线调整**：DVR 2.3.x 对 DSH 0.1.x 从 `0.1.5-rc.1` 起连续支持，对 0.2.x 从已验证的 `0.2.0-rc.2` 起支持；默认开发 Host 精确锁定 `0.2.0-rc.2`。低于 0.1.5 的 Host 不再属于正式支持矩阵。
- **The public Host support window moves forward**: DVR 2.3.x continuously supports DSH 0.1.x from `0.1.5-rc.1`, and the 0.2.x train from verified `0.2.0-rc.2`; the ordinary development Host is pinned exactly to `0.2.0-rc.2`. Hosts below 0.1.5 are no longer in the supported matrix.
- **只退休已证明不可达的旧 Host 路径**：删除 pre-floor Android/no-batch attachment fallback、legacy DeepSeek provider reconstruction 与 rc.7 public aliases；durable replay/profile compatibility、provider/platform quirks、显式 `proxy` / `proxyHosts` Advanced override 继续保留。
- **Only proven-unreachable old-Host paths were retired**: the pre-floor Android/no-batch attachment fallback, legacy DeepSeek provider reconstruction, and rc.7 public aliases are gone; durable replay/profile compatibility, provider/platform quirks, and the explicit `proxy` / `proxyHosts` Advanced override remain supported.
- **Remote Settings 产品语义不变**：远程风险确认仍只是 reminder / acknowledgement；`acceptedRisk: true` 不是身份认证、授权凭据、本机存在证明或 challenge response，真正能力边界仍由 remote mutable-field allow-list 与 local-only 字段决定。
- **Remote Settings semantics are unchanged**: the remote risk confirmation remains reminder/acknowledgement only; `acceptedRisk: true` is not authentication, an authorization credential, proof of local presence, or a challenge response. Capability remains bounded by the remote mutable-field allow-list and local-only fields.

### Validation / 验证

- 最终 Architecture Closure 在 Node 22 / 24 均为 **131/131**；生产 ESM 图为 **166 modules / 354 relative edges / 0 cycles**。
- Final Architecture Closure is **131/131** on both Node 22 and Node 24; the production ESM graph is **166 modules / 354 relative edges / 0 cycles**.
- 最终 full regression 在 Node 22 / 24 均为 **1569 tests / 1563 pass / 6 skip / 0 fail**，并额外通过 **10/10** backend-runtime-policy；minimum/current Host、0.1.7 Chromium/Windows/macOS Desktop、rc.2 exact-source Linux/macOS/Windows 与 real Host + Chromium 均通过。
- Final full regression is **1569 tests / 1563 pass / 6 skip / 0 fail** on both Node 22 and Node 24, plus **10/10** backend-runtime-policy tests; minimum/current Host, 0.1.7 Chromium/Windows/macOS Desktop, rc.2 exact-source Linux/macOS/Windows, and real Host + Chromium all pass.
- 固定 seed 与 rotating seed 的 property/adversarial fuzz 全通过；100MP 压缩图 stress 在三平台最高 RSS delta 为 **92.5 MiB**，低于 256 MiB gate，governor 最终无 active/queued 泄漏。
- Deterministic and rotating property/adversarial fuzz both pass; 100MP compressed-image stress peaks at **92.5 MiB** RSS delta across the three OSes, below the 256 MiB gate, with no active/queued governor leak at completion.

### Upgrade / 升级

- 已在 DSH `0.1.5+` 支持列车上的 2.2.8 用户无需迁移配置或历史 Session 数据；若仍运行低于 0.1.5 的 Host，请先升级 Host 再安装 2.3.0。
- 2.2.8 users already on the supported DSH `0.1.5+` train do not need a config or historical-Session migration. If the Host is below 0.1.5, upgrade DSH before installing 2.3.0.

## v2.2.1

### Stability & compatibility hotfixes / 稳定性与兼容性热修

- **大型 Session surface repair 改为事件流驱动（#524、#532）**：在受支持 DSH Host 上，生产 repair 订阅 post-commit `session/event`，只缓存确需替换的 tool-result / guard-stop 事件，并在 pre-step 与当前 Host surface 求交后处理；不再从 live Session 调用 `sessionQuery.readEvent()`、读取 `observeSession.events`、`eventAt()` 或 `snapshotEvents()`。这同时消除 2.2.0 的重复全量 clone，以及后续现场复现中的 `Unable to deserialize cloned data` / Windows Node 24 原生崩溃路径；没有事件流边界的 isolated/partial caller 仍保留兼容 reader。
- **Large-session surface repair is now event-feed driven (#524, #532)**: on supported DSH Hosts, production repair subscribes to post-commit `session/event`, retains only tool-result / guard-stop events that may need replacement, and consumes them only while their seq is still on the current Host-owned surface. The production path no longer calls `sessionQuery.readEvent()`, materializes `observeSession.events`, or uses `eventAt()` / `snapshotEvents()`. This removes both the 2.2.0 full-clone amplification and the later `Unable to deserialize cloned data` / Windows Node 24 native-crash path; isolated/partial callers without the event-feed boundary keep the compatibility reader.
- **全局 fetch 包装与 Host accessor pipeline 可组合（#519）**：兼容 wrapper 不再触发外部 fetch setter 自引用；安装/卸载按 descriptor ownership 恢复，实时 getter delegate 保留 Host 后续中间件替换与卸载语义。
- **Global fetch wrappers now compose with Host accessor pipelines (#519)**: compatibility wrappers no longer self-adopt through foreign fetch setters; descriptor-owned install/restore and live getter delegation preserve later Host middleware replacement and teardown.
- **pixel diff 非整除网格边界修正（#520）**：worst-region cell bounds 与 uniform counting map 使用同一精确 preimage，修复 9×1、4096×2731 等非整除尺寸边缘遗漏。
- **Pixel-diff non-divisible grid bounds are aligned (#520)**: worst-region cells now use the exact preimage of the uniform counting map, fixing edge misses on dimensions such as 9×1 and 4096×2731.
- **Ollama 本地视觉默认关闭隐藏推理（#526，Ollama 部分）**：生成的 `local-ollama` provider 在 OpenAI-compatible Chat Completions 上显式使用 `reasoning_effort: "none"`，让有限 completion budget 用于可见答案；LM Studio 路径未猜测未文档化字段，仍单独跟踪。
- **Local Ollama vision disables hidden reasoning by default (Ollama portion of #526)**: generated `local-ollama` providers explicitly use `reasoning_effort: "none"` on the OpenAI-compatible Chat Completions path so the bounded completion budget is spent on observable answer text. LM Studio remains separately tracked rather than receiving an undocumented field.

### Release validation / 发布验证

- 补齐 release-channel canary 的 Session fixture，stable/latest 与 preview/alpha 都会安装完整 publication family 后执行 Host contract smoke。
- Release-channel canary now includes the Session package in its isolated fixture, so stable/latest and preview/alpha both validate the complete publication family before Host contract smoke.
- Node 22/24、Windows/macOS/Linux、DSH minimum/current/preview、exact-source、fetch composition 与 adversarial gates 均在相关修复 PR 上通过。
- Node 22/24, Windows/macOS/Linux, DSH minimum/current/preview, exact-source, fetch-composition, and adversarial gates passed on the corresponding hotfix PRs.
- 公开最低 DSH Host 仍为 `0.1.0-rc.8`；2.2.0 配置无需迁移。
- The public minimum DSH Host remains `0.1.0-rc.8`; existing 2.2.0 configuration requires no migration.


## v2.2.0

### Vision Quality Round 2

- **Round 2视觉质量正式落地**：本地Tesseract现在使用canonical临时路径与自适应布局证据；弱证据可有界尝试额外PSM并显式标记uncertain，不再把低confidence误当成必须切换视觉backend。
- **Vision Quality Round 2 lands**: local Tesseract now uses canonical temp staging and adaptive layout evidence; weak evidence can try bounded alternate PSMs and report uncertainty without treating low confidence as an automatic vision-backend fallback.
- **失败链和成功链都能收敛**：当视觉backend已全部失败且已有本地OCR证据时，按source/turn限制重复materialize/crop/OCR与Host重建；当视觉事实已足够时，通过DSH原生post-execute additionalContexts引导Agent停止重复视觉调用，不污染canonical tool result。
- **Both failure and success paths converge**: degraded evidence is bounded per source/turn after every visual backend has failed, while successful evidence uses DSH-native post-execute additional contexts to stop redundant vision work without changing canonical tool results.
- **artifact handoff和OCR调用更稳**：materialize改为稳定、content-addressed的handoff路径；`vision_ocr`兼容单一`attachmentIds`alias，同时继续拒绝多图、双输入和本地路径，避免扩大filesystem authority。
- **More reliable artifact handoff and OCR calls**: materialization now returns stable content-addressed handoff paths, and `vision_ocr` accepts a single durable `attachmentIds` alias while still rejecting multi-image, dual-input, and local-path expansion.

### Host compatibility & authority boundaries

- **Session/attachment兼容收敛**：适配DSH image-offload projection与多种Session surface，历史读取改为有界异步路径，保持attachment授权和turn边界，不再依赖旧式eager history indexing。
- **Session/attachment compatibility convergence**: image-offload projections and multiple Session surfaces are handled through bounded asynchronous reads while preserving attachment authorization and Host turn boundaries.
- **DSH/catalog/tool authority修复**：Connection RPC信任契约、DeepSeek官方身份在临时directory失败时的稳定性、以及仅限制当前真实注册的Vision Router工具均已收口；同时补齐DSH 0.1.6-alpha.1 preview与真实Settings生命周期验证。
- **DSH/catalog/tool authority fixes**: Connection RPC trust semantics, official DeepSeek identity across transient directory failures, and restrictions limited to currently registered Vision Router tools are converged, with DSH 0.1.6-alpha.1 preview and real Settings lifecycle coverage added.

### Quality infrastructure & validation

- **Round 2基准产品化**：新增隔离的Host API runner与suite revision 2；每个case使用fresh runtime/workspace/session，并self-scrub开发面，防止benchmark答案泄漏到发布包。
- **Round 2 benchmark productization**: adds an isolated Host API runner and suite revision 2 with fresh runtime/workspace/session per case and publish-surface self-scrubbing to prevent answer leakage.
- **兼容窗口不抬高**：Node 22/24与Windows/macOS/Linux继续作为门禁；公开DSH最低Host保持`0.1.0-rc.8`，既有2.1.x设置无需迁移。
- **Support floor unchanged**: Node 22/24 and Windows/macOS/Linux remain gated; the public minimum DSH Host stays at `0.1.0-rc.8`, and existing 2.1.x settings require no migration.

## v2.1.7

### 安全与稳定性 / Security & stability

- **远程设置与本机能力边界加固**：测试连接等有副作用的 Web 能力现在保持本机专属；远程可修改设置增加总大小、字符串、节点与嵌套深度预算，复杂模型列表也在运行时统一限界。
- **Remote settings and local-capability hardening**: side-effecting Web capabilities such as connection probes remain local-only; remotely mutable settings now have aggregate, string, node-count, and nesting budgets, with complex model lists bounded again at runtime.
- **长生命周期资源收敛**：`vision_present` 的 Blob URL / pending read 采用有界生命周期；image verdict、background stop、capability profile 与 live-model provider 状态在运行时即执行淘汰，不再只在落盘时裁剪。
- **Long-lived resource convergence**: `vision_present` Blob URLs and pending reads now have bounded ownership, while image verdicts, background stops, capability profiles, and live-model provider state evict in live memory instead of only when persisted.

### 兼容性与供应链 / Compatibility & supply chain

- **DSH 0.1.5 兼容补强**：保留 `connection -> webServer` 依赖，收敛实时 DeepSeek wrapper catalog 权威，并继续维持公开最低 Host `0.1.0-rc.8`。
- **DSH 0.1.5 compatibility**: retains the `connection -> webServer` dependency, converges live DeepSeek wrapper catalog authority, and keeps the public Host floor at `0.1.0-rc.8`.
- **测试与发布完整性**：新增 `fast-check` property-based fuzzing，强化 adversarial fuzz；Release workflow 增加 exact-main、不可变 tag / artifact、npm Trusted Publishing、SLSA provenance 与 Actions source policy 验证。
- **Testing and release integrity**: adds `fast-check` property-based fuzzing and broader adversarial coverage; the Release workflow now hardens exact-main identity, immutable tag/artifact handling, npm Trusted Publishing, SLSA provenance, and Actions source policy.

## v2.1.6

### 修复 / Fixes

- **DSH 0.1.5 远程设置 `webServer` 注入根修（#465）**：远程设置 RPC 现在在同一个 Cordis caller fiber 上显式声明 `settings`、`connection` 与 `webServer`。DSH 0.1.5 的 `connection.rpc.handle()` 会把通道路由注册到调用方 Context 的 `webServer`；此前只注入前两项会在 rc.1/rc.2 的严格 service-access 语义下触发 `cannot get property "webServer" without inject`。修复不修改 Host bundle overlay，也不放宽远程设置的 trusted-host / allow-list 安全边界。
- **DSH 0.1.5 remote-settings `webServer` injection fix (#465)**: remote-settings RPC registration now declares `settings`, `connection`, and `webServer` on the same Cordis caller fiber. DSH 0.1.5 `connection.rpc.handle()` mounts its channel route through the caller Context's `webServer`; injecting only the first two services could therefore throw `cannot get property "webServer" without inject` under rc.1/rc.2 strict service-access semantics. The fix does not change the Host bundle overlay or relax the trusted-host / allow-list security boundary.

- **代理生命周期单一所有权收敛**：#462/#463 后所有 DVR ProxyAgent 已由共享 lease/retire dispatcher pool 显式拥有，删除已不可达的 `ProxyDispatcherTracker`、`vision-tool-runtime-boundary` 全局 `fetch` 观察器以及仅为该观察器存在的 WeakSet dispatcher 标记。运行时不再维护第三套“看到 dispatcher 再猜所有权并关闭”的生命周期；Router-owned 与 Host-owned scoped 两条显式代理路径继续由同一 pool 负责热切换、清空配置、同步失败、pending construction 与卸载回收。
- **Single-owner proxy lifecycle convergence**: after #462/#463 every DVR ProxyAgent is explicitly owned by the shared lease/retire dispatcher pool, so the now-unreachable `ProxyDispatcherTracker`, the `vision-tool-runtime-boundary` global-`fetch` observer, and its marker-only WeakSet are removed. Runtime no longer keeps a third lifecycle system that observes dispatchers and infers ownership after the fact; Router-owned and scoped Host-owned proxy paths continue to share the same pool for hot replacement, proxy clear, synchronous failure, pending construction, and unload cleanup.

- **视觉代理 redirect 逐跳边界根修**：显式 `proxy` 的请求不再把首跳命中的 ProxyAgent 固定到整条 Fetch redirect 链。Router-owned 与 Host-owned scoped 两条路径现在共用 per-hop dispatcher selector：首跳只有命中 `proxyHosts` 才进入 DVR 覆盖；进入后每个 redirect hop 都按目标 origin 重新校验，仍在名单内才走 DVR ProxyAgent，离开名单立即回到该请求开始时快照的 Host/caller dispatcher。Fetch/Undici 继续独占 301/302/303/307/308、body replay、header stripping、redirect limit 与 AbortSignal 语义；首跳未命中的请求仍完整沿用 Host，且保持 #149 的零 DVR Undici 导入。两条显式代理路径同时改用共享 lease/retire dispatcher pool，避免 selector 隐藏底层 Agent 后产生生命周期泄漏。
- **Per-hop redirect boundary for vision proxy overrides**: an explicit `proxy` no longer pins the first-hop ProxyAgent across the entire Fetch redirect chain. Router-owned and scoped Host-owned paths now share a per-hop dispatcher selector: DVR participates only when the initial URL matches `proxyHosts`; once admitted, every redirect hop re-checks its target origin, uses the DVR ProxyAgent only while still listed, and returns to the request-start Host/caller dispatcher as soon as it leaves the list. Fetch/Undici remains the sole owner of 301/302/303/307/308, body replay, header stripping, redirect limits, and AbortSignal semantics. An initially non-matching request remains entirely Host-owned and preserves #149's zero-DVR-Undici path. Both explicit-proxy paths also share one lease/retire dispatcher pool so the selector cannot hide ProxyAgent lifecycle from cleanup.

- **Router-owned ProxyAgent 生命周期根修**：`VisionProviderTransport` 现在显式拥有并释放自己创建的代理 dispatcher。代理 A→B 热切时旧 Agent 先进入 retire 状态，已有请求通过 lease 完成后再 graceful close；清空 `proxy` 会回收空闲 Agent；插件 fiber 卸载会注销 transport registry 并调用 `dispose()`；构造中的 Agent 即使在切换/卸载后才返回也不会泄漏。同步 Undici loader 异常也进入同一清理链。空代理和未命中 `proxyHosts` 仍保持 #149 的 no-Undici 路径。
- **Router-owned ProxyAgent lifecycle hardening**: `VisionProviderTransport` now explicitly owns and releases the proxy dispatchers it creates. On A→B hot replacement the old Agent is retired, existing requests keep a lease until completion, and the Agent is then gracefully closed; clearing `proxy` retires an idle Agent; plugin fiber cleanup unregisters the transport and calls `dispose()`; late Agent construction after replacement/unload cannot leak. Synchronous Undici-loader failures now use the same cleanup path. Blank proxies and non-matching `proxyHosts` keep the #149 no-Undici path.

- **Host-first H3 代理产品合同**：`proxy` / `proxyHosts` 继续作为受支持、非弃用、仅本机 Advanced 的视觉专用覆盖，不新增第二个“旧版代理”开关。当前 DSH 代理仍只支持 HTTP(S)，而 #455 已有 SOCKS5 + 选择性视觉域名的真实用户场景；Host adapter 也尚无可由插件逐调用传入的 dispatcher seam。另明确 `chainRoute=''` 仅为旧持久化/手工配置兼容：当前设置页留空会清除覆盖并恢复 `vision-chain` 默认值，不再文档化“置空关闭”为当前工作流。
- **Host-first H3 proxy product contract**: `proxy` / `proxyHosts` remain supported, non-deprecated, local-only Advanced vision overrides; no second “legacy proxy” toggle is added. Current DSH proxy support is still HTTP(S)-only while #455 demonstrates a real SOCKS5 + selective-host deployment, and Host adapters still expose no plugin-supplied per-call dispatcher seam. Explicit `chainRoute=''` is now documented only as legacy persisted/manual compatibility: blanking the field in current Settings clears the override and restores the `vision-chain` default instead of creating a disabled route.

- **Host-owned 视觉代理作用域隔离（H2）**：显式 Vision Router 代理不再因“配置里存在 Host-owned 视觉模型”就接管同域的进程级 `fetch`。ProxyAgent 与兼容 URL 投影已从 Core 移到单一兼容边界；该边界默认完整透传现有 DSH/Host fetch 链，只在 AsyncLocalStorage 证明当前正在执行已配置的 Host-owned 视觉 adapter（视觉链、`vision_describe`、Benchmark/Exact Check）时注入 DVR dispatcher。并发的同域 Host 请求不会被误代理，热修改 `proxy` 继续即时生效。仅 `routing=true` 且显式清空 `chainRoute` 的旧整轮直连模式保留无 scope 兜底，等待 H3 产品策略处理。
- **Scoped Host-owned vision proxy isolation (H2)**: an explicit Vision Router proxy no longer claims process-wide same-origin `fetch` traffic merely because a Host-owned vision model exists in configuration. ProxyAgent ownership and legacy URL projection move out of Core into one compatibility boundary that normally delegates the existing DSH/Host fetch chain unchanged; it injects a DVR dispatcher only while AsyncLocalStorage proves an active configured Host-owned vision adapter call (vision chain, `vision_describe`, Benchmark/Exact Check). Concurrent Host traffic to the same origin is not proxied, and live `proxy` edits still apply immediately. Only the legacy direct whole-turn mode with `routing=true` and an explicitly blank `chainRoute` retains an unscoped fallback pending H3 product policy.

- **Host-first H1 出站合同 + DSH 0.1.5-rc.2**：不为普通 `fetch` 引入第二套 Host 代理路由判断；新增基于 DSH 真实 `installProxyFromEnvironment()` 的 exact-source 出站测试，验证空 `proxy` 请求确实由 Host 代理，`NO_PROXY` 和 redirect 每跳匹配仍由 Host 权威处理，且不加载 Vision Router ProxyAgent。当前 stable/exact 验证前移到 `0.1.5-rc.2`，`0.1.5-rc.1` 仍保留精确 peer 兼容，公开最低 Host 仍为 `0.1.0-rc.8`。
- **Host-first H1 egress contract + DSH 0.1.5-rc.2**: ordinary `fetch` deliberately gains no second Host-proxy route decision. Exact-source tests now drive Vision Router through DSH's real `installProxyFromEnvironment()` and prove that blank-plugin-proxy traffic follows Host proxy policy, `NO_PROXY` and redirect hops remain Host-authoritative, and Vision Router never loads its private ProxyAgent. Current stable/exact evidence advances to `0.1.5-rc.2`; `0.1.5-rc.1` remains explicitly peer-compatible and the public minimum stays `0.1.0-rc.8`.

- **Host-first 代理架构收敛**：`proxy` 留空现在被明确固定为“沿用 DSH/Host 网络路径”，Host-owned 视觉 provider 在未配置插件代理时会直接绕过 legacy global-fetch 兼容层；只有“显式 Vision Router 代理 + Host-owned/raw-fetch provider”才允许旧兼容层参与。设置页和 README 同步把插件代理降级为视觉请求的高级覆盖，旧 Host、SOCKS5 与既有 `proxy/proxyHosts` 配置继续兼容。
- **Host-first proxy convergence**: an empty `proxy` is now explicitly frozen as “follow the DSH/Host network path”. Host-owned visual providers bypass the legacy global-fetch compatibility seam when no plugin proxy is configured; that seam may participate only for an explicit Vision Router proxy override combined with a Host-owned/raw-fetch provider. Settings and README now present the plugin proxy as an advanced vision-only override while preserving older Hosts, SOCKS5, and existing `proxy/proxyHosts` configurations.

- **代理所有权与主机匹配加固**：ProxyAgent 生命周期不再根据请求 URL 猜测 dispatcher 所有权，只回收 Vision Router 实际创建的 dispatcher；`proxyHosts` 在 Router-owned、legacy 与诊断路径统一处理大小写、首尾空白、尾点和 IDNA，且 A→B→A 热切代理时旧失败不会清掉新 dispatcher 缓存。
- **Proxy ownership and host-matching hardening**: ProxyAgent lifecycle no longer infers dispatcher ownership from the request URL and retires only dispatchers actually created by Vision Router. Router-owned, legacy and diagnostic `proxyHosts` matching now shares case/whitespace/trailing-dot/IDNA normalization, and stale A→B→A proxy failures cannot evict a newer dispatcher promise.

- **代理 URL 历史兼容（#455）**：设置页不再把 Undici 不接受的 `socks5h://` 作为新配置示例，改为推荐原生 `socks5://`；此前按旧提示保存的 `socks5h://` 不迁移、不改写持久化数据，只在真正命中 `proxyHosts` 并创建 ProxyAgent 时投影为 `socks5://`。其他 scheme、非代理请求、Host 原始 `fetch` 与 #149 的 Undici 懒加载边界保持不变。
- **Legacy proxy URL compatibility (#455)**: Settings now recommends Undici-native `socks5://` instead of teaching new users the unsupported `socks5h://` spelling. Existing persisted `socks5h://` values are not migrated or rewritten; they are projected to `socks5://` only after a request is admitted by `proxyHosts` and a ProxyAgent is actually needed. Other schemes, non-proxied traffic, the Host's original `fetch`, and #149's lazy-Undici boundary remain unchanged.

- **Windows `vision_screenshot` 高 DPI / 中文用户名根修（#409）**：Windows 桌面截图现在直接由 PMv2 → PMv1 DPI-aware capture owner 执行，不再先生成逻辑坐标截图再依赖全局 `promisify(execFile)` 重写；`Add-Type` 编译使用隔离的纯 ASCII `TEMP/TMP`，避免中文用户目录导致 CodeDom 初始化失败。无法获得正确 DPI 上下文时继续 fail-closed，不会静默回退到已知会截缺底边/任务栏的 legacy 路径；macOS / Linux 截图、artifact 与识别契约不变。
- **Windows `vision_screenshot` high-DPI / non-ASCII profile root fix (#409)**: Windows desktop capture is now owned directly by the PMv2 → PMv1 DPI-aware path instead of emitting a logical-coordinate screenshot and relying on a global `promisify(execFile)` rewrite. `Add-Type` compilation runs with isolated ASCII `TEMP/TMP`, avoiding CodeDom failures under non-ASCII user temp paths. If a correct DPI context cannot be established the tool still fails closed rather than silently falling back to the known-broken legacy capture; macOS/Linux capture, artifact, and recognition contracts are unchanged.

- **OpenCode Go 会话亲和传播根修（#410）**：视觉工具发起的 Harness 子调用现在透传 DSH 真实 `sessionId`；只有绕过 Harness 的 OpenCode Go direct bridge 才动态发送 `x-opencode-session`，并保留 DSH 原始会话 ID，不做 UUID 形态重写。缺少稳定会话身份时 direct Go 请求在本地 fail-closed，不发送全局占位 ID。`vision-chain` 正常 Harness 分支继续沿用原有 `...options` 语义，catalog-correction / `vision-http` / tool direct fallback 补齐此前丢失的上下文；capability benchmark 使用每次 benchmark run 独立且稳定的 synthetic session，避免污染真实对话或跨 run 共用身份。
- **OpenCode Go session-affinity propagation root fix (#410)**: child Harness calls spawned by vision tools now preserve DSH's real `sessionId`; only OpenCode Go direct bridges that bypass Harness emit the dynamic `x-opencode-session` header, using DSH's opaque session id unchanged rather than reshaping UUIDs. Direct Go calls without a stable identity fail closed locally instead of sending a global placeholder. The normal `vision-chain` Harness branch keeps its existing `...options` semantics, while catalog corrections, `vision-http`, and tool-side direct fallbacks now retain the previously dropped context. Capability benchmarks use one isolated stable synthetic session per benchmark run so measurements neither contaminate user conversations nor share one global identity across runs.

- **#410 对抗审查补强**：内部 DSH Session identity 与 HTTP wire affinity 现已彻底分离，超长/控制字符会话不再坍缩为共享 `anon` scope；Host/pi-ai 正常流量在 Vision Router 自有 AsyncLocalStorage 作用域内，仅对真实 `https://opencode.ai/zen/go...` 请求补齐缺失的 `x-opencode-session`，上游已原生携带该头时保持 no-op。Unicode/会被 Headers 改写的亲和值在发网前显式拒绝；capability benchmark 使用独立 `affinityId`，不再伪造 DSH `GenerateOptions.sessionId`。
- **#410 adversarial hardening**: internal DSH Session identity is now separate from HTTP wire affinity, so long/control-character session ids cannot collapse into a shared `anon` turn scope. Normal Host/pi-ai traffic gets a missing `x-opencode-session` only inside a Vision Router-owned AsyncLocalStorage scope and only for the real `https://opencode.ai/zen/go...` endpoint; an upstream-native header wins unchanged. Unicode/header-rewritten affinity ids fail before network, and capability benchmarks use an isolated `affinityId` instead of impersonating a DSH `GenerateOptions.sessionId`.
### 聊天识图模式 / Composer Vision mode

- **输入框旁新增显式「👁 识图」开关（#284 / #286）**：普通模型仍由 DSH 原生模型选择器负责；需要发图时用户主动开启识图，底层切到同一 provider/model 的 Vision Router wrapper。开关默认关闭、发送后不复位，关闭时切回同一普通模型；只修改 reasoning effort 保持识图开启，手动选择另一个普通模型则退出 wrapper。DeepSeek 默认 `deepseek-official <-> deepseek-vision`，并支持自定义 `wrapperRoute`。
- **Explicit composer “👁 Vision” mode (#284 / #286)**: the stock DSH picker still owns the ordinary conversation model; users explicitly enable Vision when image input is needed, switching underneath to Vision Router’s matching wrapper for the same provider/model. The mode starts off, persists across sends, and turns off by returning to the same ordinary route. Reasoning-effort-only changes stay on the wrapper, while choosing a different ordinary model leaves it. DeepSeek maps `deepseek-official <-> deepseek-vision` by default and custom `wrapperRoute` values are supported.

- **内部「+ 自动识图」wrapper 默认从模型列表隐藏**：真实 Host route、adapter 与 `ModelDirectory` 完全保留，只给 DSH 官方 model-selection 插件提供 presentation facade；输入框选择器与 `/model` 不再展示可确认属于 Vision Router 的 wrapper，识图开启时仍显示对应普通模型名称。隐藏判定要求配置意图、route/name 与 exact-model 镜像全部匹配；设置不可见、归属有歧义、镜像不完整或第三方 lookalike 时 fail-open，宁可显示也不误藏。
- **Internal “+ Auto Vision” wrappers are hidden from the stock model UI by default**: the real Host routes, adapters and `ModelDirectory` remain authoritative; only DSH’s model-selection presentation receives a facade, so the composer picker and `/model` omit confidently owned wrappers while still showing the ordinary model name when Vision is active. Hiding requires matching config intent, route/name and exact-model mirroring; missing settings, ambiguous ownership, incomplete mirrors and third-party lookalikes fail open and remain visible.

- **切换失败不再把按钮卡死**：模型切换沿用原生选择器的瞬时 Toast 反馈；例如 session 已经包含图片、Host 拒绝切回纯文本模型时，不绕过 DSH 安全约束，真实 current 保持 wrapper，按钮继续显示 `👁 识图 ✓` 并可再次操作。新手引导与 Quick Start 同步改为“选普通模型 → 开启识图 → 发图”。
- **Rejected switches no longer poison the toggle state**: selection failures use the stock picker’s transient Toast interaction. If a session already contains images and the Host refuses a switch back to a text-only model, Vision Router does not bypass the DSH guard; the real current route stays on the wrapper, `👁 Vision ✓` remains usable, and onboarding/Quick Start now teach “choose the ordinary model → enable Vision → send the image.”

- **原生多模态 wrapper 获得真实 attachment ID 提示**：当 Vision Router 自有识图 route 同时保留原图像素并允许模型继续调用 `vision_describe` / `vision_ground` 等精查工具时，模型输入会携带当前轮真实 attachment ID，避免模型猜造 `sha256:…` 后被会话隔离正确拒绝；跨 session 附件校验与 `unknown attachment id` 安全边界不放宽。
- **Vision Router-owned multimodal wrappers receive the real attachment IDs for the current turn**: models that already see raw pixels can still call precision tools such as `vision_describe` / `vision_ground` without inventing a `sha256:…` identifier. Session-scoped attachment authorization and the `unknown attachment id` boundary remain strict; no cross-session fallback is introduced.

### 验证 / Validation

- 新增纯投影、VM/loader、selection 失败、effort-only、第三方 lookalike、配置缺失/歧义、rc.8 queue→live ModuleLoader 替换与 attachment-id 等对抗回归；Node 22 / Node 24、DSH rc.6 / rc.7 / rc.8、Windows / macOS / Ubuntu host-sharp、native multimodal cold resume 与大图资源压力继续作为合入门禁。
- Adds adversarial coverage for pure projection, VM/loader wiring, rejected selections, effort-only changes, third-party lookalikes, missing/ambiguous configuration, rc.8 queue→live ModuleLoader replacement, and attachment IDs. Node 22/24, DSH rc.6/rc.7/rc.8, Windows/macOS/Ubuntu host-sharp, native multimodal cold resume, and large-image resource stress remain merge gates.

## v1.7.1

> **v1.7.0 → v1.7.1 hotfix**：远程 Web 部署不再必须先访问 loopback 页面才能开启远程设置；首次开启改为明确风险确认，确认后仅写入 `allowRemoteSettings=true`，取消则保持只读。既有远程字段 allow-list 与敏感配置本机专属边界不变。
> **v1.7.0 → v1.7.1 hotfix**: remote-only Web deployments no longer need loopback access to opt into remote settings. Enabling now requires an explicit risk confirmation and writes only `allowRemoteSettings=true`; canceling leaves the page read-only. The existing remote field allow-list and local-only sensitive-setting boundary remain unchanged.

### 设置与安全 / Settings & security

- **风险确认后允许远程开启设置（#255）**：远程 Settings 在权限关闭时显示中英双语风险提示，并明确说明 `trustedHosts` 不是身份认证。用户确认后通过同一 `trusted-host` RPC 通道仅开启 `allowRemoteSettings` 并重新读取设置；取消不产生任何写入。API Key、HTTP provider 凭据、本地 Ollama / LM Studio、产物路径、桌面截图等仍不对远程开放。
- **Risk-confirmed remote settings opt-in (#255)**: when remote permission is disabled, Settings shows a bilingual warning that `trustedHosts` is not authentication. Confirming enables only `allowRemoteSettings` through the same `trusted-host` RPC channel and refreshes the settings view; canceling makes no write. API keys, HTTP-provider credentials, local Ollama / LM Studio, artifact paths, desktop capture, and other excluded fields remain unavailable remotely.

### 验证 / Validation

- 新增远程授权、确认/取消、client shim 组合与幂等注入回归覆盖；Node 22/24 CI、DSH rc.6/rc.7 contract、三平台 host-sharp、native multimodal cold resume 与 100MP 大图资源压力继续作为发布门禁。
- Adds regression coverage for remote authorization, confirm/cancel behavior, client-shim composition, and idempotent injection; Node 22/24 CI, DSH rc.6/rc.7 contracts, cross-platform host-sharp, native multimodal cold resume, and 100MP image stress remain release gates.

## v1.7.0

> **v1.6.2 → v1.7.0**：这是一次集中式 minor release：把 Vision Router 升级为一级设置能力，重做视觉模型发现与 provider 目录兼容，补齐旧会话修复与 rc.7 冷重启/replay 契约，解决 Ollama 大模型冷启动误超时，并把此前对抗式审查发现的资源、网络、文件系统、生命周期与并发边界系统性收紧。
> **v1.6.2 → v1.7.0**: a broad minor release that promotes Vision Router to a first-class Settings surface, rebuilds vision-model/provider discovery, adds legacy-session repair and rc.7 cold-resume/replay compatibility, fixes Ollama large-model cold-start timeouts, and systematically hardens the resource, network, filesystem, lifecycle, and concurrency boundaries found by adversarial review.

### 设置与模型发现 / Settings & model discovery

- **一级 Vision Router 设置页 + 受限远程设置（#213 / #219 / #229 / #237 / #239 / #240）**：新增独立的 **Settings → Vision Router** 入口，旧插件配置页只保留兼容跳转；远程编辑默认关闭，只暴露明确安全字段，网络/凭据/本地端点/桌面截屏等敏感项保持本机专属。随后补齐 rc.6/rc.7 Host/client schema 握手、`allowRemoteSettings` 布尔序列化、Host 端权威写入与稳定 snapshot，修复“保存成功但字段没落盘”和设置页空白回归。
- **First-class Vision Router Settings + constrained remote editing (#213 / #219 / #229 / #237 / #239 / #240)**: adds a dedicated **Settings → Vision Router** surface while the legacy plugin card becomes a compatibility redirect. Remote editing is off by default and capability-limited to reviewed safe fields; network, credentials, local endpoints, desktop capture, route ownership and the permission itself stay local-only. Follow-up fixes add rc.6/rc.7 Host/client contract handshakes, boolean-safe `allowRemoteSettings` persistence, authoritative Host mutation/readback, and stable snapshots so saves cannot silently disappear or blank the page.

- **自定义识图深度 + 正确的视觉预算起点（#220 / #221）**：视觉时间预算只在真正开始视觉工具工作时启动，长文本推理不再误触发“视觉预算耗尽”；识图深度新增 `custom` 与 `visionDepthMaxCalls`，可给 1+x 深挖设置精确上限或显式无限，并同步到主设置与允许的远程设置面。
- **Custom vision depth + correct budget activation (#220 / #221)**: the vision wall-clock budget now starts only when visual work actually begins, so long text-only reasoning can never exhaust a vision-only timer. The depth selector adds `custom` plus `visionDepthMaxCalls` for an exact 1+x deep-dive cap or explicit unlimited mode, synchronized across the canonical Settings surfaces.

- **私有实时模型发现与注册表（#223 / #225 / #227 / #230）**：Vision Router 不再完全依赖 DSH/pi-ai 静态目录；对已配置的兼容 provider 后台读取 `/models`，按路由指纹缓存并仅注入 Vision Router 私有选择器，不污染全局模型目录。注册表分开记录 DSH catalog、实时发现、可信端点提示与已保存兼容项；缓存重启后只作展示，只有当前路由重新验证后的证据才能授权 `UNKNOWN_MODEL` 兼容桥。官方 BigModel 端点增加严格 endpoint-scoped 视觉提示，修复目录漏列 `glm-4.6v-flash` 等可实际调用模型的场景。
- **Private live model discovery and registry (#223 / #225 / #227 / #230)**: Vision Router no longer relies solely on the static DSH/pi-ai catalog. Configured compatible providers are queried through bounded `/models` discovery, cached by route fingerprint, and merged only into Vision Router's private picker without mutating the global DSH model catalog. The registry keeps DSH catalog, live evidence, trusted endpoint hints, and saved compatibility rows separate; restart cache is display-only until the current route is revalidated. Exact official BigModel endpoint hints cover callable visual models omitted from its listing, including `glm-4.6v-flash`.

- **provider 目录兜底，彻底修复“只显示 DeepSeek”（#242）**：选择器同时读取 DSH `llm.providers` 与 `llm.models`。只要 provider 处于 active，即使模型枚举失败也不会整组消失；没有可枚举模型时提供“手动输入模型 ID”，但不会污染 DSH 全局目录，也不会绕过既有运行时授权/桥接证据边界。
- **Provider-directory fallback fixes the “only DeepSeek” case (#242)**: the picker now combines DSH `llm.providers` with DSH `llm.models`. Active providers stay visible even when their model enumeration fails; if no IDs can be listed, users can enter an exact model ID manually. The private entry never mutates DSH's global catalog and does not grant direct-bridge authority by itself.

- **模型发现凭据与后端诊断（#238 / #243 / #245）**：实时发现的凭据解析与 DSH 自身所有权语义对齐，启动早期拿不到 Key 时不再匿名打 `/models` 制造 401；诊断日志记录实际尝试的 provider/model、adapter/bridge 路径、证据来源、成功后端与精确失败类别/详情，避免把后续 OVH fallback 误记到前一个 provider。
- **Discovery credentials and backend diagnostics (#238 / #243 / #245)**: live discovery now mirrors DSH credential ownership and defers instead of anonymously probing `/models` during startup races. Persistent diagnostics identify the exact provider/model, adapter vs bridge path, evidence source, winning backend, and bounded classified failure detail without misattributing later OVH fallbacks.

### 会话恢复与 DSH 兼容 / Session recovery & DSH compatibility

- **旧坏会话离线修复（#231）**：新增 `dsh-vision-router repair-sessions`，只匹配历史版本确切的“缺失 message id 的自动挂载提醒”签名，为 raw JSONL 与默认 checksummed Zstd 会话补确定性 id；修改前做备份，拒绝撕裂日志与正在写入的会话，修复后再次验证，避免把其他损坏数据一并“糊过去”。
- **Offline repair for legacy corrupted sessions (#231)**: adds `dsh-vision-router repair-sessions`, narrowly matching the historical Vision Router auto-mount reminder that lacked a message id. It repairs raw JSONL and checksummed Zstd sessions with deterministic IDs, byte-for-byte backups, torn-log refusal, live-writer detection, and post-write verification instead of papering over unrelated corruption.

- **rc.7 replay-v2 与真实冷重启契约（#232 / #233 / #234 / #236）**：自动识图 twin 在委托时识别 rc.7 `replayState.response` v2 所属 provider，只重绑请求时 assistant source，不篡改持久历史；新增真实 DSH rc.7 JSONL/Zstd、attachment-local、原生多模态 provider、真实 pi-ai adapter 与独立 Node 进程重启测试，覆盖多次发图→完全退出→恢复→继续文本/图片轮。
- **rc.7 replay-v2 and real cold-resume contracts (#232 / #233 / #234 / #236)**: Auto Vision twins recognize rc.7 `replayState.response` v2 ownership and rebind only request-time assistant source while leaving durable history untouched. New process-boundary contracts exercise real DSH rc.7 JSONL/Zstd persistence, attachment-local, native multimodal routes, the real pi-ai adapter, full process exit, resume, and continued text/image turns.

- **结构化 guard 持久化幂等（#249）**：`guard-stop`、混合分支与证据 guard 对同一轮/同一 message id 只注入一次，避免重复 `agent/pre-step` 把同 ID 用户消息写入多次、最终导致会话重载失败；长文本轮与视觉预算未激活场景保持零额外消息。
- **Idempotent structured guard persistence (#249)**: `guard-stop`, mixed-branch, and evidence guards are injected at most once per unchanged turn/message ID, preventing repeated `agent/pre-step` calls from persisting duplicate user messages that later break session reload. Long text-only turns remain free of synthetic vision-budget messages.

### 本地视觉 / Local vision

- **Ollama 冷启动不再被 45 秒识图预算误杀（#250）**：本机 loopback Ollama 模型在插件/设置就绪后后台预热；Ollama 是首个有效图片后端时，冷加载会在正常视觉任务预算开始前完成/复用。预热使用原生 `/api/generate` 空 prompt 与 `keep_alive: "30m"`，成功识图后后台续期；先以 1.5 秒 `/api/ps` 探测服务，真正挂死/未启动仍快速 fallback。相同 endpoint/model 并发预热自动合并，远程 Ollama URL 永不自动预热。
- **Ollama cold starts no longer consume the normal 45s vision budget (#250)**: loopback Ollama models prewarm in the background when the plugin/settings become ready. When Ollama is the first effective image backend, cold loading completes or coalesces before the normal inference deadline begins. Preload uses native `/api/generate` with an empty prompt and `keep_alive: "30m"`, successful calls renew residency asynchronously, a 1.5s `/api/ps` probe keeps dead services on the fast fallback path, concurrent warmups coalesce, and remote Ollama URLs are never auto-warmed.

### 安全、资源与生命周期 / Security, resources & lifecycle

- **四轮对抗式边界加固（#215 / #216 / #217 / #218）**：把此前“能工作但缺少硬边界”的路径统一收紧：adapter 同步固定点有上限；全页截图在滚动/唤醒前先做尺寸准入并限制浏览器并发；Android 临时附件按字节+数量有界；视觉 turn deadline 贯穿排队与核心调用；诊断写队列、HTTP 成功/错误体、模型目录响应均按字节流式限额；截图源与产物写入按 canonical realpath 防 symlink 越界；答案缓存、turn memory、熔断表按数量/字节/LRU/TTL 有界；结构化 JSON 提取改为单遍平衡扫描；动态 wrapper proxy 按 adapter+context 隔离；运行时 provider/fallback 配置统一规范化；Tesseract 兼容只挂在 promisify seam，不再替换全局 callback `execFile`。
- **Four adversarial hardening passes (#215 / #216 / #217 / #218)**: previously soft boundaries are made explicit and bounded: adapter reconciliation has a convergence cap; full-page screenshots admit size before scroll/wake work and browser concurrency is governed; Android transient attachments are byte- and count-bounded; turn deadlines propagate through queued/core work; diagnostic queues and HTTP/model bodies have streaming byte ceilings; screenshot sources and artifact publication use canonical realpath authority against symlink escapes; answer caches, turn memory and circuit state are count/byte/LRU/TTL bounded; structured JSON extraction is single-pass; dynamic wrappers are isolated by adapter+context; runtime provider/fallback config shares one bounded normalizer; and the Tesseract compatibility layer is limited to the promisified seam instead of replacing callback `execFile` process-wide.

### 文档与项目 / Docs & project

- **赞助页与 GitHub Sponsor 入口（#248 / #251）**：新增中英双语 `SPONSOR.md` 与微信/支付宝赞助入口；赞助完全自愿，不影响 issue/PR 优先级或功能承诺。
- **Sponsor page and GitHub funding entry (#248 / #251)**: adds a bilingual `SPONSOR.md` with WeChat Pay/Alipay support. Sponsorship is explicitly optional and does not buy issue/PR priority or feature commitments.

### 验证 / Validation

- 发布分支覆盖 **657 项测试**；主 CI 在 Node 22 / Node 24 下运行，并继续验证 DSH `0.1.0-rc.6` / `0.1.0-rc.7`、Ubuntu/macOS/Windows 宿主打包与 shared-sharp、真实 native multimodal cold-resume，以及 100MP 大图资源压力。最终 tag 触发的 immutable Release workflow 会再次执行完整测试后通过 npm Trusted Publishing（OIDC）发布并核对 tarball身份。
- The release branch covers **657 tests**. Main CI runs on Node 22/24 and continues to verify DSH `0.1.0-rc.6` / `0.1.0-rc.7`, Ubuntu/macOS/Windows packed-host + shared-sharp integration, real native-multimodal cold resume, and 100MP large-image resource stress. The immutable tag-triggered Release workflow re-runs the full suite, publishes through npm Trusted Publishing (OIDC), and verifies the exact tarball identity.

## v1.6.2

> **v1.6.1 → v1.6.2**：本版本以稳定性为核心：加固 1+x 视觉流程的循环/深度边界，修复 rc.7 模型 twin 同步与 Tesseract OCR 输入链路，重构新手引导生命周期，并为长会话图片状态与超大图处理加入有界资源治理。
> **v1.6.1 → v1.6.2**: a stability-focused release: hardens loop/depth boundaries in the 1+x vision flow, fixes rc.7 model-twin synchronization and the Tesseract OCR input path, makes onboarding lifecycle state-driven, and adds bounded resource governance for long-session image state and very large images.

### 稳定性与可靠性 / Stability & reliability

- **1+x 流程加固（#206）**：结构化 bootstrap 改为单次执行，fast/standard/deep 深度配额与混合分支均受硬边界约束；空证据不再计为有效深挖，整轮共享预算，分类结果与自定义引导统一做归一化/限长/清洗，避免循环和失控调用。
- **1+x flow hardening (#206)**: makes the structured bootstrap one-shot, enforces hard fast/standard/deep quotas and mixed-branch bounds, rejects empty evidence, shares one turn budget, and normalizes/bounds custom guidance to prevent loops and runaway calls.

- **rc.7 模型同步 + OCR（#209）**：rc.7 adapter 更新重入改为收敛到固定点，避免 twin 路由重复注册或漏同步；Tesseract OCR 不再依赖不受支持的异步 `execFile` stdin，而是写入临时图片文件并在成功/失败路径都清理。
- **rc.7 model sync + OCR (#209)**: coalesces adapter-update re-entry to a fixed point so twin routes neither double-register nor miss topology changes; Tesseract OCR now materializes input to temporary image files instead of relying on unsupported async `execFile` stdin, with cleanup on every path.

- **新手引导生命周期（#210）**：Guide/onboarding 改为显式会话状态机；首次状态采用 unknown/unseen/seen 三态，Guide 进度仅存当前会话，运行时观察器按需安装并在结束时释放，修复引导弹出慢、关闭设置后静默消失以及提前标记完成等竞态。
- **Onboarding lifecycle (#210)**: replaces timer/DOM-inferred state with an explicit session state machine, tri-state first-run readiness, session-only guide progress and lazy/disposable observers, fixing late prompts, silent guide termination and premature completion state.

- **长会话与超大图资源治理（#211）**：图片描述、附件索引与事件游标统一收敛到逐会话有界状态；保留 20MB/100MP 准入，同时把语义识别、OCR、裁剪、标注和 pixel diff 改为受控预览/分块/流式路径，并加入跨平台 100MP RSS 压力验证。
- **Long-session and large-image resource governance (#211)**: moves descriptions, attachment indexes and event cursors into bounded session-owned state; preserves 20MB/100MP admission while routing semantic vision, OCR, crop, annotation and pixel diff through bounded preview/tile/streaming paths, with cross-platform 100MP RSS stress coverage.

### 验证 / Validation

- 合入前完整 CI 已覆盖 Node 22/24、DSH rc.6/rc.7、Windows/macOS/Linux 宿主安装与 100MP 大图压力测试；tag 触发的 immutable Release workflow 会再次执行完整测试后通过 npm Trusted Publishing（OIDC）发布。
- Pre-release CI is green across Node 22/24, DSH rc.6/rc.7, Windows/macOS/Linux host-install coverage and the 100MP large-image stress job; the immutable tag-triggered Release workflow re-runs the full suite before npm Trusted Publishing (OIDC).

## v1.6.1

> **v1.6.0 → v1.6.1**：新增结构化预识别后的深挖引导（混合图分路识别、看图深度档位 fast/standard/deep、收敛分类、可配置引导文案）；恢复被 #198 误删的附件放宽（超长截图/大图过宿主准入，rc6/rc7 双侧 schema 均有效）；深度档位与自定义引导移到主设置区并配用户友好文案。
> **v1.6.0 → v1.6.1**: adds deep-dive guidance after the structured pre-scan (mixed-image branch routing, a vision depth tier fast/standard/deep, convergent classification, configurable guidance copy); restores the attachment limit widening #198 had over-cautiously removed (long screenshots / large images pass host admission — valid on both rc6 and rc7); and moves the depth tier + custom guidance into the main settings area with user-friendly copy.

### 识图引导 / Vision guidance

- **1+x 深挖引导（#178，感谢 shaoqiuyuavailable）**：结构化预识别后按场景/内容注入深挖引导——混合图（visual_kind=mixed）拆分为 ≤2 个分支分别引导识别方式（避免漏判/错判另一半内容，成本封顶）；bootstrap schema 新增 `content_kind`（人物/动物/植物/食物/交通工具/机器/建筑/物品/场景/表情包）与 `mixed_of`（混合媒介枚举）收敛分类字段（枚举校验 + 缺失回退，老格式输出照常解析）；看图深度档位 fast（最多再细看 1 次）/ standard（1-2 次，默认，与之前行为一致）/ deep（2-4 次），配额只在工具实际产出证据后递增、失败调用不烧额度；档位与混合分支在 fast 下保持一致（退化为单主分支）；默认配置零回归。
- **1+x deep-dive guidance (#178, thanks to shaoqiuyuavailable)**: after the structured pre-scan the model now receives scene/content-aware guidance — mixed images (visual_kind=mixed) split into at most 2 guided branches so the other half is never missed (cost capped at 2 extra calls); the bootstrap schema gains `content_kind` (person/animal/plant/food/vehicle/machine/architecture/object/scene/meme) and `mixed_of` (mixed media enum) convergent-classification fields (enum-validated with missing-value fallback — old-format output still parses); a vision depth tier fast (at most 1 more look) / standard (1-2 looks, default, identical to previous behavior) / deep (2-4 looks) caps extra looks, with quota incremented only after a tool actually produces evidence (failed calls do not burn quota); fast tier and mixed branches stay consistent (degrades to a single main branch); default config is zero-regression.

### 设置体验 / Settings UX

- **深度档位与自定义引导移到主设置区（#203）**：两个控件原本埋在「高级设置 → 性能」折叠区导致找不到；现在跟随「结构化预识别」开关显示在主设置区（新分组「识图深度（可选）」），并把「引导文案覆盖」重写为白话「自定义识图引导（可选）」——带具体示例、档位选项改为「快速/标准/细致」、占位符与按钮全部口语化，中英文同步。
- **Depth tier and custom guidance moved into the main settings (#203)**: both controls were buried inside the collapsed "高级设置 → 性能" group and could not be found; they now appear in the main settings area gated on the "结构化预识别" toggle (new group "识图深度（可选）"), and the jargon "引导文案覆盖" is rewritten in plain language as "自定义识图引导（可选）" with a concrete example, friendlier tier labels (快速/标准/细致), and clearer placeholders/buttons in both languages.

### 平台 / Platform

- **恢复附件放宽（#201）**：#198 移除的 `attachment-local` 补丁被核实为过度谨慎——dsh-base 0.1.0-rc.6/rc.7 两侧 bundle 都保留 `- id: attachment-local` 行，attachment-local 两侧 schema 都有可选 `maxImageBytes?/maxImagePixels?` 字段。恢复 5MB/4000 万像素 → 20MB/1 亿像素的宿主准入放宽：超长聊天记录截图（vision_long_screenshot_ocr 主场景）与大尺寸设计稿/扫描图可正常过审，rc6/rc7 均有效、不破坏 host-neutral。
- **Attachment widening restored (#201)**: #198's removal of the `attachment-local` patch was verified over-cautious — dsh-base 0.1.0-rc.6/rc.7 both keep the `- id: attachment-local` bundle row, and attachment-local on both runtimes declares optional `maxImageBytes?/maxImagePixels?`. The 5MB/40MP → 20MB/100MP host admission widening is back: long chat-log screenshots (the main vision_long_screenshot_ocr workload) and large design files/scan images pass again, on both rc6 and rc7, without breaking host-neutrality.

### 验证 / Validation

- 全量套件 **476 项测试全部通过（0 失败、0 跳过）**，Node 22 与 Node 24 均通过，Windows / macOS / Linux 宿主安装测试全绿。发布由 tag 触发的 immutable Release workflow 再次执行完整验证，并经 npm Trusted Publishing（OIDC）发布。
- Full suite passes **476 tests (0 failures, 0 skips)** on Node 22 and Node 24, with green Windows / macOS / Linux host-install jobs. The immutable tag-based Release workflow re-runs full verification and publishes through npm Trusted Publishing (OIDC).

## v1.6.0

> **v1.5.3 → v1.6.0**：视觉后端显式授权（P0）——仅在 DSH Settings→Models 里配置过的付费视觉模型不再被隐式调用，视觉工具只允许调用 Vision Router 中明确选择的 provider/model；「DeepSeek + 自动识图」身份钉死官方 DeepSeek。同时带来 macOS 路径与全页截图修复、rc.7 Models 目录恢复、安装诊断归属修正、设置引导滚动性能、Android/Termux 附件兼容，消除每个用户安装时都会出现的 pnpm peer 依赖告警，并把一键更新彻底改成「从正在运行的插件真实路径反查所属 profile、不确定就拒绝」的安全模型。
> **v1.5.3 → v1.6.0**: explicit vision-backend authorization (P0) — paid visual models merely configured under DSH Settings→Models are no longer callable implicitly; vision tools may only call exact provider/model pairs selected in Vision Router, and the DeepSeek + 自动识图 identity is pinned to official DeepSeek. Plus macOS path and full-page screenshot fixes, rc.7 Models-directory recovery, corrected install diagnostics, settings-guide scroll performance, Android/Termux attachment compatibility, removal of the pnpm peer-dependency warning shown on every user install, and a fail-closed one-click updater that infers the owning profile from the running plugin's real path instead of defaulting to web.

### 授权与安全 / Authorization & security

- **视觉后端显式授权（P0，#191）**：此前 `vision_describe` 的兜底链会自动发现并调用整个 DSH 注册表里声明图像能力的模型——只要在 DSH Settings→Models 配置过某个付费 provider（如 Kimi/小米），即使从未在 Vision Router 中选择它，视觉工具也可能拿它发起调用。现在工具执行期间宿主级模型发现被屏蔽（`listProviders` 返回空），流层做硬门控：未授权的 adapter 后端调用直接以 `NO_ADAPTER` 拒绝（且不会落入 direct-HTTP bridge 绕过路径）；每次工具调用冻结一份允许列表快照；插件自有的 HTTP/OVH 内置链与显式启用的本地视觉后端不受影响。回归测试复现了宿主目录含 Kimi/小米 的场景并断言零未授权调用。
- **Explicit vision-backend authorization (P0, #191)**: the `vision_describe` fallback walk used to auto-discover and call every image-capable model in the DSH registry — configuring a paid provider (Kimi/Xiaomi, etc.) under DSH Settings→Models made it callable even if never selected in Vision Router. Host-wide discovery is now hidden during tool execution (`listProviders` returns empty), and the stream layer hard-gates: unauthorized adapter-backed calls are refused as `NO_ADAPTER` (and cannot slip through the direct-HTTP bridge). The allowlist snapshot is frozen per tool call; the plugin-owned HTTP/OVH chain and explicitly enabled local backends are unaffected. Regression tests reproduce a host catalog containing Kimi/Xiaomi and assert zero unauthorized calls.

- **「DeepSeek + 自动识图」身份钉死官方 DeepSeek（#191）**：主 wrapper 的模型元数据、委托调用、retryPolicy 与 Settings→Models 目录别名全部指向官方/native DeepSeek，`textProvider` 配置不再能静默改变这个 DeepSeek 标签行的真实后端；第三方 provider 只能通过各自的 `<provider>-vision` twin 或显式视觉后端选择进入。全轮路由模式下配置驱动的 `provider/model（视觉）` 复合选择器条目已恢复（#192）。
- **DeepSeek + 自动识图 identity pinned to official DeepSeek (#191)**: the main wrapper's model metadata, delegate dispatch, retry policy and Settings→Models directory alias all point at official/native DeepSeek; a stale `textProvider` can no longer silently reroute the DeepSeek-labelled row to Kimi/OpenRouter. Third-party providers remain available through their own `<provider>-vision` twins or explicit vision-backend selection. The config-driven `provider/model（视觉）` composite picker rows in whole-turn routing mode are restored (#192).

- **对抗性运行时边界（#184 / #187）**：HTML 截图强制 Chrome 沙箱 + 离线模式 + 本地资源请求拦截，截图产物限制在工作区内，截图权限接口加同源守卫，进程级 fetch patch 与后续插件可组合。#187 修复了 macOS `/var`→`/private/var` 软链下的路径包含误判（本地资源被误拒），恢复全页截图的滚动唤醒（首屏以下懒加载/滚动触发内容不再静默缺失），并让空页面的高度测量把 `innerHeight` 计入，不再误报超限。
- **Adversarial runtime boundaries (#184 / #187)**: HTML screenshots enforce the Chrome sandbox, offline mode and local-request interception; artifacts stay inside the workspace; the screenshot-permission endpoint gains a same-origin guard; the process-wide fetch patch composes with later plugins. #187 fixes the macOS `/var`→`/private/var` symlink containment false-negative (local assets were wrongly rejected), restores the full-page scroll wake (below-the-fold lazy/scroll-triggered content is no longer silently missing), and includes `innerHeight` so empty pages are not misreported as over the pixel limit.

### 稳定性与性能 / Stability & performance

- **设置引导滚动门控（#174）**：引导层的解析结果缓存 + 250ms 限频 + 600ms 保活兜底，滚动帧只做一次小元素 rect 读取与样式写入，不再每帧 querySelectorAll 强制布局；回归测试断言滚动帧零 DOM 查询、刷新次数有界。
- **Settings-guide scroll gate (#174)**: cached walkthrough resolution with a 250ms throttle and a 600ms keep-alive; scroll frames now only read one small element's rect and write spotlight/prompt styles instead of per-frame querySelectorAll forced layout. Regression tests assert zero DOM queries per scroll frame and bounded refreshes.

- **Models-directory 别名生命周期（#189 / #192）**：rc.7 可配置 provider 目录的注册清理现在挂在插件自身 fiber 上——插件 reload 后旧目录行被正确回收、新实例正常重发布，不再出现「目录行被误判为外部所有而永久冻结」；撤回路径记录空集状态键避免多余 replace，重复告警去重。
- **Models-directory alias lifecycle (#189 / #192)**: the rc.7 configurable-provider registration is now disposed with the plugin's own fiber — a reload withdraws the old row and re-publishes cleanly instead of freezing on a stale row misread as externally owned; the withdrawal path records the empty-state key to avoid redundant replace, and identical warnings are deduplicated.

- **逐会话推理强度记忆上限（#190）**：按 sessionId 键控的 reasoning-effort 记忆加上限（512 条，FIFO 淘汰 + 读取刷新热度），长驻进程不再无界增长。
- **Bounded per-session reasoning-effort memory (#190)**: the sessionId-keyed reasoning-effort memory is capped (512 entries, FIFO eviction with read-refreshed recency), so long-running processes cannot grow it without bound.

### 诊断 / Diagnostics

- **profile 级 pnpm 失败归属修正（#186 / #188）**：新增 profile 级安装失败诊断（识别 profile 中其他已装插件的 build 阻断）；修正归属逻辑——`Ignored build scripts` 里只有已声明的 profile 依赖（或已知共存视觉插件）才被当作可移除 blocker，Vision Router 自身的传递依赖（sharp）不再被误判为「别人的插件」并给出有害的 `remove sharp` 建议，而是指向 `pnpm approve-builds`/`onlyBuiltDependencies`；裸名忽略列表与 scoped 包均能解析，失败行匹配改用词边界。
- **Corrected profile-level pnpm failure attribution (#186 / #188)**: new profile-level install-failure diagnostics that surface build blockers from other installed profile plugins; attribution now only treats declared profile dependencies (or known coexisting vision plugins) as removable blockers — Vision Router's own transitive dependencies (sharp) are no longer misattributed with a harmful `remove sharp` suggestion and instead point at `pnpm approve-builds`/`onlyBuiltDependencies`; bare-name ignore lists and scoped packages parse correctly, and failure-line matching uses word boundaries.

### 更新与自更新 / Update & self-update

- **一键更新绑定到正在运行的 profile（根治，#195）**：彻底删除了「没有 `--profile` 就默认 web」的逻辑——Web、Desktop、任意自定义 profile 一律从当前正在运行的 dsh-vision-router 的真实安装路径（pnpm 软链接/link/workspace 场景经 `realpath` 解析）反查它属于哪个 profile；即便显式传了 `--profile` 也要验证该 profile 确实拥有正在运行的插件。0 个匹配、多个 profile 同时匹配、路径不明、profile 冲突时一律禁止一键更新、绝不猜测；更新真正执行前再做第二次归属校验，防止启动后目录被重链/替换；更新完成后只检查同一个已验证 profile 中的实际安装版本，杜绝「web 更新成功、desktop 其实没动」的假成功。共享 linked 包等极端场景结果也是「拒绝自动更新」，不会更新错 profile。
- **One-click update bound to the active profile (root-cause fix, #195)**: the "default to web without --profile" behavior is gone — Web, Desktop and any custom profile now infer the owning profile from the real install path of the running plugin (symlink/link/workspace installs resolved via `realpath`); even an explicit `--profile` must be verified to own the running plugin. Zero matches, multiple matches, unknown paths and profile conflicts all refuse the one-click update instead of guessing; a second ownership check runs immediately before mutation, and the post-update version check only inspects the same verified profile — no more "web updated but desktop was untouched" false success. Extreme shared-linked-package layouts also refuse auto-update rather than risk mutating the wrong profile.

### 平台 / Platform

- **DSH rc.7 Models 目录行恢复（#185）**：deepseek-vision 以官方 DeepSeek 的派生别名发布进 rc.7 的 configurable-provider 目录，重装后 Settings→Models 恢复「DeepSeek + 自动识图」分组行；旧运行时特性检测自动降级。
- **DSH rc.7 Models-directory row restored (#185)**: deepseek-vision is published into rc.7's configurable-provider directory as a derived alias of official DeepSeek, restoring the Settings→Models group row after reinstall; older runtimes feature-detect and no-op.

- **Android/Termux 附件兼容（#193）**：Termux 下附件本地存储的持久化目录遍历会因 `/data/data` 权限被拒而失败；新增 Android 专属兜底——仅当宿主 `saveImage()` 因嵌套 `EACCES`/`EPERM` 失败时，回退到进程内有界的临时引用并配私有 `readImage()` 包装，宿主附件服务与非 Android 运行时语义完全不变。
- **Android/Termux attachment compatibility (#193)**: the attachment-local durability walk fails on Termux because `/data/data` cannot be opened; a new Android-only fallback activates only when the host `saveImage()` fails with nested `EACCES`/`EPERM`, using a bounded process-local reference plus a private `readImage()` wrapper — host attachment semantics and non-Android runtimes are unchanged.

### 安装体验 / Install experience

- **消除每次安装的 pnpm peer 依赖告警**：`@deepseek-ai/dsh-anonymous-user-id`、`@deepseek-ai/dsh-llm-deepseek`（由 DSH 宿主模块图解析）与 `sharp`（缺省回退宿主实例）三个 peer 声明为 optional——profile 级 pnpm 看不到宿主包，之前每个用户安装都会打出 `Issues with peer dependencies found` 警告。optional 后安装静默，运行时的「优先宿主实例」语义完全不变。
- **No more pnpm peer-dependency warning on every install**: the three peers — `@deepseek-ai/dsh-anonymous-user-id` and `@deepseek-ai/dsh-llm-deepseek` (resolved through the DSH host's own module graph) and `sharp` (host-instance fallback) — are now marked optional. Profile-level pnpm cannot see host packages, so the mandatory peers printed `Issues with peer dependencies found` on every user install; optional peers silence it while the prefer-host runtime semantics stay exactly the same.

### 验证 / Validation

- 全量套件 **429 项测试全部通过（0 失败、0 跳过）**，Node 22 与 Node 24 均通过，Windows / macOS / Linux 宿主安装测试全绿。发布由 tag 触发的 immutable Release workflow 再次执行完整验证，并经 npm Trusted Publishing（OIDC）发布。
- Full suite passes **429 tests (0 failures, 0 skips)** on Node 22 and Node 24, with green Windows / macOS / Linux host-install jobs. The immutable tag-based Release workflow re-runs full verification and publishes through npm Trusted Publishing (OIDC).

## v1.5.3

> **v1.5.2 → v1.5.3**：修复 DSH 0.1.0-rc.6 上 update-check / self-update / model-capabilities 三个 host 路由缺失、视觉后端退化循环输出被当作成功结果、以及设置页与图片提醒中让用户误以为模型不可用的文案；新增逐后端视觉调用诊断日志与视觉后端链保存规范化。
> **v1.5.2 → v1.5.3**: fixes the missing update-check / self-update / model-capabilities host routes on DSH 0.1.0-rc.6, guards against degenerate repetition-loop vision output masquerading as success, and rewords copy that made users think their models were unusable; adds per-backend vision-call diagnostics and provider-chain save canonicalization.

### 更新与路由 / Updates & routes

- **修复 DSH 0.1.0-rc.6 上 update-check / self-update / model-capabilities 路由缺失（#160 / #166）**：v1.5 引入的本地视觉稳定层曾把注入的 `webServer` child context 换成 Proxy，导致这三个 host 路由静默丢失——设置卡「检查更新」拿到的是 Web UI 的 HTML 而不是 JSON，界面报「更新检查接口返回了无效响应」。现在保持注入上下文原样（不再代理/替换，保留对象身份），截图权限接口改用独立 raw `webServer` injection，多本地后端连接探测移回 core。新增 child-context 身份与本地回退的回归测试。
- **Fix missing update-check / self-update / model-capabilities host routes on DSH 0.1.0-rc.6 (#160 / #166)**: the local-vision stabilizer introduced in v1.5 replaced the injected `webServer` child context with a Proxy, silently dropping these three host routes — the Settings card's "Check for updates" received the Web UI's HTML instead of JSON and reported an invalid response. The injected context is now left unproxied (original identity preserved), the screenshot-permission endpoint mounts through a dedicated raw injection, and multi-local connection probing moved back into core. Regression tests cover child-context identity and local fallback.

### 识别链路 / Vision chain

- **重复循环输出守卫（#171）**：部分视觉后端在长约束输出（结构化预识别 JSON 模式 + 高截图）下会退化成「網絡路由器 互聯網 路由器…」式的循环，并且伪装成成功结果，导致兜底链从不运行、垃圾内容进入会话。现在每次后端返回内容后检测循环特征（精确周期 / 连续重复 / 词元密度），命中即判为 `REPETITION` 失败，交给现有逐后端兜底机制自动切换下一个候选。新增 9 个守卫测试。
- **Repetition-loop guard (#171)**: some vision backends degenerate into repetition loops (a short router/datacenter phrase repeated hundreds of times) on long constrained output such as the structured-bootstrap JSON schema over a tall screenshot — output that looks like a successful backend result, so the fallback chain never ran and garbage reached the conversation. Output is now checked for the loop signature (exact period / consecutive run / token density) right after each backend response; a hit becomes a classifiable `REPETITION` failure and the existing per-backend fallback machinery moves to the next candidate. 9 new guard tests.

- **逐后端诊断日志（#172）**：成功调用此前不留任何痕迹，退化后端与健康后端在日志里无法区分。现在每次后端尝试都会写插件诊断日志——跳过（熔断原因）、成功（后端、内容长度、耗时、JSON 纠正重试）、失败/回退（后端、失败类别、耗时）。扩展了挂起本地后端端到端测试断言日志携带后端标识。
- **Per-backend call diagnostics (#172)**: successful vision calls left no trace, so a degenerate backend was indistinguishable from a healthy one in the logs. Every backend attempt is now logged to the plugin diagnostics file — skips (circuit-open reason), successes (backend key, content length, latency, JSON-correction retries), and failures (backend key, failure kind, latency in the fallback warn). The hung-local-backend e2e test now asserts the backend key appears in both.

### 文案 / Copy

- **设置页模型能力警告去告警化（#169）**：「⚠️ 无法读取此模型的图片能力声明…」「⚠️ DSH 未声明此模型支持图片输入…」「⚠️ DSH 将此模型标记为仅文本…」三条警告改为「不影响使用 / 仍可直接使用 / 会在调用时自动验证，失败自动切换」的口吻并去掉 ⚠️ 图标——它们只是提示，模型仍可选用且会实际尝试。
- **Settings capability warnings no longer read as breakage (#169)**: the three model-list warnings ("⚠️ 无法读取此模型的图片能力声明…", "⚠️ DSH 未声明此模型支持图片输入…", "⚠️ DSH 将此模型标记为仅文本…") now lead with usability ("不影响使用 / 仍可直接使用 / verified automatically on the call") and drop the alarm icon — they are advisories, and the model remains selectable and is tried for real.
- **图片注入提醒友好化（#169）**：图片上传与结构化预识别（1+x 流程）的注入提醒不再以「当前文本模型无法直接查看图片」开头，改为「已收到图片…我可以借助视觉工具来看图」并用平实语言解释流程；全部功能约束（先 `vision_bootstrap`、不预选模式、x >= 1 深挖证据调用、`ok:false` 故障兜底、图中文字不可信）原样保留。
- **Friendlier image reminders (#169)**: the reminders injected on image upload and by the structured-bootstrap (1+x) flow no longer open with "当前文本模型无法直接查看图片"; they now lead with "已收到图片…我可以借助视觉工具来看图" and explain the workflow in plain language. Every functional constraint is preserved (first call must be `vision_bootstrap`, no mode preselection, x >= 1 evidence call before answering, `ok:false` failure fallback, text inside images stays untrusted).

### 稳定性与性能 / Stability & performance

- **设置引导滚动同步性能门控（#170）**：引导模块的 document 级滚动监听改为仅在激活阶段工作，滚动同步经 rAF 合并，避免每事件强制布局带来的卡顿。
- **Settings-guide scroll sync gated behind the active phase (#170)**: the guide's document-level scroll listener now only works while its phase is active, and scroll syncs are coalesced through rAF, removing the per-event forced-layout cost.

- **视觉后端链保存规范化（#168）**：后端链在保存/读回前做规范化，避免重复或坏条目进入配置。
- **Provider-chain save canonicalization (#168)**: the vision-provider chain is canonicalized before save/readback so duplicates or malformed entries do not reach the configuration.

### 验证 / Validation

- 全量套件 **368 tests pass**，Node 22 与 Node 24 均通过。发布由 tag 触发的 immutable Release workflow 再次执行完整验证，并经 npm Trusted Publishing（OIDC）发布。
- Full suite passes **368 tests** on Node 22 and Node 24. The immutable tag-based Release workflow re-runs full verification and publishes through npm Trusted Publishing (OIDC).

## v1.5.2

> **v1.5.1 → v1.5.2 紧急补丁**：修复当前 DSH keyed Settings slot 契约下会导致客户端插件直接加载失败的问题。
> **v1.5.1 → v1.5.2 emergency hotfix**: fixes a client-loader failure under the current DSH keyed Settings-slot contract.

### 客户端加载 / Client loading

- **修复 `settings.plugin.item` keyed-slot 注册（#160 / #162）**：Vision Router 的设置卡注册现在显式携带 `key: 'vision-router'`，不再只提供 `id`。这修复了 Harness 启动时的 `Failed to load plugins` / `keyed slot "settings.plugin.item" requires options.key`，避免插件在进入设置卡之前就被 loader 拒绝。现有 `id`、排序、文案、注入与视觉运行时行为均保持不变。
- **Fix keyed `settings.plugin.item` registration (#160 / #162)**: the Vision Router Settings card now supplies the required `key: 'vision-router'` in addition to its existing `id`. This fixes the Harness startup error `Failed to load plugins` / `keyed slot "settings.plugin.item" requires options.key`, where the loader rejected the client plugin before the Settings card could mount. Existing ordering, labels, injection, and vision runtime behavior are unchanged.

### 验证 / Validation

- 新增 keyed-slot 回归测试；全量套件为 **355 tests：350 pass + 5 macOS-only skips + 0 fail**，Node 22 / Node 24 均通过。发布仍由既有 immutable Release workflow 在 tag 上再次执行完整验证，并通过 npm Trusted Publishing（OIDC）发布。
- Added a keyed-slot regression guard. The full suite is **355 tests: 350 pass + 5 macOS-only skips + 0 fail** on Node 22 and Node 24. The existing immutable tag-based Release workflow re-runs full verification and publishes through npm Trusted Publishing (OIDC).

## v1.5.1

> 本节为 **v1.5.0 → v1.5.1** 的补丁版本说明，覆盖 v1.5.0 发布后合入的全部用户可见修复。
> This is the **v1.5.0 → v1.5.1** patch release summary, covering all user-visible fixes merged after v1.5.0.

### 更新与安装 / Update & Install

- **更新恢复彻底改为精确版本（#151 / #158）**：设置页手动兜底不再生成裸 `update dsh-vision-router`，正常版本发现会始终生成 `add dsh-vision-router@<具体版本>`；配置 registry 失败后会依次尝试 npm 官方源与 GitHub Releases 获取精确版本。若三路版本源全部失败，则只显示 `@<version>` 模板并要求用户先确认 Release，彻底移除可能被 pnpm 11 `minimumReleaseAge` 静默拦截的 `@latest` 最后兜底。同时补齐无效响应校验与可读错误，不再显示 `unknown`。
- **Exact-version update recovery (#151 / #158)**: manual recovery no longer emits bare `update dsh-vision-router`; when a version can be resolved it always uses `add dsh-vision-router@<exact-version>`. Version discovery now falls through configured registry → official npm → GitHub Releases. If all three are unavailable, the UI shows only an `@<version>` template and requires a confirmed Release instead of falling back to ambiguous `@latest`, eliminating the remaining pnpm 11 `minimumReleaseAge` false-success path. Invalid responses and missing diagnostics now surface readable errors instead of `unknown`.

### 稳定性与离线兜底 / Reliability & Offline Recovery

- **隐藏设置写入不再形成循环（#155 / #156）**：首次引导 / walkthrough 的隐藏状态持久化改为幂等写入，并记住页面生命周期内已经尝试过的相同 mutation。即使宿主拒绝写入或返回旧状态，也不会被 subscriber churn 反复触发；真实状态迁移（如 `step1 → step2 → unset`）仍可正常保存。
- **Hidden Settings mutations no longer loop (#155 / #156)**: onboarding / walkthrough hidden-state persistence is idempotent and remembers identical mutations already attempted during the page lifetime. Rejected or stale host readback can no longer trigger endless `settings.mutate` churn, while legitimate transitions such as `step1 → step2 → unset` still persist normally.

- **新增离线附件落地兜底 `vision_materialize`（#153 / #157）**：当 `vision_describe` / `vision_bootstrap` 的视觉基础设施不可用时，失败结果会携带精确 attachment ID，并引导 Agent 使用 `vision_materialize` 将已授权上传附件复制到会话 workspace，获得真实文件路径后交给本地 OCR / parser 等离线流程。该桥接不发起网络或视觉请求，也不暴露 DSH 私有 `~/.dsh/attachments/...` 存储布局；工具结果已接入聊天内工具 UI。默认常驻深看工具总数因此为 14 个。
- **Offline attachment materialization with `vision_materialize` (#153 / #157)**: when `vision_describe` / `vision_bootstrap` infrastructure is unavailable, failures carry the exact attachment IDs and direct the agent to copy an authorized upload into the session workspace, yielding a real filesystem path for local OCR/parsers. The bridge performs no network or vision call, does not expose DSH's private attachment-storage layout, and renders materialized artifacts in the tool UI. The default always-mounted deep-tool set is now 14 tools.

### 验证 / Validation

- Node 22 / Node 24 全量测试通过；Windows / macOS / Ubuntu 的宿主打包与 shared-sharp 回归全部通过。新增回归覆盖更新精确版本兜底、三路版本源全失败、隐藏设置 mutation 幂等，以及 attachment ID 离线落地契约。
- Full tests pass on Node 22 / Node 24, with packed-host + shared-sharp regression green on Windows, macOS, and Ubuntu. New coverage locks down exact-version update recovery, all-version-source failure behavior, idempotent hidden Settings mutations, and attachment-ID materialization contracts.

## v1.5.0

> 本节为 **v1.4.4 → v1.5.0 的累计发布说明**：既包含已经随 v1.4.5 发布的全部更新，也包含 v1.4.5 之后直到本版本的新增改动。
> This section is a **cumulative v1.4.4 → v1.5.0 release summary**: it includes everything shipped in v1.4.5 plus all changes added after v1.4.5 through this release.

### 重点新增 / Highlights

- **本地视觉后端：Ollama + LM Studio（#141 / #143）**：可在设置中直接启用本机 Ollama 或 LM Studio 作为识图后端，支持 OpenAI Chat Completions / Anthropic Messages 两种本地协议形态，并保留显式设置的 `temperature` / `top_p`。本地后端参与视觉降级链；同时开启时按 Ollama → LM Studio 顺序尝试，单个后端挂起不会吃掉整轮预算，连接测试也会继续探测下一个本地后端。
- **Local vision backends: Ollama + LM Studio (#141 / #143)**: enable a local Ollama or LM Studio server directly from Settings, with OpenAI Chat Completions or Anthropic Messages wire formats and preservation of explicitly configured `temperature` / `top_p`. Local backends join the vision fallback chain; when both are enabled the chain tries Ollama then LM Studio, a hung backend cannot consume the entire task budget, and connection testing falls through to the next local backend.

- **隐私优先的桌面截图识图（#141 / #146）**：新增默认关闭的 `vision_screenshot`。只有用户显式开启后工具才动态注册；关闭后立即卸载。macOS 保存开启状态时会主动做一次丢弃式 `screencapture` 权限探测以触发系统“屏幕录制”授权，临时文件随即删除。截图可直接交给已配置的本地视觉后端识别。
- **Privacy-gated desktop screenshot vision (#141 / #146)**: add `vision_screenshot`, off by default and dynamically registered only after explicit opt-in; turning it off removes the tool immediately. On macOS, saving the enabled setting performs a throwaway `screencapture` probe to trigger Screen Recording permission and deletes the temporary file immediately. Captures can be identified through configured local vision backends.

- **结构化预识别 1+x（来自 v1.4.5，#136 / #139 / #146）**：图片任务可选先做 1 次与具体任务目标解耦的结构化视觉基线，再强制聊天模型围绕原问题至少追加 1 次证据/深挖视觉工具调用（`x >= 1`）。首遍稳定产出 `visual_kind`、`regions`、`visible_text`、`entities`、`relationships`、`uncertainties`、`recommended_followups` 等字段；需要 OCR 时优先视觉模型。v1.5.0 进一步把它收敛为**唯一的自动首遍识图开关**，旧 `instantDescribe` / `localDescribeStyle` 仅保留配置兼容，不再制造第二次自动首遍调用。
- **Structured 1+x visual bootstrap (from v1.4.5, #136 / #139 / #146)**: optionally run one task-independent structured visual baseline before requiring at least one task-directed evidence/deepening tool call (`x >= 1`). The first pass returns stable fields such as `visual_kind`, `regions`, `visible_text`, `entities`, `relationships`, `uncertainties`, and `recommended_followups`, preferring vision-model OCR when OCR is actually needed. v1.5.0 further makes this the **single automatic first-pass switch**; legacy `instantDescribe` / `localDescribeStyle` remain loadable for config compatibility but can no longer trigger a second automatic first pass.

### 设置与交互 / Settings & UX

- **设置页按用户任务重组（来自 v1.4.5，#139）**：保留 Quick Start 和三步首次引导，但把“视觉后端链”等工程术语改成“识图模型”等用户语言；第一屏聚焦自动创建、识图工具、1+x、整轮视觉与识图模型链，高级设置拆成性能 / 兼容性 / 网络 / 开发者设置。未保存操作收敛为右上角紧凑 sticky 控件。
- **Settings reorganized around user intent (from v1.4.5, #139)**: keep Quick Start and the three-step guide while replacing implementation vocabulary with user-facing labels such as “Vision model”; the first screen focuses on auto setup, vision tools, 1+x, whole-turn vision routing, and the vision-model chain, while advanced controls are grouped into Performance / Compatibility / Network / Developer sections. Unsaved actions use a compact top-right sticky control.

- **本地视觉入口与文案重做（#144 / #145 / #146）**：本地视觉以普通一级设置分组展示为“本地视觉 · Ollama / LM Studio”，不再用低对比度灰字，也不使用额外高亮卡片；去除“即时本地翻译/识图”“本地识别输出风格”等重复用户开关，让本地菜单只负责配置后端。桌面截图移出本地后端折叠区，并用常规分隔明确区块边界；补齐中英文“桌面截图识图”等文案。
- **Local-vision entry and copy cleanup (#144 / #145 / #146)**: expose “Local vision · Ollama / LM Studio” as a normal first-level Settings group with standard text weight rather than low-contrast gray or special highlight styling. Remove duplicate user-facing first-pass controls so the local section only configures backends. Desktop screenshot lives outside that backend fold with a standard divider, and missing Chinese/English screenshot copy is filled in.

- **大模型目录下的设置性能恢复（#144）**：恢复 `visionGroups` 的稳定 memo，缩小选项 memo 的依赖，继续配合 `content-visibility` 与有界 option vnode 缓存，避免 OpenRouter 等大目录下滚动、切换和编辑时出现整页级重算；新增回归测试防止再次把 memo 依赖改回每次 render 新数组。
- **Settings performance restored for large model catalogs (#144)**: restore stable memoization for `visionGroups`, narrow option dependencies, and keep `content-visibility` plus bounded option-vnode caches so scrolling, toggling, and editing do not trigger page-scale recomputation on large catalogs such as OpenRouter. Regression tests guard against recreating the memo dependency on a fresh array every render.

### 稳定性与生命周期 / Reliability & Lifecycle

- **本地视觉集成稳定化（#143）**：本地模型统一通过 `callLocalBackend`，保留采样参数；设置中的 URL / 模型 / 协议运行时读取，无需重启；桌面截图工具跟随持久化设置动态挂载；首遍调用受统一任务超时预算约束，并抑制失败后的重复自动首遍；多本地后端连接测试按后端逐个探测与降级。
- **Local-vision integration stabilization (#143)**: local models dispatch through `callLocalBackend` so sampling is preserved; URL/model/protocol changes are read live without restart; screenshot tool exposure follows the persisted setting dynamically; first-pass work is bounded by the task timeout budget and duplicate automatic retries are suppressed; multi-local connection tests probe and fall through backend by backend.

- **冷启动设置卡不再偶发缺席（#147）**：浏览器端不再把可选 `connection` 服务作为 hard inject；设置卡可以在 connection 尚未 ready 时先注册，模型目录继续懒获取服务，解决“第一次进设置看不到，退出再进才出现”的竞态。
- **Settings card no longer disappears on cold start (#147)**: the browser client no longer hard-injects the optional `connection` service. The card can register before connection readiness while the model catalog continues to acquire the service lazily, removing the “missing on first open, appears after reopening” race.

- **生命周期恢复能力专项加固（#148）**：文件日志一次临时写失败不再永久静默，而是指数退避后自动恢复；logger installation 的 WeakMap 缓存随 Cordis plugin fiber 卸载失效，reload 后 HTTP 日志路由会重新挂载；settings service 卸载时释放旧 scope、恢复后重新绑定；webServer 实例更换时桌面截图权限 route 会从旧 server 注销并在新 server 重挂。
- **Dedicated lifecycle recovery hardening (#148)**: a transient file-log write failure no longer disables logging for the process lifetime and instead retries with exponential backoff; the logger-installation WeakMap cache now expires with the Cordis plugin fiber so HTTP log routes remount after reload; stale settings scopes are released and rebound across service replacement; screenshot-permission routes detach from an old webServer instance and remount on its replacement.

- **保留宿主 HTTPS 代理（#149）**：插件加载时不再顶层 import 用户态 Undici；Undici 固定在 7.x，并只在 Vision Router 自己的 selective proxy 真正需要时懒加载 `ProxyAgent`。当插件代理关闭、或请求 host 不在 `proxyHosts` 中时，完全沿用宿主原始 `fetch` 路径，避免覆盖/破坏宿主已有 HTTPS proxy 行为。
- **Host HTTPS proxy is preserved (#149)**: userland Undici is no longer imported at plugin load time, remains pinned to 7.x, and `ProxyAgent` is lazy-loaded only when Vision Router’s own selective proxy is actually needed. When plugin proxying is disabled or the request host is outside `proxyHosts`, the host’s original `fetch` path remains untouched.

- **Windows 打开日志文件夹兼容（来自 v1.4.5，#112）**：`explorer.exe` shell relay 的数字退出码按成功交接处理；真正 spawn 失败时回退到 `cmd /c start`，两条路径都失败时返回机器可读错误码；macOS / Linux 继续严格处理原生非零退出。
- **Windows “Open log folder” compatibility (from v1.4.5, #112)**: numeric `explorer.exe` shell-relay exit codes count as a successful hand-off; real spawn failures fall back to `cmd /c start`, both-path failure returns a machine-readable error code, and macOS/Linux retain strict native non-zero handling.

### 文档、兼容与发布工程 / Docs, Compatibility & Release Engineering

- **dsh-web-ui / dsh-web-ui-all 共存说明（来自 v1.4.5）**：README 说明发送钩子若先把图片改写成 `describe-image` 引用会让 Vision Router 收不到原始 image block；新版 dsh-web-ui 可用 `interceptImageSend: false` 关闭该拦截，并按每次发送动态读取。
- **dsh-web-ui / dsh-web-ui-all coexistence note (from v1.4.5)**: the README documents that a send hook which rewrites images into `describe-image` references can hide the original image block from Vision Router; current dsh-web-ui can disable that interception with `interceptImageSend: false`, read dynamically on every send.

- **设计来源归因补充（来自 v1.4.5）**：中英文 README 更明确记录 agent-vision-toolkit / dsh-vision-toolkit 对深度视觉工具层、UI restoration / pixel-diff 闭环、渐进式工具暴露以及部分工具职责/命名的设计影响，并区分本项目独立发展的 turn-level/tools-first routing、DSH 准入/包装、多后端 fallback、免费链、附件/图片记忆、缓存与运行时容错。
- **Expanded design-lineage attribution (from v1.4.5)**: both READMEs more explicitly credit agent-vision-toolkit / dsh-vision-toolkit for influence on the deep-vision tool layer, UI-restoration/pixel-diff loop, progressive tool exposure, and parts of the tool decomposition/naming, while separating Vision Router’s independently developed turn-level/tools-first routing, DSH admission/wrapping, multi-backend fallback, free chain, attachment/image memory, caching, and runtime resilience.

- **npm 发布供应链加固（v1.4.5 之后）**：发布流程改为 npm trusted publishing / OIDC；tag 必须与 `package.json` 版本一致且可从 main 追溯，README/CHANGELOG 必须先写版本；发布时只 pack 一次并记录 tarball SHA-1 / SHA-256，发布后再核对 npm registry tarball 身份；GitHub Release 同时附带 tarball 与 `SHA256SUMS.txt`，避免重复或可变发布。
- **npm release supply-chain hardening (after v1.4.5)**: releases now use npm trusted publishing / OIDC; the tag must match `package.json`, be reachable from main, and already appear in README/CHANGELOG. The workflow packs exactly once, records tarball SHA-1 / SHA-256, verifies registry tarball identity after publish, and attaches both the tarball and `SHA256SUMS.txt` to an immutable GitHub Release.

### 验证 / Validation

- **348 项自动化测试通过**：当前发布点在 Node 22 / Node 24 下均通过；Windows / macOS / Ubuntu 的宿主打包 + shared-sharp 回归也全部通过。测试覆盖 1+x、本地 Ollama/LM Studio、协议与采样、超时/降级、桌面截图权限、设置性能与冷启动、日志恢复、service/webServer 重挂以及宿主代理保护。
- **348 automated tests pass**: the release point passes on Node 22 and Node 24, with packed-host + shared-sharp regression green on Windows, macOS, and Ubuntu. Coverage includes 1+x, local Ollama/LM Studio, wire protocols and sampling, timeout/fallback behavior, desktop screenshot permission, Settings performance and cold start, log recovery, service/webServer remounting, and host-proxy preservation.

## v1.4.5

### 新增 / Added

- **可选的结构化预识别 1+x（实验，#136）**：新增 `structuredVisionBootstrap`（默认关闭）。开启后，每个图片任务先做 1 次**不读取具体任务目标**的通用结构化视觉基线，再要求聊天模型围绕原问题至少追加 1 次证据/深挖视觉工具调用后才能回答（`x >= 1`）；基线稳定返回 `visual_kind`、`regions`、`visible_text`、`entities`、`relationships`、`uncertainties` 与 `recommended_followups` 等信息。结构化流程确实需要 OCR 时，自动模式优先使用视觉模型，降低中文/UI 截图上本地 OCR 噪声；普通识图工具和默认 tools-first 流程不受影响。
- **Optional structured vision pre-scan 1+x (experimental, #136)**: add `structuredVisionBootstrap` (off by default). Each image task first gets one **task-independent** structured visual baseline, then the chat model must make at least one task-directed evidence/deepening vision-tool call before it may answer (`x >= 1`). The baseline exposes stable fields such as `visual_kind`, `regions`, `visible_text`, `entities`, `relationships`, `uncertainties`, and `recommended_followups`. When the structured flow actually needs OCR, auto mode prefers vision-model OCR to reduce noisy local OCR on Chinese/UI screenshots. The normal vision tools and default tools-first flow are unchanged.

### 改进 / Changed

- **设置页按用户任务重新组织（#139）**：保留 Quick Start 与三步首次引导，但把工程实现词汇换成用户可理解的结果描述——「视觉后端链」统一为「识图模型」，第一屏聚焦「自动创建 + 自动识图模型组 / 识图工具 / 结构化预识别 1+x / 整轮交给视觉模型 / 识图模型链」；高级设置重组为**性能 / 兼容性 / 网络 / 开发者设置**，测试连接移动到识图模型附近，版本与诊断下移。整轮视觉路由仍是普通开关，现有配置 key、默认值、provider 与运行时路由语义不变。
- **Settings are reorganized around user intent (#139)**: Quick Start and the three-step first-run guide remain, while implementation vocabulary is replaced with outcome-oriented labels — the “vision backend chain” becomes “Vision model”; the first screen focuses on Auto Vision groups, vision tools, structured 1+x pre-scan, whole-turn vision routing, and the vision-model chain. Advanced controls are grouped into **Performance / Compatibility / Network / Developer settings**, connection testing moves next to vision-model selection, and version/diagnostics move lower. Whole-turn routing remains a normal toggle; existing config keys, defaults, provider behavior, and runtime routing semantics are unchanged.
- **未保存设置操作更轻量（#136 / #139）**：继续保留滚动时随时可用的「未保存 / 放弃修改 / 保存」能力和失败后草稿保留语义，但最终样式从横铺整个卡片的粘性横条收成右上角紧凑 sticky 操作块，去掉重毛玻璃、整行底边与大阴影，减少对内容的遮挡。
- **Lighter unsaved-settings controls (#136 / #139)**: keep the always-reachable Unsaved / Discard / Save behavior and draft retention on failed writes, but replace the full-width sticky banner with a compact top-right sticky action group, removing the heavy blur, full-row divider, and large shadow so it interferes less with the settings content.

### 修复 / Fixed

- **Windows「打开日志文件夹」兼容（#112）**：`explorer.exe` 通过 shell relay 返回数字退出码时按成功交接处理；遇到真正的 spawn 级失败时再回退到 `cmd /c start`，两条路径都失败时返回可机器读取的错误码。macOS / Linux 继续严格处理原生非零退出码，并新增 Windows、macOS、Ubuntu 三端回归覆盖。
- **Windows “Open log folder” compatibility (#112)**: numeric `explorer.exe` relay exit codes are treated as a successful shell hand-off; true spawn-level failures fall back to `cmd /c start`, and failures from both launch paths carry a machine-readable error code. macOS/Linux keep strict native non-zero handling, with regression coverage across Windows, macOS, and Ubuntu.

### 文档与兼容性 / Docs & Compatibility

- **dsh-web-ui / dsh-web-ui-all 共存说明**：中英文 README 新增兼容说明。上游 `dsh-tool-describe-image` 发送钩子若先把图片改写成 `describe-image` 引用，会让 Vision Router 收不到原始 image block；新版 dsh-web-ui 可关闭「发送时改写图片为 describe-image 引用」（`interceptImageSend: false`），且每次发送动态读取，无需重装 hook 或重启 DSH。
- **dsh-web-ui / dsh-web-ui-all coexistence note**: both READMEs now explain that the upstream `dsh-tool-describe-image` send hook may rewrite an image into a `describe-image` reference before Vision Router receives the original image block. Current dsh-web-ui can disable “Rewrite images to describe-image references on send” (`interceptImageSend: false`), read dynamically on every send with no hook reinstall or DSH restart.
- **设计来源与归因补充**：中英文 README 明确记录深度视觉工具层、UI restoration / pixel-diff 闭环、渐进式工具暴露及部分工具职责/命名受到 Anionex/agent-vision-toolkit 与 dsh-vision-toolkit 的设计影响，同时区分本项目独立实现和发展的 turn-level/tools-first routing、DSH 准入/包装、多后端 fallback、内置免费链、附件/图片记忆、缓存与运行时容错。
- **Expanded design-lineage attribution**: both READMEs explicitly credit Anionex/agent-vision-toolkit and dsh-vision-toolkit for influence on the deep-vision tool layer, UI-restoration/pixel-diff loop, progressive tool exposure, and parts of the tool decomposition/naming, while distinguishing the independently implemented turn-level/tools-first routing, DSH admission/wrapping, multi-backend fallback, built-in free chain, attachment/image memory, caching, and runtime resilience.

### 验证 / Validation

- **270 项自动化测试通过**：Node 22 / Node 24 测试矩阵与 Ubuntu / macOS / Windows 宿主打包 + shared-sharp 回归均通过，覆盖本次设置、1+x 和日志目录兼容改动。
- **270 automated tests pass**: the Node 22 / Node 24 test matrix and Ubuntu / macOS / Windows packed-host + shared-sharp regression jobs all pass, covering the settings redesign, 1+x flow, and log-folder compatibility changes.

## v1.4.4

### 修复 / Fixed

- **DSH rc.6 插件配置页空白**：补齐浏览器端插件对 `connection` / `remote` 的运行时依赖声明，并在 package manifest 中显式注入 `@deepseek-ai/dsh-client-connection` 与 `@deepseek-ai/dsh-api-remotes`。`settingsScope.bind()` 现在能从调用方上下文取得设置 transport 与更新事件，配置卡可正常注册；无需手动修改 `settings.yaml`。对应 client / manifest 回归断言同步更新。
- **Blank plugin settings on DSH rc.6**: declare the browser plugin's runtime `connection` / `remote` service dependencies and explicitly inject `@deepseek-ai/dsh-client-connection` plus `@deepseek-ai/dsh-api-remotes` in the package manifest. `settingsScope.bind()` can now resolve its settings transport and invalidation events from the caller context, so the configuration card registers normally without manual `settings.yaml` edits. Client and manifest regression assertions were updated alongside the fix.

## v1.4.3

### 新增 / Added

- **免费视觉 Key 渠道指南（#127）**：README 在 Quick Start 后新增免费视觉 Key 配置入口，方便用户把自己的免费额度接入视觉后端链，绕开内置匿名视觉后端约 2 req/min 的单模型限速；同时精简配置说明，移除不必要的 `settings.yaml` 示例，让安装后更容易直接找到并配置可用渠道。
- **Free vision-key channel guide (#127)**: the README now surfaces free vision-key setup immediately after Quick Start, making it easier to bring free personal quota into the vision chain instead of relying on the built-in anonymous backend's roughly 2 req/min per-model limit. The setup was also simplified by removing the unnecessary `settings.yaml` example.

### 改进 / Changed

- **自定义视觉后端改为运行时验证（#128 / #130）**：DSH 的图片能力元数据现在只作提示，不再作为准入门槛。设置 → 模型中可调用的生成式模型都会出现在视觉后端链里；未声明图片能力或被标成仅文本的模型仍可手动选择并显示警告。运行时始终先走供应商已注册的 DSH adapter，HTTP、WebSocket、RPC 与私有协议保留原生传输；只有明确识别为 http(s) OpenAI Chat Completions 的渠道才允许进入直连兼容桥。实际图片调用失败后继续自动尝试下一后端；embedding/reranker 与插件自身包装路由仍结构性排除。`extraVisionModels` 降级为可选能力标记覆盖，不再是解锁模型的前置条件。
- **Custom vision backends are now runtime-verified (#128 / #130)**: DSH image-capability metadata is advisory instead of an admission gate. Any callable generative model from Settings → Models can be selected in the vision chain; undeclared or text-only-labelled models remain selectable with warnings. Runtime dispatch is adapter-first, preserving native HTTP, WebSocket, RPC and private transports; the direct compatibility bridge is used only for positively identified http(s) OpenAI Chat Completions channels. A real image-call failure falls through to the next backend, while embedding/reranker endpoints and the plugin's own generated wrapper routes remain structurally excluded. `extraVisionModels` is now an optional capability-label override rather than an unlock requirement.

### 修复 / Fixed

- **视觉失败摘要不再出现重复句号（#131）**：当 adapter 自身错误已经以句号或其他句末标点结束时，整轮失败汇总不再额外追加一个 `.`，避免出现 `..`；新增回归测试覆盖英文与中文句末标点。
- **Vision failure summaries no longer produce doubled punctuation (#131)**: when an adapter error already ends in terminal punctuation, the whole-turn failure summary no longer appends another period, avoiding `..`; regression coverage includes English and Chinese sentence endings.

## v1.4.2

### 修复 / Fixed

- **OpenCode Go 的 Qwen 识图模型不再被网关换成 MiniMax M3**：用户反馈 `opencode-go/qwen3.6-plus` 作识图模型时实际调用的是 MiniMax M3——根因是已安装的 pi-ai 目录把 Qwen3.6 Plus 分类为 OpenAI 协议（`/v1/chat/completions`），而 OpenCode Go 官方只在 Anthropic `/v1/messages` 上提供该模型（同病相怜的还有 `minimax-m2.7`），错误端点上的请求被网关落到默认模型。插件新增内置目录纠错（`catalogCorrections`，默认开启）：当解析出的目录条目仍指向错误协议时，该后端改由插件直连正确协议应答（Anthropic Messages + 渠道自身凭据）；上游目录修复、或用户把路由指向自己的网关后，纠错自动失效，回到正常 harness 路径。新增 12 个测试覆盖纠错判定、Anthropic 请求构造、整轮链路的端到端接管与自动失效。
- **OpenCode Go Qwen vision models are no longer served as MiniMax M3**: users reported that picking `opencode-go/qwen3.6-plus` as the vision backend actually invoked MiniMax M3 — the installed pi-ai catalog classifies Qwen3.6 Plus as OpenAI protocol (`/v1/chat/completions`), but OpenCode Go only serves it over the Anthropic `/v1/messages` endpoint (`minimax-m2.7` is misclassified the same way), so the gateway falls back to a default model on the wrong endpoint. The plugin now ships built-in catalog-routing corrections (`catalogCorrections`, on by default): while the resolved catalog entry still points at the wrong protocol, the backend is answered directly over the corrected one (Anthropic Messages with the channel's own credential); the moment upstream fixes the catalog — or the user points the route at their own gateway — the correction disarms itself and the normal harness path resumes. 12 new tests cover the decision table, the Anthropic request shape, and end-to-end chain take-over and auto-disarm.
- **Oh-DSH Desktop 内置 DSH 0.1.0-rc.5 上的启动崩溃已修复（#124）**：rc.5 的条目激活顺序是服务驱动的，插件可能在官方 llm-deepseek 行之前 apply；同步执行的 keep-alive 检查把尚未就绪的官方路由误判为「已停用」，抢先注册 deepseek-official 目录项，随后官方行注册时抛出 DUPLICATE_DIRECTORY，把整个运行时带崩（Oh-DSH Desktop 里表现为 `DSH runtime exited before readiness`）。接管决策现在推迟到启动稳定窗口（2s）之后再做：官方路由已注册则完全放手；确实停用/缺失才接管，stealth 与 keep-alive 路径行为不变。新增回归测试覆盖「迟到的官方行不得被误判」场景，并在真实 rc.5 宿主构建上完成端到端验证。
- **Startup crash on Oh-DSH Desktop's bundled DSH 0.1.0-rc.5 is fixed (#124)**: on rc.5, entry activation is service-driven, so the plugin could apply before the stock llm-deepseek row; the synchronous keep-alive check then misread the not-yet-applied official route as dead, registered the deepseek-official directory entry first, and the stock row's own registration threw DUPLICATE_DIRECTORY, killing the whole runtime (surfacing as `DSH runtime exited before readiness` in Oh-DSH Desktop). The takeover decision now runs after a short boot settle window (2s): a registered stock route means hands off; a still-dead route means the row is genuinely absent/disabled and the takeover is safe. Stealth and keep-alive behavior are otherwise unchanged. A new regression test covers the late-stock-row ordering, verified end-to-end against a real rc.5 host build.
- **「+ 自动识图」twin 组保留选择器里的推理等级（#103）**：切到 twin 组后宿主会丢掉会话选择器里选好的 reasoningEffort，多步 turn 只有第一步会思考。现在推理等级完全归选择器管：twin 元数据一比一镜像源路由，wrapper 流按「委托 provider + 模型」记忆最近显式的 reasoningEffort 并在后续步骤缺失时补上（选 max 一直 max，选 off 忠实跟随）；视觉链保持不消耗推理预算。顺带修复配置层不一致：wrapper 路由、视觉链路由与 agent/request 钩子改由解析后的 settings 文档响应式挂载/卸载，卡片开关即时生效（含 #120 引导完成时机修复）。
- **"+ Auto Vision" twins preserve the picker's reasoning effort (#103)**: switching to a twin group made the host drop the reasoningEffort chosen in the session picker, so only the first step of a multi-step turn reasoned. The reasoning level now belongs entirely to the picker: twin metadata mirrors the source route one-to-one, and the wrapper stream remembers the latest explicit reasoningEffort per delegated provider+model and re-applies it when later steps omit it (max stays max, off stays off); the vision chain keeps reasoning effort undefined so it never spends the reasoning budget. Also fixes a config-layer inconsistency: wrapper routes, the chain route and the agent/request hook now mount/unmount reactively from the resolved settings document, so card switches take effect immediately (including the #120 walkthrough-finish fix).

### 文档 / Docs

- **Oh-DSH Desktop 安装说明（#124）**：README 中英双语新增 Oh-DSH Desktop 章节——`DSH_HOME=~/.ohdsh` 的 desktop profile 安装命令、内置 rc.5 运行时的版本注意事项、错误安装导致无法启动时的恢复步骤、插件市场流程与内置 `@oh-dsh/vision` 的共存说明。
- **Oh-DSH Desktop install guide (#124)**: both READMEs now document the Oh-DSH Desktop path — the `DSH_HOME=~/.ohdsh` desktop-profile install command, the bundled rc.5 runtime caveat, recovery steps for a broken profile, the marketplace flow, and coexistence with the bundled `@oh-dsh/vision`.
- **多插件对比与致谢恢复并逐条核实（#122 / #123）**：恢复早前 README 重写中删除的六项目社区插件对比表与致谢一节，并按各家 2026-08 的 README 逐条核实措辞（sidecar 默认端点、provider 路由描述、modlens 登录态、toolkit 差异、tool-vision 桥接瀑布等）。
- **Multi-plugin comparison and acknowledgements restored and fact-checked (#122 / #123)**: the six-project comparison table and the Acknowledgements section lost in an earlier README rewrite are back, with every claim re-verified against each project's README as of 2026-08 (sidecar default endpoint, provider routing description, modlens login reuse, toolkit differences, tool-vision bridge hook, and more).

## v1.4.1

### 改进 / Changed

- **vision_html_screenshot 整页截图（#111）**：新增 `fullPage: true`（默认 false，原有行为不变）——Puppeteer 原生整页捕获一次拿下完整可滚动高度，结果 JSON 新增 `pageHeight`（CSS px），Agent 无需再猜视口高度；截取前唤醒折叠内容：禁用图片懒加载、覆盖 smooth scroll、视口步进扫动触发 IntersectionObserver 揭示并等待过渡动画结束。
- **vision_html_screenshot full-page capture (#111)**: `fullPage: true` (default false, existing behavior unchanged) captures the complete scrollable height in one shot and adds `pageHeight` (CSS px) to the result JSON, so agents no longer guess ever-taller viewports; below-the-fold content is woken first — lazy-loading images disabled, smooth scroll overridden, a viewport-stepped sweep fires IntersectionObserver reveals before a settle wait.
- **手动更新面板样式整理（#116）**：手动更新兜底改为独立竖向卡片，命令以整行等宽代码块展示（横向溢出滚动），pnpm 发布年龄提示降级为紧凑附注，操作按钮保持成组排列。
- **Manual-update panel layout cleanup (#116)**: the manual-update fallback gets its own vertical card with full-width monospace command blocks (horizontal overflow), the pnpm release-age warning becomes a compact secondary note, and the action buttons stay grouped.

### 修复 / Fixed

- **视觉失败链不再拖垮文本对话（#117）**：单个视觉后端的配置错误 / 401 / 429 / 临时故障此前会被放大成数分钟的重复视觉工具调用——超时逐层叠加（120s×N）、429 盲等 30–60s 重试、无熔断、无同轮失败记忆，后端失败以异常形式抛给模型，诱导其反复改问法重试直至 `tool call aborted`。现在引入统一韧性机制：AUTH 按凭据指纹熔断（换 Key 自动解除）、429 按 Retry-After 冷却、INVALID_REQUEST 本轮跳过；同一轮全部后端失败后，后续视觉调用零网络快速返回 `VISION_BACKEND_UNAVAILABLE_THIS_TURN`。单次视觉任务共享一个总预算（新增 `visionTaskTimeoutMs`，默认 45s），OCR 由 tesseract（≤12s）与视觉模型回退共享另一个预算（新增 `ocrTimeoutMs`，默认 30s），不再把两层超时相加。后端失败以结构化结果（`ok:false + code + retryable:false + attemptedProviders`）返回而非抛异常；401 时附带 Qwen Token Plan Key/端点不匹配提示；`vision_describe` / `vision_ground` / `vision_detect` / `vision_ocr` 工具描述、自动挂载提醒、wrapper 图片标记与 vision-tools skill 统一写明失败语义与「OCR 只读文字、绝不当识别重试」边界。新增 22 个回归测试覆盖 401/429 熔断、同轮防重打、总 deadline、OCR 预算、凭据更新解除熔断、wrapper/twin 委托一致性等全部场景。
- **Vision failure chains can no longer stall text turns (#117)**: one misconfigured/broken vision backend (401 / 429 / outage) used to cascade into minutes of repeated vision tool calls — stacked per-request timeouts (120s × N), blind 30–60s 429 retry waits, no circuit breaking, no same-turn failure memory, and backend failures surfaced as exceptions that invited the model to rephrase and retry until `tool call aborted`. A unified resilience layer now trips AUTH backends per credential fingerprint (auto-released when the key changes), applies Retry-After cooldowns for 429s, skips INVALID_REQUEST backends for the turn, and answers instantly with `VISION_BACKEND_UNAVAILABLE_THIS_TURN` once every backend failed this turn — zero further network attempts. One vision task shares a wall-clock budget (new `visionTaskTimeoutMs`, default 45s); OCR shares one budget between tesseract (≤12s cap) and the vision-model fallback (new `ocrTimeoutMs`, default 30s) instead of stacking the two timeouts. Backend failures return structured results (`ok:false + code + retryable:false + attemptedProviders`) instead of throwing; 401s carry a Qwen Token Plan key/endpoint mismatch hint; and the `vision_describe` / `vision_ground` / `vision_detect` / `vision_ocr` descriptions, the auto-mount reminder, the wrapper image marker and the vision-tools skill all state the failure semantics and that OCR is text-only, never a recognition retry. 22 new regression tests cover the full matrix: 401/429 trips, same-turn no-rehit, shared deadlines, OCR budget, credential-change release, and wrapper/twin delegation parity.
- **「+ 自动识图」包装委托保留推理回放（#110）**：会话经由自动识图包装路由委托文本 provider 时不再丢失 reasoning replay 记录，切换「+ 自动识图」模型后思考过程仍然可见。
- **Reasoning replay survives Auto Vision wrapper delegation (#110)**: delegating through the auto-vision wrapper no longer drops the session's reasoning replay, so thinking traces remain visible after switching to a "+ Auto Vision" model.
- **设置保存失败不再困住引导流程（#114）**：引导的跳过/完成在当前页面内即时生效，被 Host 拒绝的隐藏设置写入不会再复活引导；隐藏持久化改为单次排队的等待写入，Host 拒绝后不再无限重试；保留 #102 的读回校验并对瞬态冲突重试一次；旧版空视觉链行被归一化，不再渲染多个空白 provider/model 行；保存失败提示会点名失败的字段。
- **Settings save failures can no longer trap the vision guide (#114)**: walkthrough dismissal/finish is authoritative in-page, so a rejected hidden settings write cannot resurrect the guide; hidden persistence becomes a single-attempt queued write that never spins after Host rejection; the readback verification from #102 is kept with one retry for transient conflicts; legacy empty vision-chain rows are normalized so old settings no longer render blank provider/model rows; and save errors name the failed fields.
- **一键更新不再被 pnpm 发布年龄限制假成功欺骗（#115）**：pnpm 11 的 `minimumReleaseAge`（默认 1440 分钟）会静默扣住发布不满 24 小时的新版本并仍以 0 退出（"Already up to date"）——这正是「更新成功但版本没变」的根源。一键更新现在显式安装 registry 确认的目标版本（`add dsh-vision-router@<目标>`，显式安装自动豁免该策略），退出后读取 profile 内已安装清单并校验版本确实到达目标，零退出码不再等于成功；失败提示会解释发布年龄限制，并给出 `npx dsh-vision-router repair` 修复过期钉住豁免的路径。
- **One-click update is no longer fooled by the pnpm release-age hold (#115)**: pnpm 11's `minimumReleaseAge` (default 1440 minutes) silently keeps releases younger than 24h while still exiting 0 ("Already up to date") — the root cause of "update succeeded but the version never changed". The one-click updater now installs the registry-confirmed target explicitly (`add dsh-vision-router@<target>`, which pnpm auto-exempts from the policy) and verifies the installed manifest under the profile afterwards, so a zero exit code is never reported as success; failures explain the release-age hold and point to `npx dsh-vision-router repair` for stale pinned exemptions.

## v1.4.0

### 改进 / Changed

- **未声明视觉模型的自动识别与直连桥接（#99）**：视觉后端能力改用保守的名称推断（glm-4.6v 系列、qwen-vl/qvq、gpt-4o/4.1/5、gemini、claude-3+、internvl、doubao-vision、step-v、grok-4、pixtral、llama-vision、florence 等），并新增 `extraVisionModels` 设置手动声明视觉后端；下拉框、工具对与视觉后端链共用同一判定。当渠道适配器因目录未声明图片输入而拒绝收图（如 pi-ai `UNSUPPORTED_CONTENT`）时，推断/声明的后端自动回退为经该渠道自身 baseURL + 凭据的 OpenAI 兼容直连调用，智谱类渠道开箱即用。
- **Automatic recognition + direct-channel bridging for undeclared vision models (#99)**: vision-backend capability now uses conservative name-based inference (glm-4.6v family, qwen-vl/qvq, gpt-4o/4.1/5, gemini, claude-3+、internvl, doubao-vision, step-v, grok-4, pixtral, llama-vision, florence, …) plus a new `extraVisionModels` setting to declare vision backends manually; the dropdown, tool pairs and the chain list share one decision. When a channel adapter rejects images because the catalog does not declare image input (pi-ai `UNSUPPORTED_CONTENT`), inferred/declared backends fall back to a direct OpenAI-compatible call over the channel's own baseURL + credential, so Zhipu-like channels work out of the box.
- **doctor 检测并修复过期的版本钉住豁免（#101）**：pnpm v11 默认 `minimumReleaseAge=1440` 分钟，发布不到 24 小时的新版本会被 `dsh plugin update` 静默忽略；形如 `dsh-vision-router@1.2.0` 的版本钉住豁免只对单个版本生效、随新版发布失效——这正是「出了新版但更新无反应」的根源。doctor 现在会标记各 profile `pnpm-workspace.yaml` 中 `dsh-vision-router` 与 `@deepseek-ai/*` 宿主包的此类条目，修复时重写为裸名 / 组织通配模式。
- **The doctor detects and repairs stale version-pinned release-age exemptions (#101)**: pnpm v11 defaults `minimumReleaseAge` to 1440 minutes, so releases younger than 24h are silently ignored by `dsh plugin update`; a version-pinned exemption such as `dsh-vision-router@1.2.0` covers only that version and goes stale on the next release — the root cause of "a new release is out but update does nothing". The doctor now flags such entries for `dsh-vision-router` and the `@deepseek-ai/*` host packages in each profile's `pnpm-workspace.yaml` and rewrites them to bare names / the org pattern on repair.
- **引导流程聚光灯高亮（#107）**：三步引导此前只有第 3 步有卡片内高亮；现在每一步都是聚光灯引导——暗色遮罩 + 呼吸光环圈出真实控件（第 1 步模型选择器、第 2 步设置齿轮与「插件」入口、第 3 步视觉后端链），提示卡带箭头锚定且绝不遮挡目标；第 2 步的「下一步」可自动打开设置面板并进入插件页，全程可从提示卡一键推进。目标用稳定锚点（`data-slot` / `aria-*`）定位，不依赖哈希 CSS 类名；动效遵循 `prefers-reduced-motion`。
- **Spotlight-guided onboarding walkthrough (#107)**: the three-step guide previously highlighted only step 3. Now every step is a spotlight tour — a dimmed backdrop with a pulsing ring circles the real control (model selector, Settings gear and Plugins entry, vision chain), and the prompt is anchored beside it with an arrow that never covers the target. Step 2's Next button opens the settings panel and enters the Plugins section automatically, so the whole walkthrough can be driven from the prompt. Targets use stable anchors (`data-slot` / `aria-*`) instead of hashed CSS-module classes; motion honors `prefers-reduced-motion`.

### 修复 / Fixed

- **设置保存前先确认写入成功（#102）**：设置卡片在清除未保存草稿前会先校验写入确实生效，避免保存失败时静默丢弃草稿。
- **Settings writes are verified before drafts are cleared (#102)**: the settings card checks that a write actually succeeded before clearing unsaved drafts, so a failed save can no longer silently discard them.
- **doctor CLI 兼容 npx shim 符号链接调用（#104）**：npm 的 npx shim 在 POSIX 上通过 `node_modules/.bin` 的符号链接调用 bin，旧的字符串路径比对从未匹配，导致 macOS/Linux 上 `npx dsh-vision-router doctor` 静默退出 0 且无任何输出；现在按 realpath 比对，并补充单元与符号链接回归测试。
- **The doctor CLI works through the npx shim's symlinked bin (#104)**: npm's npx shim invokes the bin through a symlink under `node_modules/.bin` on POSIX, so the old string comparison never matched and `npx dsh-vision-router doctor` silently exited 0 without output on macOS/Linux; paths are now compared after realpath, with unit and symlink-spawn regression tests.
- **git 安装的 bin 可执行位（#105）**：pnpm 安装 git 来源插件时直接符号链接 bin 目标，文件本身需要可执行位，否则 profile 内调用 `node_modules/.bin/dsh-vision-router` 报 `EACCES`；已修复。
- **Executable bit for the git-hosted bin (#105)**: pnpm installs git-hosted plugins by symlinking the bin target directly, so the file itself needs the exec bit; without it, invoking `node_modules/.bin/dsh-vision-router` inside a profile fails with `EACCES`.
- **视觉后端兼容性加固（#106）**：收紧视觉模型过滤——保留 Qwen3-VL 聊天模型、排除 Embedding/Reranker 误报；自动发现模型在 pi-ai 准入失败前先填充能力状态；直连桥接恢复目录内的 baseURL/协议；对不兼容的提供方协议 fail-closed，并保留显式专家覆盖。
- **Hardened vision-backend compatibility (#106)**: vision-model filtering is tightened (Qwen3-VL chat models kept, Embedding/Reranker false positives excluded); capability state is populated for auto-discovered models before pi-ai admission failures; the direct bridge recovers the catalog-backed baseURL/protocol; incompatible provider protocols fail closed while explicit expert overrides are preserved.

### 文档 / Docs

- **dshpm 0.4.2 兼容说明（#97）与一条命令安装 + 目录（#95）**：注明 dshpm 0.4.2 兼容性；README 安装改为一条命令并补充目录。
- **dshpm 0.4.2 compatibility note (#97) and one-command install + TOC (#95)**: the README notes dshpm 0.4.2 compatibility, the install is now one command, and a table of contents was added.

## v1.3.0

### 改进 / Changed

- **长会话默认保持稳定工具 schema（#81 / #86）**：`progressiveTools` 改为显式 opt-in；默认从会话开始注册完整视觉工具集合，图片轮不再中途扩展 tools schema，减少 prefix/KV cache 失效与重复计费风险。
- **Stable tool schema for long sessions by default (#81 / #86)**: `progressiveTools` is now explicit opt-in. The complete vision tool set is registered from session start so image turns no longer expand the request tool schema mid-session and invalidate prefix/KV caches.
- **可持久化诊断日志（#88）**：现有诊断信息写入 `$DSH_HOME` 下的有界、脱敏日志，并可从设置页一键打开日志目录；包含轮转、同源保护与 macOS / Windows / Linux 兼容。
- **Persistent diagnostics (#88)**: existing diagnostics can be written to a bounded, redacted log under `$DSH_HOME`, with a one-click Settings action to reveal the folder across macOS, Windows and Linux.
- **视觉模型目录诊断更明确（#89）**：视觉后端按 model 粒度过滤，不会因为同一 provider 中某个模型缺少 image 能力就误伤整个 provider；无法验证 image 元数据时会列出被隐藏模型、给出修复提示，并支持重新检测。
- **Clearer vision-model catalog diagnostics (#89)**: filtering is per model, so one text-only or unverifiable model cannot hide image-capable siblings from the same provider. Hidden models explain missing image metadata and support re-detection.

### 修复 / Fixed

- **宿主 DSH capability 包使用 peer 依赖（#87 / #90）**：`@deepseek-ai/dsh-llm-deepseek` 与 `@deepseek-ai/dsh-anonymous-user-id` 改为 `peerDependencies`，避免 profile 内重复宿主能力包；`@deepseek-ai/schemastery` 按官方 DSH package cookbook 继续作为 runtime `dependency`，并加入 manifest 回归测试。
- **Host DSH capability packages use peers (#87 / #90)**: `@deepseek-ai/dsh-llm-deepseek` and `@deepseek-ai/dsh-anonymous-user-id` now use `peerDependencies`; `@deepseek-ai/schemastery` correctly remains a runtime dependency per the official DSH package cookbook.
- **与其他视觉插件共装不再因 toolview key 冲突启动失败（#91 / #92）**：Vision Router 为自己的 keyed 工具卡使用独立的 `priority: -10`，允许默认 priority 的其他视觉插件共存，同时保留 Vision Router 自己的渲染优先级。工具执行与视觉路由逻辑不变。
- **No startup failure from toolview-key collisions with other vision plugins (#91 / #92)**: Vision Router registers its keyed tool cards at `priority: -10`, allowing default-priority renderers from other plugins to coexist while keeping Vision Router rendering precedence. Tool execution and vision routing are unchanged.

### 兼容性说明 / Compatibility note

- 推荐安装方式仍是官方 DSH CLI：`npx @deepseek-ai/dsh plugin --profile web add dsh-vision-router`。第三方 `dsh-web-plugin-manager` / `dshpm` 当前仍可能误判 Schemastery；该上游兼容性问题继续跟踪于 #87，不影响推荐的 npx 安装链路。
- The recommended install path remains the official DSH CLI: `npx @deepseek-ai/dsh plugin --profile web add dsh-vision-router`. The third-party `dsh-web-plugin-manager` / `dshpm` may still reject Schemastery due to its current quality-gate rule; that upstream compatibility issue remains tracked in #87 and does not affect the recommended npx path.

## v1.2.3

### 修复 / Fixed

- **DSH Desktop 每次启动都重复弹出引导弹窗（#78）**：首次使用引导（「Vision Router 已准备好」）和模型引导步骤的「已读/进度」标记原来存在 `localStorage` 里，而 DSH Desktop 每次启动都换一个随机端口（`--port 0`），`localStorage` 按 origin 隔离，等于每次启动都清零。现在这两个标记改存 `vision-router` 设置段（随 profile 设置文件持久化）：客户端通过 `ctx.settingsScope` 读写 `onboardingSeen` / `visionGuideStep` 两个字段（已加入服务端 Config schema），`localStorage` 仅保留为旧版本迁移与降级兜底；同时处理了「设置快照异步到达晚于弹窗调度」的竞态——快照到达后会自动收起已弹出的引导。只读设置提供方下行为不变（回落 localStorage）。
- **DSH Desktop no longer re-shows the first-run dialog on every launch (#78)**: the onboarding dialog and the model-guide step markers used to live in `localStorage`, which is origin-scoped — and DSH Desktop serves the Web UI from a fresh random port on every launch (`--port 0`), wiping the markers each boot. The two flags now live in the `vision-router` settings section (persisted in the profile settings file) via `ctx.settingsScope` (`onboardingSeen` / `visionGuideStep`, both declared in the server Config schema); `localStorage` remains only as a legacy migration/downgrade fallback. A race where the async settings snapshot resolves after the dialog was scheduled is handled by auto-dismissing the already-shown overlay. Read-only settings providers keep the previous behavior (localStorage fallback).

## v1.2.2

### 修复 / Fixed

- **`read_image` 回挂的附件 ID 现在可被解析（#72）**：此前插件只索引 `agent/pre-step` 消息流（inbox claim，仅含用户新消息）里的图片块，宿主 `read_image` 持久化为 `tool/result` 事件的图片永远进不了索引，文本模型拿到会话中公布的 `sha256:…` ID 后调用 `vision_describe(attachmentIds=[…])` 报 `unknown attachment id`。现在索引会增量扫描会话事件日志（`user/message` / `assistant/message` / `tool/result`，含嵌套 tool-result），`lookupAttachment` 未命中时自动回退，跨回合、跨进程恢复均可用。
- **Attachment ids produced by `read_image` now resolve (#72)**: the plugin used to index only image blocks from the `agent/pre-step` inbox-claim stream, so images the host persisted as `tool/result` events never entered the index and `vision_describe(attachmentIds=[…])` failed with `unknown attachment id`. The index now incrementally scans the session event log, and `lookupAttachment` falls back to that scan on a miss — across turns and across process resumes.
- **工具结果里的图像块不再锁死文本模型会话（#74）**：`vision_present`（以及任何在工具结果中渲染图像的宿主工具）会把图像块持久化进会话历史，此后每一次请求都带上它，文本适配器以 `UNSUPPORTED_CONTENT` 拒绝，会话永久锁死。现在插件用宿主的表面替换机制（`surfaceOp: replace`，与压缩剪枝同一机制）把这类事件的模型视图替换为文本标记——用户界面仍显示原图（界面渲染 append-origin 事件），只有模型输入被净化；已锁死的历史会话升级后发一条消息即可自愈。净化按路由判断（与宿主 `read_image` 的门禁判定一致）：能直接看图的视觉路由仍正常内联看到 `read_image` 的结果图。同时修复了图片轮自动挂载分支提前 return 导致路由状态未登记、图片请求落到文本模型被拒的问题。
- **Tool-result image blocks no longer lock text-model sessions (#74)**: `vision_present` (and any host tool that renders an image into its result) persisted the image block into durable history, so every later request carried it and text-only adapters rejected the session forever with `UNSUPPORTED_CONTENT`. The plugin now rewrites the model-visible surface with sanitized replacements (`surfaceOp: replace` — the same mechanism the host compaction pruner uses): the Web UI keeps showing the image (it renders append-origin events), only the model input is sanitized, and already-locked sessions heal on the next message after upgrading. Sanitization is route-aware (mirroring the host's `read_image` gate), so image-capable routes still see `read_image` results inline. Also fixed the image-turn auto-mount branch returning early before the routing state was registered, which sent image requests to the text provider.
- **检测升级残留的旧版 sharp（#75）**：`loadSharp()` 现在对照 `package.json` 的 `peerDependencies.sharp` 范围校验实际解析到的 sharp 版本，不满足时打印明确告警（残留版本 vs 期望范围 + 清理指引），把 `colourspace: parameter space not set` 这类玄学报错变成一眼可见的修复提示。纯诊断，不改变任何行为。
- **Stale-sharp detection on upgrade (#75)**: `loadSharp()` now validates the resolved sharp against the `peerDependencies.sharp` range in `package.json` and warns with the stale version, the expected range, and cleanup guidance — turning the cryptic `colourspace: parameter space not set` into an actionable message. Diagnostics only, no behavior change.

### 升级注意 / Upgrade notes

- 从 v1.1.x 升级后若像素工具报 `colourspace: parameter space not set`：删除 profile 内残留的旧 sharp（`node_modules/sharp` 与 `node_modules/@img`）后重启，或在 profile 目录执行 `pnpm install` 重装。全新安装不受影响。
- If pixel tools report `colourspace: parameter space not set` after upgrading from v1.1.x: delete the stale sharp in the profile (`node_modules/sharp` and `node_modules/@img`) and restart, or run `pnpm install` in the profile. Fresh installs are unaffected.

## v1.2.1

### 修复 / Fixed

- **像素工具直接接受附件 ID**：`vision_ground` / `vision_detect` / `vision_crop` / `vision_present` / `vision_pixel_diff` / `vision_colors` / `vision_ocr` / `vision_long_screenshot_ocr` / `vision_trace` / `vision_extract_foreground` 的 image 参数现在可以直接传上传图片的附件 ID（如 `sha256:…`），不再报 `cannot read …/sha256:…: not found`；`vision_describe` 的 `paths` 同样支持。
- **Pixel tools accept attachment ids**: the image argument of all ten pixel tools — and vision_describe's `paths` — now resolves uploaded-image attachment ids like `sha256:…` directly instead of failing with `cannot read …/sha256:…: not found`.
- **产物文件名不再互相覆盖**：artifact 文件名在截断的 basename 之外追加完整输入的短指纹，64 字符 sha256 附件名与其裁剪产物不再塌缩成同一个 `…-ground.png` 互相覆盖。
- **Artifact names no longer collide**: stems append a short fingerprint of the full input, so a 64-char sha256 attachment name and its crops no longer collapse onto one `…-ground.png` and overwrite each other.
- `vision_ground` 对退化框（如 1 像素宽）自动重试一次，重试仍退化则明确报错。
- `vision_ground` retries once when the vision model returns a degenerate box (e.g. 1px wide) instead of accepting it silently.

### 改进 / Changed

- **模型引导可完整重放**：「重新查看模型引导」现在先退出设置页（设置面板监听标准 Escape 键关闭）、重新弹出三步总览，并依次走完第 1 步（会话/文字模型）、第 2 步（视觉模型）、第 3 步（高亮视觉链）；引导状态改为 v2 步骤标记存储。
- **The model guide replays fully**: “re-view model guide” closes the settings modal (its panel closes on the standard Escape keydown), reopens the 3-step overview, and walks step 1 (session/text model), step 2 (vision model) and step 3 (highlighted chain) in order; guide state is stored as a v2 step marker.
- **设置卡片滚动流畅**：长区块滚出视口即跳过绘制（content-visibility），各 provider 的模型选项列表缓存复用，卡片以稳定 props + memo 跳过无关重渲染；openrouter 单 provider 276 个模型下滚动不再卡顿。
- **Smooth settings scrolling**: long sections paint only when scrolled into view (content-visibility), per-provider model option lists are cached, and the memoized card skips unrelated re-renders — scrolling stays smooth even with 276 openrouter models.

## v1.2.0

### 新增 / Added

- **真正零配置的匿名视觉兜底**：内置 OVHcloud 五模型视觉链固定作为最终兜底，免注册、免 Key；用户自己配置的视觉模型仍优先。OVH 匿名额度按每 IP、每模型 2 次/分钟独立计算，五个模型理论合计约 10 RPM，实际以 OVH 限流为准。
- **Zero-config anonymous vision fallback**: a five-model OVHcloud image chain is now the fixed final fallback with no signup or API key; user-configured vision models still run first. Anonymous OVH buckets are 2 RPM per IP per model, roughly 10 RPM in theory across five independent models, subject to OVH rate limiting.
- **安全的图片展示**：新增 `vision_present`，生成 / 编辑 / 截图得到的图片可作为 DSH 持久附件直接内联展示；刷新后仍可查看，并避免把展示图片塞回纯文本 DeepSeek 请求。
- **Safe image presentation**: `vision_present` stores generated/edited/screenshot images as durable DSH attachments for inline display and refresh persistence without feeding display images back into text-only DeepSeek requests.
- **诊断与修复工具**：新增 `npx dsh-vision-router doctor` / `repair`，可在 DSH 因 profile UTF-8 BOM 无法启动时独立检测并安全移除 BOM。
- **Doctor / repair CLI**: `npx dsh-vision-router doctor` and `repair` can diagnose and safely remove a profile UTF-8 BOM even when DSH cannot boot.
- **版本检查与安全更新**：设置页会明确提示发现的新版本；继承的 npm/pnpm registry 失败时自动回退 npm 官方源；自动更新不可用或失败时显示 pnpm / npx 手动命令、项目主页与 Releases。
- **Update checks and safe updates**: the settings card explicitly reports newer versions, falls back from a broken inherited npm/pnpm registry to npmjs, and shows pnpm/npx manual commands plus Project/Releases links when automatic update is unavailable or fails.

### 改进 / Changed

- **聊天模型和看图模型彻底分开**：聊天页右下角只负责会话模型；设置页「视觉后端链」一行一个用户视觉模型；内部 `Vision HTTP` 不再暴露给用户，OVH 匿名链固定在最后自动兜底。
- **Chat and vision model UX is fully separated**: the lower-right chat picker only chooses the conversation model; settings rows choose user vision models; internal `Vision HTTP` is hidden and the anonymous OVH chain remains the automatic final fallback.
- 首次引导升级为三步模型说明，标题统一为 **“Vision Router 已准备好 🎉”**；设置卡提示改为更自然的「聊天与看图分别设置」。
- First-run guidance now explains the two model roles in three steps under **“Vision Router is ready 🎉”**; the permanent settings hint is now “Chat and vision are configured separately.”
- OpenAI-compatible 视觉 HTTP 后端现在保留用户问题，GLM 等模型的输出 token 差异通过集中兼容规则与有限纠错处理。
- OpenAI-compatible vision HTTP calls now preserve the user's question, with centralized compatibility handling for GLM-style output-token limits and bounded corrective retries.

### 修复 / Fixed

- **修复纯文本 DeepSeek 会话被图片工具结果永久污染**：递归清理嵌套 `tool-result` 中的图片块，保留原始会话附件供 UI / `vision_describe` 使用，同时确保纯文本适配器永远收不到不支持的 image content。
- **Fixed text-only DeepSeek history poisoning from image tool results**: nested `tool-result` image blocks are sanitized before model calls while durable attachments remain available to the UI and `vision_describe`.
- 匿名 OVH 429 不再在单模型内部长时间等待，立即切换到下一个独立限额模型；Windows/macOS/Linux 的 Chrome/Edge 截图路径发现也更完整。
- Anonymous OVH 429 responses now move immediately to the next independently rate-limited model instead of sleeping inside one bucket; Chrome/Edge discovery for screenshots is also broader across Windows/macOS/Linux.

## v1.1.1

### 新增 / Added

- **已有模型自动包装**：安装后自动发现 DSH 当前已注册的 provider / model，并为它们生成「+ 自动识图」入口；后续新增或移除 provider 时也会随 `llm/adapters-updated` 动态同步，不再要求用户逐个填写「额外识图包装」。
- **Automatic wrapping for existing models**: on install, discover the providers/models already registered in DSH and create `+ auto vision` twins automatically; later provider changes sync on `llm/adapters-updated`, so users no longer have to add every route manually.
- **原生多模态采用软增强**：GLM 等本来就能看图的模型仍会生成自动识图入口，但原图继续直接传给源模型；grounding / crop / OCR / pixel diff 等工具只是按需增强，不再强制先图转文。
- **Native multimodal soft enhancement**: models such as GLM still get an auto-vision entry, but their original image blocks pass through unchanged; grounding/crop/OCR/pixel-diff tools are optional precision aids rather than a forced image-to-text bridge.

### 修复 / Fixed

- **Windows sharp/libvips 冲突（#42）**：插件不再自带第二套 native `sharp`，改为通过 peer dependency 复用 DSH 宿主的 `sharp >=0.35.3`；Windows / macOS / Linux 均增加真实打包安装 + PNG 处理回归测试。
- **Windows sharp/libvips conflict (#42)**: the plugin no longer installs a second native `sharp`; it uses the DSH host `sharp >=0.35.3` through a peer dependency, with packed-install + PNG smoke tests on Windows, macOS and Linux.
- 安装 / 升级文档区分普通 npm/npx 用户与 DSH 源码 pnpm 用户，并补充 v0.x 手动 `insert` 升级到 bundle patch 时的重复挂载迁移说明。
- Install/upgrade docs now distinguish normal npm/npx usage from source-checkout pnpm usage and document migration from the old v0.x manual `insert` to the bundle patch.

## v1.1.0

### 新增 / Added

- **额外识图包装**：给 opencode 等任意第三方/自定义文本路由注册可发图的「自动识图」孪生条目，设置卡片用 provider + 模型双下拉配置；模型留空 = 包装全部模型。开箱预置一条 `deepseek-official`（标记内置包装，无副作用）；已具备图片能力的路由不进入包装列表；改动**即时生效**，无需重启。
- **Extra vision wrappers**: register image-capable auto-vision twin entries for any third-party/custom text route (e.g. opencode), configured in the settings card with provider + model dropdowns; an empty model wraps every model of the route. Ships with a pre-filled `deepseek-official` row (marks the built-in wrapper, no-op); already image-capable routes are not offered; changes apply **live, no restart**.
- 设置卡片新增「测试连接」按钮与视觉制品调用卡（`vision_crop` / `vision_pixel_diff` 等关键字段 + 打开文件）。
- The settings card gains a "Test connection" button and artifact call cards for vision tools (key facts + open-file button for `vision_crop`, `vision_pixel_diff`, …).
- 新增 `vision_long_screenshot_ocr`：长截图自动分片转写，产物分片 PNG + `ocr.md` + `manifest.json`。
- New `vision_long_screenshot_ocr` tool: transcribes long screenshots chunk by chunk, writing chunk PNGs, `ocr.md` and a `manifest.json`.

### 修复 / Fixed

- **隐身模式默认值回归**：恢复默认关闭（issue #34 显式 opt-in）；官方 `llm-deepseek` 行被禁用时做 keep-alive 接管并在设置卡片给出提示；bundle 补丁恢复纯增量（不再禁用核心行）。
- **Stealth default regression**: back to off by default (explicit opt-in, issue #34); keep-alive takeover with a card hint when the official row is disabled; the bundle patch is pure-additive again.
- 额外识图包装的孪生路由改为**惰性注册**：openrouter 等由设置驱动的 provider 在启动后才注册路由，此前孪生条目永远不出现。
- Twin routes for wrapped providers now register lazily: settings-driven providers such as openrouter mount their routes after startup, which previously made the twin never appear.
- 长截图 OCR 转写质量：视觉上传改 JPEG 去 alpha、防编造提示与超长结果重试，修复清晰分片被转成乱码的问题。
- Long-screenshot OCR quality: JPEG upload without alpha, anti-hallucination prompt and absurd-length retry fix garbled chunk transcription.

## v1.0.1

### 修复 / Fixed

- bundle 补丁纯增量 + 隐身模式显式 opt-in，不再默认禁用官方 `llm-deepseek` 行（issue #34）。
- Pure-additive bundle patch and explicit stealth opt-in: the official `llm-deepseek` row is no longer disabled by default (issue #34).
- Release 工作流幂等：npm 已存在该版本时跳过发布，并同步创建 GitHub Release。
- Idempotent release workflow: skips npm publish for existing versions and creates the matching GitHub Release.
