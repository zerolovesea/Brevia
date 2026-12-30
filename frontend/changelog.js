/* 应用内更新日志。按版本倒序维护，界面文案保留在 i18n-data.js。 */
(() => {
  const releases = [
    {
      'version': '2.2.1',
      'date': '2026-12-30',
      'current': true,
      'previousVersion': '2.1.5',
      'contributors': [],
      'zh': {
        'summary':
          '现在可以在录音时润色字幕，会后对照原话查看整理稿。首次生成纪要时可逐段预览，重新生成后也能找回旧版。',
        'what': [
          {
            'text': 'AI 润色会参考你选的术语库。悬停查看改动前的文字，也可以给润色单独选择模型。',
            'commit': '92e59bc9',
          },
          {
            'text':
              '在版本历史中切换原始稿、历次精修稿和整理稿。还原旧版纪要时，当前纪要也会保留。',
            'commit': '08a626af',
          },
          {
            'text':
              '首次使用内置模板生成纪要时，可以边生成边读。保存后，点击引用即可回听对应发言。',
            'commit': '08a626af',
          },
        ],
        'improved': [
          {
            'text':
              '可为内置模型和各在线服务分别选择整场优先或分段整理。纪要按议题梳理决定、分歧和后续条件，保留相关原话。',
            'commit': '08a626af',
          },
          {
            'text': '长逐字稿按需加载段落工具。切换页面再回来时，更容易接着上次的位置阅读。',
            'commit': 'f13e337f',
          },
          {
            'text':
              '指定转写语言后，遇到疑似识别成其他语言的片段，Brevia 会重新听取这段原音。仍无法确认时保留首稿并提示回听。',
            'commit': '08a626af',
          },
          {
            'text':
              '桌面端、手机端和分享页统一用“说话人”标记尚未分配身份的发言。已有的姓名和编号保持不变。',
            'commit': 'a331a0c2',
          },
        ],
        'fixed': [
          {
            'text':
              '修复录音中断后缺少转写模型就无法续录的问题。调整分片时长后，说话人识别也能读到正确的录音。',
            'commit': '05f4ca13',
          },
          {
            'text': '修复精修可能误删否定句或正常英文、把中文时刻当成小数的问题。',
            'commit': '62e773bb',
          },
          {
            'text':
              '修复多次精修后历史稿遗漏校对、修改说话人带回旧校对，以及迟到的翻译请求覆盖原稿的问题。',
            'commit': 'e9dbe6d2',
          },
          {
            'text':
              '从手机或 Agent 结束录音时，电脑会核对最后一笔修改，避免覆盖另一端刚保存的笔记。',
            'commit': 'fd2fedf7',
          },
        ],
        'security': [
          {
            'text':
              '使用已保存的 API Key 前，桌面端会核对服务商、请求地址和协议。更换服务地址后需重新输入密钥。',
            'commit': '3365c4c0',
          },
          {
            'text': '更新模型安装使用的解压组件，修复已知的归档文件处理问题。',
            'commit': '337e653a',
          },
        ],
      },
      'en': {
        'summary':
          'Polish captions as you record and compare the edited transcript with the original afterward. Preview your first set of minutes section by section and restore earlier versions after regenerating.',
        'what': [
          {
            'text':
              'AI polishing uses the glossaries you select. Hover over a change to see the original wording, or choose a separate model for polishing.',
            'commit': '92e59bc9',
          },
          {
            'text':
              'Switch between the original transcript, earlier refinements and the polished version. Restoring an earlier version of the minutes also keeps the current one.',
            'commit': '08a626af',
          },
          {
            'text':
              'When you first generate minutes with a built-in template, you can start reading as sections appear. Once saved, select a citation to play the corresponding passage.',
            'commit': '08a626af',
          },
        ],
        'improved': [
          {
            'text':
              'Choose whole-meeting or segmented processing for each local or online service. Minutes group decisions, disagreements and conditions by topic and link them to the original discussion.',
            'commit': '08a626af',
          },
          {
            'text':
              'Long transcripts load controls as you scroll and restore your reading position when you return.',
            'commit': 'f13e337f',
          },
          {
            'text':
              'When you select a transcription language, Brevia rechecks passages that appear to be in a different language. If the result is uncertain, it keeps the first transcript and prompts you to listen back.',
            'commit': '08a626af',
          },
          {
            'text':
              'Unassigned speech is now labeled “Speaker” on desktop, mobile and shared pages. Existing names and speaker numbers stay the same.',
            'commit': 'a331a0c2',
          },
        ],
        'fixed': [
          {
            'text':
              'Resume interrupted recordings even when the transcription model is unavailable. Speaker recognition now reads the right audio after a change to the recording chunk length.',
            'commit': '05f4ca13',
          },
          {
            'text':
              'Fixed cases where refinement dropped a negative statement or ordinary English words, or converted a spoken time in Chinese into a decimal.',
            'commit': '62e773bb',
          },
          {
            'text':
              'Earlier refinements retain inherited corrections. Changing a speaker no longer brings back an outdated correction, and late translation requests cannot overwrite the original transcript.',
            'commit': 'e9dbe6d2',
          },
          {
            'text':
              'When a phone or Agent stops recording, Brevia checks pending edits on the computer to avoid overwriting notes just saved elsewhere.',
            'commit': 'fd2fedf7',
          },
        ],
        'security': [
          {
            'text':
              'Brevia checks the provider, endpoint and protocol before using a saved API key. Enter the key again if you change the service address.',
            'commit': '3365c4c0',
          },
          {
            'text':
              'Updated the archive library used to install models to address known security issues.',
            'commit': '337e653a',
          },
        ],
      },
    },
    {
      'version': '2.1.5',
      'date': '2026-12-28',
      'previousVersion': '2.1.4',
      'contributors': [],
      'zh': {
        'summary':
          '工作区术语库支持导入和导出。现在可以从首页继续回听，长会议的搜索和纪要生成也更流畅。修复了录音恢复、逐字稿校对和 AI 笔记的问题。',
        'improved': [
          {
            'text':
              '工作区术语库可以用 JSON 文件导入和导出。导入前可预览同名词条，默认保留已有释义。CLI 和 MCP 也支持这两项操作。',
            'commit': '06f2cf35',
          },
          {
            'text':
              '从首页继续回听录音，切换工作区时不中断播放。回看长逐字稿时，滚动和字幕跟随更流畅。',
            'commit': '06f2cf35',
          },
          {
            'text':
              '在提示词库中搜索、复制和编辑模板。生成长会议纪要时，Brevia 会按模型容量拆分发言，遇到截断只重试受影响的部分。',
            'commit': '06f2cf35',
          },
          {
            'text': '加快大型会议库的列表加载和搜索。搜索会先确定当前稿，减少对旧版本的重复查询。',
            'commit': '3d70e620',
          },
        ],
        'fixed': [
          {
            'text':
              '修复录音分片写入失败后重试可能覆盖已有音频的问题。取消精修后，会议详情会及时恢复可操作状态。',
            'commit': '3c348c18',
          },
          {
            'text':
              '修复重新精修后，旧校对可能套用到其他发言或遮住新内容的问题。已有校对记录会保留。',
            'commit': '3c348c18',
          },
          {
            'text':
              '开启自动加入 AI 笔记后，只有能核对全部原话来源的建议才会自动写入。其余建议留给你确认。',
            'commit': '3c348c18',
          },
          {
            'text':
              '修复短术语误匹配较长单词的问题。编辑或导入期间若释义有变，Brevia 会提示重新核对，避免覆盖最新内容。',
            'commit': '3c348c18',
          },
          {
            'text': '修复手机后台录音重连时重复发起同步的问题。',
            'commit': '84faa1db',
          },
          {
            'text': '修复切换界面语言后，首页的“导入音频”按钮仍显示中文的问题。',
            'commit': '0977535c',
          },
        ],
        'security': [
          {
            'text':
              '远程 AI 服务现在必须使用 HTTPS。本机服务仍可使用 HTTP。已有远程 HTTP 配置可以查看和停用，改用 HTTPS 后即可继续使用。',
            'commit': '3c348c18',
          },
        ],
        'changes': [
          {
            'text':
              '使用 Agent 接口的脚本请通过 devices.list 返回的 mobile.devices 判断手机是否已受信任。已移除始终为真的 libraryAccess 字段。',
            'commit': '84faa1db',
          },
        ],
      },
      'en': {
        'summary':
          'Import and export workspace glossaries and resume playback from the home screen. This update improves search and minutes for long meetings and fixes issues with recording recovery, transcript corrections and AI notes.',
        'improved': [
          {
            'text':
              'Import and export workspace glossaries as JSON, including through the CLI and MCP. Preview conflicts before importing. Brevia keeps existing definitions by default.',
            'commit': '06f2cf35',
          },
          {
            'text':
              'Resume playback from the home screen and keep listening as you switch workspaces. Long transcripts scroll more smoothly and captions stay in sync.',
            'commit': '06f2cf35',
          },
          {
            'text':
              'Search, copy and edit prompt templates. For long meetings, Brevia splits the transcript to fit the model and retries only the parts that were cut short.',
            'commit': '06f2cf35',
          },
          {
            'text':
              'Load and search large meeting libraries faster. Brevia selects the current transcript before searching to avoid scanning older versions repeatedly.',
            'commit': '3d70e620',
          },
        ],
        'fixed': [
          {
            'text':
              'Retrying a failed recording write no longer risks overwriting existing audio. Meeting controls become available again after you cancel refinement.',
            'commit': '3c348c18',
          },
          {
            'text':
              'Fix an issue where an earlier correction could apply to a different passage or hide new text after refinement. Previous corrections are preserved.',
            'commit': '3c348c18',
          },
          {
            'text':
              'With automatic AI notes enabled, Brevia adds a suggestion only when it can locate all the cited passages. Other suggestions stay available for review.',
            'commit': '3c348c18',
          },
          {
            'text':
              'Short terms no longer match inside longer words. If a definition changes while you edit or import it, Brevia asks you to review it again before saving.',
            'commit': '3c348c18',
          },
          {
            'text':
              'Fix duplicate sync attempts when a phone reconnects during a background recording.',
            'commit': '84faa1db',
          },
          {
            'text':
              'The Import audio button on the home screen now follows the selected interface language.',
            'commit': '0977535c',
          },
        ],
        'security': [
          {
            'text':
              'Remote AI services now require HTTPS. Local services can still use HTTP. You can view or disable an existing remote HTTP connection and switch it to HTTPS to keep using it.',
            'commit': '3c348c18',
          },
        ],
        'changes': [
          {
            'text':
              'Scripts using the Agent API can check whether a phone is trusted by looking for it in mobile.devices in the devices.list response. The libraryAccess field, which always returned true, has been removed.',
            'commit': '84faa1db',
          },
        ],
      },
    },
    {
      'version': '2.1.4',
      'date': '2026-12-25',
      'previousVersion': '2.1.3',
      'contributors': [],
      'zh': {
        'summary':
          '新增提示词模板和 AI 优化，改进 Mac 麦克风录音，加快长会议回看与搜索，并修复笔记同步、翻译和存储迁移问题。',
        'improved': [
          {
            'text':
              '会议纪要、AI 笔记和翻译可分别保存提示词模板。AI 优化后先预览，确认并保存后才会应用。',
            'commit': 'e82bead8',
          },
          {
            'text': 'Mac 默认麦克风启用语音处理，改善通话时的拾音，并支持三声道麦克风。',
            'commit': '9abf4121',
          },
          {
            'text':
              '加快长会议逐字稿和大型会议库的打开速度。窄窗口下，逐字稿工具栏为说话人姓名留出更多空间。',
            'commit': '7d6d7138',
          },
          {
            'text':
              'Windows 和 Linux 新增可选的 CUDA 13 测试构建。正式版 GPU 安装包继续使用 CUDA 12。',
            'commit': '0beff8f1',
          },
        ],
        'fixed': [
          {
            'text':
              '修复 DeepSeek V4.1 Flash 和 Pro 可能不显示实时 AI 笔记、长会议纪要生成失败的问题。纪要、实时笔记和提示词优化都会请求关闭思考模式。',
            'commit': 'fb42a859',
          },
          {
            'text':
              '搜索和统计以当前稿为准，排除被精修或手动编辑替换的旧内容。减少手机同步和保存长会议笔记时传输的数据。',
            'commit': 'b087ba79',
          },
          {
            'text':
              '修复回放字幕停在首句、单句翻译菜单无法显示，以及从任务卡打开逐字稿时跳到纪要的问题。手机笔记有更新时保留本地草稿并提示核对。',
            'commit': '7d6d7138',
          },
          {
            'text': '切换翻译语言后，迟到的结果不会再改回原语言。旧译文会标记为过期。',
            'commit': '6cc755ba',
          },
          {
            'text': '修复准备或暂停录音时立即停止可能失败，以及后台模型下载被意外中断的问题。',
            'commit': 'd02bb357',
          },
        ],
        'security': [
          {
            'text': '迁移录音和模型时，删除原件前核对副本。清理自选目录时保留无关文件。',
            'commit': 'b8da7847',
          },
          {
            'text': '在线模型地址或密钥格式错误时，诊断信息不再回显输入内容。',
            'commit': '9bfcce9e',
          },
          {
            'text': '更新桌面应用的 JSON 解析组件和分享页的 HTML 清理组件，修复已知安全问题。',
            'commit': 'b45af18f',
          },
        ],
      },
      'en': {
        'summary':
          'Save prompt templates and refine them with AI. This update improves Mac microphone capture, speeds up transcript review and search, and fixes note syncing, translation and storage moves.',
        'improved': [
          {
            'text':
              'Save separate prompt templates for minutes, AI notes and translation. Preview AI suggestions before applying and saving them.',
            'commit': 'e82bead8',
          },
          {
            'text':
              'Use voice processing on the default Mac input for clearer microphone capture during calls. Three-channel microphones are also supported.',
            'commit': '9abf4121',
          },
          {
            'text':
              'Open long transcripts and large meeting libraries faster. In narrow windows, transcript controls leave more room for speaker names.',
            'commit': '7d6d7138',
          },
          {
            'text':
              'Windows and Linux now offer optional experimental CUDA 13 builds. The standard GPU installers continue to use CUDA 12.',
            'commit': '0beff8f1',
          },
        ],
        'fixed': [
          {
            'text':
              'Fix missing live AI notes and failed minutes for long meetings with DeepSeek V4.1 Flash and Pro. Minutes, live notes and prompt optimization now request that thinking be disabled.',
            'commit': 'fb42a859',
          },
          {
            'text':
              'Search and statistics use the current transcript and exclude text replaced by refinement or manual edits. Phone sync and note saves transfer less data.',
            'commit': 'b087ba79',
          },
          {
            'text':
              'Fix playback captions getting stuck on the first line, a hidden translation menu and task cards opening the wrong tab. Keep local drafts when notes change on the phone.',
            'commit': '7d6d7138',
          },
          {
            'text':
              'Late translations can no longer switch the target language back. Previous translations are marked as out of date.',
            'commit': '6cc755ba',
          },
          {
            'text':
              'Fix failures when stopping during recording setup or pause, and prevent unexpected interruptions to background model downloads.',
            'commit': 'd02bb357',
          },
        ],
        'security': [
          {
            'text':
              'Verify copies before removing original recordings or models during a move. Preserve unrelated files when clearing custom folders.',
            'commit': 'b8da7847',
          },
          {
            'text': 'Keep invalid online model addresses and API keys out of diagnostic messages.',
            'commit': '9bfcce9e',
          },
          {
            'text':
              'Update the desktop JSON parser and the shared meeting viewer’s HTML sanitizer to address security issues.',
            'commit': 'b45af18f',
          },
        ],
      },
    },
    {
      'version': '2.1.3',
      'date': '2026-12-02',
      'previousVersion': '2.1.2',
      'contributors': [],
      'zh': {
        'summary':
          '改进长会议纪要的截断恢复与核证，新增转写模型、Gemma 4 E4B 和独立的纪要语言设置，并修复模型配置与导出问题。',
        'improved': [
          {
            'text':
              '长会纪要遇到输出截断时自动拆分重试，复用已核证的分块，保留会尾决定及跨块摘要未覆盖的细节。拆分后的发言按实际送出的片段核对引用。',
            'commit': '4a70d4de',
          },
          {
            'text':
              '新增 macOS 的 Nemotron Unified ASR，以及 Windows 的 Parakeet TDT 110M、Redux 和 Ultra。首启展示当前平台的可选转写模型，并默认勾选推荐项。',
            'commit': '4a70d4de',
          },
          {
            'text':
              '本地纪要可选用 Gemma 4 E4B。纪要语言可独立选择，支持阿拉伯语纪要、带原话引用的原因分析，以及从右向左排版的 PDF 和 Word 导出。',
            'commit': '4a70d4de',
          },
        ],
        'fixed': [
          {
            'text':
              '手机发起生成时沿用桌面设置的纪要语言。模型状态更新会保留设置页、已展开的下拉列表和保存反馈。',
            'commit': '4a70d4de',
          },
          {
            'text':
              '按实际安装方式预检模型下载所需空间，并统一设置页、模型库与下载队列的错误提示。',
            'commit': '4a70d4de',
          },
          {
            'text': '避免迟到的模型列表恢复已删除的模型。离开声纹设置页时停止试听并释放音频。',
            'commit': '4a70d4de',
          },
          {
            'text': '恢复 ERes2Net 声纹和 Windows Parakeet v3 的下载，继续使用原有权重。',
            'commit': '49458dc6',
          },
        ],
        'security': [
          {
            'text':
              '在线模型报错只保留状态和已识别的类别，避免供应商回显的会议原话或凭据进入诊断日志。',
            'commit': '4a70d4de',
          },
          {
            'text': '更新随包 Node.js、主机依赖和模型归档解包组件，修复已知安全问题。',
            'commit': '4a70d4de',
          },
        ],
      },
      'en': {
        'summary':
          'Recover more reliably from truncated long-meeting minutes, add transcription models, Gemma 4 E4B and a separate minutes language setting, and fix model settings and exports.',
        'improved': [
          {
            'text':
              'Retry truncated long-meeting minutes in smaller chunks, reuse verified work, and preserve closing decisions and details omitted from the overview. Check citations against the exact excerpts sent to the model.',
            'commit': '4a70d4de',
          },
          {
            'text':
              'Add Nemotron Unified ASR on macOS and Parakeet TDT 110M, Redux and Ultra on Windows. Onboarding lists the available transcription models and selects the recommended option.',
            'commit': '4a70d4de',
          },
          {
            'text':
              'Use Gemma 4 E4B for local minutes. Choose a separate language for minutes, with support for Arabic minutes, cause analysis with source quotes, and right-to-left PDF and Word exports.',
            'commit': '4a70d4de',
          },
        ],
        'fixed': [
          {
            'text':
              'Minutes requested from a phone use the language saved on the desktop. Model status updates preserve the open settings page, dropdown and save feedback.',
            'commit': '4a70d4de',
          },
          {
            'text':
              'Check available disk space for the model’s installation method and show consistent download errors across settings, the model library and the queue.',
            'commit': '4a70d4de',
          },
          {
            'text':
              'Prevent late model lists from restoring deleted entries. Stop voice samples and release their audio when leaving voice profile settings.',
            'commit': '4a70d4de',
          },
          {
            'text':
              'Restore downloads for ERes2Net voiceprint matching and Windows Parakeet v3 using the original model weights.',
            'commit': '49458dc6',
          },
        ],
        'security': [
          {
            'text':
              'Keep the status and recognized category from online model errors so that echoed meeting text or credentials stay out of diagnostic logs.',
            'commit': '4a70d4de',
          },
          {
            'text':
              'Update the bundled Node.js runtime, host dependencies and model archive extractor to address known security issues.',
            'commit': '4a70d4de',
          },
        ],
      },
    },
    {
      'version': '2.1.2',
      'date': '2026-11-16',
      'previousVersion': '2.1.1',
      'contributors': [],
      'zh': {
        'summary':
          '完善术语编辑、工作区移动和未识别说话人展示，修复异步扫描与界面切换中的状态覆盖，并更新多语言界面与演示。',
        'improved': [
          {
            'text': '术语库支持编辑和删除已保存词条，保留会议原文，并保护编辑中的输入。',
            'commit': '4a725736',
          },
          {
            'text': '改进会议拖动到工作区及 Windows 侧栏拖放，统一工作区移动后的界面状态。',
            'commit': '4a725736',
          },
          {
            'text': '未识别的说话人在逐字稿、来源和分享中统一展示；更新多语言文案与 README 演示。',
            'commit': '4a725736',
          },
        ],
        'fixed': [
          {
            'text': '修复术语扫描期间编辑或删除词条后，旧响应仍可能重新写入旧词条关联的问题。',
            'commit': '4a725736',
          },
          {
            'text': '修复会议读取尚未完成时切换页面，迟到结果仍可能打断导航的问题。',
            'commit': '4a725736',
          },
          {
            'text': '统一 AI 笔记建议的展示与采纳操作，清理退役样式。',
            'commit': '4a725736',
          },
        ],
      },
      'en': {
        'summary':
          'Improve glossary editing, workspace moves and unidentified speaker display; fix stale state during background scans and navigation, and refresh localized interfaces and demos.',
        'improved': [
          {
            'text':
              'Edit and delete saved glossary entries while preserving meeting transcripts and protecting unsaved input.',
            'commit': '4a725736',
          },
          {
            'text':
              'Improve meeting drag and drop into workspaces, including the Windows sidebar, and keep workspace state consistent after moves.',
            'commit': '4a725736',
          },
          {
            'text':
              'Display unidentified speakers consistently across transcripts, sources and shares; refresh localized copy and README demos.',
            'commit': '4a725736',
          },
        ],
        'fixed': [
          {
            'text':
              'Prevent stale glossary scan responses from restoring old term associations after entries are edited or deleted.',
            'commit': '4a725736',
          },
          {
            'text':
              'Prevent late meeting loads from interrupting navigation after switching pages.',
            'commit': '4a725736',
          },
          {
            'text': 'Unify AI note suggestion display and acceptance, and remove retired styles.',
            'commit': '4a725736',
          },
        ],
      },
    },
    {
      'version': '2.1.1',
      'date': '2026-11-15',
      'previousVersion': '2.1.0',
      'contributors': [],
      'zh': {
        'summary':
          '改进术语识别、原句回听与确认后的纪要复核，修复工作区切换、后台任务收尾和键盘操作问题，并完善手机笔记阅读。',
        'improved': [
          {
            'text':
              '术语扫描支持灵敏度设置、进度与数量反馈，复用已完成的识别结果，过滤句子片段、数字串与重复缩写，支持回听原句。',
            'commit': 'a7154ab1a841ff0824973ba724204569f6ec26bf',
          },
          {
            'text':
              '确认术语后可在后台复核受影响的纪要条目，保留原始逐字稿，并保护期间发生的人工编辑。',
            'commit': 'a7154ab1a841ff0824973ba724204569f6ec26bf',
          },
          {
            'text': '完善手机说话人标签、Markdown 笔记阅读及会议库操作对齐。',
            'commit': '2289bd4b',
          },
        ],
        'fixed': [
          {
            'text': '修复术语扫描或纪要复核期间移动工作区后，旧工作区结果仍可能写回的问题。',
            'commit': '2903339a4980c46c0d49b1d28cd1bd29eb3f7469',
          },
          {
            'text': '修复纪要失败、取消或目标消失时，未启动的术语扫描状态残留。',
            'commit': '2903339a4980c46c0d49b1d28cd1bd29eb3f7469',
          },
          {
            'text':
              '修复非模态术语浮窗抢占其他按钮和编辑器的回车操作，清理退役样式及八语言旧文案。',
            'commit': '2903339a4980c46c0d49b1d28cd1bd29eb3f7469',
          },
        ],
      },
      'en': {
        'summary':
          'Improve term detection, source playback and minutes review after confirmation; fix workspace races, background task cleanup and keyboard handling, and improve mobile note reading.',
        'improved': [
          {
            'text':
              'Add scan sensitivity settings, progress and count feedback, reuse completed scans, filter sentence fragments, number strings and duplicate abbreviations, and replay source speech.',
            'commit': 'a7154ab1a841ff0824973ba724204569f6ec26bf',
          },
          {
            'text':
              'Review affected minutes in the background after confirming terms, preserving the source transcript and concurrent manual edits.',
            'commit': 'a7154ab1a841ff0824973ba724204569f6ec26bf',
          },
          {
            'text':
              'Improve phone speaker labels, Markdown note reading and meeting library action alignment.',
            'commit': '2289bd4b',
          },
        ],
        'fixed': [
          {
            'text':
              'Prevent stale glossary scans and minutes reviews from writing results after a meeting moves to another workspace.',
            'commit': '2903339a4980c46c0d49b1d28cd1bd29eb3f7469',
          },
          {
            'text':
              'Release pending glossary scan state when minutes generation fails, is cancelled or loses its target meeting.',
            'commit': '2903339a4980c46c0d49b1d28cd1bd29eb3f7469',
          },
          {
            'text':
              'Keep the glossary popup from intercepting Enter on other buttons and editors, and remove retired styles and obsolete copy across all eight interface languages.',
            'commit': '2903339a4980c46c0d49b1d28cd1bd29eb3f7469',
          },
        ],
      },
    },
    {
      'version': '2.1.0',
      'date': '2026-11-15',
      'previousVersion': '2.0.4',
      'contributors': [],
      'zh': {
        'summary':
          '新增会议术语库，按业务议题整理长会议纪要与原话依据，更新手机工作台，并修复纪要核对与笔记保存问题。',
        'what': [
          {
            'text':
              '新增工作区与通用术语库，可确认 AI 发现的名词、补充释义与替换词，在纪要中查看释义或恢复原词，保留原始逐字稿。',
            'commit': 'ed825ee9bec8bc115ccac5b02e7fbad455147054',
          },
          {
            'text':
              '较长的中英文会议使用内置模型或 DeepSeek V4 时，可按业务议题整理纪要与原因解释，每条内容核对对应原话。其他语言、自定义提示与其他服务保留七章纪要。',
            'commit': 'ed825ee9bec8bc115ccac5b02e7fbad455147054',
          },
        ],
        'improved': [
          {
            'text':
              '纪要分批展示可读初稿与原因图，核证完成后补齐引用并保存；取消或失败时保留原有纪要。',
            'commit': 'ed825ee9bec8bc115ccac5b02e7fbad455147054',
          },
          {
            'text':
              '更新手机会议库、底部导航、录音准备、扫码配对及笔记阅读布局，桌面设备页与官网同步展示当前手机界面。',
            'commit': 'ed825ee9bec8bc115ccac5b02e7fbad455147054',
          },
        ],
        'fixed': [
          {
            'text':
              '修复模型校对漏项或重复返回时静默丢失纪要内容的问题，补齐数字与纯问句的来源校验。',
            'commit': 'ed825ee9bec8bc115ccac5b02e7fbad455147054',
          },
          {
            'text':
              '修复术语替换影响 Markdown 代码、链接与导出格式，以及保存中重复提交或旧请求覆盖新草稿的问题；术语界面统一支持八种语言。',
            'commit': 'ed825ee9bec8bc115ccac5b02e7fbad455147054',
          },
          {
            'text': '手机笔记在切到后台时立即触发保存，减少最后输入尚未落盘的风险。',
            'commit': 'ed825ee9bec8bc115ccac5b02e7fbad455147054',
          },
        ],
      },
      'en': {
        'summary':
          'Add a meeting glossary, organize long meeting minutes and source quotes by topic, refresh the mobile workspace, and fix minutes verification and note saving.',
        'what': [
          {
            'text':
              'Add workspace and shared glossaries to confirm AI-suggested terms, add definitions and replacements, and view definitions or restore original wording in minutes while preserving the source transcript.',
            'commit': 'ed825ee9bec8bc115ccac5b02e7fbad455147054',
          },
          {
            'text':
              'Longer Chinese and English meetings using a built-in model or DeepSeek V4 can produce thematic minutes and cause explanations, with each item checked against its source speech. Other languages, custom prompts and other providers retain seven-section minutes.',
            'commit': 'ed825ee9bec8bc115ccac5b02e7fbad455147054',
          },
        ],
        'improved': [
          {
            'text':
              'Preview readable minutes and cause diagrams as sections arrive, then add verified references and save. Cancellation or failure preserves the existing minutes.',
            'commit': 'ed825ee9bec8bc115ccac5b02e7fbad455147054',
          },
          {
            'text':
              'Refresh the mobile library, bottom navigation, recording setup, QR pairing and note layouts, and update the phone previews in the desktop app and website.',
            'commit': 'ed825ee9bec8bc115ccac5b02e7fbad455147054',
          },
        ],
        'fixed': [
          {
            'text':
              'Prevent silently dropped minutes when model verification omits or duplicates items, and check numbers and question-only sources.',
            'commit': 'ed825ee9bec8bc115ccac5b02e7fbad455147054',
          },
          {
            'text':
              'Keep glossary replacements from altering Markdown code, links and export formatting, prevent duplicate saves and stale requests from replacing new drafts, and localize the glossary in all eight interface languages.',
            'commit': 'ed825ee9bec8bc115ccac5b02e7fbad455147054',
          },
          {
            'text':
              'Save phone notes immediately when the app enters the background to reduce the risk of losing the latest edits.',
            'commit': 'ed825ee9bec8bc115ccac5b02e7fbad455147054',
          },
        ],
      },
    },
    {
      'version': '2.0.4',
      'date': '2026-11-14',
      'previousVersion': '2.0.3',
      'contributors': [],
      'zh': {
        'summary':
          '新增云端会议分享和 OpenCode Go 支持，完善手机与电脑协作，扩展跨平台语音推理，并改进长会议纪要。',
        'what': [
          {
            'text':
              '云端会议分享支持将会后纪要、原因图、逐字稿和已保存的译文生成只读网页，支持 3／7／15／30 天有效期、可选密码、说话人筛选和浏览次数。',
            'commit': 'cba52597d3dc1fe979d501546bdb904eccfc3caf',
          },
          {
            'text':
              '完善手机与电脑协作，可在手机端编辑电脑会议的共享笔记、查看转写、纪要与原因图，并同步纪要生成进度。完善断线草稿恢复与并发编辑冲突保护。',
            'commit': 'cba52597d3dc1fe979d501546bdb904eccfc3caf',
          },
          {
            'text':
              '扩展跨平台语音推理，新增 Ubuntu 24.04 x86-64 桌面版，macOS 与 Linux 使用 MLX 转写，Windows 使用 ONNX。Windows 和 Linux 分别提供 CPU 与 NVIDIA CUDA 安装包。',
            'commit': 'cba52597d3dc1fe979d501546bdb904eccfc3caf',
          },
          {
            'text':
              '新增 OpenCode Go 在线模型服务商预设，可在 AI 设置中配置 API Key 和模型，用于会议纪要、智能笔记等功能。',
            'commit': 'cba52597d3dc1fe979d501546bdb904eccfc3caf',
          },
        ],
        'improved': [
          {
            'text':
              'Windows 和 Linux 的应用内更新沿用已安装的 CPU／CUDA 版本，并在安装前校验签名。GitHub 不可达时可从 ModelScope 获取更新。',
            'commit': 'aaeba28e846c1e80e39325f995f3f252b36a5384',
          },
          {
            'text': '长会议纪要可引用逐字稿原话，并复用已完成的分段结果。',
            'commit': 'cba52597d3dc1fe979d501546bdb904eccfc3caf',
          },
        ],
        'fixed': [
          {
            'text': '修复 macOS 在蓝牙与内置麦克风之间切换后，双轨录音可能收不到麦克风音频的问题。',
            'commit': 'cba52597d3dc1fe979d501546bdb904eccfc3caf',
          },
        ],
      },
      'en': {
        'summary':
          'Add cloud meeting sharing and OpenCode Go support, improve phone–computer collaboration, expand cross-platform speech inference, and improve long meeting minutes.',
        'what': [
          {
            'text':
              'Cloud meeting sharing lets you publish meeting minutes, the cause diagram, transcripts and saved translations as a read-only web page, with a 3-, 7-, 15- or 30-day expiry, optional password, speaker filters and view counts.',
            'commit': 'cba52597d3dc1fe979d501546bdb904eccfc3caf',
          },
          {
            'text':
              'Phone–computer collaboration lets you edit shared notes for computer meetings from your phone, view transcripts, minutes and the cause diagram, and follow minutes-generation progress, with draft recovery after disconnection and protection against conflicting edits.',
            'commit': 'cba52597d3dc1fe979d501546bdb904eccfc3caf',
          },
          {
            'text':
              'Cross-platform speech inference adds an Ubuntu 24.04 x86-64 desktop app, with MLX transcription on macOS and Linux and ONNX on Windows. Windows and Linux each offer CPU and NVIDIA CUDA installers.',
            'commit': 'cba52597d3dc1fe979d501546bdb904eccfc3caf',
          },
          {
            'text':
              'Add an OpenCode Go online model provider preset. Configure an API key and model in AI settings for meeting minutes, smart notes and related features.',
            'commit': 'cba52597d3dc1fe979d501546bdb904eccfc3caf',
          },
        ],
        'improved': [
          {
            'text':
              'In-app updates on Windows and Linux preserve the installed CPU or CUDA variant and verify package signatures before installation, with ModelScope as a fallback when GitHub is unavailable.',
            'commit': 'aaeba28e846c1e80e39325f995f3f252b36a5384',
          },
          {
            'text':
              'Long meeting minutes can cite original transcript excerpts and reuse completed sections.',
            'commit': 'cba52597d3dc1fe979d501546bdb904eccfc3caf',
          },
        ],
        'fixed': [
          {
            'text':
              'Fixed missing microphone audio in dual-track recordings after switching between Bluetooth and built-in microphones on macOS.',
            'commit': 'cba52597d3dc1fe979d501546bdb904eccfc3caf',
          },
        ],
      },
    },
    {
      'version': '2.0.3',
      'date': '2026-11-10',
      'previousVersion': '2.0.2',
      'contributors': [],
      'zh': {
        'summary': '修复 macOS 识别模型加载失败，模型库按平台展示，并在录制来源下标明适用场景。',
        'what': [
          {
            'text':
              '新建会议时，在麦克风、系统音频、双轨和手机麦克风下方查看适用场景，便于选择网课、播客、线上或线下会议的录制来源。',
            'commit': '9fcdae4ce459f42460cc3ca85db04d54a42a4543',
          },
        ],
        'improved': [
          {
            'text':
              'macOS 的识别模型库仅提供 MLX，Windows 提供 ONNX。模型统一显示原名称，保留已有录音、逐字稿和模型文件。',
            'commit': '9fcdae4ce459f42460cc3ca85db04d54a42a4543',
          },
        ],
        'fixed': [
          {
            'text':
              '修复 macOS 安装包缺少 Metal 计算资源，导致部分模型无法生成实时字幕或会后逐字稿的问题。',
            'commit': '9fcdae4ce459f42460cc3ca85db04d54a42a4543',
          },
          {
            'text':
              '从历史会议快速录音、恢复手机录音或重新精修时，优先保留同家族、同容量的本机模型，避免把原来的 Qwen 选择改成默认模型。',
            'commit': '9fcdae4ce459f42460cc3ca85db04d54a42a4543',
          },
          {
            'text': '快捷开会重新校验模型的语言和识别能力，旧配置中的退役模型不再被重新启用。',
            'commit': '9fcdae4ce459f42460cc3ca85db04d54a42a4543',
          },
        ],
      },
      'en': {
        'summary':
          'Fix speech model loading on macOS, show models for each platform, and add recording-source guidance.',
        'what': [
          {
            'text':
              'See suggested uses below each recording source to choose how to record classes, podcasts, online meetings or in-person conversations.',
            'commit': '9fcdae4ce459f42460cc3ca85db04d54a42a4543',
          },
        ],
        'improved': [
          {
            'text':
              'The speech model library offers MLX on macOS and ONNX on Windows, using original model names. Existing recordings, transcripts and model files are preserved.',
            'commit': '9fcdae4ce459f42460cc3ca85db04d54a42a4543',
          },
        ],
        'fixed': [
          {
            'text':
              'Fixed missing Metal resources in the macOS app package that prevented some models from producing live captions or post-meeting transcripts.',
            'commit': '9fcdae4ce459f42460cc3ca85db04d54a42a4543',
          },
          {
            'text':
              'Quick recording, phone recording recovery and transcript refinement preserve the matching local model family and size instead of replacing a previous Qwen choice with the default model.',
            'commit': '9fcdae4ce459f42460cc3ca85db04d54a42a4543',
          },
          {
            'text':
              'Quick recording validates the model’s language and transcription support. Retired models saved in older configurations are no longer reactivated.',
            'commit': '9fcdae4ce459f42460cc3ca85db04d54a42a4543',
          },
        ],
      },
    },
    {
      'version': '2.0.2',
      'date': '2026-11-09',
      'previousVersion': '2.0.1',
      'contributors': [],
      'zh': {
        'summary':
          '长会议纪要可复用已完成的分段，会议回看支持按说话人筛选发言，并分别导出纪要和原因分析。',
        'what': [
          {
            'text':
              '生成七章会议纪要，在右侧原因图核对发言原文。会议纪要与原因分析可以单独导出，同时保存时只需选择一次文件夹。',
            'commit': 'db7d508f020ff63bf764f5f0e6bbc5d7bba072a9',
          },
          {
            'text':
              '在参与者列表、逐字稿头像或发言菜单筛选某人的发言，或一次修改该说话人在本场会议中的名字。',
            'commit': 'db7d508f020ff63bf764f5f0e6bbc5d7bba072a9',
          },
          {
            'text':
              'Brevia 在后台检测到支持的会议应用发声时，可提醒你开始录制；设置中也可以添加本机会议客户端。',
            'commit': 'db7d508f020ff63bf764f5f0e6bbc5d7bba072a9',
          },
        ],
        'improved': [
          {
            'text':
              '会中查找替换浮在逐字稿上方，匹配结果随字幕更新。在线 AI 设置支持带路径前缀的服务地址，并可在保存前测试连接。',
            'commit': 'db7d508f020ff63bf764f5f0e6bbc5d7bba072a9',
          },
          {
            'text': '最小化主窗口后，可在胶囊控制录音或回放，展开查看字幕、编辑笔记和粘贴图片。',
            'commit': 'db7d508f020ff63bf764f5f0e6bbc5d7bba072a9',
          },
          {
            'text':
              '长会议按可用模型容量分段。再次生成或失败后重试时，会复用有字幕依据的成功片段。',
            'commit': '88759a8635f115daad92844cd1f0ac5a154436f2',
          },
        ],
        'fixed': [
          {
            'text':
              '修复部分长会议因分段摘要没有缩短而无法生成纪要的问题。参与者列表现在也显示当前逐字稿中尚未命名的说话人。',
            'commit': '88759a8635f115daad92844cd1f0ac5a154436f2',
          },
          {
            'text': '修复切换会议时胶囊残留透明点击区域，以及批量导出时同名文件可能被覆盖的问题。',
            'commit': '88759a8635f115daad92844cd1f0ac5a154436f2',
          },
        ],
      },
      'en': {
        'summary':
          'Reuse completed sections of long meetings, filter the transcript by speaker, and export the minutes and cause analysis separately.',
        'what': [
          {
            'text':
              'Generate minutes in seven sections and check the quoted transcript in the cause diagram. Save the minutes and analysis as separate files in one folder.',
            'commit': 'db7d508f020ff63bf764f5f0e6bbc5d7bba072a9',
          },
          {
            'text':
              'Filter the transcript by speaker or rename them throughout the meeting from the participant list, transcript avatar or segment menu.',
            'commit': 'db7d508f020ff63bf764f5f0e6bbc5d7bba072a9',
          },
          {
            'text':
              'Get a recording reminder when a supported meeting app produces audio while Brevia is in the background. Add other local meeting apps in Settings.',
            'commit': 'db7d508f020ff63bf764f5f0e6bbc5d7bba072a9',
          },
        ],
        'improved': [
          {
            'text':
              'Find and replace floats above the live transcript and updates as captions arrive. Online AI settings support service URLs with path prefixes and a connection test before saving.',
            'commit': 'db7d508f020ff63bf764f5f0e6bbc5d7bba072a9',
          },
          {
            'text':
              'Minimize the main window to control recording or playback from the capsule, read captions, edit notes and paste images.',
            'commit': 'db7d508f020ff63bf764f5f0e6bbc5d7bba072a9',
          },
          {
            'text':
              'Long transcripts are split to fit the model. Regenerating minutes or retrying after a failure reuses completed sections with transcript references.',
            'commit': '88759a8635f115daad92844cd1f0ac5a154436f2',
          },
        ],
        'fixed': [
          {
            'text':
              'Fixed minutes failing when a long meeting’s partial summaries did not shrink. The participant list now includes unnamed speakers in the selected transcript.',
            'commit': '88759a8635f115daad92844cd1f0ac5a154436f2',
          },
          {
            'text':
              'Fixed an invisible capsule area intercepting clicks after switching meetings, and protected existing files with the same name during batch export.',
            'commit': '88759a8635f115daad92844cd1f0ac5a154436f2',
          },
        ],
      },
    },
    {
      'version': '2.0.1',
      'date': '2026-11-07',
      'previousVersion': '2.0.0',
      'contributors': [],
      'zh': {
        'summary': '修复 Windows 应用内更新在点击「允许」后安装向导不可见的问题。',
        'changes': [
          {
            'text':
              'Windows 正式版 v1.4.3 和 v1.4.5 均可直接更新到 v2.0.1。保存录音并等待后台任务结束，然后点击「检查更新」。允许系统提示后，按安装向导继续，已有会议、录音和模型会保留。',
            'commit': '0cd9061a5d3997036321980598a204ef6c3ddbbb',
          },
        ],
      },
      'en': {
        'summary':
          'Fix the Windows in-app updater hiding the installation wizard after administrator approval.',
        'changes': [
          {
            'text':
              'On Windows, official v1.4.3 and v1.4.5 installations can update directly to v2.0.1. Save your recording and wait for background tasks to finish, then select Check for updates. Approve the Windows prompt and continue in the installer. Your meetings, recordings and downloaded models carry over.',
            'commit': '0cd9061a5d3997036321980598a204ef6c3ddbbb',
          },
        ],
      },
    },
    {
      'version': '2.0.0',
      'date': '2026-11-07',
      'previousVersion': '1.4.5',
      'contributors': [],
      'zh': {
        'summary':
          '桌面版改用系统原生窗口。实时字幕可标注说话人，回看会议时可从纪要定位到原始发言，本机 Agent 也可调用转写和翻译。',
        'what': [
          {
            'text': '从会议纪要和原因图跳转到对应的逐字稿与录音，核对结论的上下文。',
            'commit': 'eda1667b43d16b7c6d0d3341d810773342445b38',
          },
          {
            'text':
              '在设置中复制 Agent 接入引导语，通过本机 CLI 或 MCP 查询会议、控制录音、转写文件和翻译字幕。',
            'commit': '82595d53b1c3fd1f7379452db25d82aa82378f42',
          },
          {
            'text':
              '安装声纹模型后，实时字幕可根据原始语音片段识别说话人。证据不足时保留未知身份。',
            'commit': '185740523463c29a14db5fe4cd1122cdb4f39d4e',
          },
        ],
        'improved': [
          {
            'text':
              '桌面主窗口默认按 90% 显示，内容区为 1152 × 720。会议纪要、逐字稿和侧栏同比缩放，小屏幕会继续适配可用空间。',
            'commit': '1590fa65107f0a1525a026706119e76b18ddf31d',
          },
          {
            'text':
              '手机离线录音完整传至电脑后即可离开手机应用，电脑会继续导入，重启后也可恢复处理。',
            'commit': '60a932280ce74051c40a939029f5a6f260d6b67b',
          },
          {
            'text':
              'macOS 使用 WebKit，Windows 使用 WebView2。两端均随包提供推理引擎，转写模型仍按需下载。',
            'commit': '26d48b77c244afe270b51397d287efc5f42e4a1e',
          },
        ],
        'fixed': [
          {
            'text':
              '取消手机信任后，排队中的请求会在执行前重新校验权限；手机保存会议快照时会按提交顺序写入。',
            'commit': '1590fa65107f0a1525a026706119e76b18ddf31d',
          },
          {
            'text': '修复 Windows 双轨录音停止时末批音频可能遗漏的问题。',
            'commit': '03c6d6cbc2c5a8a3be81c49d9110574f28c9b524',
          },
          {
            'text': '已结束会议的录音时长按保存的音频计算，避免把暂停时间计入录音。',
            'commit': 'd571b5c9dd0edc2f7b71f37e44f825982e106341',
          },
        ],
        'changes': [
          {
            'text':
              '升级后，已信任的手机可访问电脑会议库，包括旧版中关闭过会议库访问的设备。可在「设置 → 设备连接」查看设备并取消信任。',
            'commit': '60a932280ce74051c40a939029f5a6f260d6b67b',
          },
          {
            'text':
              'v2.0.0 是桌面端大版本更新。从 v1.4.5 升级时，请先保存录音，等待后台任务结束，再在应用内点击「检查更新」并安装。升级后会沿用已有会议、录音和已下载的模型。macOS 需要 Apple Silicon 和 macOS 14 或以上，Windows 需要 Windows 10/11 x64 和支持 AVX2 的处理器。',
            'commit': '1590fa65107f0a1525a026706119e76b18ddf31d',
          },
        ],
      },
      'en': {
        'summary':
          'The desktop app now uses native windows. Live captions can identify speakers, meeting reviews link back to the original speech, and local agents can transcribe and translate files.',
        'what': [
          {
            'text':
              'Follow a meeting summary or cause diagram back to the transcript and recording to check a conclusion in context.',
            'commit': 'eda1667b43d16b7c6d0d3341d810773342445b38',
          },
          {
            'text':
              'Copy the Agent setup instructions from Settings to query meetings, control recordings, transcribe files and translate subtitles through the local CLI or MCP.',
            'commit': '82595d53b1c3fd1f7379452db25d82aa82378f42',
          },
          {
            'text':
              'With the speaker embedding model installed, live captions can identify speakers from the original speech. Uncertain matches stay unlabeled.',
            'commit': '185740523463c29a14db5fe4cd1122cdb4f39d4e',
          },
        ],
        'improved': [
          {
            'text':
              'The desktop window opens at 90% scale with a 1152 × 720 content area. Meeting notes, transcripts and the sidebar scale together, and the window fits smaller screens.',
            'commit': '1590fa65107f0a1525a026706119e76b18ddf31d',
          },
          {
            'text':
              'Once an offline phone recording has transferred in full, you can leave the mobile app. The desktop continues importing and can resume after a restart.',
            'commit': '60a932280ce74051c40a939029f5a6f260d6b67b',
          },
          {
            'text':
              'The desktop app uses WebKit on macOS and WebView2 on Windows. Both installers include inference engines, and transcription models download on demand.',
            'commit': '26d48b77c244afe270b51397d287efc5f42e4a1e',
          },
        ],
        'fixed': [
          {
            'text':
              'Queued phone requests recheck access after trust is revoked. The mobile app now saves meeting snapshots in submission order.',
            'commit': '1590fa65107f0a1525a026706119e76b18ddf31d',
          },
          {
            'text':
              'Preserve the final audio frames when stopping a dual-track recording on Windows.',
            'commit': '03c6d6cbc2c5a8a3be81c49d9110574f28c9b524',
          },
          {
            'text':
              'Calculate the duration of a completed recording from the saved audio so time spent paused is excluded.',
            'commit': 'd571b5c9dd0edc2f7b71f37e44f825982e106341',
          },
        ],
        'changes': [
          {
            'text':
              'After upgrading, trusted phones can access the desktop meeting library, including devices whose library access was turned off in the previous version. Review devices and revoke trust in Settings → Device connections.',
            'commit': '60a932280ce74051c40a939029f5a6f260d6b67b',
          },
          {
            'text':
              'v2.0.0 is a major desktop update. In v1.4.5, save your recording, wait for background tasks to finish, then select Check for updates and install the update from within Brevia. Your meetings, recordings and downloaded models carry over. macOS requires Apple Silicon and macOS 14 or later. Windows requires Windows 10/11 x64 and a processor with AVX2.',
            'commit': '1590fa65107f0a1525a026706119e76b18ddf31d',
          },
        ],
      },
    },
    {
      'version': '1.4.5',
      'date': '2026-10-22',
      'previousVersion': '1.4.4',
      'contributors': [],
      'zh': {
        'summary': '新增快速录音、菜单栏／托盘与悬浮录音胶囊，完善后台录音、保存和八语言提示。',
        'what': [
          {
            'text':
              '首页、侧栏与菜单栏支持快速录音，沿用最近会议的语言、模型和工作区，以麦克风与系统音频开始采集；缺模型时进入准备页确认。',
            'commit': 'ad856adadf5f7c72f00d511730e8c7c608731795',
          },
          {
            'text':
              '新增悬浮录音胶囊：主窗口最小化或隐藏时控制暂停、结束与保存，悬停查看实时字幕、本场笔记并采纳 AI 建议。',
            'commit': 'ad856adadf5f7c72f00d511730e8c7c608731795',
          },
          {
            'text':
              '新增菜单栏／托盘入口与后台窗口设置，可选择关闭主窗口后继续录音；真正退出时确认并等待录音保存。',
            'commit': 'ad856adadf5f7c72f00d511730e8c7c608731795',
          },
        ],
        'improved': [
          {
            'text':
              '本地纪要模型尚未安装时展示等待状态，安装完成后自动继续；统一会议结束后的收尾和任务恢复，避免重复处理。',
            'commit': 'ad856adadf5f7c72f00d511730e8c7c608731795',
          },
          {
            'text':
              '主界面、菜单栏、录音胶囊与悬浮字幕共用翻译查询，补齐八种语言的桌面错误提示，清理废弃文案和无效样式。',
            'commit': 'ee53f98e89dc820c57b5f68f9b42298119ce911e',
          },
        ],
        'fixed': [
          {
            'text': '修复快速录音与普通录音同时启动时，可能停止另一场采集或遗失采集资源的问题。',
            'commit': 'ee53f98e89dc820c57b5f68f9b42298119ce911e',
          },
          {
            'text': '修复手机停录请求或笔记保存失败后，电脑错误显示已暂停并停止计时的问题。',
            'commit': 'ee53f98e89dc820c57b5f68f9b42298119ce911e',
          },
          {
            'text':
              '修复胶囊采纳 AI 建议时重复保存、保存结果与建议状态不一致的问题；失败后仍可重试且不重复追加笔记。',
            'commit': 'ee53f98e89dc820c57b5f68f9b42298119ce911e',
          },
          {
            'text':
              '修复清空笔记后立即结束录音时，空笔记未能保存的问题；会议列表刷新失败不再影响停录结果。',
            'commit': 'ee53f98e89dc820c57b5f68f9b42298119ce911e',
          },
          {
            'text': '修复安装版菜单栏／托盘图标加载路径，并在再次启动应用时恢复已隐藏的主窗口。',
            'commit': 'ee53f98e89dc820c57b5f68f9b42298119ce911e',
          },
        ],
        'security': [],
        'changes': [
          {
            'text':
              'v1.4.5 提供 macOS Apple Silicon 与 Windows x64 安装包；手机端通过独立更新渠道升级，协作录音仍需手机与电脑处于同一局域网。',
            'commit': 'ad856adadf5f7c72f00d511730e8c7c608731795',
          },
        ],
      },
      'en': {
        'summary':
          'Add quick recording, menu bar and tray controls, and a floating recording capsule, with more reliable background recording, saving and messages in all eight languages.',
        'what': [
          {
            'text':
              'Start quick recordings from the home page, sidebar or menu bar using the latest meeting’s language, models and workspace, with microphone and system audio capture. Missing models open the preparation page for confirmation.',
            'commit': 'ad856adadf5f7c72f00d511730e8c7c608731795',
          },
          {
            'text':
              'Use the floating recording capsule to pause, end and save while the main window is minimized or hidden. Hover to review live captions and meeting notes, and accept AI suggestions.',
            'commit': 'ad856adadf5f7c72f00d511730e8c7c608731795',
          },
          {
            'text':
              'Add menu bar and tray controls with background window preferences. Optionally keep recording when the main window closes; quitting asks for confirmation and waits for the recording to be saved.',
            'commit': 'ad856adadf5f7c72f00d511730e8c7c608731795',
          },
        ],
        'improved': [
          {
            'text':
              'Show a waiting state when a local summary model is missing and continue after installation. Use one completion flow to finalize meetings and resume queued tasks without duplicate handling.',
            'commit': 'ad856adadf5f7c72f00d511730e8c7c608731795',
          },
          {
            'text':
              'Share translation lookup across the main interface, menu bar, recording capsule and floating captions, with desktop error messages in all eight languages and obsolete copy and styles removed.',
            'commit': 'ee53f98e89dc820c57b5f68f9b42298119ce911e',
          },
        ],
        'fixed': [
          {
            'text':
              'Prevent overlapping quick and regular recording starts from stopping another capture or losing ownership of capture resources.',
            'commit': 'ee53f98e89dc820c57b5f68f9b42298119ce911e',
          },
          {
            'text':
              'Keep the real recording state and timer when a phone stop request or note save fails, instead of incorrectly showing the recording as paused.',
            'commit': 'ee53f98e89dc820c57b5f68f9b42298119ce911e',
          },
          {
            'text':
              'Save accepted AI suggestions once and keep capsule acknowledgements aligned with the save result. Failed saves remain retryable without appending duplicate notes.',
            'commit': 'ee53f98e89dc820c57b5f68f9b42298119ce911e',
          },
          {
            'text':
              'Save empty notes when a recording ends immediately after the notes are cleared, and keep meeting-list refresh failures from changing the recording’s save result.',
            'commit': 'ee53f98e89dc820c57b5f68f9b42298119ce911e',
          },
          {
            'text':
              'Fix menu bar and tray icon loading in packaged apps, and restore the hidden main window when the application is launched again.',
            'commit': 'ee53f98e89dc820c57b5f68f9b42298119ce911e',
          },
        ],
        'security': [],
        'changes': [
          {
            'text':
              'v1.4.5 provides installers for Apple Silicon macOS and Windows x64. Mobile clients update through their own distribution channels, and collaborative recording still requires the phone and computer to share a local network.',
            'commit': 'ad856adadf5f7c72f00d511730e8c7c608731795',
          },
        ],
      },
    },
    {
      'version': '1.4.4',
      'date': '2026-10-20',
      'previousVersion': '1.4.3',
      'contributors': [],
      'zh': {
        'summary':
          '新增可预览、可撤销的批量文字纠错，改善长会话与手机录音稳定性，并统一应用图标和官网导航。',
        'what': [
          {
            'text':
              '逐字稿、笔记和会议纪要支持批量查找替换：先预览、逐项选择，再统一保存，并可撤销最近一次替换。',
            'commit': '1c93e646d8ef4ae5f5840b5e5e3947c98b45b405',
          },
          {
            'text':
              '录音中可将纠错规则应用到本场后续字幕，集中修正人名与术语；规则可查看、停用和撤销。',
            'commit': '1c93e646d8ef4ae5f5840b5e5e3947c98b45b405',
          },
        ],
        'improved': [
          {
            'text': '精简会议读取和手机会议快照缓存，减少长会话与大型会议库的重复加载和内存占用。',
            'commit': '1c93e646d8ef4ae5f5840b5e5e3947c98b45b405',
          },
          {
            'text': '统一桌面、手机、开屏与安装图标的品牌图形，固定字形并适配深色模式。',
            'commit': '50cd8bdf1308ed5a52ea586747ff39f6d4678eab',
          },
          {
            'text':
              '官网使用专属手绘 Logo，导航新增 GitHub 入口与自动获取的星数，并改善手机端图标布局。',
            'commit': '50cd8bdf1308ed5a52ea586747ff39f6d4678eab',
          },
          {
            'text': '完善键盘输入、八语言提示与界面状态保持，并清理重复逻辑和未使用样式。',
            'commit': '1c93e646d8ef4ae5f5840b5e5e3947c98b45b405',
          },
        ],
        'fixed': [
          {
            'text': '修复切换会议后，实时翻译可能读取或更新错误会议的问题。',
            'commit': '1c93e646d8ef4ae5f5840b5e5e3947c98b45b405',
          },
          {
            'text':
              '修复替换与撤销后，纪要待更新状态丢失，以及重新精修后译文状态仍引用旧分段的问题。',
            'commit': '1c93e646d8ef4ae5f5840b5e5e3947c98b45b405',
          },
          {
            'text':
              '已删除或正在精修的会议会拒绝文字修改；批量撤销保留各范围的独立备份，避免覆盖后续人工编辑。',
            'commit': '1c93e646d8ef4ae5f5840b5e5e3947c98b45b405',
          },
          {
            'text': '手机录音写入积压时显示明确中断提示并保留已落盘音频，避免缓冲持续增长。',
            'commit': '1c93e646d8ef4ae5f5840b5e5e3947c98b45b405',
          },
        ],
        'security': [],
        'changes': [
          {
            'text':
              'v1.4.4 提供 macOS Apple Silicon 与 Windows x64 安装包；手机端通过独立更新渠道升级，协作录音仍需手机与电脑处于同一局域网。',
            'commit': '50cd8bdf1308ed5a52ea586747ff39f6d4678eab',
          },
        ],
      },
      'en': {
        'summary':
          'Add previewable, undoable bulk text corrections, improve long-session and mobile recording stability, and unify app branding and website navigation.',
        'what': [
          {
            'text':
              'Find and replace text across transcripts, notes and meeting summaries: preview matches, select individual occurrences, save them together and undo the latest replacement.',
            'commit': '1c93e646d8ef4ae5f5840b5e5e3947c98b45b405',
          },
          {
            'text':
              'Apply correction rules to subsequent captions in the current recording to keep names and terms consistent, with controls to inspect, disable and undo rules.',
            'commit': '1c93e646d8ef4ae5f5840b5e5e3947c98b45b405',
          },
        ],
        'improved': [
          {
            'text':
              'Reduce repeated loading and memory use in long sessions and large meeting libraries with leaner meeting reads and mobile snapshot caching.',
            'commit': '1c93e646d8ef4ae5f5840b5e5e3947c98b45b405',
          },
          {
            'text':
              'Unify branding across desktop, mobile, startup screens and app icons, with fixed letterforms and dark-mode support.',
            'commit': '50cd8bdf1308ed5a52ea586747ff39f6d4678eab',
          },
          {
            'text':
              'Add a bespoke hand-drawn website logo and a GitHub navigation link with an automatically fetched star count, with a compact mobile header layout.',
            'commit': '50cd8bdf1308ed5a52ea586747ff39f6d4678eab',
          },
          {
            'text':
              'Improve keyboard input, messages in all eight interface languages and UI state preservation, and remove duplicate logic and unused styles.',
            'commit': '1c93e646d8ef4ae5f5840b5e5e3947c98b45b405',
          },
        ],
        'fixed': [
          {
            'text': 'Fix live translation reading or updating the wrong meeting after navigation.',
            'commit': '1c93e646d8ef4ae5f5840b5e5e3947c98b45b405',
          },
          {
            'text':
              'Preserve summary update warnings after replacement or undo, and keep translation state aligned with the current segments after refinement.',
            'commit': '1c93e646d8ef4ae5f5840b5e5e3947c98b45b405',
          },
          {
            'text':
              'Reject text edits to deleted meetings or meetings being refined, and keep separate undo backups for each text scope to protect subsequent manual edits.',
            'commit': '1c93e646d8ef4ae5f5840b5e5e3947c98b45b405',
          },
          {
            'text':
              'Show a clear interruption when mobile recording writes fall behind, preserving audio already saved to disk and preventing unbounded buffering.',
            'commit': '1c93e646d8ef4ae5f5840b5e5e3947c98b45b405',
          },
        ],
        'security': [],
        'changes': [
          {
            'text':
              'v1.4.4 provides installers for Apple Silicon macOS and Windows x64. Mobile clients update through their own distribution channels, and collaborative recording still requires the phone and computer to share a local network.',
            'commit': '50cd8bdf1308ed5a52ea586747ff39f6d4678eab',
          },
        ],
      },
    },
    {
      'version': '1.4.3',
      'date': '2026-10-18',
      'previousVersion': '1.4.2',
      'contributors': [],
      'zh': {
        'summary':
          '修复 Windows 会后精修启动卡死，完善后台进程收尾，并修复设置、设备连接与安装更新相关问题。',
        'what': [],
        'improved': [
          {
            'text': '切换设置页与保存 AI 配置时保留当前页面，完善会议纪要生成中的反馈与动效。',
            'commit': 'e8c055148c67843e70843e17b213cee88517d480',
          },
          {
            'text': '统一分析进程的关闭与异常清理，防止后台进程残留及清理失败后继续加载模型。',
            'commit': '491a17bb97fd038b89de114b41125e401883a192',
          },
        ],
        'fixed': [
          {
            'text':
              '修复 Windows 精修分析子进程因继承命令输入管道而卡在启动阶段、进度长时间停在 15% 的问题。',
            'commit': 'c193323938e17cd07435a4d936209ad360d9c846',
          },
          {
            'text':
              '修复精修模型加载、字幕整理或保存失败后，界面仍停留在精修进行态的问题；严格执行分析启动及推理超时。',
            'commit': '748f7b89c15428aafcc2c3ee4dcd1e8ebbb635d0',
          },
          {
            'text':
              'Windows 安装器不再在打开或取消时强制终止所有同名后台进程；应用内更新会在下载前和安装前检查录音及后台任务，避免中断会议。',
            'commit': '748f7b89c15428aafcc2c3ee4dcd1e8ebbb635d0',
          },
          {
            'text':
              '修复 Windows 默认窗口下英文设备连接页多余滚动，并统一设备服务开关和配对码复制按钮的八语言可访问标签。',
            'commit': '748f7b89c15428aafcc2c3ee4dcd1e8ebbb635d0',
          },
          {
            'text': '修复高级设置恢复默认后仍显示“已保存”的问题，并清理未使用的引导样式。',
            'commit': '748f7b89c15428aafcc2c3ee4dcd1e8ebbb635d0',
          },
        ],
        'security': [],
        'changes': [
          {
            'text':
              'v1.4.3 为桌面版本，提供 macOS Apple Silicon 与 Windows x64 安装包；手机客户端不随本次桌面发布自动升级。',
            'commit': '748f7b89c15428aafcc2c3ee4dcd1e8ebbb635d0',
          },
        ],
      },
      'en': {
        'summary':
          'Fixed Windows refinement startup freezes, strengthened background process cleanup, and resolved settings, device connection and update issues.',
        'what': [],
        'improved': [
          {
            'text':
              'Keep the current settings page when navigating or saving AI configuration, with clearer feedback and animation during meeting summary generation.',
            'commit': 'e8c055148c67843e70843e17b213cee88517d480',
          },
          {
            'text':
              'Unified analysis process shutdown and failure cleanup to prevent orphaned processes and further model loading after cleanup fails.',
            'commit': '491a17bb97fd038b89de114b41125e401883a192',
          },
        ],
        'fixed': [
          {
            'text':
              'Fixed Windows analysis subprocesses stalling during startup because they inherited the command input pipe, leaving refinement at 15%.',
            'commit': 'c193323938e17cd07435a4d936209ad360d9c846',
          },
          {
            'text':
              'Refinement now leaves the in-progress state when model loading, transcript assembly or saving fails. Analysis startup and inference deadlines are enforced.',
            'commit': '748f7b89c15428aafcc2c3ee4dcd1e8ebbb635d0',
          },
          {
            'text':
              'Opening or cancelling the Windows installer no longer forcibly stops every background process with the same name. In-app updates check recording and background tasks before downloading and before installation.',
            'commit': '748f7b89c15428aafcc2c3ee4dcd1e8ebbb635d0',
          },
          {
            'text':
              'Removed unnecessary scrolling on the English device connection page at the default Windows window size, and localized accessibility labels for the service switch and pairing-code copy button in all eight languages.',
            'commit': '748f7b89c15428aafcc2c3ee4dcd1e8ebbb635d0',
          },
          {
            'text':
              'Fixed advanced settings reporting “Saved” after restoring defaults, and removed unused onboarding styles.',
            'commit': '748f7b89c15428aafcc2c3ee4dcd1e8ebbb635d0',
          },
        ],
        'security': [],
        'changes': [
          {
            'text':
              'v1.4.3 is a desktop release for Apple Silicon macOS and Windows x64. Mobile clients are not automatically upgraded by this desktop release.',
            'commit': '748f7b89c15428aafcc2c3ee4dcd1e8ebbb635d0',
          },
        ],
      },
    },
    {
      'version': '1.4.2',
      'date': '2026-10-17',
      'previousVersion': '1.4.1',
      'contributors': [],
      'zh': {
        'summary':
          '完善会议记录与声纹管理，重新设计 AI 功能引导，并修复录音尾帧、重点时间点、AI 引用更新和删除失败后的数据保留问题。',
        'what': [
          {
            'text': '会议重点可带时间点保存到笔记，并从笔记定位对应录音或字幕。',
            'commit': '1b819087efeae279745ebe12b37afb18a90eca21',
          },
        ],
        'improved': [
          {
            'text':
              '重新设计 AI 功能引导右侧，区分会中 AI 笔记与会后会议纪要；同时介绍手动、适度、主动三种模式，提供交互演示、重播与关闭后的静态示例，补齐八语言文案。',
            'commit': '0ba597dd8400cf7d2b4e82e44cca2730033a1246',
          },
          {
            'text':
              '完善会议详情、设置、播放器与设备连接的布局和操作反馈；统一减少动态效果与键盘导航，鼠标操作不再显示多余的焦点外框。',
            'commit': '1b819087efeae279745ebe12b37afb18a90eca21',
          },
          {
            'text':
              '声纹管理与字幕取样使用实际配置的样本数和时长上限；进阶设置统一界面与后端校验，隐藏当前引擎不适用的选项。',
            'commit': 'e4b0e005b59cb39fddbf812d888b59cd3128cea6',
          },
        ],
        'fixed': [
          {
            'text': '修复暂停后结束录音可能丢失采集尾帧的问题。',
            'commit': 'd38a6ff88f73257d6eb0496f0f5f123ad96605dd',
          },
          {
            'text':
              '修复长语音精修窗口加上上下文后可能超过模型上限，以及旧版采样率和轻声参数越界的问题。',
            'commit': 'd38a6ff88f73257d6eb0496f0f5f123ad96605dd',
          },
          {
            'text':
              '修复只修改一句字幕的说话人时影响其他字幕，以及不同字幕版本可能共用或误删声纹样本音频的问题。',
            'commit': 'd38a6ff88f73257d6eb0496f0f5f123ad96605dd',
          },
          {
            'text': '修复录音控制栏的重点标记使用上一句字幕时间，现按点击时的录音时间保存。',
            'commit': '0ba597dd8400cf7d2b4e82e44cca2730033a1246',
          },
          {
            'text':
              '永久删除会议、示例会议或声纹档案时，文件清理失败会保留数据库记录与重试入口，避免残留音频失去管理入口。',
            'commit': '0ba597dd8400cf7d2b4e82e44cca2730033a1246',
          },
          {
            'text': '修复 AI 笔记补充引用依据时因常量队列重新赋值而中断更新的问题。',
            'commit': '0ba597dd8400cf7d2b4e82e44cca2730033a1246',
          },
          {
            'text': '修复引导页 AI 笔记标题和预览标题缺失，清理内容相同的重复翻译与未使用样式。',
            'commit': '0ba597dd8400cf7d2b4e82e44cca2730033a1246',
          },
        ],
        'security': [],
        'changes': [
          {
            'text':
              '手机联动仅使用同一局域网的 HTTPS 配对与传输，移除旧远程中继和 WebRTC 连接路径；离开局域网后可继续本地录音，回到同一网络后补传。',
            'commit': '62894e6c96f1c6d94e42571f7ff670f6d14f291a',
          },
          {
            'text':
              'v1.4.2 为桌面版本，提供 macOS Apple Silicon 与 Windows x64 安装包；手机客户端不随本次桌面发布自动升级。',
            'commit': '0ba597dd8400cf7d2b4e82e44cca2730033a1246',
          },
        ],
      },
      'en': {
        'summary':
          'Refined meeting notes and voiceprint management, redesigned AI onboarding, and fixed recording tails, highlight timestamps, AI evidence updates and data preservation after failed deletion.',
        'what': [
          {
            'text':
              'Save meeting highlights with timestamps and jump from notes to the corresponding recording or transcript.',
            'commit': '1b819087efeae279745ebe12b37afb18a90eca21',
          },
        ],
        'improved': [
          {
            'text':
              'Redesigned the right side of AI onboarding to distinguish in-meeting notes from post-meeting summaries. All three modes are explained together, with interactive previews, replay, static examples when disabled and copy in eight languages.',
            'commit': '0ba597dd8400cf7d2b4e82e44cca2730033a1246',
          },
          {
            'text':
              'Refined meeting details, settings, playback and device connection layouts and feedback. Reduced-motion behavior and keyboard navigation are consistent, while mouse interactions avoid unnecessary focus outlines.',
            'commit': '1b819087efeae279745ebe12b37afb18a90eca21',
          },
          {
            'text':
              'Voiceprint management and transcript sampling use the configured sample and duration limits. Advanced settings share validation with the backend and hide options that do not apply to the active engine.',
            'commit': 'e4b0e005b59cb39fddbf812d888b59cd3128cea6',
          },
        ],
        'fixed': [
          {
            'text': 'Fixed audio tail frames being lost when ending a recording after pausing.',
            'commit': 'd38a6ff88f73257d6eb0496f0f5f123ad96605dd',
          },
          {
            'text':
              'Fixed refinement windows exceeding model limits after context was added, and migrated invalid legacy sample-rate and quiet-speech settings.',
            'commit': 'd38a6ff88f73257d6eb0496f0f5f123ad96605dd',
          },
          {
            'text':
              'Fixed renaming the speaker of one transcript segment affecting other segments, and voiceprint sample audio being shared or incorrectly removed across transcript versions.',
            'commit': 'd38a6ff88f73257d6eb0496f0f5f123ad96605dd',
          },
          {
            'text':
              'Highlights created from the recording controls now use the recording time at the click instead of the previous transcript segment’s timestamp.',
            'commit': '0ba597dd8400cf7d2b4e82e44cca2730033a1246',
          },
          {
            'text':
              'If file cleanup fails while deleting a meeting, example meeting or voiceprint profile, its database record and retry path are preserved so remaining audio stays manageable.',
            'commit': '0ba597dd8400cf7d2b4e82e44cca2730033a1246',
          },
          {
            'text':
              'Fixed AI note evidence updates failing because a pending suggestion queue was reassigned as a constant.',
            'commit': '0ba597dd8400cf7d2b4e82e44cca2730033a1246',
          },
          {
            'text':
              'Restored missing AI note titles in onboarding and previews, and removed identical duplicate translations and unused styles.',
            'commit': '0ba597dd8400cf7d2b4e82e44cca2730033a1246',
          },
        ],
        'security': [],
        'changes': [
          {
            'text':
              'Phone connectivity now uses HTTPS pairing and transfer on the same local network. The former remote relay and WebRTC paths are removed; recording can continue offline and upload after returning to the same network.',
            'commit': '62894e6c96f1c6d94e42571f7ff670f6d14f291a',
          },
          {
            'text':
              'v1.4.2 is a desktop release for Apple Silicon macOS and Windows x64. Mobile clients are not automatically upgraded by this desktop release.',
            'commit': '0ba597dd8400cf7d2b4e82e44cca2730033a1246',
          },
        ],
      },
    },
    {
      'version': '1.4.1',
      'date': '2026-10-15',
      'current': false,
      'previousVersion': '1.4.0',
      'contributors': [],
      'zh': {
        'summary':
          '新增 Apple Silicon 可选识别模型，精简首次使用引导，并修复声纹保留、PDF 导出和纪要生成的边界问题。',
        'what': [
          {
            'text':
              'Apple Silicon Mac 的模型库新增 Qwen3-ASR 1.7B 8bit 和 Whisper Large v3 Turbo，支持按需下载用于转写与会后精修。',
            'commit': '2ca84f46f7f2c5f42e65139c64ac8c0dcd3b2d3e',
          },
        ],
        'improved': [
          {
            'text':
              '首次使用引导只展示各语言推荐的识别模型，其他模型可在设置中按需下载；默认窗口与界面同步放大，提升可读性。',
            'commit': '2ca84f46f7f2c5f42e65139c64ac8c0dcd3b2d3e',
          },
          {
            'text': '更新中英文官网及完整会议演示，展示转写、AI 笔记采纳和纪要生成的实际操作流程。',
            'commit': 'b13e8a6702d2ed50886af3f7539eaea3550a7144',
          },
          {
            'text': '清理未使用的样式、脚本与重复音频，开发和设计资料归档至 dev 分支。',
            'commit': '14b3b4d87c8a658fe5d5b9142fdfafbe02b76698',
          },
        ],
        'fixed': [
          {
            'text':
              '修复启动清理可能误删默认名称的用户声纹或新下载的 Qwen3-ASR 模型；旧演示声纹清理保留后续添加的用户样本。',
            'commit': '2ca84f46f7f2c5f42e65139c64ac8c0dcd3b2d3e',
          },
          {
            'text': '修复含制表符列表或空标题的 Markdown 导出 PDF 时可能卡住的问题。',
            'commit': '2ca84f46f7f2c5f42e65139c64ac8c0dcd3b2d3e',
          },
          {
            'text':
              '修复详细纪要被冲突的篇幅要求压缩，以及长会议分段纪要可能偏离指定输出语言的问题。',
            'commit': '2ca84f46f7f2c5f42e65139c64ac8c0dcd3b2d3e',
          },
          {
            'text': '麦克风设备失效时仅针对设备选择约束重试，避免掩盖其他采集约束错误。',
            'commit': '2ca84f46f7f2c5f42e65139c64ac8c0dcd3b2d3e',
          },
          {
            'text':
              '修复无效缓存语言导致界面加载失败，以及切换语言后部分辅助功能标签未更新的问题。',
            'commit': '2ca84f46f7f2c5f42e65139c64ac8c0dcd3b2d3e',
          },
        ],
        'security': [
          {
            'text': '更新构建链中的缓存与 source map 依赖，修复对应的已知依赖安全问题。',
            'commit': '7717600d276b35e188074606266277c398265451',
          },
        ],
        'changes': [
          {
            'text':
              'v1.4.1 为桌面版本；两个新增模型仅适用于 Apple Silicon Mac，需在模型库手动下载，不改变已有模型选择。',
            'commit': '2ca84f46f7f2c5f42e65139c64ac8c0dcd3b2d3e',
          },
        ],
      },
      'en': {
        'summary':
          'Optional Apple Silicon speech models, simpler onboarding, and fixes for voiceprint preservation, PDF export and summary generation.',
        'what': [
          {
            'text':
              'The Model Library on Apple Silicon Macs now offers Qwen3-ASR 1.7B 8bit and Whisper Large v3 Turbo as optional downloads for transcription and post-meeting refinement.',
            'commit': '2ca84f46f7f2c5f42e65139c64ac8c0dcd3b2d3e',
          },
        ],
        'improved': [
          {
            'text':
              'Onboarding shows the recommended speech models for each language; additional models remain available in Settings. A larger default window and interface improve readability.',
            'commit': '2ca84f46f7f2c5f42e65139c64ac8c0dcd3b2d3e',
          },
          {
            'text':
              'Updated the bilingual website and meeting walkthrough to show transcription, accepting AI notes and generating summaries.',
            'commit': 'b13e8a6702d2ed50886af3f7539eaea3550a7144',
          },
          {
            'text':
              'Removed unused styles, scripts and duplicate audio, and archived development and design materials on the dev branch.',
            'commit': '14b3b4d87c8a658fe5d5b9142fdfafbe02b76698',
          },
        ],
        'fixed': [
          {
            'text':
              'Startup cleanup preserves user voiceprints with default names and newly downloaded Qwen3-ASR models; removing legacy demo samples preserves user samples added later.',
            'commit': '2ca84f46f7f2c5f42e65139c64ac8c0dcd3b2d3e',
          },
          {
            'text':
              'Fixed PDF export hanging on Markdown containing tab-separated list markers or empty headings.',
            'commit': '2ca84f46f7f2c5f42e65139c64ac8c0dcd3b2d3e',
          },
          {
            'text':
              'Removed conflicting length instructions that shortened detailed summaries, and kept chunked summaries of long meetings in the selected output language.',
            'commit': '2ca84f46f7f2c5f42e65139c64ac8c0dcd3b2d3e',
          },
          {
            'text':
              'Microphone fallback retries device-selection failures without masking other capture constraint errors.',
            'commit': '2ca84f46f7f2c5f42e65139c64ac8c0dcd3b2d3e',
          },
          {
            'text':
              'Fixed startup failures caused by an invalid saved language and accessibility labels that did not update after changing languages.',
            'commit': '2ca84f46f7f2c5f42e65139c64ac8c0dcd3b2d3e',
          },
        ],
        'security': [
          {
            'text':
              'Updated cache and source-map dependencies in the build toolchain to address their known security issues.',
            'commit': '7717600d276b35e188074606266277c398265451',
          },
        ],
        'changes': [
          {
            'text':
              'v1.4.1 is a desktop release. Both new models require an Apple Silicon Mac and a manual Model Library download; existing model selections are preserved.',
            'commit': '2ca84f46f7f2c5f42e65139c64ac8c0dcd3b2d3e',
          },
        ],
      },
    },
    {
      'version': '1.4.0',
      'date': '2026-10-15',
      'current': false,
      'previousVersion': '1.3.1',
      'contributors': [],
      'zh': {
        'summary': '全新桌面与手机界面，新增手机麦克风联动，完善跨平台录音、设备连接与断线补传。',
        'what': [
          {
            'text':
              '重构桌面主界面与首次使用引导，统一工作区、会议列表、实时字幕、笔记、播放器和设置的操作体验。',
            'commit': 'debcfcb750e677211a8add885e35e7b8ebd8edf8',
          },
          {
            'text':
              '桌面可选择已连接的手机作为麦克风，支持试音及从电脑开始、暂停、继续和结束录音。',
            'commit': '8dc8fe4540fcfdd117adc933de692e21caf7873e',
          },
        ],
        'improved': [
          {
            'text':
              '统一明暗主题、多语言文案、键盘焦点和减少动态效果体验，完善不同窗口尺寸下的布局。',
            'commit': 'debcfcb750e677211a8add885e35e7b8ebd8edf8',
          },
          {
            'text':
              '重新整理会议详情中的逐字稿、笔记、纪要编辑与导出入口，保留保存失败时的草稿并支持重试。',
            'commit': 'debcfcb750e677211a8add885e35e7b8ebd8edf8',
          },
          {
            'text': '手机端与桌面采用统一界面风格，完善配对、录音状态、连接错误及权限提示。',
            'commit': '8dc8fe4540fcfdd117adc933de692e21caf7873e',
          },
          {
            'text':
              'Android 更新下载交由系统后台管理，离开页面后仍可继续；iOS 可检查 App Store 中的新版本。',
            'commit': '0c8804462f68c4b0259a6727cbf156c82a58b958',
          },
        ],
        'fixed': [
          {
            'text':
              '修复手机实时转写恢复后的字幕缺失、电脑重启后的控制状态恢复及断线补传边界问题，避免已确认音频被重复写入。',
            'commit': 'f4db152077903971fa220badc2b17bbf6ebe17a5',
          },
          {
            'text':
              '修复设置页切换时过期请求覆盖当前页面的问题；清理录音失败时保留索引，避免残留文件失去访问入口。',
            'commit': '6fafb4924937093d230c629e171fdabcecf65f0d',
          },
          {
            'text':
              '修复部分 OpenAI 兼容服务的纪要与 AI 笔记请求，补齐接口路径并兼容模型名大小写；修复暗色主题开关图标（感谢 @Sousukes，PR #9）。',
            'commit': 'e64f7d94da3318872a00d0078dc526883e97831e',
          },
          {
            'text':
              'Windows 本地 AI 运行库固定使用 AVX2 并禁用 AVX512；模型加载或推理失败后回收独立进程，减少异常重试残留的内存。',
            'commit': 'f4db152077903971fa220badc2b17bbf6ebe17a5',
          },
          {
            'text':
              '修复搜索结果异步覆盖、纪要标题与列表粘连、批量导出结果反馈，以及弹出菜单重复监听等问题。',
            'commit': 'f4db152077903971fa220badc2b17bbf6ebe17a5',
          },
          {
            'text': '修复英文设备连接页在默认窗口尺寸下的溢出，清理连接卡片的重复间距。',
            'commit': '3aa23a955175776aa42622b3eb25255c45316dd1',
          },
        ],
        'security': [
          {
            'text': '加强 Markdown 图片地址的属性转义，阻止恶意内容注入页面事件属性。',
            'commit': 'f4db152077903971fa220badc2b17bbf6ebe17a5',
          },
        ],
        'changes': [
          {
            'text':
              'v1.4.0 是桌面版本号；手机端功能随配套移动构建分发，iOS 正式上架与更新仍取决于 Apple 审核。',
            'commit': '8dc8fe4540fcfdd117adc933de692e21caf7873e',
          },
          {
            'text':
              '手机麦克风联动需要已配对、已连接且在前台就绪的配套手机应用；实时转写与 AI 处理仍由电脑完成。',
            'commit': '8dc8fe4540fcfdd117adc933de692e21caf7873e',
          },
          {
            'text':
              '断线期间音频继续保存在手机，恢复连接后续传已授权的录音；来电、强制退出和系统限制仍可能中断录音，结束后的补传可能需要保持手机应用在前台。',
            'commit': 'f4db152077903971fa220badc2b17bbf6ebe17a5',
          },
        ],
      },
      'en': {
        'summary':
          'Redesigned desktop and phone interfaces, phone microphone control, and more reliable cross-platform recording, device connections and upload recovery.',
        'what': [
          {
            'text':
              'A redesigned desktop interface and onboarding bring a consistent experience to workspaces, meeting lists, live captions, notes, playback and settings.',
            'commit': 'debcfcb750e677211a8add885e35e7b8ebd8edf8',
          },
          {
            'text':
              'Use a connected phone as the desktop microphone, preview its input level, and start, pause, resume or stop recording from the computer.',
            'commit': '8dc8fe4540fcfdd117adc933de692e21caf7873e',
          },
        ],
        'improved': [
          {
            'text':
              'More consistent light and dark themes, translations, keyboard focus and reduced-motion behavior, with layouts adapted to different window sizes.',
            'commit': 'debcfcb750e677211a8add885e35e7b8ebd8edf8',
          },
          {
            'text':
              'Reorganized transcript, note, summary editing and export controls in meeting details; drafts survive failed saves and can be retried.',
            'commit': 'debcfcb750e677211a8add885e35e7b8ebd8edf8',
          },
          {
            'text':
              'A shared visual style across phone and desktop, with clearer pairing, recording status, connection errors and permission guidance.',
            'commit': '8dc8fe4540fcfdd117adc933de692e21caf7873e',
          },
          {
            'text':
              'Android update downloads continue through the system download manager after leaving the page; iOS can check for newer App Store versions.',
            'commit': '0c8804462f68c4b0259a6727cbf156c82a58b958',
          },
        ],
        'fixed': [
          {
            'text':
              'Fixed missing captions after restoring a phone session, recording control state after a desktop restart, and upload recovery edge cases, without rewriting acknowledged audio.',
            'commit': 'f4db152077903971fa220badc2b17bbf6ebe17a5',
          },
          {
            'text':
              'Stale settings requests no longer replace the current page; failed recording cleanup preserves the index so remaining files stay accessible.',
            'commit': '6fafb4924937093d230c629e171fdabcecf65f0d',
          },
          {
            'text':
              'Fixed summary and AI note requests to stricter OpenAI-compatible services, including endpoint paths and model-name casing, plus the dark-theme switch icon (thanks to @Sousukes, PR #9).',
            'commit': 'e64f7d94da3318872a00d0078dc526883e97831e',
          },
          {
            'text':
              'Windows local AI builds use AVX2 with AVX512 disabled; failed model loads or inference release the sidecar process to reduce memory retained across retries.',
            'commit': 'f4db152077903971fa220badc2b17bbf6ebe17a5',
          },
          {
            'text':
              'Fixed stale search results, joined summary headings and list items, batch export result reporting, and duplicate popover listeners.',
            'commit': 'f4db152077903971fa220badc2b17bbf6ebe17a5',
          },
          {
            'text':
              'Fixed overflow on the English device connection page at the default window size by removing duplicate card spacing.',
            'commit': '3aa23a955175776aa42622b3eb25255c45316dd1',
          },
        ],
        'security': [
          {
            'text':
              'Hardened attribute escaping for Markdown image URLs to prevent malicious content from injecting page event handlers.',
            'commit': 'f4db152077903971fa220badc2b17bbf6ebe17a5',
          },
        ],
        'changes': [
          {
            'text':
              'v1.4.0 is the desktop version; phone features ship through companion mobile builds, and iOS availability and updates remain subject to Apple review.',
            'commit': '8dc8fe4540fcfdd117adc933de692e21caf7873e',
          },
          {
            'text':
              'Phone microphone control requires the companion app to be paired, connected and ready in the foreground; live transcription and AI processing still run on the computer.',
            'commit': '8dc8fe4540fcfdd117adc933de692e21caf7873e',
          },
          {
            'text':
              'Audio remains on the phone during a disconnection and authorized uploads resume after reconnection. Calls, force-stop and system limits can still interrupt recording; uploads after recording may require keeping the phone app in the foreground.',
            'commit': 'f4db152077903971fa220badc2b17bbf6ebe17a5',
          },
        ],
      },
    },
    {
      'version': '1.3.1',
      'date': '2026-10-10',
      'current': false,
      'previousVersion': '1.3.0',
      'contributors': [],
      'zh': {
        'summary': '精简手机会议操作，完善等待反馈、版本显示及桌面设备连接界面。',
        'what': ['未上传的本地会议可从长按菜单选择上传到电脑。'],
        'improved': [
          '手机结束录音直接保存；右滑会议显示删除按钮，点击后直接删除手机副本。',
          '新建录音按电脑连接情况选择同步或本地保存，减少多余选项。',
          '等待电脑输出期间持续显示三点动画，覆盖部分字幕、笔记和后续处理，并支持系统减少动态效果设置。',
          '桌面移除重复的手机录音标签及设备连接窗口中的会议操作区。',
          '重整多语言使用文档，新增中英文开发指南和手机界面截图。',
        ],
        'fixed': [
          '等待动画显示时不再同时显示“暂无转写”；默认发言人名称按界面语言显示。',
          'Android 检查更新显示当前版本、最新版本和构建号；退出设置页后不再继续发起版本检查请求。',
        ],
        'security': [],
        'changes': [
          'v1.3.1 是桌面版本号；手机端改进随配套移动构建分发。iOS 正式上架仍取决于 Apple 审核。',
          '删除手机会议不再二次确认；未上传录音删除前请自行导出保留。',
        ],
      },
      'en': {
        'summary':
          'Streamlines phone recording controls, waiting feedback, version details and desktop device management.',
        'what': ['Upload a local recording to a computer from its long-press menu.'],
        'improved': [
          'Ending a recording saves directly. Swipe right to reveal Delete, then tap to remove the phone copy.',
          'New recordings use the computer connection to choose syncing or local storage, with fewer setup options.',
          'Three animated dots remain visible while waiting for desktop output, including partial transcripts, notes and follow-up processing, and respect reduced-motion settings.',
          'Removed duplicate phone-recording labels and the meeting controls in the desktop device connection dialog.',
          'Reorganized multilingual user documentation and added English/Chinese developer guides and phone screenshots.',
        ],
        'fixed': [
          'Waiting dots replace the empty transcript message; default speaker names follow the interface language.',
          'Android update checks show installed and latest versions with build numbers, and no longer start a version-check request after leaving Settings.',
        ],
        'security': [],
        'changes': [
          'v1.3.1 is the desktop version; phone improvements ship through companion mobile builds. iOS public availability still depends on Apple review.',
          'Deleting a phone meeting no longer asks for confirmation. Export unuploaded recordings first if you want to keep them.',
        ],
      },
    },
    {
      'version': '1.3.0',
      'date': '2026-10-10',
      'current': false,
      'previousVersion': '1.2.3',
      'contributors': [],
      'zh': {
        'summary': '新增手机录音与电脑转写联动，完善离线补传、设备管理和录音恢复。',
        'what': [
          '新增手机设备连接与管理：在电脑确认二维码或 PIN 配对，手机录音由电脑识别并回传字幕与笔记。',
          '手机支持独立离线录音、时间点重点、回听与导出；选择电脑并确认后再上传。',
        ],
        'improved': [
          '按持久化样本位置恢复补传，重复上传不会重复写入音频；电脑重启或短暂断网后继续同步。',
          '完善手机连接提示与八种语言的错误文案；Android 支持从设置检查签名更新。',
        ],
        'fixed': [
          '修复慢网络阻塞暂停和结束录音的问题。',
          '修复翻译重复处理历史版本、未采用人工修改后字幕的问题。',
          '本地录音分片缺失时拒绝恢复并保留原文件，防止覆盖后续有效音频。',
          '会议复测支持导入音频，并沿用后端的平台和语言默认模型。',
        ],
        'security': ['配对凭据保存在系统安全存储，连接校验电脑身份；设备取消信任后撤销访问权限。'],
        'changes': [
          '手机本身不运行识别模型；实时转写和翻译需要电脑在线且安装相应模型。',
          'iOS 1.0 正在提交 App Store 审核，正式可下载时间取决于 Apple 审核；Android 可使用签名 APK。',
          '来电、强制停止和系统限制仍可能中断录音；结束录音后的补传可能需要保持手机应用在前台。',
        ],
      },
      'en': {
        'summary':
          'Adds phone recording with desktop transcription, with offline upload recovery, device management and safer recording recovery.',
        'what': [
          'Pair and manage phones from the desktop using a QR code or PIN and computer approval. Desktop recognition returns transcripts and notes to the phone.',
          'Record offline on the phone, mark timestamps, listen back and export; select a computer and confirm before uploading.',
        ],
        'improved': [
          'Uploads resume from persisted sample positions without duplicating audio, including after a desktop restart or a temporary disconnection.',
          'Clearer phone connection status and error messages in eight languages; Android can check for signed updates in Settings.',
        ],
        'fixed': [
          'Slow networks no longer block pause and stop controls.',
          'Translation processes the current transcript once and respects manual text edits.',
          'Missing local recording chunks now stop recovery and preserve the files instead of overwriting later valid audio.',
          'Meeting replay supports imported audio and follows backend platform and language model defaults.',
        ],
        'security': [
          'Pairing credentials use system secure storage and connections verify the computer identity; revoking trust removes device access.',
        ],
        'changes': [
          'The phone does not run recognition models. Live transcription and translation require an online computer with the corresponding models installed.',
          'iOS 1.0 is being submitted for App Store review; availability depends on Apple approval. Android is available as a signed APK.',
          'Calls, force-stop and system limits can interrupt recording. Uploads after recording may require keeping the phone app in the foreground.',
        ],
      },
    },
    {
      'version': '1.2.3',
      'date': '2026-10-05',
      'current': false,
      'previousVersion': '1.2.2',
      'contributors': [],
      'zh': {
        'summary':
          '本次更新带来 Apple 芯片 Mac 的 MLX 本地识别、统一的 AI 功能设置，并改善双轨录音与转写稳定性。',
        'what': [
          {
            'text':
              'Apple 芯片 Mac 使用 mlx-audio/MLX 运行 FunASR Nano、Qwen3-ASR、Parakeet 和 Silero VAD；FunASR 与 Qwen 支持识别过程中的草稿字幕。',
            'commit': '8049d36b260e231e67e529688b04027a43553917',
          },
          {
            'text':
              '设置页新增统一的 AI 功能面板，集中配置实时 AI 笔记与会后总结；首次设置可直接下载所选本地总结模型。',
            'commit': '4e4015f7cbf7e212446bfd6b7ae08a546f58c857',
          },
        ],
        'improved': [
          {
            'text':
              '升级 MLX 后端后，本机 Apple M4 Pro 对同一批各 45 秒的中英文会议片段实测：FunASR Nano 与 Parakeet 的纯解码速度分别约为 v1.2.2 的 3.7 倍和 4.0 倍（不含模型加载时间；实际收益因设备、模型和音频而异）。',
            'commit': '8049d36b260e231e67e529688b04027a43553917',
          },
          {
            'text':
              '麦克风与系统音频按时间对齐后统一混音，实时字幕与会后精修复用处理逻辑，减少回声导致的重复转写。',
            'commit': '148177e01a9a199af48aec784f864fd97bdd89cf',
          },
          {
            'text':
              '统一模型介绍与多语言文案，简化模型库大小信息和存储设置，改善模型下载进度、失败重试与设置页交互。',
            'commit': '4e4015f7cbf7e212446bfd6b7ae08a546f58c857',
          },
        ],
        'fixed': [
          {
            'text':
              '修复慢 MLX 推理阻塞后续录音写入的问题；实时识别积压时保留原始录音，并正确排空暂停、模型切换和结束时的任务。',
            'commit': '4e4015f7cbf7e212446bfd6b7ae08a546f58c857',
          },
          {
            'text':
              '修复长时间重叠发言的说话人信息被识别窗口覆盖的问题；保留重叠标记，同时避免对同一段混音重复转写。',
            'commit': '4e4015f7cbf7e212446bfd6b7ae08a546f58c857',
          },
          {
            'text':
              '改善双轨缓冲、单轨暂时无数据和安静麦克风输入的处理，减少音频不同步与轻声遗漏。',
            'commit': '8049d36b260e231e67e529688b04027a43553917',
          },
          {
            'text':
              '校验连续语音切段上限并修复不安全的旧配置，避免过短切段造成识别异常；加强 Windows 冻结及安装包运行时检查。',
            'commit': '8049d36b260e231e67e529688b04027a43553917',
          },
          {
            'text':
              '修复 macOS 运行时去重破坏 Python.framework 签名结构的问题，保留 framework 内的可执行文件与元数据，并增加实际签名验证。',
            'commit': '9061a5a8f41706f5e0bc285de751409da883b10a',
          },
        ],
        'security': [
          {
            'text':
              '阻止外部 AI 服务请求跨来源重定向，避免 API 凭据或会议文本被转发到配置之外的服务。',
            'commit': '8049d36b260e231e67e529688b04027a43553917',
          },
        ],
        'changes': [
          {
            'text':
              'Mac 升级后需下载对应的 MLX 识别模型；Windows 继续使用 Sherpa ONNX。已有录音与历史逐字稿仍保留。',
            'commit': '8049d36b260e231e67e529688b04027a43553917',
          },
          {
            'text': '重新精修会生成新的当前稿；旧稿中的人工修改不会自动迁移到新稿。',
            'commit': '148177e01a9a199af48aec784f864fd97bdd89cf',
          },
        ],
      },
      'en': {
        'summary':
          'This release brings local MLX recognition to Apple Silicon Macs, unified AI settings, and more reliable dual-track recording and transcription.',
        'what': [
          {
            'text':
              'Apple Silicon Macs now run FunASR Nano, Qwen3-ASR, Parakeet and Silero VAD through mlx-audio/MLX; FunASR and Qwen show draft captions while decoding.',
            'commit': '8049d36b260e231e67e529688b04027a43553917',
          },
          {
            'text':
              'A unified AI features panel brings live AI notes and meeting summaries together; first-run setup can download the selected local summary model directly.',
            'commit': '4e4015f7cbf7e212446bfd6b7ae08a546f58c857',
          },
        ],
        'improved': [
          {
            'text':
              'With the MLX backend, tests on an Apple M4 Pro using the same 45 seconds of Chinese and 45 seconds of English meeting audio measured FunASR Nano and Parakeet decoding at about 3.7× and 4.0× their v1.2.2 speed, respectively (excluding model loading; results vary by device, model and audio).',
            'commit': '8049d36b260e231e67e529688b04027a43553917',
          },
          {
            'text':
              'Microphone and system audio are aligned and mixed through a shared pipeline for live captions and refinement, reducing duplicate transcription from echo.',
            'commit': '148177e01a9a199af48aec784f864fd97bdd89cf',
          },
          {
            'text':
              'Unified model descriptions and localized copy, simplified model-size and storage displays, and improved download progress, retry handling and settings interactions.',
            'commit': '4e4015f7cbf7e212446bfd6b7ae08a546f58c857',
          },
        ],
        'fixed': [
          {
            'text':
              'Fixed slow MLX inference blocking subsequent audio writes; raw recording continues when live recognition falls behind, with ordered draining on pause, model changes and stop.',
            'commit': '4e4015f7cbf7e212446bfd6b7ae08a546f58c857',
          },
          {
            'text':
              'Fixed sustained speaker overlap being erased by transcription windows; overlap metadata is preserved without transcribing the same mixed interval twice.',
            'commit': '4e4015f7cbf7e212446bfd6b7ae08a546f58c857',
          },
          {
            'text':
              'Improved dual-track buffering, temporary gaps in either input and quiet microphone handling to reduce misalignment and missed quiet speech.',
            'commit': '8049d36b260e231e67e529688b04027a43553917',
          },
          {
            'text':
              'Validated speech-segment limits and repaired unsafe saved settings to prevent invalid short cuts, with stronger frozen and packaged Windows runtime checks.',
            'commit': '8049d36b260e231e67e529688b04027a43553917',
          },
          {
            'text':
              'Fixed runtime deduplication breaking Python.framework code signing on macOS by preserving framework executables and metadata, with an actual signing regression check.',
            'commit': '9061a5a8f41706f5e0bc285de751409da883b10a',
          },
        ],
        'security': [
          {
            'text':
              'Blocked cross-origin redirects for external AI requests to keep API credentials and meeting text within the configured service.',
            'commit': '8049d36b260e231e67e529688b04027a43553917',
          },
        ],
        'changes': [
          {
            'text':
              'After upgrading a Mac, download the corresponding MLX recognition model; Windows continues to use Sherpa ONNX. Existing recordings and historical transcripts remain available.',
            'commit': '8049d36b260e231e67e529688b04027a43553917',
          },
          {
            'text':
              'Running refinement again creates a new current transcript; manual edits to the previous transcript are not automatically carried over.',
            'commit': '148177e01a9a199af48aec784f864fd97bdd89cf',
          },
        ],
      },
    },
    {
      'version': '1.2.2',
      'date': '2026-10-02',
      'previousVersion': '1.2.1',
      'contributors': [
        {
          'login': 'anupamme',
          'pr': 2,
        },
        {
          'login': 'Sousukes',
          'pr': 4,
        },
      ],
      'zh': {
        'summary': '本次更新聚焦录音与数据安全、长会话稳定性，以及更清晰的双语更新日志。',
        'what': [
          {
            'text': '迁移模型或录音目录时显示进度浮窗，并锁定冲突操作，迁移结束后自动恢复。',
            'commit': '4b1f51e088cf3f3f2c623e641c453a8a6f5d7724',
          },
          {
            'text':
              '更新日志按类别展示，支持提交链接、新贡献者致谢和完整版本对比；历史版本可折叠查看。',
            'commit': '2b36241a67c1855ae40809abdf237ec55a5f32d9',
          },
        ],
        'improved': [
          {
            'text':
              '统一逐字稿的展示、编辑、翻译和导出版本选择，避免历史精修结果被模型状态变化覆盖。',
            'commit': '4b1f51e088cf3f3f2c623e641c453a8a6f5d7724',
          },
          {
            'text':
              '声纹取样只读取所选音频片段，限制整段样本的内存加载；统一编辑器监听器、后台任务和侧车进程的生命周期。',
            'commit': '4b1f51e088cf3f3f2c623e641c453a8a6f5d7724',
          },
          {
            'text':
              '统一八语言文案与错误提示，保留配置表单和笔记编辑草稿，清理重复逻辑、失效样式和多余状态。',
            'commit': '4b1f51e088cf3f3f2c623e641c453a8a6f5d7724',
          },
        ],
        'fixed': [
          {
            'text': '修复批量删除与后台任务互斥冲突；部分操作失败时正确保留尚未处理的会议。',
            'commit': '4b1f51e088cf3f3f2c623e641c453a8a6f5d7724',
          },
          {
            'text':
              '修复结束录音失败后无法重试、恢复同名工作区返回空值，以及迁移数据目录后声纹样本路径失效的问题。',
            'commit': '4b1f51e088cf3f3f2c623e641c453a8a6f5d7724',
          },
          {
            'text':
              '导入、导出、翻译和声纹处理期间阻止冲突的数据清理；加强任务失败回滚与重复导出的文件名保护。',
            'commit': '4b1f51e088cf3f3f2c623e641c453a8a6f5d7724',
          },
          {
            'text':
              '修复快速切换页面、重复点击引导页和长会话残留监听器的问题；保留有效字幕时间戳与人工修改。',
            'commit': '4b1f51e088cf3f3f2c623e641c453a8a6f5d7724',
          },
          {
            'text': '为 IPC 请求设置有限超时并加强输入校验，避免后端无响应时操作无限等待。',
            'commit': '45adfaf',
          },
          {
            'text':
              '修复取消 AI 推理时关闭已断开管道可能抛出异常的问题，确保子进程和两端管道均被回收。',
            'commit': '8f6e4592dff69c9b74009a2f6def393b6d489481',
          },
          {
            'text':
              '修复 Windows 并发保存配置时的文件替换冲突，按请求顺序写入并保留最后一次保存结果。',
            'commit': '2c0f3bc1baec6756a8007af264b8498ce4378932',
          },
        ],
        'security': [
          {
            'text':
              '加强存储路径、符号链接、归档导出和 IPC 输入校验；补齐三个 GGUF 模型下载文件的 SHA-256 校验。',
            'commit': '4b1f51e088cf3f3f2c623e641c453a8a6f5d7724',
          },
          {
            'text': '升级 js-yaml 依赖以纳入安全修复。',
            'commit': '6e6acc0a85d035fecb2587433d38ecc7c1570a8f',
          },
        ],
        'changes': [
          {
            'text':
              '录音导出统一为 WAV，移除 FLAC/M4A 选项；逐字稿和笔记的 Markdown、TXT、JSON、SRT、DOCX、PDF 导出保持可用。',
            'commit': '4b1f51e088cf3f3f2c623e641c453a8a6f5d7724',
          },
        ],
      },
      'en': {
        'summary':
          'This release focuses on recording and data safety, long-session stability, and clearer bilingual release notes.',
        'what': [
          {
            'text':
              'Storage moves now show a progress dialog and block conflicting actions until the move finishes.',
            'commit': '4b1f51e088cf3f3f2c623e641c453a8a6f5d7724',
          },
          {
            'text':
              'The changelog now includes grouped changes, commit links, new contributor credits and a full comparison, with collapsible release history.',
            'commit': '2b36241a67c1855ae40809abdf237ec55a5f32d9',
          },
        ],
        'improved': [
          {
            'text':
              'Unified transcript selection across viewing, editing, translation and export, preserving historical refinements when model availability changes.',
            'commit': '4b1f51e088cf3f3f2c623e641c453a8a6f5d7724',
          },
          {
            'text':
              'Voiceprint learning reads only selected audio windows and bounds full-sample loading; editor listeners, background tasks and sidecar processes now share consistent cleanup rules.',
            'commit': '4b1f51e088cf3f3f2c623e641c453a8a6f5d7724',
          },
          {
            'text':
              'Consolidated copy and errors across eight languages, preserved configuration and note drafts, and removed duplicate logic, unused styles and redundant state.',
            'commit': '4b1f51e088cf3f3f2c623e641c453a8a6f5d7724',
          },
        ],
        'fixed': [
          {
            'text':
              'Fixed batch deletion conflicting with task safety checks; partially failed batches now retain unfinished meetings.',
            'commit': '4b1f51e088cf3f3f2c623e641c453a8a6f5d7724',
          },
          {
            'text':
              'Fixed retrying a failed recording stop, restoring a deleted workspace by name, and voiceprint sample paths after data migration.',
            'commit': '4b1f51e088cf3f3f2c623e641c453a8a6f5d7724',
          },
          {
            'text':
              'Protected imports, exports, translations and voiceprint processing from conflicting cleanup, and strengthened failure rollback and export filename reservation.',
            'commit': '4b1f51e088cf3f3f2c623e641c453a8a6f5d7724',
          },
          {
            'text':
              'Fixed rapid navigation, repeated onboarding clicks and stale listeners in long sessions, while preserving valid transcript timestamps and manual edits.',
            'commit': '4b1f51e088cf3f3f2c623e641c453a8a6f5d7724',
          },
          {
            'text':
              'Added finite IPC deadlines and stronger input validation to prevent operations from waiting indefinitely on an unresponsive worker.',
            'commit': '45adfaf',
          },
          {
            'text':
              'Fixed a broken-pipe race when cancelling AI inference, ensuring the child process and both pipes are released.',
            'commit': '8f6e4592dff69c9b74009a2f6def393b6d489481',
          },
          {
            'text':
              'Fixed conflicting file replacements during concurrent configuration saves on Windows; writes now preserve request order and the last saved value.',
            'commit': '2c0f3bc1baec6756a8007af264b8498ce4378932',
          },
        ],
        'security': [
          {
            'text':
              'Hardened storage paths, symlinks, archive exports and IPC validation, and added SHA-256 checks for all three GGUF model downloads.',
            'commit': '4b1f51e088cf3f3f2c623e641c453a8a6f5d7724',
          },
          {
            'text': 'Updated js-yaml to include security fixes.',
            'commit': '6e6acc0a85d035fecb2587433d38ecc7c1570a8f',
          },
        ],
        'changes': [
          {
            'text':
              'Audio export is now WAV-only; FLAC/M4A options have been removed. Markdown, TXT, JSON, SRT, DOCX and PDF exports remain available for text content.',
            'commit': '4b1f51e088cf3f3f2c623e641c453a8a6f5d7724',
          },
        ],
      },
    },
    {
      'version': '1.2.1',
      'date': '2026-09-27',
      'zh': {
        'what': [
          '支持在首次设置和设置页选择模型、会议录音的存储目录，并迁移已有文件。',
          '会议详情支持选择精修模型；精修完成后显示实际使用的模型。',
          'AI 纪要可独立开启或关闭，首次设置中可分别配置纪要与实时 AI 笔记。',
        ],
        'improved': [
          '优化首次设置、录音导入、会议准备页和详情页布局；统一 AI 引导页的标题与卡片比例，翻译与重新精修入口更加清晰。',
          '升级语音识别引擎至 sherpa-onnx 1.13.8，Qwen3-ASR 按所选会议语言识别。',
          '统一存储设置的多语言提示，清理重复样式并改善窄窗口与暗色模式显示。',
        ],
        'fixed': [
          '修复存储目录迁移中断后的恢复与校验问题，避免错误清理文件。',
          '修复修改字幕后仍使用旧词级时间戳的问题，并保留有效的精修句子时间对齐。',
          '修复取消麦克风预览后仍占用设备，以及重复获取麦克风的问题。',
          '修复首次引导中切换语言影响会议列表、AI 演示关闭后计时器继续运行，以及未保存的供应商选择覆盖当前配置的问题。',
          '修复字幕底部被播放器遮挡，以及窄窗口下侧栏隐藏的问题。',
        ],
      },
      'en': {
        'what': [
          'Choose storage folders for models and meeting recordings during setup or in settings, and move existing files.',
          'Choose a refinement model from meeting details and see which model produced the refined transcript.',
          'Turn AI summaries on or off independently, with separate setup controls for summaries and live AI notes.',
        ],
        'improved': [
          'Refined first-run setup, recording import, meeting preparation, and detail layouts; aligned AI setup heading and card sizes with other setup pages, with clearer translation and re-refinement actions.',
          'Updated the speech recognition engine to sherpa-onnx 1.13.8; Qwen3-ASR now follows the selected meeting language.',
          'Unified localized storage messages, removed redundant styles, and improved narrow-window and dark-mode layouts.',
        ],
        'fixed': [
          'Fixed recovery and validation after interrupted storage moves to prevent incorrect file cleanup.',
          'Fixed stale word timestamps being reused after subtitle edits while preserving valid sentence alignment during refinement.',
          'Fixed microphone previews retaining the device after cancellation or acquiring it more than once.',
          'Fixed onboarding language changes affecting the meeting list, AI demo timers continuing after being disabled, and unsaved provider choices overwriting the active configuration.',
          'Fixed the player covering the bottom of transcripts and the sidebar disappearing in narrow windows.',
        ],
      },
    },
    {
      'version': '1.2.0',
      'date': '2026-09-12',
      'zh': {
        'what': [
          '识别链路改为「VAD 分段 → 单次高精度识别」：每次说完停顿即出整句字幕，不再有半句闪烁。',
          '会议详情里的字幕支持逐句修改并保存；暂停录制时界面会明确显示已暂停。',
          '模型库完全按模型清单生成，每张卡片都显示真实名称、体积与速度/准确度刻度；清单声明了实测磁盘占用与内存需求的模型会一并显示。',
          '首启选型页用刻度表达速度与准确度，只下载你勾选的模型；随应用安装的语音检测、说话人分离、声纹模型直接标为已安装。',
          '准备页新增「识别模型」下拉，实时页也有同一个切换器，会中即可换模型。',
        ],
        'improved': [
          '字幕按段落聚合：相邻句子攒到约 110 字（拉丁 280 字符）才成一段，上限 150 字 / 380 字符，短句不再单独成段；段落边界只看真正的长停顿（≥1.2 秒），不按 VAD 端点切，超过 8 秒没有新结果也会兜底提交。',
          '精修字幕的时间戳、以及加入声纹库时保存的音频片段，改为按识别器给出的词级时间戳对齐，不再把一段时长按字数平摊，播放定位与声纹取样因此落在真正说话的那一句上。',
          '同一段样例音频的转写 CPU 时间下降约 74%–82%，进程峰值内存下降约 18%–28%。',
          '识别、翻译与 AI 笔记共用同一份已确认字幕，会中不再出现重复或互相覆盖的文本。',
          '进阶设置补齐了会后精修与语音检测的参数说明，以及实时段长上限。',
          '默认识别模型按会议语言决定，映射只写在 backend/models.json 一处；声明的默认模型未下载时改用已安装且支持该语言的模型，而不是让你再下一个。',
          '导入录音的说话人分离按预估耗时自动取舍，预估按物理核折算，超线程机器上不再晚一倍才判定。',
          '模型下载失败的提示区分磁盘空间、文件校验与网络中断，各自给出可行动的建议。',
          '下架了流式识别、标点恢复、实时降噪、效率模式与第二遍实时精修：不再下载、不再加载、不再存储。',
        ],
        'fixed': [
          '修复连续语音切点上的丢字：下一段解码会回看切点前 400 毫秒，被切在词中间的字重新带上完整上下文识别，重复部分按接缝对齐去掉。',
          '修复连续独白在硬切处丢字、接缝重复与句末标点错位的问题。',
          '修复段首回补被当成秒导致重复解码整段历史音频的问题。',
          '修复长会议逐句翻译时反复重写会议记录带来的卡顿。',
          '修复整句识别模型的精修稿被当成「无时间戳全文」展示、并因此隐藏逐句编辑入口的问题。',
          '修复下载队列把内置 AI 模型的内部 id（如 qwen3.5-2b-q4km）显示给用户的问题。',
          '修复暗色模式下首启模型卡片与实时识别模型切换器文字不可读的问题。',
          '修复恢复录音时识别链路起不来却仍报告恢复成功、结果整场没有字幕的问题。',
          '修复低音量语音被漏识的问题：两个已检测语音区间之间的音频现在也会转写（音乐下的人声、电话音、轻声发言），实时字幕与会后精修一致。',
          '修复手动修订字幕后再精修会让同一句显示两次的问题。',
          '修复精修稿把「他是。我们是。」粘成「他是我们是。」的问题：会后精修不再套用实时字幕的悬空连接词拼接规则。',
          '修复精修模型已下架/退役的会议里，逐句修改字幕会被静默丢弃的问题。',
          '修复精修字幕上右键不弹出菜单（加入笔记 / 添加录音到声纹库）的问题。',
          '修复两段字幕的音频并不重叠、只是恰好共享一个字时会被误删一个字的问题。',
          '修复进阶设置在含整数默认值（如 22 秒的段长上限）时保存必然报错「Invalid setting」的问题。',
          '修复日文、韩文界面新建会议时默认语言为「自动」的问题：「自动」的默认模型不覆盖日韩语；现在中、日、韩三种界面都默认用界面语言开会。',
        ],
      },
      'en': {
        'what': [
          'Recognition now runs as VAD segmentation → one high-accuracy decode, so a finished sentence appears right after each pause instead of a flickering half-line.',
          'Subtitles in meeting details can be edited sentence by sentence and saved; pausing a recording is now clearly shown.',
          'The model library is generated from the manifest: every card shows the real model name, its size, and its speed/accuracy rating (measured disk usage and memory floor where the manifest declares them).',
          'First-run setup puts speed and accuracy on a scale and downloads only the models you pick; bundled voice detection, diarization, and voiceprint models are marked as installed.',
          'Meeting setup gained a recognition-model selector, and the live screen has the same one, so the model can be switched mid-meeting.',
        ],
        'improved': [
          'Captions are now paragraph-sized: neighbouring sentences are coalesced up to roughly 110 Chinese characters (280 Latin) with a hard ceiling of 150 / 380, instead of standing alone one sentence at a time; a paragraph breaks only on a genuine long pause, not on every voice-detection endpoint, and a paragraph is submitted anyway after 8 seconds without new results.',
          'Refined subtitle timestamps — and the audio clips saved when you add a line to a voiceprint — now follow the recognizer’s word timestamps instead of spreading each speech window evenly by character count, so a refined line starts and ends where it was actually spoken.',
          'Transcription CPU time drops by roughly 74–82% and peak memory by 18–28% on the same sample audio.',
          'Recognition, translation, and AI notes all read the same confirmed captions, so text no longer duplicates or overwrites itself mid-meeting.',
          'Advanced settings now label the post-meeting refinement and voice-detection options, plus the live segment cap.',
          'The default recognition model follows the meeting language, and that mapping is declared once in backend/models.json; when the declared default is not installed, an installed model for the same language is used instead of asking for another download.',
          'Imported recordings decide on speaker diarization automatically, from an estimate scaled by physical cores, so the call is no longer twice as late on hyperthreaded machines.',
          'Download failures now distinguish disk space, integrity, and network problems, each with a next step.',
          'Removed the streaming recognizer, punctuation models, live denoising, the efficiency-mode switch, and the second live refinement pass: no longer downloaded, loaded, or stored.',
        ],
        'fixed': [
          'Fixed characters lost where continuous speech was cut: the next decode now reaches 400 ms back before the cut, so a word split across it is recognised again with full context, and the repeated part is aligned away at the seam.',
          'Fixed dropped words, duplicated seams, and misplaced sentence punctuation at hard cuts in continuous speech.',
          'Fixed speech padding being read as seconds, which re-decoded the whole audio history for every segment.',
          'Fixed repeated meeting writes that made sentence-by-sentence translation stutter on long meetings.',
          'Fixed refined transcripts from the current sentence-transcription models being shown as a plain “no timestamps” full-text view, which also hid the sentence-by-sentence editor.',
          'Fixed the download queue showing an internal model id (for example qwen3.5-2b-q4km) instead of the model name for built-in AI models.',
          'Fixed unreadable text in dark mode on the first-run model cards and the live recognition-model selector.',
          'Fixed a restored recording reporting success even when recognition could not start, which left the meeting with no captions at all.',
          'Fixed quiet speech that voice detection missed entirely: audio between two detected speech regions is now transcribed in live captions and in post-meeting refinement alike.',
          'Fixed a refined transcript showing the same sentence twice after a manual correction followed by a re-refinement.',
          'Fixed refined transcripts joining two complete sentences into one when the first ended in a connective (“他是。我们是。” became “他是我们是。”).',
          'Fixed per-sentence subtitle edits being silently discarded for a meeting whose refinement model is no longer offered.',
          'Fixed the segment context menu (add to notes, add this audio to a voiceprint) not opening on refined subtitles.',
          'Fixed a character being dropped where two captions met when they happened to share a character but their audio did not overlap.',
          'Fixed advanced settings failing to save with “Invalid setting” whenever a whole-number default (for example the 22-second segment cap) was round-tripped through the interface.',
          'Fixed Japanese and Korean interfaces defaulting a new meeting to “auto”, whose default model does not cover those languages; Chinese, Japanese, and Korean interfaces now default to the interface language.',
        ],
      },
    },
    {
      'version': '1.1.8',
      'date': '2026-09-04',
      'zh': {
        'what': ['会议纪要支持一键复制；导出的文件会按内容类型自动命名。'],
        'improved': [
          '音频采样在连续分块间保持精确时间轴，降低长时间录音出现时间漂移的可能。',
          '会议纪要会更完整地保留明确提出的后续行动项。',
        ],
        'fixed': ['清理已不再使用的摘要弹窗编辑逻辑，统一使用详情页内联编辑。'],
      },
      'en': {
        'what': [
          'Meeting notes can now be copied with one click, and exported files are named by content type.',
        ],
        'improved': [
          'Audio sampling now keeps a precise timeline across consecutive blocks, reducing the risk of drift in long recordings.',
          'Meeting notes more reliably retain explicitly stated follow-up actions.',
        ],
        'fixed': [
          'Removed the unused summary-dialog editor so editing consistently happens inline in meeting details.',
        ],
      },
    },
    {
      'version': '1.1.7',
      'date': '2026-09-02',
      'zh': {
        'what': ['会议详情中的纪要现可直接编辑，无需打开单独窗口。'],
        'improved': [
          '优化长录音与导入录音的会后精修，降低内存占用并缩短准备时间。',
          '效率模式下导入录音会跳过发言者区分，以更快完成会后精修。',
        ],
        'fixed': ['修复 Windows 上首次加载音频处理组件可能导致精修准备长时间无响应的问题。'],
      },
      'en': {
        'what': ['Meeting summaries can now be edited directly from the meeting details view.'],
        'improved': [
          'Optimized post-meeting refinement for long and imported recordings to reduce memory use and shorten preparation time.',
          'In Efficiency mode, imported recordings skip speaker distinction so post-meeting refinement finishes faster.',
        ],
        'fixed': [
          'Fixed an issue where the first Windows load of audio-processing components could leave refinement preparation unresponsive for an extended time.',
        ],
      },
    },
    {
      'version': '1.1.6',
      'date': '2026-08-30',
      'zh': {
        'what': [
          '新增会议资料导出与分享中心，支持逐字稿、纪要、笔记和录音按需导出或打包。',
          '支持在会议笔记中插入图片，并可保存编辑后的 AI 纪要。',
        ],
        'improved': [
          '自动音源会根据实际声音在麦克风与系统音频间切换，减少不必要的系统录音。',
          '优化会议搜索、实时字幕和精修性能，弱性能设备上会自动优先保证字幕实时性。',
        ],
        'fixed': ['修复 Windows 上导入音频及上传相关的兼容性问题。'],
      },
      'en': {
        'what': [
          'Added an export and sharing hub for transcripts, notes, personal notes, and recordings, with optional ZIP bundles.',
          'Meeting notes can now include images, and edited AI meeting notes can be saved.',
        ],
        'improved': [
          'Auto audio source now switches between microphone and system audio based on detected sound, avoiding unnecessary system recording.',
          'Improved meeting search, live-caption, and refinement performance; slower devices now prioritize keeping captions live.',
        ],
        'fixed': [
          'Fixed Windows compatibility issues when importing audio and uploading audio data.',
        ],
      },
    },
    {
      'version': '1.1.5',
      'date': '2026-08-26',
      'zh': {
        'improved': [
          '提升实时字幕的稳定性，降低识别过程中的中断与抖动。',
          '优化实时识别状态反馈，字幕延迟更低。',
        ],
        'fixed': ['修复直播转录中偶发的字幕停滞问题。'],
      },
      'en': {
        'improved': [
          'Improved live-caption stability and reduced interruptions during recognition.',
          'Optimized realtime recognition feedback for lower caption latency.',
        ],
        'fixed': ['Fixed an occasional caption stall during live transcription.'],
      },
    },
    {
      'version': '1.1.4',
      'date': '2026-08-22',
      'zh': {
        'improved': ['多项性能优化，界面操作更流畅。'],
      },
      'en': {
        'improved': ['Multiple performance optimizations for a smoother experience.'],
      },
    },
    {
      'version': '1.1.3',
      'date': '2026-08-18',
      'zh': {
        'improved': ['改进会后精修字幕的准确度与排版。'],
        'fixed': ['修复若干精修相关的边界问题。'],
      },
      'en': {
        'improved': ['Better accuracy and formatting for post-meeting refined transcripts.'],
        'fixed': ['Fixed several edge cases around refinement.'],
      },
    },
    {
      'version': '1.1.2',
      'date': '2026-08-12',
      'zh': {
        'improved': ['改进应用内更新流程与发布通道，升级更顺畅。'],
      },
      'en': {
        'improved': ['Improved the in-app update flow and release channel for smoother upgrades.'],
      },
    },
    {
      'version': '1.1.1',
      'date': '2026-08-05',
      'zh': {
        'what': ['新增 AI 会议总结与 AI 笔记，可自动发现重点、提取待办。'],
        'improved': ['支持内置本地模型与在线 LLM 两种纪要方式。'],
      },
      'en': {
        'what': [
          'Added AI meeting summaries and AI notes that surface key points and action items.',
        ],
        'improved': ['Support both built-in local models and online LLMs for summaries.'],
      },
    },
    {
      'version': '1.1.0',
      'date': '2026-07-30',
      'zh': {
        'what': ['首个 1.1 版本：本地会议录制、实时字幕、说话人识别与工作区组织。'],
      },
      'en': {
        'what': [
          'First 1.1 release: local meeting recording, live captions, speaker recognition, and workspace organization.',
        ],
      },
    },
  ];
  window.BreviaChangelog = releases;
})();
