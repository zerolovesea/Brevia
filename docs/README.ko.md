<h1 align="center"><img src="assets/brevia-hero.gif" width="100%" alt="Brevia" /></h1>

<p align="center"><strong>대화에 집중하고, 중요한 내용을 남기세요.</strong><br />로컬 처리를 우선하는 AI 회의 도우미. 녹음, 전사, 번역부터 원본 음성을 확인할 수 있는 노트와 실행 항목까지 한곳에서 관리합니다.</p>

<p align="center">
  <a href="https://github.com/zerolovesea/Brevia/releases/latest"><img src="https://img.shields.io/github/v/release/zerolovesea/Brevia?style=flat-square" alt="Latest release" /></a>
  <a href="../LICENSE"><img src="https://img.shields.io/badge/License-ISC-blue?style=flat-square" alt="ISC License" /></a>
  <a href="https://github.com/zerolovesea/Brevia/releases"><img src="https://img.shields.io/github/downloads/zerolovesea/Brevia/total?style=flat-square" alt="GitHub downloads" /></a>
  <a href="https://github.com/zerolovesea/Brevia/stargazers"><img src="https://img.shields.io/github/stars/zerolovesea/Brevia?style=flat-square" alt="GitHub stars" /></a>
</p>

<p align="center"><a href="README.en.md">English</a> · <a href="README.zh-CN.md">简体中文</a> · <a href="README.es.md">Español</a> · <a href="README.ja.md">日本語</a> · <strong>한국어</strong> · <a href="README.fr.md">Français</a> · <a href="README.de.md">Deutsch</a> · <a href="README.ru.md">Русский</a></p>

![실시간 이중 언어 자막과 회의 노트](assets/showcase/desktop/en/live.gif)

## 다운로드

| 플랫폼  | 다운로드                                                                                             | 요구 사항                    |
| ------- | ---------------------------------------------------------------------------------------------------- | ---------------------------- |
| Mac     | [macOS][download-mac]                                                                                | Apple Silicon · macOS 14+    |
| Windows | [Windows][download-windows] · [CUDA][download-windows-cuda]                                          | Windows 10 / 11 · x64 · AVX2 |
| Linux   | [CPU][download-linux-cpu] · [CUDA][download-linux-cuda]                                              | Ubuntu 24.04 · x86-64 · AVX2 |
| iPhone  | [App Store](https://apps.apple.com/app/id6819869442)                                                 | iOS 15+                      |
| Android | [APK](https://modelscope.cn/models/zyaztec/brevia-release/resolve/master/android/Brevia-android.apk) | Android 7+                   |

[download-mac]: https://github.com/zerolovesea/Brevia/releases/download/v2.2.1/Brevia-WebKit-2.2.1-arm64.dmg
[download-windows]: https://github.com/zerolovesea/Brevia/releases/download/v2.2.1/Brevia-2.2.1-x64-setup.exe
[download-windows-cuda]: https://github.com/zerolovesea/Brevia/releases/download/v2.2.1/Brevia-2.2.1-x64-cuda-setup.exe
[download-linux-cpu]: https://github.com/zerolovesea/Brevia/releases/download/v2.2.1/Brevia-2.2.1-amd64-cpu.deb
[download-linux-cuda]: https://github.com/zerolovesea/Brevia/releases/download/v2.2.1/Brevia-2.2.1-amd64-cuda.deb

[GitHub Releases](https://github.com/zerolovesea/Brevia/releases) · [brevia.work](https://brevia.work)

공식 웹사이트에서 플랫폼별 설치 파일 크기를 확인할 수 있습니다. 언어 모델은 별도로 다운로드합니다.

> Windows와 Linux는 CPU 및 NVIDIA CUDA 설치 패키지를 제공합니다. 녹취에는 macOS와 Linux에서 MLX를, Windows에서 sherpa-onnx를 사용합니다.

## 주요 기능

- 마이크와 시스템 소리를 함께 녹음하고 실시간 전사, 번역, 플로팅 자막과 녹음 컨트롤을 사용하세요.
- 자막은 먼저 표시하고 화자는 백그라운드에서 식별합니다. 회의 후 전사를 다듬고 이름을 수정하며 음성 프로필을 저장할 수 있습니다.
- **빠른 전사:** M4 Pro에서 **66분 40초** 분량의 녹음을 모두 전사하는 데 **3분 33초**가 걸렸습니다.
- 작업 공간과 검색으로 회의를 관리하고 Markdown, TXT, JSON, SRT, DOCX, PDF, WAV로 내보내세요.
- 기존 음성·영상 파일을 가져와 전사, 번역, 화자 분석을 실행하거나 로컬 Agent에 맡기세요.

### AI 교정

녹음 중 실시간 전사 옆에서 **AI 교정**을 켜세요. 자막이 먼저 표시되고, AI가 대화의 맥락과 용어집을 참고해 “Fig ma”를 “Figma”로 고치는 등 잘못 인식된 단어를 바로잡습니다. 교정에 쓸 모델과 용어집은 따로 선택할 수 있습니다.

회의 후 **교정본 생성**을 선택하면 원문을 보존하면서 불필요한 추임새와 반복을 덜어 냅니다. 강조된 단어에 마우스를 올리면 원래 단어가, 화자 이름 옆의 별 모양 아이콘에 올리면 삭제된 내용이 표시됩니다.

![AI 교정을 켜고 “Fig ma”가 “Figma”로 바뀐 뒤 삭제된 단어를 확인하는 모습](assets/showcase/desktop/en/polish.gif)

### 회의록과 생선뼈 다이어그램

버전 기록에서 이전 전사본을 확인하거나 과거 회의록을 복원할 수 있습니다. 기본 템플릿으로 회의록을 처음 생성하면 완성된 섹션부터 읽을 수 있습니다.

![회의록과 생선뼈 다이어그램에서 원래 발언 확인](assets/showcase/desktop/en/summary.gif)

기본 템플릿은 결정 사항과 의견 차이, 다음 단계의 조건을 주제별로 정리하고 원문과 대조합니다. 내장 모델과 각 온라인 서비스에서 회의 전체를 우선 처리할지 구간별로 처리할지 따로 선택할 수 있습니다. 원인 분석도에서 인용된 발언을 확인하고 해당 녹음을 들을 수 있습니다. 회의록과 원인 분석은 별도로 내보낼 수 있습니다. 화자별로 녹취록을 필터링하거나 회의 전체에서 화자 이름을 바꿀 수 있습니다.

AI 설정에서 아랍어를 포함한 회의록 언어를 별도로 선택할 수 있습니다. 로컬에서 회의록을 생성하려면 Gemma 4 E4B를 선택해 다운로드할 수 있습니다. 회의록, AI 노트, 번역에 사용할 프롬프트 템플릿을 각각 저장할 수 있습니다. AI가 제안한 내용을 적용하기 전에 미리 확인할 수 있습니다.

### AI 노트

직접 메모하며 AI로 결정 사항과 할 일을 정리하세요. 노트에서 원래 발언과 녹음으로 돌아갈 수 있습니다.

![AI가 회의 노트에 추가할 할 일을 제안하는 화면](assets/showcase/desktop/en/ai-notes.gif)

### 배울수록 똑똑해지는 용어집

AI가 찾은 용어의 원음을 듣고 이름과 뜻을 확인하세요. 확인한 내용은 공통 또는 작업 공간 용어집에 쌓여 다음 회의에서도 재사용됩니다. 가르칠수록 업무 용어를 더 잘 이해합니다. 회의록에서 뜻을 확인하거나 원래 표현으로 복원할 수 있으며 원본 전사는 유지됩니다.

작업 공간 용어집을 JSON 파일로 가져오거나 내보낼 수 있습니다. 가져오기 전에 중복된 용어를 미리 확인할 수 있으며, 기본적으로 기존 정의가 유지됩니다.

![용어와 뜻을 확인하고 회의록에서 살펴보기](assets/showcase/desktop/en/glossary.gif)

## 휴대폰으로 녹음

오프라인에서 녹음하고 메모와 중요 시점을 남기세요. 컴퓨터가 녹음 수신을 확인하면 휴대폰 앱을 떠나도 가져오기와 전사는 컴퓨터에서 계속됩니다. 휴대폰의 복사본도 유지됩니다. 휴대폰을 컴퓨터 마이크로 쓰거나 실시간 자막을 볼 수도 있습니다. 같은 로컬 네트워크에서 **설정 → 기기 연결**로 페어링하세요. 실시간 모드에는 실행 중인 컴퓨터가 필요합니다.

![휴대폰과 컴퓨터에 표시된 실시간 자막](assets/showcase/desktop/en/phone.gif)

## 회의 캡슐

메인 창을 최소화하면 캡슐에서 녹음이나 재생을 제어하고 자막을 보거나 메모를 편집하고 이미지를 붙여넣을 수 있습니다. 백그라운드에서 지원되는 회의 앱의 소리가 감지되면 녹음 시작을 제안할 수 있습니다.

<img src="assets/showcase/desktop/en/capsule.png" width="352" alt="자막과 녹음 버튼이 보이는 회의 캡슐" />

## 로컬 Agent 연결

**설정 → Agent 및 MCP**에서 안내문을 복사해 로컬 Agent에 전달하세요. 포함된 Skill을 읽고 CLI로 Brevia를 사용합니다. MCP 클라이언트는 같은 화면에서 MCP 설정을 복사하면 됩니다.

> 바탕 화면의 인터뷰 녹음을 전사해 SRT 파일로 저장해 줘.
>
> 지난주 출시 계획 회의를 찾아 미해결 질문을 정리해 줘.
>
> 연결된 휴대폰으로 이 회의 녹음을 시작해 줘.

전사, 번역, 화자 분석, 음성 프로필 매칭, 회의 검색과 녹음 제어를 지원합니다. 긴 작업은 진행 상황 확인과 취소가 가능하며 기존 파일은 덮어쓰지 않습니다. 필요하면 앱이 백그라운드에서 시작됩니다.

[CLI / MCP](../DEVELOPMENT.md#本机-agent-接口) · [Brevia Skill](../skills/brevia/SKILL.md)

![Agent가 스페인어 및 영어 SRT 자막을 저장하는 화면](assets/showcase/desktop/en/agent.png)

## CLI 매개변수

명령 형식은 `brevia 메서드 [JSON] [--no-start]`입니다. CLI 경로는 **설정 → Agent & MCP**에서 확인합니다. `brevia help`는 메서드 목록을 표시하고, `brevia status --no-start`는 앱을 실행하지 않고 상태를 확인합니다.

`inference.run`의 `operation`에 `transcribe` 또는 `translate`를 지정합니다. `input_path`와 `output_path`에는 절대 경로를 사용합니다. 원문 언어 `language`의 기본값은 `auto`이며, 번역에는 `target_language`가 필요합니다.

```sh
brevia inference.run '{"operation":"transcribe","input_path":"/Users/me/interview.wav","language":"es","output_path":"/Users/me/interview.srt"}'
brevia task.get '{"task_id":"123e4567-e89b-42d3-a456-426614174000"}'
```

예시 경로를 실제 경로로 바꾼 뒤, 반환된 `task_id`를 `task.get`에 전달합니다. 상태가 `completed`이면 출력 파일을 엽니다. [전체 명령과 매개변수](../DEVELOPMENT.md#本机-agent-接口)

## 시작하기

1. 데스크톱 앱을 설치하고 **설정 → 모델 라이브러리**에서 전사 모델을 다운로드하세요.
2. 마이크, 시스템 소리 또는 연결된 휴대폰을 선택해 회의를 시작하세요. 파일을 가져와도 됩니다.
3. 회의 중 메모를 남기고 종료 후 전사와 회의록을 편집하거나 내보내세요.

macOS 14.4 이상에서는 화면 녹화 권한 없이 시스템 오디오 녹음 권한만 요청합니다. macOS 14.0–14.3에서는 화면 및 시스템 오디오 권한을 사용합니다. 접근을 거부했다면 시스템 설정에서 다시 허용하세요.

추론 엔진은 앱에 포함됩니다. Python이나 별도 추론 실행 환경은 필요하지 않습니다. Windows에 WebView2가 없는 경우에만 설치 프로그램이 다운로드합니다. 원하는 모델을 다운로드하면 오프라인에서 사용할 수 있습니다. FunASR, Qwen3-ASR, Parakeet, Whisper, Qwen, Hy-MT 등을 지원하며 사용 가능한 모델은 플랫폼에 따라 다릅니다.

## 내 데이터

계정이 필요 없습니다. 녹음, 회의와 모델은 내 기기에 저장되며 휴대폰은 로컬 HTTPS로 동기화합니다. 로컬 AI는 오프라인에서 작동합니다. 온라인 AI를 선택하면 관련 텍스트가 선택한 서비스에 전송됩니다. 원격 AI 서비스에는 HTTPS가 필요합니다. HTTP는 이 기기에서만 사용할 수 있습니다. [Privacy](https://brevia.work/privacy.html).

## 기술 스택

데스크톱은 시스템 WebView(macOS의 WebKit, Windows의 WebView2), 공통 회의 로직과 네이티브 엔진을 사용합니다. 모바일 앱은 Flutter로 구현됩니다. 데스크톱 앱은 Tauri와 Rust로 개발했으며 회의 데이터는 SQLite에 저장합니다. 음성 처리는 sherpa-onnx, 회의록 생성은 llama.cpp가 담당합니다.

## 프로젝트 참여

[Issues](https://github.com/zerolovesea/Brevia/issues) · [Development](../DEVELOPMENT.md) · [Docs](README.md)

ISC 라이선스입니다. 모델과 외부 구성 요소에는 각각의 라이선스가 적용됩니다. Tauri, MLX, sherpa-onnx, llama.cpp, miniaudio와 모델 개발자에게 감사드립니다. [ISC](../LICENSE).
