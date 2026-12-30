<h1 align="center"><img src="docs/assets/brevia-hero.gif" width="100%" alt="Brevia · 言录" /></h1>

<p align="center"><strong>Brevia 2.2 · 本地 AI 会议助手</strong><br />会中看双语字幕、记下决定，会后从纪要回到每一句原话。</p>

<p align="center">
  <a href="https://github.com/zerolovesea/Brevia/releases/latest"><img src="https://img.shields.io/github/v/release/zerolovesea/Brevia?style=flat-square" alt="Latest release" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-ISC-blue?style=flat-square" alt="ISC License" /></a>
  <a href="https://github.com/zerolovesea/Brevia/releases"><img src="https://img.shields.io/github/downloads/zerolovesea/Brevia/total?style=flat-square" alt="GitHub downloads" /></a>
  <a href="https://github.com/zerolovesea/Brevia/stargazers"><img src="https://img.shields.io/github/stars/zerolovesea/Brevia?style=flat-square" alt="GitHub stars" /></a>
</p>

<p align="center"><a href="docs/README.en.md">English</a> · <strong>简体中文</strong> · <a href="docs/README.es.md">Español</a> · <a href="docs/README.ja.md">日本語</a> · <a href="docs/README.ko.md">한국어</a> · <a href="docs/README.fr.md">Français</a> · <a href="docs/README.de.md">Deutsch</a> · <a href="docs/README.ru.md">Русский</a></p>

![实时转写与会议笔记](docs/assets/showcase/desktop/zh/live.gif)

## 下载

| 设备    | 下载                                                                                                 | 系统要求                     |
| ------- | ---------------------------------------------------------------------------------------------------- | ---------------------------- |
| Mac     | [macOS 版][download-mac]                                                                             | Apple Silicon · macOS 14+    |
| Windows | [Windows 版][download-windows] · [CUDA][download-windows-cuda]                                       | Windows 10 / 11 · x64 · AVX2 |
| Linux   | [CPU][download-linux-cpu] · [CUDA][download-linux-cuda]                                              | Ubuntu 24.04 · x86-64 · AVX2 |
| iPhone  | [App Store](https://apps.apple.com/app/id6819869442)                                                 | iOS 15+                      |
| Android | [APK](https://modelscope.cn/models/zyaztec/brevia-release/resolve/master/android/Brevia-android.apk) | Android 7+                   |

[download-mac]: https://modelscope.cn/models/zyaztec/brevia-release/resolve/master/Brevia-WebKit-2.2.1-arm64.dmg
[download-windows]: https://modelscope.cn/models/zyaztec/brevia-release/resolve/master/Brevia-2.2.1-x64-setup.exe
[download-windows-cuda]: https://modelscope.cn/models/zyaztec/brevia-release/resolve/master/Brevia-2.2.1-x64-cuda-setup.exe
[download-linux-cpu]: https://modelscope.cn/models/zyaztec/brevia-release/resolve/master/Brevia-2.2.1-amd64-cpu.deb
[download-linux-cuda]: https://modelscope.cn/models/zyaztec/brevia-release/resolve/master/Brevia-2.2.1-amd64-cuda.deb

Ubuntu 24.04 x86-64 桌面版提供 CPU 和 NVIDIA CUDA 两种 deb 构建，见 [Linux 安装与打包说明](DEVELOPMENT.md#linux-桌面开发与打包)。

[GitHub Releases](https://github.com/zerolovesea/Brevia/releases) · [官网](https://brevia.work)

官网列出了各平台的安装包大小。首次使用时，按需下载语言模型。

> Windows 和 Linux 各提供 CPU 和 NVIDIA CUDA 两种安装包。macOS 与 Linux 使用 MLX 转写，Windows 使用 sherpa-onnx。

## 从录音到会议纪要

- **转写与翻译**　录制麦克风和电脑声音，边听边看双语字幕。也可以导入已有的访谈录音，导出 SRT 字幕。
- **说话人识别**　逐字稿按发言人分段。保存声纹后，下次开会也能认出熟悉的声音；名字和原文都可以修正。
- **快速转写** 在 M4 Pro 上，一段 **66 分 40 秒**的录音，完整转写共用了 **3 分 33 秒。**

### AI 润色

录音时，在「实时转写」旁开启 [AI 润色](docs/transcript-polish.md)。字幕先显示，AI 再结合上下文和术语库修正误听的词，比如把「飞叔群」改成「飞书群」。你可以为润色单独选择模型和术语库。

会后，在「逐字稿」中选择 **生成整理稿**，去掉口头重复，保留原稿。将鼠标悬停在高亮词上可对照原词，悬停在说话人旁的星光图标上可查看删去的内容。

![AI 将「飞叔群」改为「飞书群」，悬停对照原话和删去的重复内容](docs/assets/showcase/desktop/zh/polish.gif)

### 会议纪要与鱼骨图

内置模板按议题整理决定、分歧和后续条件，并逐项核对发言。内置模型与各在线服务可分别选择整场优先或分段整理。在右侧原因图核对字幕原话并回听录音。纪要和原因分析可以分别导出。逐字稿支持按说话人筛选，也可以一次修改该说话人在本场会议中的名字。

可在 AI 设置中独立选择纪要语言，包括阿拉伯语。本地纪要支持按需下载 Gemma 4 E4B。会议纪要、AI 笔记和翻译可分别保存提示词模板，也可用 AI 优化并预览后再应用。

用版本历史查看历次精修稿，或还原以前的会议纪要。首次使用内置模板生成纪要时，可以逐段预览。

![会议回看：左侧是纪要，右侧鱼骨图展开了结论对应的发言](docs/assets/showcase/desktop/zh/summary.gif)

### AI 笔记

讨论过程中，AI 会建议值得记下的决定和待办，你可以选择采纳，也可以随手写下自己的笔记。

![AI 建议将发言中的待办加入会议笔记](docs/assets/showcase/desktop/zh/ai-notes.gif)

### 术语库

AI 发现不熟悉的名词时，你可以回听原话，确认正确名称和释义。每次确认都会积累为工作区或通用词条，在后续会议中复用：越学越聪明，越用越懂你的业务。纪要可查看释义或恢复原词，原始逐字稿始终保留。

工作区术语库支持导入和导出 JSON 文件。导入前可以预览冲突，默认保留已有释义。

![确认术语名称和释义，保存后在纪要中查看](docs/assets/showcase/desktop/zh/glossary.gif)

## 手机和电脑一起开会

在同一局域网内，用手机扫描电脑 **设置 → 设备连接** 里的二维码。手机可以充当无线麦克风，也可以查看实时字幕。外出时用手机独立录音，回来后传给电脑继续转写、整理。

![手机与电脑显示同一场会议的实时字幕](docs/assets/showcase/desktop/zh/phone.gif)

## 会议胶囊

最小化主窗口后，可在胶囊里控制录音或回放、查看字幕、编辑笔记和粘贴图片。Brevia 在后台检测到支持的会议应用发声时，可以提醒你开始录音。

<img src="docs/assets/showcase/desktop/zh/capsule.png" width="352" alt="展开的会议胶囊，显示双语字幕、笔记页签和录音控件" />

## 把任务交给 Agent

在 **设置 → Agent 与 MCP** 一键复制引导语，发给本机 Agent。它会读取 Brevia 的 **Skill**，通过 **CLI** 直接调用转写、翻译或会议检索。支持 **MCP** 的客户端也可以从同一页复制配置接入。

> 把桌面上的西班牙语访谈转成字幕，再翻译成英文，两份都保存为 SRT。

![Agent 调用 Brevia，保存西班牙语原文和英语译文两份 SRT 字幕](docs/assets/showcase/desktop/zh/agent.png)

## CLI 参数

命令格式为 `brevia 方法 [JSON 参数] [--no-start]`。在 **设置 → Agent 与 MCP** 的引导语里找到本机 CLI 路径，用它替换示例中的 `brevia`。运行 `brevia help` 查看全部方法，`brevia status --no-start` 只检查状态。

用 `inference.run` 处理文件：`operation` 选 `transcribe`（转写）或 `translate`（翻译）；`input_path` 和 `output_path` 填绝对路径。`language` 是原文语言，默认 `auto`；翻译还需填写目标语言 `target_language`。

```sh
brevia inference.run '{"operation":"transcribe","input_path":"/Users/me/interview.wav","language":"es","output_path":"/Users/me/interview.srt"}'
brevia task.get '{"task_id":"123e4567-e89b-42d3-a456-426614174000"}'
```

把示例路径换成自己的文件路径。命令返回 `task_id`，用 `task.get` 查询，状态为 `completed` 时读取输出文件。 [完整命令与参数](DEVELOPMENT.md#本机-agent-接口)

## 数据与隐私

无需账号。录音和会议保存在自己的设备上，下载模型后可离线使用。选择在线 AI 时，相关文字会发送给你配置的服务商。远程服务需使用 HTTPS，只有本机服务可使用 HTTP。[隐私政策](https://brevia.work/privacy.html)

## 技术栈

- **桌面端**用 Tauri 和 Rust 构建，借助系统自带的 WebKit（macOS）或 WebView2（Windows）显示界面。会议记录存储在本地 SQLite 数据库中。
- **手机端**用 Flutter 开发，iOS 和 Android 共用一套录音与配对界面。
- **本地 AI** 使用 sherpa-onnx 识别说话人，使用 llama.cpp 生成会议纪要。在 Apple Silicon Mac 上，Brevia 使用 MLX 运行 Fun-ASR-Nano、Qwen3-ASR 和 Parakeet 转写模型。

## 参与项目

[报告问题](https://github.com/zerolovesea/Brevia/issues) · [开发者手册](DEVELOPMENT.md) · [文档](docs/README.md)

采用 [ISC 许可证](LICENSE)。模型与第三方组件遵循各自许可。感谢 Tauri、MLX、sherpa-onnx、llama.cpp、miniaudio 及各模型的作者与维护者。
