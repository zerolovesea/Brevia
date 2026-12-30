# Brevia 开发者手册

本手册统一维护开发环境、代码协作、检查、桌面构建与正式发布流程。用户介绍见 [README](README.md)，手机录音、同步与送审详见[手机开发手册](mobile/README.md)，模型与配置资源见[后端 README](backend/README.md)，原生推理接口见[引擎 README](macos/inference/README.md)。

- [原生桌面开发与打包](#macos-开发与打包)
- [Windows 开发与打包](#windows-开发与打包)
- [协作与检查](#协作与检查)
- [正式发布](#正式发布)

## macOS 开发与打包

macOS WebKit 实现面向 Apple Silicon、macOS 14 及以上。安装文件是一个包含全部推理引擎的 DMG：没有 Python、Electron 或 FFmpeg，也不再生成或下载可选 Runtime ZIP。模型权重仍由模型库管理，用户首次选择某个未安装的模型时才下载。

### 试用与升级

先退出旧版 Brevia，再打开 DMG 并将 Brevia 拖入「应用程序」。新版本继续使用原有会议、录音、工作区和已下载模型。首次启动从旧版 Chromium 存储只读迁移语言、主题、工作区、首选转写模型、新手引导、更新策略和下载源。两个版本共用会议目录，请依次运行。

首次打开应用不需要安装推理环境。录音可以离线开始，未下载转写权重时先保存原音，之后对同一场会议补做转写。已下载的模型可以离线使用。FunASR Nano、Qwen3-ASR、Parakeet、GGUF 模型继续使用已有模型 ID 和权重目录。

### 组成

| 部分           | 随应用提供的实现                                                                                                                                      |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| 窗口与系统集成 | Rust/Tauri 使用系统 WKWebView；AppKit 提供对话框、打印、窗口和状态栏。                                                                                |
| 录音与导入     | Swift 使用 AVAudioEngine/Core Audio Tap（macOS 14.4+），旧系统使用 ScreenCaptureKit；音频导入优先走系统 AudioToolbox，不支持的 Ogg 由原生解码器处理。 |
| ONNX 推理      | C++ 直接调用 sherpa-onnx 和 ONNX Runtime，支持转写、VAD、说话人分段与声纹嵌入。Silero VAD 与 Pyannote 分段权重随包提供。                              |
| MLX 推理       | Swift 直接调用 MLX/Metal，支持现有 FunASR Nano、Qwen3-ASR 和 Parakeet 权重。                                                                          |
| GGUF 推理      | C++ 直接调用 llama.cpp；本地纪要、实时 AI 笔记和 Hy-MT 翻译独立调度并支持取消。                                                                       |
| 会议业务       | 随包 Node.js 使用内置 SQLite 接口处理会议、手机同步、工作区、笔记、导出和任务；数据库字段、文件格式及手机协议保持兼容。                               |

Node.js 随应用提供，两端共用同一业务层与 C++ 推理引擎。旧 Electron 壳、Python 后端及对应开发入口已删除，应用不依赖用户安装解释器。

### 会议纪要生成

`ai-context.cjs` 统一计算模型窗口、提示词和输出预算，筛选相关术语，并为排队中的请求核对来源。`worker-llm.cjs` 管理分享授权、任务、推理队列和提交。`meeting-plan.cjs` 在任务启动时统一选择模型窗口、生成策略、各阶段预算和并发数。`meeting-writer.cjs` 执行这份计划，统一检查请求容量、暂停和取消，返回通过核对的成稿。中间结果只能写入分块缓存，不能单独更新纪要、历史或模板选择。

1. **输入预算。** 保留原始段号、时间、说话人和用户修订后的逐字稿，在提示词中标注相对日期。会议背景和已确认术语只用于理解语境。内置模型在有余量时可参考已采纳笔记对应的段号。在线请求不加入笔记正文、采纳状态或旧稿。按实际指令、标题、术语、背景、输出和安全余量估算可用窗口。显式窗口优先，内置模型还受目录上限约束。未指定窗口时，内置纪要根据输入选择 16K 或 32K，DeepSeek V4 Pro／Flash（包括带次版本或四位、八位日期后缀的型号）使用 64K，Qwen3-Next-80B-A3B-Instruct 和 Kimi-K2.5 使用 32K，其他在线模型使用 8K。这些是请求预算，服务端仍可能限制单次输入或输出。
2. **成稿路径。** 「设置 → AI 功能 → 会议纪要」的生成方式随内置模型和各在线连接分别保存。原配置默认「整场优先」（`whole`），逐字稿放不下或收到截断时自动分段。「分段整理」（`segmented`）从分段核对开始，限制本地缓存窗口和归并请求大小。电脑与手机发起的同一服务使用同一选择，策略不会更换模型。内置模型与 DeepSeek V4 的同语种中英文分段由 `topic-minutes.cjs` 按原话片段提取和校订，其余分段用带原始段号的中间记录。两种提取方式共用分块、缓存与进度。仅在某块不支持结构化响应时，对该块切换为带引用文本，内置模型的提取窗口保持不变。引用不实、复核失败不允许切换格式绕过校验。分块在本地串行、在线最多三路并行，按输入与配置指纹复用成功块。
   - `meeting-assembly.cjs` 分别处理输入超窗和输出截断。原始记录过长时按来源分组，生成中截断时先按完整事实行对半拆分，只重做失败范围。内置模板支持分章成稿，经过与整场相同的证据检查后在本地按类型和议题合成，在整场范围处理去重、数字冲突和改口。旧式带引用正文只有逐条转成合格记录才可参与合成。
   - 自定义模板仍由模型交付完整正文。保留来源的压缩允许多轮，每轮至少缩小四分之一才继续压缩。无法收敛、单条仍截断或没有有效证据时保留旧稿。中间记录不得直接追加到正文。
3. **正文与复核。** `meeting-records.cjs` 读取逐条记录及原始段号。`meeting-document.cjs` 将内置模板的记录、结构化文档及兼容输入整理为带来源的摘要、决定、行动与议题。`meeting-assertions.cjs` 和 `meeting-wording.cjs` 校验条件、承诺、数字、说话人、交付对象与后续澄清。决定和行动需要原话支持，辅助日期、背景、笔记和词表不能单独作证。`meeting-review.cjs` 只给本次草稿的疑点分配可编辑编号。每条只能引用自己的证据及相应的后续改口。复核超窗时拆批，不能新增决定。通用稿覆盖严重不足时可重读，格式错误另有有限重试。
4. **原因分析。** 同语种内置模板按发言内容与预算选路。短会可随首稿交付解释。需要单独分析时，`meeting-analysis.cjs` 和正文分别读取原话。在线整场路径可并行执行，内置模型串行执行。需要分段时不会把压缩后的纪要当作证据。
   - 整场放得下且达到 24 段、逐字稿估算超过 3800 个 token 的在线讨论，`meeting-outline.cjs` 先从全场识别问题和主证据，合并同一选择的不同问法，再按预算打包。每个回答段带本批题号和原话编号，按原议题顺序合成。无提纲或提纲不可用时，`analysis-windows.cjs` 按发言划窗，为每个窗口补充与本题相关的前提或后续答复。
   - `analysis-prompts.cjs` 引导模型区分可行性、实际效果、异议、后续条件与会末确认。`meeting-relations.cjs` 核对关系方向、否定、前提与暂缓依据。例外条款在所属问题中标出原始段号，拟题时保留可选性。提纲外的补读窗口按共用引文区分独立问答。所有引用编号先核对范围，再按实际有效引文计数，单独的因果连接词不能证明内容相关。疑点只复核受影响的段落，原话不足时舍弃该段。因果方向或承诺存疑时，复核只重读指定原话。每段仍须保留本题的直接引文。删除一段后，若其余引文无法支持原题，只能使用剩余证据重新核对标题。不能只靠编号证明内容正确，程序无法完全验证语义、指代和翻译。
   - `meeting-attribution.cjs` 处理与正文的对应关系、去重及原话快照，保留能独立回听的解释。`meeting-explanations.cjs` 继续处理适用的原话关系和兼容输入。`document`、`markdown`、`claims` 供桌面展示、分享与导出读取。重开旧稿不联网补写，来源被修改后相应引用需重新核对。
5. **预览与提交。** 首次生成内置模板时，可通过本地推理事件或 OpenAI 兼容、Anthropic 事件流预览已闭合且经初步检查的内容。服务明确拒绝流式参数时退回整包响应。预览仅在内存中，没有原话按钮或原因图。重新生成时旧稿保持可读。取消、断流、内容过滤、校验失败或输入修订冲突都不能覆盖原稿。提交在一个事务中核对日期、逐字稿修订、纪要正文与文档修订，然后归档旧稿、更新正文和选定模板。

术语识别复用纪要的供应商配置和授权，以独立后台任务识别疑似转写错误与含义歧义，候选保留建议、依据和来源语境指纹。首次推测由用户确认；确认别名按工作区复用。在线请求共享三路并发，后台任务最多两路，等待中的正文优先。内置模型、单独分析和分段成稿在纪要提交后才开始扫描新词。已确认词条在生成前按当前输入筛选，不依赖本次扫描结果。确认后异步复核受影响的已核证条目，使用原转写来源并检查纪要、逐字稿及词条快照，避免覆盖并发编辑。候选列表新增字段由 SQLite 迁移补齐，旧词条及人工忽略记录保留。候选先排除句子片段和数字串，缩写的空格与大小写变体按会议去重，历史待处理项同样过滤。扫描按原文、供应商／模型、工作区及词库快照复用成功结果；取消或原文变化不缓存未完成片段。入口与待处理页显示数量、扫描状态和新增反馈；确认后保留重新生成提示，生成时记录术语版本，期间新增确认不会被旧成稿误清除。浮窗支持当前原句回听及统一的工作区选择。候选响应缺少原词等必要结构时视为失败，并从 JSON 模式回退普通 JSON 重试；输出截断时按原文边界拆分重试，避免将服务异常当成“没有术语”。

### 笔记、翻译和润色

这些任务复用窗口估算、输出预留和原话修订检查，各自管理允许使用的内容。实时笔记优先保留当前发言，只有本地笔记在有空间时读取匹配词条。自动采纳需要可回查的来源，并核对金额、日期、否定、条件、负责人和因果方向。`translation.cjs` 按预算分拆长文本并带入相关术语，按原顺序重组，经校验后返回。`transcript-polish.cjs` 将前文和待润色内容分开，超长目标在原段内拆分，合并后再校验。详见[逐字稿润色](docs/transcript-polish.md)。

### 固定语言的转写

`speech-recognition.cjs` 为桌面实时、导入和重新精修建立统一的识别计划，安排语言、热词、语音活动检测、说话人和分窗规则。`speech-audio.cjs` 处理采样和原声裁切，解码器统一换算会议绝对时间。Qwen3 使用语言全名构造前缀。固定语种精修时，短于 2.5 秒的发言可以和间隔不超过 2 秒的同一说话人相邻段共享上下文，不能引入新的硬切或合并低能量补捞段。

指定语言是识别提示，模型仍可能受邻近语音影响。仅在完成解码后且整段文字明显偏离指定文字系统时，用同一模型和语种隔离本轮原声重试一次，并换算回原时间轴。自动识别和实时预览不重试。保护英文术语、首稿命中的显式热词、数字和型号，避免采用明显缩短的结果。无法确认时保留首稿并按场提醒回听，不翻译或删除外语。仅凭文字系统无法区分共用文字的语言，混合语言段也可能保留。

### 接入模型

三个桌面平台通过 `scripts/package-models.cjs` 打包 Silero VAD 和 Pyannote Segmentation 3.0。首次使用引导固定勾选 ERes2Net 声纹模型，点击「下一步」时跟随选中的转写模型下载，跳过已安装项。「稍后设置」不触发下载。用户可在模型库管理声纹模型。

在 `backend/models.json` 注册稳定 ID、平台、权重来源、校验摘要、`runtime` 与 `backend`。语音识别模型按平台隔离：macOS 仅提供 MLX，Windows 提供 ONNX；VAD、说话人分段和声纹仍使用共用的原生 ONNX 引擎。macOS 优先采用带 `macos-webkit` 平台的条目，Windows 使用 `windows` 条目。`models.list` 中全部引擎的 `runtime_tier` 都是 `core`；这个兼容字段不再决定下载运行包。

本地纪要支持按需下载 Gemma 4 E4B 的官方文本 QAT Q4_0 GGUF（约 5.15 GB，Apache 2.0）。权重主源和国内镜像都固定 revision 并校验同一 SHA-256。纪要设置可独立选择生成语言，默认跟随界面。阿拉伯语正文从右向左显示，引用仍指向原转写。

`capabilities` 按能力名称声明 `input` 和 `output`，支持文本生成、转写、翻译、VAD、音源分离、说话人分段和声纹嵌入。原生业务端定义见 `macos/backend/models.cjs`；例如音源分离声明 `"separation": {"input":"audio","output":"audio_tracks"}`。接入新引擎需要实现对应 JSONL 执行命令、取消与资源释放，并加入完整应用构建。权重下载和执行引擎分开管理，既有模型 ID 不因实现语言变化而重命名。当前音源分离仍是扩展契约，尚未提供分离模型。

Windows 模型库提供 Parakeet TDT 110M（英语）、Parakeet Redux 与 Parakeet Ultra（25 种欧洲语言）。macOS 提供 Nemotron Unified ASR 0.6B 的 4-bit 版本，在指定语言下按整段识别。以上均为按需下载的整段识别模型，现有语言默认模型继续适用。Redux 和 Ultra 来自 [Moondream](https://huggingface.co/moondream/parakeet-redux)，权重使用 CC BY 4.0。Nemotron 来自 [NVIDIA](https://huggingface.co/nvidia/nemotron-labs-unified-asr-0.6b)，下载包含 OpenMDW 1.1 许可。

### 本地开发与打包

构建需要 Apple Silicon Mac、Xcode 26.4.1 或以上（Swift 6.3）、Metal Toolchain、rustup、CMake 和 Node.js 22.23.5 或以上。固定的 MLX Swift 0.33.0 依赖要求 Swift 6.3；桌面 CI 统一使用 Xcode 26.4.1。首次构建会下载固定版本的原生源码和依赖；构建缓存位于 `dist/native` 和 `macos/inference/.build`。不需要安装 Python。

```sh
xcodebuild -downloadComponent MetalToolchain
npm ci
npm start
```

`npm start` 在 macOS 构建并打开 WebKit 应用；`npm run start:fresh` 会重置新手引导。原生依赖使用构建缓存，修改后重新启动即可测试。

```sh
npm run package:mac       # 仅构建完整 Brevia.app
npm run dist:mac          # 构建完整应用与 DMG
npm run test:backend
npm run test:mac:webkit
```

成品位于 `dist/native/image/Brevia.app` 与 `dist/native/Brevia-WebKit-<版本>-arm64.dmg`。本地默认 ad-hoc 签名，设置 `BREVIA_SIGN_IDENTITY` 可使用钥匙串中的 Developer ID。打包检查每个 Mach-O 的 arm64 架构、macOS 14 最低版本和动态依赖，拒绝 Python 文件、包外运行库及超过 200 MB 的 DMG；正式替换产物前运行打包后录音与落盘测试。构建只生成本地文件。

`npm test` 包括死代码检查、桌面控制器、UI、Playwright 端到端、Node 后端、Agent 与发布回归；首次运行前执行 `npx playwright install chromium`。Playwright 只用于开发检查，不进入安装包。`npm run test:backend` 可单独验证业务后端；`npm run test:mac:webkit` 使用临时会议库检查真实 WKWebView、包内控制层、PDF 导出、录音暂停恢复和最后一批 PCM 落盘。`macos/inference/smoke.cjs` 使用本地真实模型验证各引擎。

macOS 系统默认麦克风优先使用 `AVAudioEngine` 的语音处理输入，减轻其他应用开启语音隔离时的音量衰减。语音处理启动失败或未收到首帧时回退到独立的 `AVCaptureSession`。明确选择设备时直接使用独立采集，避免蓝牙输出路由覆盖所选输入的采样格式。三声道 PCM 缺少声道布局且无法直接构造格式时，用 MPEG 3.0 A 布局混到单声道。

修改采集入口后，用 `node macos/test-audio-devices.cjs <brevia-audio 路径> [设备 UID ...]` 验证默认／指定输入、失效设备回退、预览转双轨、暂停恢复和收尾。此命令实际使用麦克风和系统音频，仅核对电平事件与 PCM 帧数，不保存音频。设备 UID 可通过 `<brevia-audio 路径> devices` 查询。另在开启语音隔离的微信或 FaceTime 测试通话中，对比接通前、通话中和挂断后的两轨电平，并确认切换音频路由后继续收到数据。

macOS 14.4+ 的系统声音使用公开 Core Audio Tap API，仅申请音频录制权限；14.0–14.3 保留 ScreenCaptureKit。权限查询不会探录音，也不以录屏权限代替音频权限；公开 API 无法查询时返回 `screen: "unknown"`（保留既有协议字段），界面显示“录音时确认”。主动请求通过临时启动并释放 Tap 触发系统授权，检测到真实声音时返回 `true`，没有检测到声音时返回 `null`，首次尚未确认时，界面保留申请记录与重新检测入口；实际采集成功后本地记住确认结果，后续启动显示“已允许”。该记录表示上次确认成功，公开 API 无法同步用户在系统设置里的撤销操作。系统静音时不能推断授权结果。发布前额外验证延迟确认、拒绝后恢复、耳机／扬声器切换、采样率变化及双轨暂停收尾。

正式发布前仍需在 macOS 14 真机核对设备授权、双轨长录音、系统休眠恢复和公证后升级安装。自动更新使用独立 `latest-webkit.json`，生成更新清单还需要安装 [Tauri CLI](https://tauri.app/reference/cli/)，并同时配置 `BREVIA_NATIVE_UPDATE_PUBKEY`、Tauri 私钥和 Developer ID。正式 Release 构建 macOS、Windows 和 Linux 安装包。v1.4.5 的 Electron 更新器从 ModelScope 读取 `latest-mac.yml`（macOS）或 `latest.yml`（Windows）。v2.0.0 是桌面大版本更新：在 v1.4.5 内保存录音，等待后台任务结束，再检查并安装更新。此次 Release 同时生成旧版清单，macOS 指向符合旧版签名要求的 Brevia.app ZIP，Windows 指向同一份 x64 安装器。Windows 的旧版清单指向 v2.0.1，macOS 的旧版清单继续指向 v2.0.0。后续 Release 保留这两份清单及对应文件；完成迁移的桌面应用通过 `latest-webkit.json` 或 `latest-windows.json` 在应用内更新。

## Windows 开发与打包

Windows 10/11 x64，CPU 需支持 AVX2。Rust/Tauri 使用 WebView2；界面、Node 业务层、SQLite 数据和 Agent/MCP 与 macOS 共用。C++ 使用 WASAPI 采集麦克风与系统回环音频，Media Foundation 解码系统支持的音视频，miniaudio/Opus 补充 WAV、FLAC、MP3、Ogg 等格式。不打包 Python、Electron、FFmpeg。Windows N 缺少媒体组件时，仍能处理原生解码器支持的格式。

构建需要 Node.js 22.23.5、Rust MSVC 工具链、Visual Studio C++ Build Tools、Windows SDK、CMake 和 Tauri CLI 2.12.2。

NSIS 3.11 与 Tauri NSIS 插件 0.5.3 在打包前按固定 SHA256 下载并校验，临时网络失败最多尝试三次。Windows 打包和升级测试下载 GitHub Release 资产时，第二次尝试通过官方资产 API 获取相同文件，所有入口使用同一 SHA256。归档保存在 `dist/native-win/sources`，复用原生 CI 与 Release 的源码缓存；每次打包从已校验归档准备工具，不依赖 Tauri 的单次在线下载。

```powershell
npm ci
cargo install tauri-cli --version 2.12.2 --locked
npm start                  # 构建并启动原生版
npm run start:fresh         # 同上，并重置新手引导
npm run dist:win            # 构建 NSIS 安装包
npm run test:windows:native
```

输出为 `dist/native-win/app/` 和 `dist/native-win/Brevia-<版本>-x64-setup.exe`。原生依赖固定版本并校验 SHA256。必要推理引擎和 Node 始终随包提供，不下载推理运行包。Windows 复用系统 WebView2，安装包只内置小型引导程序；已安装 WebView2 时不下载，缺失时在安装阶段联网补装。没有 WebView2 的离线机器需由管理员预装微软运行时。模型权重仍按所选模型下载；macOS 的 MLX 模型由 Windows 的 ONNX/GGUF 实现承担相应功能，不能直接运行 MLX 权重。当前 Windows 推理使用 CPU，不保证与 Apple Silicon 的 Metal 性能相同。

从 Windows 正式版 v1.4.3 或 v1.4.5 升级至 v2.0.1 会按版本校验旧卸载器并清理旧程序文件，保留会议、模型和原安装目录。未列入校验范围的版本或卸载器被修改时拒绝自动执行，先保留应用数据手动卸载旧版再安装。应用内更新前保存录音并等待后台任务结束，旧版会在启动安装器时自行退出。安装器先检查 AVX2 能力，再迁移旧安装；不强行结束正在运行的 Brevia。原生更新清单为 `latest-windows.json`，与 macOS 分开。

`npm start` 在两端都复用原生依赖的编译缓存，但仍重新组装应用；`start:fresh` 只额外重置引导，不清会议。`npm run clean` 回收可重建的原生编译目录，保留安装包和已下载模型；下次启动会重新编译。`npm run clean:dist` 删除整个 `dist`（包括本地安装包与下载缓存），先退出其中运行的应用。

## Linux 桌面开发与打包

Linux 桌面版面向支持 AVX2 的 Ubuntu 24.04 x86-64 机器，使用 Tauri、WebKitGTK 4.1 和 PulseAudio（或 PipeWire 的 PulseAudio 兼容服务）。安装 Node.js 22.23.5、Rust stable、C/C++ 工具链及 [Linux CI 中列出的系统依赖](.github/workflows/native-linux-mlx.yml)，执行：

```bash
npm ci
npm run dist:linux -- cpu
npm run dist:linux -- cuda
```

按设备选择一份安装包，运行 `sudo apt install ./dist/native-linux/Brevia-<version>-amd64-cpu.deb` 或对应的 `-cuda.deb`。两种包使用同一 Debian 包名 `brevia`，如需切换同版本的 CPU／CUDA 构建，使用 `sudo dpkg -i ./另一份安装包.deb`。在应用菜单打开 Brevia，或运行 `brevia-desktop`。CPU 版使用 CPU 进行语音转写；CUDA 版使用 NVIDIA GPU 运行 MLX 转写，其他本地推理组件使用 CPU。

### 独立推理引擎构建

macOS、Linux 与 Windows CPU 构建使用 sherpa-onnx 2.0.3。上游尚未提供 2.0.3 的 Windows CUDA 工件，Windows CUDA 构建使用 2.0.1 及其对应头文件。Windows x64 可用 `node windows/build.cjs --cuda` 构建 sherpa-onnx CUDA 引擎，输出到 `dist/native-win/cuda/engines`。运行 CUDA 推理需安装兼容的 NVIDIA 驱动、CUDA 12.x、cuDNN 9.x 和 x64 Visual C++ 运行库，并让进程可找到其 DLL。转写、声纹和说话人分段请求 CUDA，语音活动检测仍用 CPU。CUDA 初始化失败时 sherpa-onnx 可能回退 CPU，验收时需核对设备日志。Windows 安装包默认使用 CPU；在 PowerShell 设置 `$env:BREVIA_BUILD_BACKEND="cuda"` 后执行 `npm run dist:win` 可生成 CUDA 安装包。

Ubuntu 24.04 x86-64 安装 CMake、C++ 编译器、Rust、`libarchive-tools`、`patchelf` 和 `libopenblas0-pthread` 后，可分别执行 `node scripts/build-linux-mlx.cjs cpu` 和 `node scripts/build-linux-mlx.cjs cuda`。两者从同一套 C++ 转写源码编译，复用现有 MLX Safetensors 模型，输出到 `dist/native-linux-mlx/cpu` 和 `dist/native-linux-mlx/cuda`。CUDA 版需要 CUDA 12.9 对应的 NVIDIA 驱动和用户态库（cuBLAS、cuFFT、cuSOLVER、NVRTC、cuDNN 9、NCCL），由运行机器提供。MLX 的部分 CUDA 内核在首次转写时由 NVRTC 编译，需要 CUDA 12.9 Toolkit 的运行时头文件及 CCCL 头文件（包括 `cuda/std/tuple`）。多版本共存时，将 `CUDA_HOME` 指向匹配的 Toolkit 根目录。

CUDA 13 提供独立试验构建，使用单独的目录、缓存和安装包名。Windows x64 用 `node windows/build.cjs --cuda13` 构建引擎，打包前在 PowerShell 设置 `$env:BREVIA_BUILD_BACKEND="cuda13"`，再执行 `npm run dist:win`。Linux x86-64 用 `node scripts/build-linux-mlx.cjs cuda13` 构建引擎，用 `npm run dist:linux -- cuda13` 打包。两端均需匹配 CUDA 13 的驱动、运行库与 cuDNN 9，Linux 另需对应版本的 Toolkit 和 CCCL 头文件。验收时核对 cuBLAS 13 依赖，并在 NVIDIA 显卡上用真实模型转写，确认未回退到 CPU。试验包手动更新，正式发布的 `cuda` 通道仍使用 CUDA 12。

Windows 原生检查上传 sherpa CUDA 引擎，正式发布为 Windows 和 Linux 分别生成 CPU 和 CUDA 安装包。Linux 工作流构建两个 Debian 包，安装后执行冒烟测试。CPU 构建运行 MLX 计算自检，CUDA 构建检查链接产物，实际 CUDA 推理需要配有 NVIDIA GPU 的 Linux 机器。

### 手机导入与实时说话人

离线手机录音先按序上传并在电脑持久化完整 PCM；电脑确认 `received` 后手机结束发送，可离开应用。桌面持久化队列独立完成导入与完整转写，重启后恢复；缺模型或处理失败不删除原音。实时手机会议继续边录边传，不能把上传完成误当作识别完成。

桌面新建会议允许采集和识别模型加载并行。原轨先写入分片，识别按到达顺序处理有上限的待转写音频。停录时纯静音可取消未完成的加载，有声片段最多额外等待模型启动 5 秒。已开始的末句解码仍需完成。双轨回放在独立线程按两路都已写入的整秒预混，沿用离线混音器。停录确认原轨落盘后补齐尾部，预混失败时从原轨重建。字幕与音频均完成才提交会议状态。

实时字幕沿用 v1.4.5 的分段。先显示草稿，保留切点处的尾句，等下一段识别结果到达后修复接缝、合并短句，再提交正式段落。声纹模型的安装状态不改变字幕内容、分段或转写次数。字幕落盘后，已安装的 ERes2Net 在独立低优先级进程中异步补充说话人。它使用段落覆盖的原始 VAD 有声区间，排除回看前缀和静音间隙。如果语义断句切在一次长发声中间，避开估算的段落边界各 500 毫秒，剩余有效语音至少 3 秒时只匹配已有身份。

不足 1 秒的语音不识别人，1–2 秒只匹配已有身份，至少 2 秒才允许创建或更新临时中心。注册声纹与临时身份共同比较，歧义、混声或证据不足时保持未知；多个窗口全部一致后才写回姓名。中心只在字幕修订及人工更正检查通过后学习，不自动修改用户注册声纹。每轮最多计算一个 4 秒窗口，单线程，至少间隔 300 毫秒，并按实际推理耗时的九倍退避。字幕积压或本地引擎忙碌时让出资源，等待在线润色期间仍可处理声纹。队列及窗口数量有上限，30 秒过期丢弃，暂停/结束取消，闲置释放模型。持续无停顿换人、重叠发言及未能及时确认的片段由会后精修处理。

算法思路参考 [sherpa-onnx 的 VAD 后身份识别示例](https://github.com/k2-fsa/sherpa-onnx/blob/v2.0.1/python-api-examples/speaker-identification-with-vad.py)、[Screenpipe 的识别与学习时长门槛](https://github.com/screenpipe/screenpipe/blob/25868de50b2daa73b118c8588c99fa5f123ad549/crates/screenpipe-audio/src/speaker/identify_gate.rs)和[身份歧义拒绝及中心更新](https://github.com/screenpipe/screenpipe/blob/25868de50b2daa73b118c8588c99fa5f123ad549/crates/screenpipe-db/src/db/speakers.rs)，在现有 Node/C++ 结构内独立实现。

## 协作与检查

手机、桌面、后端和官网共用以下原则；各语言遵循自己的默认工具，不改变接口或数据格式来统一命名。

界面修改沿用现有语义令牌、组件、页面层级与交互状态；维护者在本地统一管理详细协作和 UI 规范。

### 样式检查

运行 `npm run test:css` 可按页面检查手写样式，`npm run test:ui` 也会执行。相同选择器在同一个层、媒体条件和状态下，每个属性只定义一次。需要浏览器兼容回退时用 `@supports` 区分。只在官网演示中使用的布局放在官网样式表。新增动态加载的样式表时，在 `scripts/check-css.mjs` 登记共载入口。

静态检查使用 `frontend/tailwind.css` 源码。排查不同选择器的优先级时先执行 `npm run build`，再执行 `npm run css:cascade`。后者通过 Playwright Chromium 启动隔离桌面测试，截图及同名 `.cascade.json` 保存在 `output/playwright/desktop-experience/`。

报告列出同一元素上较早的规则压过较晚规则的样本，包括生效选择器、被覆盖的选择器、属性与计算值。它只检查采样场景中的常用布局和外观属性，不包含伪元素和所有内联、动画状态。组件变体、主题与响应式规则可能有意覆盖基础样式。确认问题后在对应组件修复，并在端到端测试中验证可见性、位置或交互反馈。

### 格式与检查

安装开发工具：`npm ci`、`python -m pip install -r requirements-dev.txt`；手机使用与 `.github/workflows/mobile.yml` 一致的 Flutter 版本。

| 范围                                        | 写入格式                | 只检查                                                                        |
| ------------------------------------------- | ----------------------- | ----------------------------------------------------------------------------- |
| 桌面、官网 JS / CSS / HTML 和维护文档、配置 | `npm run format`        | `npm run format:check`                                                        |
| 手机与发布 Python 脚本                      | `npm run format:python` | `npm run lint:python`                                                         |
| 手机 Dart（在 mobile 目录）                 | `dart format lib test`  | `dart format --output=none --set-exit-if-changed lib test`、`flutter analyze` |

官网手机演示直接使用 Flutter 扫码、会议设置和实时转写页面。从仓库根目录运行 `(cd mobile && flutter build web --target=web/preview.dart --output=../website/mobile-preview --no-web-resources-cdn --no-tree-shake-icons)` 后，通过 HTTP 服务打开官网。GitHub Pages 使用同一命令构建手机界面。

Brevia 界面特写在本地用 Chrome 和 WebGL2 离线制作。运行 `npm run film -- --previews` 输出四张 1440 × 900 关键帧到 `dist/film/previews`。运行 `npm run film` 逐帧制作 12 秒循环，并在 `dist/film` 输出 AV1、H.264、WebP 和可在浏览器打开的 `index.html`。完整出片需要提供 `libsvtav1`、`libx264` 的 FFmpeg，以及 `ffprobe` 和 `cwebp`。界面、镜头节拍和播放器源文件位于 `scripts/film`。

格式工具版本固定在锁文件或 `requirements-dev.txt`；升级工具单独提交。Prettier 保留 HTML 空白语义，不重排模板字符串中的嵌入代码；Markdown 不强制重排段落。`frontend/styles.css` 由 `npm run build` 生成，不手动格式化。模型、录音、翻译词条的实际内容、锁文件、第三方文件和原生工程生成配置不做人工风格清理。

Swift 使用对应平台 CI 固定的 Xcode 自带的 `swift-format`（`xcrun swift-format format --in-place <文件>`），CI 使用 `xcrun swift-format lint --strict` 检查；Kotlin 遵循 Android Studio 默认格式。少量 Ruby 和 Shell 脚本沿用语言惯例，不为格式引入额外依赖；分别用 `ruby -c`、`bash -n` 检查语法。原生源码修改后运行对应平台构建。

品牌图形以 `frontend/assets/brevia-logo.svg` 为唯一静态源，字形沿用开屏动画最终定格。安装 Playwright Chromium 后运行 `npm run assets:brand` 同步桌面、官网、文档和手机资源；`npm run assets:brand:check` 校验产物。不要直接修改生成的图标。

README 使用同一命令生成的 `docs/assets/brevia-hero.gif`：白底动态点阵、50 fps、4 秒无缝循环；应用与手机资源保持静态。

README 功能演示复用官网和桌面组件。运行 `npm run build` 并按上文构建手机演示，安装 Playwright Chromium、FFmpeg 和 ffprobe。运行 `node scripts/render-readme-demos.mjs polish` 生成中英文润色动图，末尾可加 `zh` 或 `en` 只生成一种语言。将 `polish` 换成 `live`、`summary`、`ai-notes`、`glossary` 或 `phone` 可单独更新其他动图，换成 `--screenshots` 可更新静态截图。润色示例使用固定的原话和校对结果，无需连接模型服务。

官网导航使用独立的手绘版本 `website/assets/brevia-logo-handdrawn.svg`，其他入口沿用统一品牌图形。

### 代码书写

- JS / Dart 的变量和函数使用 camelCase；Python 使用 snake_case；类名使用 PascalCase。
- 跨端协议、存储字段、IPC 名称和外部 API 字段保持既有约定，修改需要兼容性评估。
- 一行一个独立操作；简单提前返回可以单行，复杂条件、异常处理和多步操作展开。换行与引号以格式工具为准。
- 新增导入按标准库、第三方、本地模块分组。JS 有副作用导入及 Python 初始化顺序不得仅为排序而调整。
- 优先复用已有实现；不按文件行数强制拆分，不为统一外观引入抽象。

### 注释

- 新增或修改的自有代码注释以中文为主，技术名称保留英文；模板和第三方注释保留原文。
- 解释原因、协议约束、安全边界、平台限制和恢复策略，不复述明显的代码操作。
- 接口或复杂协议写简短说明，普通内部函数不强制补注释。
- 历史问题只保留当前仍有效的约束，详细过程放在 Git 或 issue；旧注释在修改相关代码时逐步统一，不批量翻译。
- 临时限制明确描述影响及解除条件；安全与数据恢复注释不能因精简而删除。

### 提交与验证

纯格式调整与功能修改分开提交。不要夹带字段重命名、依赖升级或逻辑重构，也不要覆盖其他人的未提交改动。

提交前运行上述范围内的格式与静态检查。桌面/后端修改运行 `npm test`；手机修改在 `mobile` 下运行 `flutter test`；发布脚本修改运行 `ruby mobile/scripts/test-release.rb`。网站演示修改运行 `node scripts/test-website-demos.cjs`（需要 Playwright Chromium）。格式检查由 CI 执行，不在发布流程里自动重写源码。

依赖安全检查同时运行 `npm audit` 与 `npm audit --omit=dev`，覆盖开发及生产依赖。

### CI / CD 职责

| 工作流                         | 职责与触发范围                                                                                                                                        |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Code style                     | PR / main 的统一 JS、文档及 Python 格式与静态检查。                                                                                                   |
| Native macOS validation        | 桌面相关改动的测试、原生打包、真实 WKWebView / PDF / 录音收尾及 Agent 验证。                                                                          |
| Native Windows validation      | Windows 与共享桌面代码的测试、MSVC / NSIS 构建、WebView2 / PDF、旧版升级和真实模型验证；macOS 专属代码、手机、官网和说明文档不触发。                  |
| Native Linux desktop           | 构建并安装 Ubuntu 24.04 x86-64 的 CPU 和 CUDA 桌面包。                                                                                                |
| Release                        | 标签或手动运行时构建三端安装包，验证公证、升级与推理；仅 `v*` 标签公开发布和更新下载链接。                                                            |
| Mobile CI and distribution     | 手机改动的 Flutter / 原生检查；main 按共享、iOS、Android 改动选择分发平台，文档不触发，Flutter／发布脚本测试改动仅检查；正式 App Store 送审单独触发。 |
| Deploy website to GitHub Pages | 官网与演示脚本变更独立运行浏览器回归；PR 只检查，main 检查通过后部署静态站点。                                                                        |

Code style 额外运行 `node --test scripts/test-ci.cjs`，验证平台触发范围与缓存兼容性。Mobile check 使用 `scripts/ci-mobile-changes.py` 从上次成功的 main 推送分发开始累计比较差异，避免等待任务被合并后漏发；查询失败或提交不可达时保留两端。共享 Flutter、资源或依赖变更分发两端，平台专属代码只分发对应端，Flutter／发布脚本测试和分析配置变更只检查；Android 原生单测变更仍运行对应构建任务。手动 TestFlight 构建仍覆盖两端，App Store 送审继续复用已有构建。

原生 CI 和 Release 共用编译缓存，按运行器系统、架构、镜像、构建配置与依赖区分，再按提交保存增量结果。只恢复相同配置的最近缓存，缓存成功任务的编译中间产物，不缓存正式安装包或签名材料。缓存命中后仍重新组装、签名并验收成品；新镜像或构建配置第一次运行需要重新预热。

格式检查集中在 Code style；两端业务测试保留各自运行，以覆盖路径、进程及系统差异。Release 重新验证实际签名成品，不能用普通 CI 的未签名构件代替。

官网演示测试、官网全局分析与下载链接更新脚本不触发桌面打包。两端 CI 与 Release 通过 `.github/actions/bundled-vad` 准备 Silero VAD：按平台、模型 revision 和校验值缓存已安装权重，缓存命中仍校验 SHA-256，再复制到现有打包目录。缓存缺失时使用主源，临时网络错误可回退到同一 SHA-256 的 ModelScope 镜像；完整性校验失败直接中止。模型校验成功即保存缓存，不等待整个安装包构建结束；不缓存成品或签名材料，也不改变应用内用户选择的下载源。

完整 `npm test` 中，桌面 Agent 用例归入 `test:desktop`，后端 Agent 用例随 `test:backend` 执行一次；独立 `npm run test:agent` 仍覆盖两端 Agent 用例。后端单测由 `npm test` / `npm run test:backend` 执行；`test:mac:webkit` 专门检查原生平台与成品，不重复后端单测。macOS 验证及 Release 均先执行完整 `npm test`，再检查原生成品。

`desktop/` 管理两端共用的桌面控制器、手机服务、Agent、预加载协议与品牌资源。`desktop/platform.cjs` 显式连接 Rust 原生宿主，`macos/backend/` 管理共用 Node Worker，`macos/`、`windows/` 分别维护平台能力和打包。旧数据迁移及旧版安装器升级验证继续保留。

运行 `node scripts/benchmark-backend.cjs` 可在临时 SQLite 库中生成 100 场会议、12 万条多版本字幕，检查查询结果、外键和数据库完整性。脚本输出建库写入耗时、数据库大小及预热后 11 次查询的中位和最长耗时。比较改动前后时使用同一台机器和相同的 Node.js 版本。

## 正式发布

发布任何版本前逐项确认。本指南保留可复用的检查与 CI 流程；证书、登录信息和本机路径由维护者在仓库外管理。

本页下列步骤用于桌面版本。每次 iOS 送审前必须重新阅读[手机正式发布流程](mobile/README.md#正式发布)，优先通过现有 API / CI 提交，并回读正式审核状态；Android 分发也见该指南。

### 1. 版本号与更新日志

| 位置                                                  | 内容                                                                           | 谁负责                                                                                                    |
| ----------------------------------------------------- | ------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------- |
| `package.json` / `package-lock.json`                  | `version`                                                                      | 使用 `npm version` 同步更新                                                                               |
| `macos/host/Cargo.toml`、`Cargo.lock` 与 `Info.plist` | 宿主版本及 macOS 应用版本                                                      | 修改 crate 和 plist 版本，通过 Cargo 刷新锁文件                                                           |
| `frontend/changelog.js` 的 `releases`                 | 新增一条 `{ version, date, current: true }`，并把上一条的 `current: true` 去掉 | 手动；`test-ui.mjs` 只守住「恰好一条 current 且它是最新一条」，发布测试另核对包版本、双语摘要及上一版链接 |
| `docs/releases/v<version>.md`                         | GitHub Release Notes                                                           | 手动，发布前确认文件存在                                                                                  |

`releases` 漏更新的后果：应用内「更新日志」把上一个版本标成当前版本。
`current` 只能有一条，顺序按版本从新到旧。

### 2. 内容与文案

- [ ] `releases` 新条目按实际改动写 `summary` 与 `what` / `improved` / `fixed` / `security` / `changes`，至少 `zh` + `en`（其余语言回退到 `en`）。条目使用 `{ text, commit }`，引用已存在的真实提交；旧版字符串条目继续展示。
- [ ] `docs/releases/v<version>.md` 与 `releases` 口径一致；增加 `previousVersion` 完整对比链接，按 Git 历史核对首次贡献者后填写 `contributors: [{ login, pr }]`。当前版本展开、历史版本折叠。
- [ ] 用户可见行为变化同步到**所有** `README.md` 与 `docs/README.*.md`（例如停顿阈值、模型列表、识别模型选择说明）。
      只改 `README.md` + `docs/README.zh-CN.md` 会让其余语言继续描述已下线的功能——本清单以前就只写了这两个文件。
- [ ] 面向访客的功能描述同步到 `website/index-zh.html` / `website/index-en.html`（下载链接由 CI 自动更新，正文不会）。
- [ ] 基准报告、诊断脚本里的数字与类名/用例名指向当前代码（删除的功能不要留在文档里）。

### 3. 代码卫生（发版前最后一遍）

- [ ] 兼容逻辑只服务仍受支持的旧数据或客户端；下架功能不留无调用方的占位字段、别名和空钩子。
- [ ] 删除配置项时同步更新 `backend/settings.json`。`macos/backend/config.cjs` 中的 `merge` 按默认模板读取用户设置，忽略多余键。
- [ ] 删除的模型 ID 同步检查模型清单、平台覆盖及出厂 VAD 准备步骤；成品真实加载失败必须阻止发布。
- [ ] 没有只写不读的状态、没有无调用方的函数、没有只被演示数据触发的渲染分支。
- [ ] 删掉的功能同时删掉它的 CSS 类与 i18n 文案。
- [ ] 新增的手写组件类二选一：颜色走语义令牌（`text-(--color-…)` / `var(--color-…)`），或者补一条 `html[data-theme="dark"]` 规则；两者都不做会被 `test-ui.mjs` 的暗色覆盖门禁拦下。
- [ ] 新增令牌时浅色/暗色必须成对（`@theme` 与暗色令牌块），令牌成对门禁会检查。
- [ ] 大范围改颜色（令牌化、删暗色覆盖）后，用 `npm run css:fingerprint before.json` / `after.json`
      对比计算样式，确认没有超出运行间噪声基线的差异（用法与已知噪声见脚本头部说明）。
- [ ] 模型清单（`models.json`）的每处消费方都跟着改：新增/退役整句识别模型时，`refined_priority`、
      `timestampAlignedRefinedModels`、`asr-copy.js` 的文案都必须同步（`test-ui.mjs` 里有联动断言）。
- [ ] 退役一个模型时，检查它是否还能被下载（`ModelManager.download` 必须拒绝 `retired`），
      以及引用它的会议记录在 live / 精修两条路径上都会被修复。

### 4. 验证

```bash
npm test              # 死代码门禁 + 桌面控制器 + UI 结构 + E2E 冒烟 + 后端用例
npm run lint:python   # 手机与发布辅助脚本
npm run build         # tailwind.css → styles.css，构建后 styles.css 应无额外差异
```

- [ ] 上述命令全绿。
- [ ] 手写组件类与 `styles.css` 同步（`npm run build` 后 `git diff frontend/styles.css` 只包含本次改动）。
- [ ] 启动一次应用：完成引导 → 录一段（或导入音频）→ 会后精修 → 导出，确认无控制台报错。

### 5. 打包与发布

先提交版本号、更新日志和 release note，确认待发布提交已通过检查，再由维护者创建并推送 `v<version>` 标签。[Release 工作流](.github/workflows/release.yml)在标签推送时构建并发布 macOS、Windows 和 Linux CPU／CUDA 安装包；也支持手动触发。签名和发布凭据由维护者配置，普通贡献者无需持有。

macOS 使用 Apple Silicon 的 `macos-26` runner、Xcode 26.4.1（Swift 6.3）与固定版本的 Tauri CLI；构建目标仍为 macOS 14。GitHub Secrets 需配置 `APPLE_CERTIFICATE_P12_BASE64`、`APPLE_CERTIFICATE_PASSWORD`、`APPLE_ID`、`APPLE_APP_SPECIFIC_PASSWORD`、`APPLE_TEAM_ID`，以及稳定的 `BREVIA_NATIVE_UPDATE_PUBKEY` 和 `TAURI_SIGNING_PRIVATE_KEY`（加密私钥另设 `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`）。缺少任一必要密钥会阻止发布，不会生成无法更新的正式版。

工作流先验证应用签名和成品业务测试，再公证并装订应用，生成签名更新归档与 `latest-webkit.json`，最后公证 DMG。应用与 DMG 的公证状态均回读验证；临时钥匙串总在收尾删除。Windows 使用 MSVC 构建原生引擎和 Tauri NSIS 安装器，验证随包 CLI/MCP、WebView2、PDF、旧版迁移和更新签名，并使用校验过的真实权重执行转写、VAD、声纹、说话人分段及翻译；推理失败阻止发布。Windows 更新复用上述 Tauri 密钥；可配置 `WIN_CERTIFICATE_P12_BASE64` 和 `WIN_CERTIFICATE_PASSWORD` 进行 Authenticode 签名，未配置时 Windows 会显示未签名发布者提示。

本机仅构建安装包时运行：

```bash
npm run release:offline
```

`release:offline` 按当前系统生成原生 DMG、Windows 安装器或 Linux 两款 deb 安装包，不运行 Python 或 Electron 打包。此入口不提交 Apple 公证。手动触发 Release 工作流会构建和验证两端签名成品；只有 `v*` 标签触发才公开发布。

### 6. 发布后

- [ ] 确认 GitHub Release 里的 `Brevia-WebKit-<version>-arm64.dmg`、签名原生更新包和 `latest-webkit.json` 与 `Brevia-<version>-x64-setup.exe`、其签名和 `latest-windows.json` 存在。
- [ ] 确认 GitHub Release 和镜像包含同版本的 `Brevia-<version>-amd64-cpu.deb` 和 `Brevia-<version>-amd64-cuda.deb`。
- [ ] 确认 CI 已更新官网与各语言 README 的下载链接（`scripts/update-release-links.mjs`）。
- [ ] 在应用内「更新日志」里确认新版本被标为当前版本。

## 本机 Agent 接口

macOS 和 Windows 原生应用提供同一套本地认证接口；CLI 和 stdio MCP 只连接应用已运行的业务控制器，不直接打开数据库或创建第二套 Worker。两端支持本地推理、电脑录音和已连接手机录音，沿用各平台业务引擎与授权检查。

macOS 安装版入口为 `/Applications/Brevia.app/Contents/Resources/control/brevia`，随包携带 Node。Windows 入口为安装目录的 `brevia.cmd`（默认 `C:\Program Files\Brevia\brevia.cmd`），使用随包 `resources/control/node.exe`；两端都无需安装系统 Node。源码入口为 `npm run brevia --`。以下示例用 `brevia` 表示入口，可自行添加 shell alias；Windows 参数里的绝对路径使用 `C:/Users/me/...` 或 JSON 转义反斜杠。Skill 位于仓库 `skills/brevia/SKILL.md`，macOS 包内为 `Contents/Resources/skills/brevia/SKILL.md`，Windows 为 `resources/skills/brevia/SKILL.md`。

Windows 打包在 `package:win` 中 bundle CLI，并把命令、脚本和 Skill 放入安装包。CI 使用包内 Node 验证 CLI/MCP 与 `status --no-start`，不依赖构建机 Node。

```sh
brevia status --no-start
brevia models.list
brevia devices.list
brevia meeting.search '{"query":"发布"}'
brevia meeting.get '{"meeting_id":"会议 UUID"}'
brevia inference.run '{"operation":"transcribe","input_path":"/Users/me/input.mp4","language":"zh","model_id":"qwen3-asr-0.6b-int8","output_path":"/Users/me/transcript.srt"}'
brevia inference.run '{"operation":"translate","input_path":"/Users/me/input.mov","language":"en","target_language":"zh","output_path":"/Users/me/translated.vtt"}'
brevia inference.run '{"operation":"translate","input_path":"/Users/me/subtitles.srt","target_language":"en","output_path":"/Users/me/translated.srt"}'
brevia inference.run '{"operation":"translate","text":"会议改到明天。","target_language":"en","output_path":"/Users/me/translation.txt"}'
brevia task.get '{"task_id":"返回的任务 UUID"}'
brevia task.cancel '{"task_id":"返回的任务 UUID"}'
brevia inference.run '{"operation":"diarize","input_path":"/Users/me/meeting.wav","language":"zh","output_path":"/Users/me/speakers.json"}'
brevia speaker-profile.list
brevia inference.run '{"operation":"voice-match","input_path":"/Users/me/voice.wav","profile_id":"声纹 UUID","output_path":"/Users/me/match.json"}'
brevia recording.control '{"action":"start","target":"computer","request_id":"meeting-2026-11-06-start","title":"项目会议","language":"zh","audio_tracks":["mic"]}'
brevia recording.control '{"action":"pause","target":"computer","request_id":"meeting-2026-11-06-pause"}'
brevia recording.control '{"action":"resume","target":"computer","request_id":"meeting-2026-11-06-resume"}'
brevia recording.control '{"action":"stop","target":"computer","request_id":"meeting-2026-11-06-stop"}'
```

手机录音时，从 `devices.list` 返回的 `mobile.devices` 中选择 `connected` 和 `captureReady` 均为 `true` 的手机，将其 `id` 用作 `target`。列表只包含已信任的手机。应用保留原有权限检查、录音界面、状态栏和胶囊提示。`confirmed: true` 只在电脑采集器 ack 或手机报告实际状态后返回，手机停止确认不等于补传完成。`request_id` 在当前应用会话内去重。重试同一个动作必须复用原 ID 与完全相同的参数，改动作使用新 ID。应用重启后先查状态再决定是否发起新动作。

推理立即返回 `task_id`，用 `task.get` 轮询 `queued/running/completed/failed/cancelled`、进度与结果。完成后 `result.output_path` 是实际写入路径。任务记录保留至应用退出，已完成记录至少保留一小时；当前最多四个运行或排队任务、128 个任务记录；推理串行复用业务引擎，排队阶段不预加载模型。应用退出或崩溃后任务 ID 不再有效，已导入会议和已完成结果仍保留，可在应用中继续处理。

输入、输出均使用绝对路径，输出目录须存在。默认保留源文件，拒绝覆盖任何已有目标（包括软链）；TXT、Markdown（`md`）、SRT、VTT、JSON 可由后缀推断，也可用 `format` 指定。音视频先导入并转写，再逐段本地翻译；字幕文件翻译保留时间戳。纯文本没有时间戳，不能导出为 SRT/VTT。`diarize` 复用精修管线输出说话人及字幕；`voice-match` 使用已注册声纹，仅导出 JSON。缺模型报 `model_not_installed`，解码失败报 `decode_failed`，不会下载模型或静默切到云服务。系统解码器不支持的媒体会明确失败。

CLI 默认自动后台启动安装版并等待就绪。`--no-start` 禁止启动，`status --no-start` 可用来只检查是否运行。`BREVIA_APP` 可指定应用可执行文件绝对路径，`BREVIA_DATA_DIR` 必须与应用使用的数据目录一致。原生宿主单实例锁及控制服务数据锁共同避免并发启动；启动失败返回 `app_not_found`、`launch_failed` 或 `startup_timeout`，不会另起无界重试。

### 设置中的 Agent 管理

在 **设置 → AI 功能分类 → Agent 与 MCP**，优先通过 **Skill + CLI** 接入能操作本机的 Agent。复制引导语发给 Agent，其中包含当前安装对应的 Skill 文件、CLI 路径与数据目录；Agent 先读操作说明，再执行命令。支持 MCP 的客户端可另行复制配置。页面不显示或复制认证令牌。术语导入需要另行开启「允许 Agent 导入术语」。

默认启用读取、推理和录音三类权限；已有 `.agent/settings.json` 中的受限配置继续生效，打开页面不会自动提权。仅在能力未启用时显示“启用本机接入”，由用户主动恢复。被禁用的权限阻止对应的新请求，既有任务仍可取消、录音仍可停止；已完成文件保留。关闭接口后仍持有单实例数据锁，CLI/MCP 不能自行重新启用。权限只能从主窗口设置 IPC 修改，本地控制 API 不暴露自授权方法。配置文件损坏时接口保持禁用，用户可从此入口恢复。

### 工作区术语交换

在术语库选择工作区后可导出 JSON。导入支持数组或含 `entries` 数组的对象。每条包含 `name` 和 `meaning` 两个字符串，分别至多 80 和 1000 字。客户端单次最多 2000 条，文件上限 8 MiB。预览里能切换目标工作区，默认保留同名释义。选择覆盖时，空释义仍不会清除旧内容。名称去掉首尾空白后精确匹配，文件内同名仅处理第一条有效记录。

桌面导出按条数和实际 UTF-8 文件大小分片，逐个确认保存位置。中途取消或重复选中同一文件时停止导出，保留已保存的分片并显示已导出数量。导入确认时会在写入事务内重新核对预览，相关词条发生变化时整批不写入，并更新预览供再次确认。

纪要记录生成时实际送入模型的术语名和命中的别名。更改释义时，直接命中和别名命中的纪要都会提示重新生成。工作区已有同名释义时，全局释义的修改不会触发提示。若全局词条改名或删除，使用了其别名的工作区纪要仍会收到提示。旧纪要缺少这份记录时，按当前逐字稿和已确认的术语关联判断。

CLI 用 `workspace.list` 查询工作区 ID。公开工作区传 `public`，全局术语传空字符串。导出使用读取权限，导入使用独立的 `glossary` 权限。Agent 请求体上限 2 MiB。MCP 工具名为 `workspace_list`、`glossary_export`、`glossary_import`。

```sh
brevia workspace.list
brevia glossary.export '{"workspace_id":"public"}'
brevia glossary.import '{"workspace_id":"public","entries":[{"name":"ASR","meaning":"语音识别"}]}'
brevia glossary.import '{"workspace_id":"public","entries":[{"name":"ASR","meaning":"语音识别"}],"preview":false}'
```

导入默认预览。检查 `rows` 中的状态以及 `success`、`skipped`、`failed` 后传 `preview: false` 写入，指定 `overwrite: true` 才覆盖同名释义。CLI 和 MCP 可在写入时同时传回预览返回的 `preview_token` 校验并发修改，需沿用相同工作区、词条和覆盖选项。遇到 `stale: true` 时请重新预览。兼容未提供 `preview_token` 的直接写入，这种调用以写入时的词库为准。

桌面单条编辑与删除按打开表单时的释义核对。期间如果有导入或其他修改，保存时保留草稿并显示最新释义。模型上下文仅按发言正文匹配术语与别名，与界面高亮共用词边界。

### 在线 AI 配置

远程 AI 服务必须使用 HTTPS。仅 `localhost`、`127.0.0.1` 和 `[::1]` 允许 HTTP。已有远程 HTTP 配置仍可查看和停用，需改为服务商提供的 HTTPS 地址后才能试连、获取模型或生成内容。

「设置 → AI 功能」分别保存会议纪要和 AI 笔记的连接。填写配置名称、供应商和密钥后可获取模型列表，也可以直接填模型 ID。保存时用配置名、供应商和模型 ID 区分常用配置，选择「常用配置」中的条目立即切换该功能的连接。配置文件只保存密钥引用及长度，密钥由桌面控制器管理。桌面端在启动时核对两个功能的全部供应商和常用配置，只回收没有引用的应用生成密钥文件。配置损坏或版本未知时跳过清理。

### 提示词与自定义模板

桌面端「设置 → 提示词库」统一管理会议纪要、实时 AI 笔记和翻译。用户可按名称或内容搜索、按功能筛选，也可新建、编辑、改名、移动或删除自定义模板。内置和自定义模板都可复制，也可在编辑时将当前草稿另存为新模板。副本保存前可以更名，默认选择保持不变，除非主动勾选「设为默认」。自定义模板沿用本机的 `prompt-templates.json`，同一功能内名称唯一，最多 100 份，每份名称最多 64 字、正文最多 4000 字。默认选择按功能保存在本机 localStorage，默认模板改名时保留选择，删除或移出当前功能时回到「通用」。

内置模板的正文统一维护在 `frontend/prompt-library.js`。预览、编辑、复制和实际推理使用相同的正文。编辑内置模板时，保存后替换整份任务指令；「恢复默认」先回填当前界面语言的出厂正文，保存后移除修改。编辑期间模板已被其他入口修改时，保留当前草稿供另存。

每次请求只采用一份任务指令。出厂纪要按生成语言显示摘要、已确认决定、行动项、议题讨论和待确认事项，空章节省略，数字和结论放在所属议题。已保存的原版出厂快照仍能识别，改过的纪要模板沿用其自定义章节与顺序。笔记的条数与写法、翻译是否附解释按各自模板正文决定。应用传入目标语言与会议材料，负责分块、输出完整性、引用和来源核对。AI 笔记使用 JSON 数组传递每条建议及证据，依次展示或按用户设置自动加入。自动模式只写入含文字或数字且能定位到原话的建议，其余留待手动核对。切换正文会取消旧请求并清除尚未处理的建议，保留已采纳的内容。长会议的提取、校订和汇总使用同一份正文，正文变化后重新处理分块。没有桌面模板选择的 Agent 和手机翻译使用内置通用翻译模板。

录制准备页可填写最多 2000 字的会议背景。录制开始时，桌面端将背景独立保存至 SQLite 的 `meeting_contexts` 表，随会议永久删除。生成纪要和实时 AI 笔记时将背景作为语境提供给所选模型，使用在线服务时也会发送。背景不作为发言证据，不自动写入笔记或发送给手机，也不用于翻译和提示词优化。若预计去掉背景后输入可以容纳，或模型实际返回上下文超限，桌面端可选择仅本次跳过背景重试，已保存的背景和模板保持不变。

新建、导入和快速录音使用默认纪要模板，准备页可单独改选。所选纪要模板的名称与正文随会议写入 SQLite 的 `summary_templates` 表。模板库后续改动不影响该副本，详情页可查看和复制本场保存的正文。详情页生成或重新生成时可换用其他模板，纪要与新选择在同一事务中提交。成功重新生成时，上一版正文、原因图、引用、模板和术语快照写入本机 SQLite 的 `summary_versions` 表，随会议永久删除。还原时同时保留当前稿。提交前核对正文及文档修订标识，防止覆盖生成期间发生的编辑。取消或失败时保留原纪要和模板。录音时可从 AI 笔记配置切换本场建议模板，实时和会后翻译菜单也可选用翻译模板。临时选择保留当时的模板内容，关闭对应会议并结束相关任务后释放，不修改默认值。

AI 优化使用已保存的纪要服务。在线优化需用户确认目标模型和地址，主进程在调用前再次核对配置，只发送当前提示词和优化指令，不附加会议内容。采纳建议只更新当前草稿，保存后才影响后续生成。

### 认证和权限

控制接口为 Unix 上 `/tmp/brevia-agent-<uid>-<数据目录哈希>/control.sock` 的 HTTP `POST /v1`（Windows 使用命名管道），请求体为 `{"method":"app.status","params":{}}`，Header 为 `Authorization: Bearer <token>`。服务不监听业务 TCP 端口，不接受浏览器 Origin；Unix 目录权限 0700、凭据文件与 socket 权限 0600，凭据存于数据目录 `.agent/credentials.json`，每次启动轮换。Windows 用原生 DACL 将凭据目录限制为当前用户 SID，命名管道请求仍必须通过令牌认证。短 socket 路径支持较长的数据目录，socket 目录拒绝软链并核对所有者。数据锁恢复使用临时 loopback 端口互斥，不承载业务。

`read` 可查询应用、模型、设备、会议、工作区和任务，也可导出术语。`infer` 可提交或取消推理及查询任务。`record` 允许控制录音。`glossary` 允许预览和导入术语，默认关闭。`brevia token read|infer|record|glossary` 返回对应凭据，勿把输出写进日志或仓库。默认 CLI 从当前用户私有凭据文件选择所需权限；交给受限 Agent 时用 `BREVIA_AGENT_TOKEN` 指定单枚令牌，服务端不会回退到更高权限。此机制隔离凭据权限，不用于沙箱化已经能读取同一操作系统用户文件的进程。

MCP 客户端配置：

```json
{
  "mcpServers": {
    "brevia": {
      "command": "/Applications/Brevia.app/Contents/Resources/control/brevia",
      "args": ["mcp"]
    }
  }
}
```

Windows MCP 客户端可直接调用随包运行时，避免依赖 shell 对 JSON 的转义：

```json
{
  "mcpServers": {
    "brevia": {
      "command": "C:\\Program Files\\Brevia\\resources\\control\\node.exe",
      "args": ["C:\\Program Files\\Brevia\\resources\\control\\brevia.cjs", "mcp"]
    }
  }
}
```

自定义安装目录时同步修改这两个路径；自动启动优先使用 CLI 所在安装包的应用。

工具名将 CLI 方法的点换成下划线，如 `inference_run`、`task_get`、`recording_control`。stdio 使用 JSON-RPC 换行消息，stdout 只输出协议内容；`mcp --no-start` 禁止工具调用自动启动应用。应用协议与 MCP 工具参数由同一 schema 生成。运行 `npm run test:agent` 检查认证、权限、自动启动、任务、文件导出和录音确认回归。

## 云端文档分享（Cloudflare）

桌面会后标题栏「分享」上传当前已保存的转写稿、会议纪要及原因图快照，不包含录音、私人笔记、模型配置或本机路径。有效期为 3／7／15／30 天，可选密码保护；修改配置需要重新生成链接，已生成的旧链接保持原有效期及密码。链接持有人可阅读并保存内容；启用密码后，还需输入正确密码。过期无法撤回读者已保存的副本。

服务位于 `cloudflare/share`，通过 Workers + KV 提供 `share.brevia.work`。随机链接使用加密随机 UUID；KV 设置自动过期，读取时再检查服务器到期时间，所有响应禁止缓存和索引。密码通过 HTTPS 请求体传递，保存独立随机盐和 PBKDF2-SHA256（100,000 次）结果，不回传密码校验材料。分享页复用官网 Manrope 字体、品牌和控件样式，以及桌面原因图渲染器，支持浅深色和窄屏。公开纪要通过 Marked 解析 Markdown，原始 HTML 按文本显示，生成内容经 DOMPurify 清理。默认纪要与鱼骨图左右同页，手机上下排布，逐字稿单独切换。

```sh
npm run test:share
npm run dev:share                 # 本地 Worker + KV
node cloudflare/share/test-browser.mjs  # 在另一个终端运行，使用虚构内容验收
npm run deploy:share              # Cloudflare OAuth / CI API token，使用配置中的账号与子域名
```

分享 CI 在本地 Wrangler 上运行单测、静态资源构建和 Chromium 浏览器回归。分享协议的改动同时触发两个桌面原生检查。

首次部署由 Wrangler 创建 `SHARES` KV；将输出的资源 ID 填入配置并保留，后续部署复用。桌面正式地址为 `desktop/cloud-share-config.json`，本地联调可设置 `BREVIA_SHARE_URL`（只允许 HTTPS 或本机 HTTP）。浏览器验收支持 `SHARE_TEST_URL` 指定已部署服务；会创建一份三天有效的虚构密码文档。服务部署不会打包或发布桌面应用。

单次上传最多 4 MiB；上传按 IP 每分钟 5 次、每个边缘位置共享每分钟 100 次限制；密码尝试按 IP 每分钟 10 次限制。Cloudflare Rate Limiting 为边缘位置近似计数，并非全局硬性费用上限。无账号上传服务在公开推广前应结合实际流量设置 Cloudflare 预算提醒／WAF。遥测采样设为 0，防止请求路径中的分享凭据进入日志；排错时不要记录正文、密码或完整链接。相关接口与配置依据 [KV 到期写入](https://developers.cloudflare.com/kv/api/write-key-value-pairs/) 和 [Workers Rate Limiting](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/)。

分享快照可选保存会议日期、时长及说话人身份，兼容旧链接；标题下展示实际参会者，新上传的逐字稿按身份筛选，同名参与者单独列出。快照附带当前逐字稿已保存且未过期的译文，有译文时默认对照，也可切换为原文或仅译文。仅译文模式只列出已翻译的段落。此前未保存译文的链接需要重新分享。界面语言优先匹配浏览器语言列表中的八种支持语言，未匹配时使用英语；页面切换只更新界面，不翻译会议原文。每次成功读取文档计为一次浏览（刷新也计入，非独立访客）；密码错误、页内筛选和语言切换不计数。浏览计数使用 SQLite Durable Objects 事务，并在分享到期后通过 alarm 清理；已有链接从此版本开始累计，不回填历史访问。不记录访客 IP 或浏览历史。新部署需保留 `share-views-v1` migration 与 `VIEWS` 绑定。
