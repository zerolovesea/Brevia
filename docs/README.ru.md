<h1 align="center"><img src="assets/brevia-hero.gif" width="100%" alt="Brevia" /></h1>

<p align="center"><strong>Сосредоточьтесь на разговоре. Сохраните главное.</strong><br />ИИ-помощник для встреч с приоритетом локальной обработки. Записывайте, расшифровывайте и переводите разговоры, превращая их в заметки и задачи со ссылками на исходную запись.</p>

<p align="center">
  <a href="https://github.com/zerolovesea/Brevia/releases/latest"><img src="https://img.shields.io/github/v/release/zerolovesea/Brevia?style=flat-square" alt="Latest release" /></a>
  <a href="../LICENSE"><img src="https://img.shields.io/badge/License-ISC-blue?style=flat-square" alt="ISC License" /></a>
  <a href="https://github.com/zerolovesea/Brevia/releases"><img src="https://img.shields.io/github/downloads/zerolovesea/Brevia/total?style=flat-square" alt="GitHub downloads" /></a>
  <a href="https://github.com/zerolovesea/Brevia/stargazers"><img src="https://img.shields.io/github/stars/zerolovesea/Brevia?style=flat-square" alt="GitHub stars" /></a>
</p>

<p align="center"><a href="README.en.md">English</a> · <a href="README.zh-CN.md">简体中文</a> · <a href="README.es.md">Español</a> · <a href="README.ja.md">日本語</a> · <a href="README.ko.md">한국어</a> · <a href="README.fr.md">Français</a> · <a href="README.de.md">Deutsch</a> · <strong>Русский</strong></p>

![Brevia](assets/showcase/desktop/en/live.gif)

## Скачать

| Платформа | Скачать                                                                                              | Требования                   |
| --------- | ---------------------------------------------------------------------------------------------------- | ---------------------------- |
| Mac       | [macOS][download-mac]                                                                                | Apple Silicon · macOS 14+    |
| Windows   | [Windows][download-windows] · [CUDA][download-windows-cuda]                                          | Windows 10 / 11 · x64 · AVX2 |
| Linux     | [CPU][download-linux-cpu] · [CUDA][download-linux-cuda]                                              | Ubuntu 24.04 · x86-64 · AVX2 |
| iPhone    | [App Store](https://apps.apple.com/app/id6819869442)                                                 | iOS 15+                      |
| Android   | [APK](https://modelscope.cn/models/zyaztec/brevia-release/resolve/master/android/Brevia-android.apk) | Android 7+                   |

[download-mac]: https://github.com/zerolovesea/Brevia/releases/download/v2.1.3/Brevia-WebKit-2.1.3-arm64.dmg
[download-windows]: https://github.com/zerolovesea/Brevia/releases/download/v2.1.3/Brevia-2.1.3-x64-setup.exe
[download-windows-cuda]: https://github.com/zerolovesea/Brevia/releases/download/v2.1.3/Brevia-2.1.3-x64-cuda-setup.exe
[download-linux-cpu]: https://github.com/zerolovesea/Brevia/releases/download/v2.1.3/Brevia-2.1.3-amd64-cpu.deb
[download-linux-cuda]: https://github.com/zerolovesea/Brevia/releases/download/v2.1.3/Brevia-2.1.3-amd64-cuda.deb

[GitHub Releases](https://github.com/zerolovesea/Brevia/releases) · [brevia.work](https://brevia.work)

Установщик для Mac занимает около 43 МиБ (45,5 МБ), для Windows — 38 МБ. Языковые модели загружаются отдельно.

> Для Windows и Linux доступны пакеты для CPU и NVIDIA CUDA. Для распознавания речи в macOS и Linux используется MLX, а в Windows — sherpa-onnx.

## Возможности

- Записывайте микрофон и системный звук одновременно. Используйте расшифровку, перевод, плавающие субтитры и управление записью.
- Определяйте говорящих в фоне, пока субтитры появляются сразу. После встречи уточняйте текст, исправляйте имена и сохраняйте голосовые профили.
- **Быстрая транскрипция:** На M4 Pro полная расшифровка записи длительностью **66 мин 40 с** заняла **3 мин 33 с**.
- Организуйте встречи в рабочих пространствах, ищите по содержимому и экспортируйте Markdown, TXT, JSON, SRT, DOCX, PDF или WAV.
- Импортируйте аудио и видео для расшифровки, перевода и анализа говорящих, в том числе через локального агента.

### Протокол и диаграмма Исикавы

![Протокол и диаграмма Исикавы со ссылкой на исходную запись](assets/showcase/desktop/en/summary.gif)

Для длинных встреч на китайском и английском доступны тематические протоколы с проверкой каждого пункта по исходным репликам; в остальных случаях сохраняются семь разделов. Диаграмма причин позволяет сверить цитаты со стенограммой и прослушать нужный фрагмент. Протокол и анализ причин экспортируются отдельно. Можно отфильтровать стенограмму по участнику или изменить его имя для всей встречи.

Язык протокола, в том числе арабский, можно выбрать отдельно в настройках ИИ. Для локальной подготовки протоколов доступна загрузка Gemma 4 E4B.

### Заметки с ИИ

Делайте заметки и поручайте ИИ выделять решения и задачи. Возвращайтесь из заметок к исходным словам и аудио.

![ИИ предлагает добавить задачу в заметки](assets/showcase/desktop/en/ai-notes.gif)

### Словарь, который учится вместе с вами

Прослушайте исходную реплику и подтвердите термин и его значение. Каждое подтверждение пополняет общий словарь или словарь рабочего пространства для следующих встреч. Чем больше вы его обучаете, тем лучше он понимает вашу профессиональную лексику. В протоколе можно посмотреть значение или вернуть исходное слово; оригинальная расшифровка сохраняется.

![Подтверждение термина и просмотр его значения в протоколе](assets/showcase/desktop/en/glossary.gif)

## Запись на телефоне

Записывайте офлайн, делайте заметки и отмечайте важные моменты. После подтверждения получения компьютером можно выйти из приложения на телефоне: импорт и расшифровка продолжатся на компьютере. Копия на телефоне сохраняется. Телефон также может служить микрофоном или показывать субтитры в реальном времени. Подключите устройства в одной локальной сети через **Настройки → Подключение устройств**; для режима реального времени компьютер должен работать.

![Субтитры на телефоне и компьютере](assets/showcase/desktop/en/phone.gif)

## Капсула встречи

Сверните главное окно, чтобы управлять записью и воспроизведением, читать субтитры, редактировать заметки и вставлять изображения в капсуле. В фоновом режиме Brevia может предложить начать запись, когда поддерживаемое приложение для встреч воспроизводит звук.

<img src="assets/showcase/desktop/en/capsule.png" width="352" alt="Капсула встречи с субтитрами и кнопками управления записью" />

## Подключение локального агента

В **Настройки → Agent и MCP** скопируйте сообщение для настройки и передайте локальному агенту. Он прочитает комплектный Skill и будет использовать Brevia через CLI. Для клиента MCP скопируйте конфигурацию MCP с той же страницы.

> Расшифруй интервью на рабочем столе и сохрани в SRT.
>
> Найди встречи прошлой недели о запуске и перечисли нерешённые вопросы.
>
> Начни запись этой встречи через подключённый телефон.

Агентам доступны расшифровка, перевод, анализ говорящих, сопоставление голосов, поиск встреч и управление записью. Длительные задачи поддерживают просмотр прогресса и отмену. Существующие файлы не перезаписываются; приложение может запускаться в фоне.

[CLI / MCP](../DEVELOPMENT.md#本机-agent-接口) · [Brevia Skill](../skills/brevia/SKILL.md)

![Агент сохраняет испанские и английские субтитры SRT](assets/showcase/desktop/en/agent.png)

## Параметры CLI

Синтаксис: `brevia МЕТОД [JSON] [--no-start]`. Путь к CLI указан в **Настройки → Agent и MCP**. Команда `brevia help` выводит список методов, а `brevia status --no-start` проверяет состояние без запуска приложения.

Для `inference.run` укажите `transcribe` или `translate` в поле `operation`. Параметры `input_path` и `output_path` принимают абсолютные пути. Исходный язык `language` по умолчанию равен `auto`. Для перевода нужен `target_language`.

```sh
brevia inference.run '{"operation":"transcribe","input_path":"/Users/me/interview.wav","language":"es","output_path":"/Users/me/interview.srt"}'
brevia task.get '{"task_id":"123e4567-e89b-42d3-a456-426614174000"}'
```

Замените пути из примера своими и передайте полученный `task_id` в `task.get`. Когда статус сменится на `completed`, откройте выходной файл. [Все команды и параметры](../DEVELOPMENT.md#本机-agent-接口)

## Начало работы

1. Установите приложение на компьютер и загрузите модель в **Настройки → Библиотека моделей**.
2. Начните встречу с микрофоном, системным звуком или подключённым телефоном либо импортируйте файл.
3. Делайте заметки, уточняйте расшифровку и редактируйте или экспортируйте результаты.

В macOS 14.4 и новее требуется только доступ к системному звуку, без разрешения на запись экрана. В macOS 14.0–14.3 по-прежнему используется доступ к экрану и системному звуку. Если доступ был запрещён, разрешите его в Системных настройках.

Движки включены в приложение. Python и отдельная среда выполнения моделей не нужны. В Windows установщик загружает WebView2, только если он отсутствует. Загрузите нужные модели один раз и используйте их офлайн. В зависимости от платформы доступны FunASR, Qwen3-ASR, Parakeet, Whisper, Qwen и Hy-MT.

## Ваши данные

Аккаунт не нужен. Записи, встречи и модели остаются на ваших устройствах. Синхронизация телефона использует локальный HTTPS. Локальный ИИ работает офлайн; при выборе онлайн-провайдера ему отправляется соответствующий текст. [Privacy](https://brevia.work/privacy.html).

## Технологии

Настольное приложение использует системный WebView (WebKit на macOS, WebView2 на Windows), общую логику встреч и нативные движки. Мобильное приложение использует Flutter. Настольное приложение построено на Tauri и Rust. Данные встреч хранятся в SQLite. За обработку речи отвечает sherpa-onnx, а за подготовку протоколов — llama.cpp.

## Участие в проекте

[Issues](https://github.com/zerolovesea/Brevia/issues) · [Development](../DEVELOPMENT.md) · [Docs](README.md)

Лицензия ISC. Модели и сторонние компоненты сохраняют собственные лицензии. Спасибо Tauri, MLX, sherpa-onnx, llama.cpp, miniaudio и авторам моделей. [ISC](../LICENSE).
