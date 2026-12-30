<h1 align="center"><img src="assets/brevia-hero.gif" width="100%" alt="Brevia" /></h1>

<p align="center"><strong>Concentrez-vous sur la conversation. Gardez l’essentiel.</strong><br />Un assistant de réunion IA qui privilégie le traitement local. Enregistrez, transcrivez et traduisez vos échanges, puis retrouvez vos notes et actions dans l’audio d’origine.</p>

<p align="center">
  <a href="https://github.com/zerolovesea/Brevia/releases/latest"><img src="https://img.shields.io/github/v/release/zerolovesea/Brevia?style=flat-square" alt="Latest release" /></a>
  <a href="../LICENSE"><img src="https://img.shields.io/badge/License-ISC-blue?style=flat-square" alt="ISC License" /></a>
  <a href="https://github.com/zerolovesea/Brevia/releases"><img src="https://img.shields.io/github/downloads/zerolovesea/Brevia/total?style=flat-square" alt="GitHub downloads" /></a>
  <a href="https://github.com/zerolovesea/Brevia/stargazers"><img src="https://img.shields.io/github/stars/zerolovesea/Brevia?style=flat-square" alt="GitHub stars" /></a>
</p>

<p align="center"><a href="README.en.md">English</a> · <a href="README.zh-CN.md">简体中文</a> · <a href="README.es.md">Español</a> · <a href="README.ja.md">日本語</a> · <a href="README.ko.md">한국어</a> · <strong>Français</strong> · <a href="README.de.md">Deutsch</a> · <a href="README.ru.md">Русский</a></p>

![Sous-titres bilingues en direct et notes de réunion](assets/showcase/desktop/en/live.gif)

## Télécharger

| Plateforme | Télécharger                                                                                          | Configuration                |
| ---------- | ---------------------------------------------------------------------------------------------------- | ---------------------------- |
| Mac        | [macOS][download-mac]                                                                                | Apple Silicon · macOS 14+    |
| Windows    | [Windows][download-windows] · [CUDA][download-windows-cuda]                                          | Windows 10 / 11 · x64 · AVX2 |
| Linux      | [CPU][download-linux-cpu] · [CUDA][download-linux-cuda]                                              | Ubuntu 24.04 · x86-64 · AVX2 |
| iPhone     | [App Store](https://apps.apple.com/app/id6819869442)                                                 | iOS 15+                      |
| Android    | [APK](https://modelscope.cn/models/zyaztec/brevia-release/resolve/master/android/Brevia-android.apk) | Android 7+                   |

[download-mac]: https://github.com/zerolovesea/Brevia/releases/download/v2.2.1/Brevia-WebKit-2.2.1-arm64.dmg
[download-windows]: https://github.com/zerolovesea/Brevia/releases/download/v2.2.1/Brevia-2.2.1-x64-setup.exe
[download-windows-cuda]: https://github.com/zerolovesea/Brevia/releases/download/v2.2.1/Brevia-2.2.1-x64-cuda-setup.exe
[download-linux-cpu]: https://github.com/zerolovesea/Brevia/releases/download/v2.2.1/Brevia-2.2.1-amd64-cpu.deb
[download-linux-cuda]: https://github.com/zerolovesea/Brevia/releases/download/v2.2.1/Brevia-2.2.1-amd64-cuda.deb

[GitHub Releases](https://github.com/zerolovesea/Brevia/releases) · [brevia.work](https://brevia.work)

Le site indique la taille du fichier d’installation pour chaque plateforme. Les modèles de langue se téléchargent séparément.

> Windows et Linux proposent des paquets CPU et NVIDIA CUDA. La transcription utilise MLX sous macOS et Linux, et sherpa-onnx sous Windows.

## Fonctionnalités

- Enregistrez le microphone et le son du système, avec transcription, traduction, sous-titres flottants et commandes d’enregistrement.
- Identifiez les intervenants en arrière-plan pendant que les sous-titres s’affichent. Affinez ensuite la transcription, corrigez les noms et enregistrez les profils vocaux.
- **Transcription rapide :** Sur un M4 Pro, Brevia a transcrit un enregistrement de **66 min 40 s** en **3 min 33 s**.
- Classez les réunions par espace de travail, recherchez leur contenu et exportez en Markdown, TXT, JSON, SRT, DOCX, PDF ou WAV.
- Importez des fichiers audio ou vidéo pour les transcrire, les traduire et analyser les intervenants, y compris via un agent local.

### Révision IA

Activez **Révision IA** à côté de la transcription en direct. Les sous-titres s’affichent immédiatement. L’IA s’appuie ensuite sur le contexte et votre glossaire pour corriger « Fig ma » en « Figma », par exemple. Vous pouvez choisir un modèle et un glossaire propres à la révision.

Après la réunion, sélectionnez **Créer la révision** pour supprimer les hésitations et les répétitions tout en conservant l’original. Survolez un mot surligné pour voir le mot d’origine ou l’étoile à côté du nom de la personne qui parle pour voir les passages supprimés.

![Activation de la révision IA, correction de « Fig ma » en « Figma » et consultation des mots supprimés](assets/showcase/desktop/en/polish.gif)

### Compte rendu et diagramme en arêtes de poisson

L’historique permet de consulter les transcriptions précédentes et de restaurer un ancien compte rendu. Avec un modèle de document intégré, le premier compte rendu s’affiche section par section.

![Compte rendu et diagramme en arêtes de poisson avec renvoi à l’enregistrement](assets/showcase/desktop/en/summary.gif)

Les modèles de compte rendu intégrés regroupent par sujet les décisions, les désaccords et les prochaines étapes, puis les vérifient dans la transcription. Choisissez un traitement en une fois ou par segments pour le modèle local et pour chaque service en ligne. Le diagramme des causes permet de vérifier les citations et de réécouter les interventions. Le compte rendu et l’analyse sont exportables séparément. Filtrez la transcription par intervenant ou modifiez son nom pour toute la réunion.

La langue du compte rendu peut être choisie séparément dans les réglages d’IA, avec l’arabe parmi les options. Gemma 4 E4B peut être téléchargé pour générer des comptes rendus en local. Enregistrez des modèles d’instructions distincts pour les comptes rendus, les notes IA et la traduction. Vérifiez les suggestions de l’IA avant de les appliquer.

### Notes IA

Prenez des notes et laissez l’IA extraire décisions et tâches. Revenez aux propos d’origine et à l’enregistrement depuis vos notes.

![L’IA propose une tâche à ajouter aux notes](assets/showcase/desktop/en/ai-notes.gif)

### Un glossaire qui apprend avec vous

Réécoutez la source et confirmez les termes et leurs définitions. Chaque confirmation enrichit le glossaire commun ou celui de l’espace de travail pour les prochaines réunions : plus vous lui apprenez, mieux il comprend votre vocabulaire métier. Consultez les définitions ou rétablissez le terme d’origine dans le compte rendu ; la transcription est conservée.

Importez et exportez le glossaire de chaque espace de travail au format JSON. Un aperçu permet de vérifier les conflits avant l’importation. Les définitions existantes sont conservées par défaut.

![Confirmer un terme et consulter sa définition dans le compte rendu](assets/showcase/desktop/en/glossary.gif)

## Enregistrer avec le téléphone

Enregistrez hors ligne, prenez des notes et marquez les moments importants. Dès que l’ordinateur confirme la réception, vous pouvez quitter l’application mobile : l’importation et la transcription continuent sur le bureau. Le téléphone conserve sa copie. Il peut aussi servir de microphone ou afficher les sous-titres en direct. Associez les appareils sur le même réseau local dans **Paramètres → Connexion des appareils** ; le mode direct exige que l’ordinateur reste allumé.

![Sous-titres sur le téléphone et l’ordinateur](assets/showcase/desktop/en/phone.gif)

## Capsule de réunion

Réduisez la fenêtre principale pour contrôler l’enregistrement ou la lecture, consulter les sous-titres, modifier les notes et coller des images dans la capsule. En arrière-plan, Brevia peut proposer un enregistrement lorsqu’une application de réunion compatible émet du son.

<img src="assets/showcase/desktop/en/capsule.png" width="352" alt="Capsule avec sous-titres et commandes d’enregistrement" />

## Connecter un agent local

Dans **Paramètres → Agent et MCP**, copiez le message de configuration et transmettez-le à votre agent local. Il lit le Skill fourni et utilise Brevia via la CLI. Pour un client MCP, copiez la configuration MCP depuis la même page.

> Transcris l’interview sur mon bureau et enregistre-la au format SRT.
>
> Retrouve les réunions de la semaine dernière sur le lancement et liste les questions ouvertes.
>
> Commence à enregistrer cette réunion avec mon téléphone connecté.

Les agents peuvent transcrire, traduire, identifier les voix, chercher des réunions et contrôler l’enregistrement. Les tâches longues proposent suivi et annulation. Les fichiers existants ne sont pas écrasés et l’application peut démarrer en arrière-plan.

[CLI / MCP](../DEVELOPMENT.md#本机-agent-接口) · [Brevia Skill](../skills/brevia/SKILL.md)

![L’agent enregistre les sous-titres SRT en espagnol et en anglais](assets/showcase/desktop/en/agent.png)

## Paramètres de la CLI

Utilisez `brevia MÉTHODE [JSON] [--no-start]`. Le chemin de la CLI figure dans **Paramètres → Agent et MCP**. `brevia help` liste les méthodes et `brevia status --no-start` vérifie l’état sans lancer l’application.

Avec `inference.run`, choisissez `transcribe` ou `translate` pour `operation`. Indiquez des chemins absolus dans `input_path` et `output_path`. La langue source `language` vaut `auto` par défaut. Une traduction nécessite `target_language`.

```sh
brevia inference.run '{"operation":"transcribe","input_path":"/Users/me/interview.wav","language":"es","output_path":"/Users/me/interview.srt"}'
brevia task.get '{"task_id":"123e4567-e89b-42d3-a456-426614174000"}'
```

Remplacez les chemins et passez le `task_id` renvoyé à `task.get`. Ouvrez le fichier lorsque l’état passe à `completed`. [Toutes les commandes et tous les paramètres](../DEVELOPMENT.md#本机-agent-接口)

## Bien démarrer

1. Installez l’application de bureau et téléchargez un modèle de transcription dans **Paramètres → Bibliothèque de modèles**.
2. Lancez une réunion avec le microphone, le son du système ou un téléphone connecté. Vous pouvez aussi importer un fichier.
3. Prenez des notes, affinez la transcription et modifiez ou exportez les résultats.

Sur macOS 14.4 et versions ultérieures, seul l’accès à l’audio système est demandé, sans accès à l’écran. macOS 14.0–14.3 utilise toujours l’autorisation d’écran et d’audio système. Si vous avez refusé l’accès, réactivez-le dans Réglages Système.

Les moteurs d’inférence sont inclus. Aucun Python ni environnement d’inférence supplémentaire n’est nécessaire. Sous Windows, le programme d’installation télécharge WebView2 uniquement s’il manque. Téléchargez les modèles souhaités pour les utiliser hors ligne. FunASR, Qwen3-ASR, Parakeet, Whisper, Qwen et Hy-MT sont disponibles selon la plateforme.

## Vos données

Aucun compte nécessaire. Enregistrements, réunions et modèles restent sur vos appareils. La synchronisation utilise HTTPS sur le réseau local. L’IA locale fonctionne hors ligne ; si vous choisissez un service en ligne, le texte concerné lui est envoyé. Les services d’IA distants exigent HTTPS. HTTP est autorisé uniquement sur cet appareil. [Privacy](https://brevia.work/privacy.html).

## Technologies

Le bureau utilise le WebView du système (WebKit sur macOS, WebView2 sur Windows), une logique commune et des moteurs natifs. L’application mobile utilise Flutter. Brevia utilise Tauri et Rust sur ordinateur, SQLite pour les données de réunion, sherpa-onnx pour traiter la parole et llama.cpp pour rédiger les comptes rendus.

## Contribuer

[Issues](https://github.com/zerolovesea/Brevia/issues) · [Development](../DEVELOPMENT.md) · [Docs](README.md)

Licence ISC. Les modèles et composants tiers conservent leurs licences. Merci à Tauri, MLX, sherpa-onnx, llama.cpp, miniaudio et aux auteurs des modèles. [ISC](../LICENSE).
