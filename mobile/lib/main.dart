import 'design_icons.dart';

import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'i18n.dart';

import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:crypto/crypto.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_markdown/flutter_markdown.dart';
import 'package:just_audio/just_audio.dart';
import 'package:mobile_scanner/mobile_scanner.dart';
import 'package:path_provider/path_provider.dart';
import 'package:permission_handler/permission_handler.dart';
import 'package:share_plus/share_plus.dart';
import 'package:uuid/uuid.dart';

import 'app_model.dart';
import 'collaboration.dart';
import 'meeting_artifacts.dart';
import 'meeting_transcript.dart';
import 'app_update.dart';
import 'connection.dart';
import 'recorder.dart';
import 'storage.dart';
import 'startup.dart';
import 'swipe_delete.dart';
import 'design_system.dart';
import 'recording_controls.dart';
import 'device_link.dart';
import 'onboarding.dart';
import 'mobile_errors.dart';
export 'design_system.dart' show breviaTheme;
export 'meeting_transcript.dart' show mobileSpeakerName;

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await SystemChrome.setPreferredOrientations([DeviceOrientation.portraitUp]);
  final model = AppModel();
  runApp(BreviaApp(model: model, initialize: model.initialize));
}

class BreviaApp extends StatelessWidget {
  final AppModel model;
  final Future<void> Function()? initialize;
  const BreviaApp({super.key, required this.model, this.initialize});
  @override
  Widget build(BuildContext context) => AnimatedBuilder(
    animation: model,
    builder: (_, _) => MaterialApp(
      title: 'Brevia',
      locale: Locale(languageCode),
      supportedLocales: languageNames.keys.map(Locale.new).toList(),
      localizationsDelegates: GlobalMaterialLocalizations.delegates,
      debugShowCheckedModeBanner: false,
      theme: breviaTheme(Brightness.light),
      darkTheme: breviaTheme(Brightness.dark),
      themeAnimationDuration: BreviaMotion.duration(
        context,
        BreviaMotion.feedback,
      ),
      themeAnimationCurve: BreviaMotion.inOut,
      themeMode: model.appearance == 'light'
          ? ThemeMode.light
          : model.appearance == 'dark'
          ? ThemeMode.dark
          : ThemeMode.system,
      home: initialize == null
          ? Home(model: model)
          : Startup(
              initialize: initialize!,
              child: OnboardingGate(
                model: model,
                pairingBuilder: (onConnected) => ConnectionPage(
                  model: model,
                  onConnected: onConnected,
                  initialScan: true,
                ),
                child: Home(model: model),
              ),
            ),
    ),
  );
}

Future<void> report(
  BuildContext context,
  Future<void> Function() action, {
  AppModel? model,
}) async {
  try {
    await action();
  } catch (e) {
    if (context.mounted) {
      final kind = mobileErrorKind(e);
      if (kind == MobileErrorKind.microphone ||
          kind == MobileErrorKind.storageFull) {
        final currentModel =
            model ?? context.findAncestorWidgetOfExactType<BreviaApp>()?.model;
        await Navigator.push(
          context,
          MaterialPageRoute(
            requestFocus: false,
            builder: (ctx) => MobileRecoveryPage(
              kind: kind!,
              savedSamples: kind == MobileErrorKind.storageFull
                  ? (currentModel?.live?['samples'] ?? 0)
                  : 0,
              onPrimary: () {
                if (kind == MobileErrorKind.microphone ||
                    currentModel == null) {
                  openAppSettings();
                } else {
                  if ((currentModel.live?['samples'] as num? ?? 0) > 0) {
                    exportSavedRecording(
                      ctx,
                      currentModel,
                      currentModel.live!['id'],
                    );
                  } else {
                    SettingsPage(model: currentModel).storagePage(ctx);
                  }
                }
              },
              onSecondary:
                  kind == MobileErrorKind.storageFull &&
                      currentModel?.live != null &&
                      (currentModel!.live!['samples'] as num? ?? 0) > 0
                  ? () => SettingsPage(model: currentModel).storagePage(ctx)
                  : null,
            ),
          ),
        );
        return;
      }
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(e.toString()), duration: Duration(seconds: 6)),
      );
    }
  }
}

Future<void> exportSavedRecording(
  BuildContext context,
  AppModel model,
  String id,
) => report(context, () async {
  final m = model.meeting(id);
  if (m == null || !['ended', 'interrupted', 'paused'].contains(m['state'])) {
    throw StateError(tr('请先结束录音再导出'));
  }
  final root = await recordingsRoot();
  final store = await RecordingStore.load(Directory('${root.path}/$id'));
  final wav = await store.wav(await getTemporaryDirectory());
  if (!context.mounted) return;
  final box = context.findRenderObject() as RenderBox?;
  await SharePlus.instance.share(
    ShareParams(
      files: [XFile(wav.path)],
      sharePositionOrigin: box == null
          ? null
          : box.localToGlobal(Offset.zero) & box.size,
    ),
  );
}, model: model);

Future<bool> confirmMobileAction(
  BuildContext context,
  String title,
  String description,
  String confirm, {
  bool danger = false,
}) async =>
    await showModalBottomSheet<bool>(
      requestFocus: false,
      context: context,
      sheetAnimationStyle: BreviaMotion.sheet(context),
      showDragHandle: true,
      isScrollControlled: true,
      builder: (ctx) => SafeArea(
        top: false,
        child: SingleChildScrollView(
          padding: const EdgeInsets.fromLTRB(24, 0, 24, 24),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(title, style: Theme.of(ctx).textTheme.headlineSmall),
              const SizedBox(height: 16),
              Text(description),
              const SizedBox(height: 24),
              OutlinedButton(
                onPressed: () => Navigator.pop(ctx, false),
                child: Text(tr('取消')),
              ),
              const SizedBox(height: 12),
              FilledButton(
                style: danger
                    ? FilledButton.styleFrom(
                        backgroundColor: Theme.of(ctx).colorScheme.error,
                        foregroundColor: Theme.of(ctx).colorScheme.onError,
                      )
                    : null,
                onPressed: () => Navigator.pop(ctx, true),
                child: Text(confirm),
              ),
            ],
          ),
        ),
      ),
    ) ==
    true;

Future<bool> deleteLocalMeeting(
  BuildContext context,
  AppModel model,
  String id,
) async {
  final record = model.meeting(id);
  if (!await confirmMobileAction(
        context,
        tr('删除本机记录？'),
        [
          record?['title'] ?? '',
          if (record != null && hasUnsyncedHighlights(record)) tr('重点未同步'),
          tr('这会删除手机上的录音与本机记录，不会删除电脑上的副本。'),
        ].join('\n\n'),
        tr('删除本机记录'),
        danger: true,
      ) ||
      !context.mounted) {
    return false;
  }
  var deleted = false;
  await report(context, () async {
    await model.deleteMeeting(id);
    deleted = true;
  });
  return deleted;
}

bool hasUnsyncedHighlights(Map record) =>
    record['finished'] == true &&
    record['remoteDeleted'] != true &&
    (record['marks'] as List? ?? const []).any(
      (mark) => mark['synced'] != true,
    );

Future<void> uploadRecording(BuildContext context, AppModel model, String id) =>
    report(context, () async {
      if (model.desktop == null) {
        await Navigator.push(
          context,
          MaterialPageRoute(
            requestFocus: false,
            builder: (ctx) => Scaffold(
              appBar: AppBar(title: Text(tr("连接电脑"))),
              body: SafeArea(
                child: ConnectionPage(
                  model: model,
                  onConnected: () => Navigator.pop(ctx),
                ),
              ),
            ),
          ),
        );
      }
      if (!context.mounted || model.desktop == null) return;
      final options = Map<String, dynamic>.from(
        await model.desktop!.call('GET', '/options'),
      );
      if (!context.mounted) return;
      final settings = await Navigator.push<Map<String, dynamic>>(
        context,
        MaterialPageRoute(
          requestFocus: false,
          builder: (_) => PrepareMeetingPage(
            options: options,
            computer: model.desktop!.name,
            initial: model.meeting(id) ?? {},
            upload: true,
          ),
        ),
      );
      if (settings == null || !context.mounted) return;
      settings.remove('offline');
      await model.upload(id, settings);
    });

Future<void> requestPhoneProcessing(
  BuildContext context,
  AppModel model,
  String id,
  String action,
) async {
  final summary = action == 'summary';
  if (!summary) {
    final label = tr('重新精修');
    final confirmed = await confirmMobileAction(
      context,
      label,
      tr('电脑将使用已有录音重新生成字幕，当前字幕可能被替换。'),
      label,
    );
    if (!confirmed || !context.mounted) return;
  }
  if (!model.connected) {
    await showDialog<void>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(tr('等待电脑连接')),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: Text(tr('关闭')),
          ),
        ],
      ),
    );
    return;
  }
  try {
    await model.meetingAction(id, action, consent: summary);
    if (context.mounted) {
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text(tr('已提交到电脑处理'))));
    }
  } catch (error) {
    if (!context.mounted) return;
    final message = error is DesktopHttpException
        ? error.message
        : error.toString();
    if (!model.connected ||
        (summary &&
            RegExp('模型|model', caseSensitive: false).hasMatch(message))) {
      await showDialog<void>(
        context: context,
        builder: (ctx) => AlertDialog(
          content: Text(message),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx),
              child: Text(tr('关闭')),
            ),
          ],
        ),
      );
    } else {
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text(message)));
    }
  }
}

class Home extends StatefulWidget {
  final AppModel model;
  const Home({super.key, required this.model});
  @override
  State<Home> createState() => _HomeState();
}

class _HomeState extends State<Home> {
  int tab = 0;
  bool searching = false;
  bool desktopLibrary = false;
  String query = '';
  String? openedDesktopMeeting;
  AppModel get model => widget.model;
  @override
  void initState() {
    super.initState();
    model.addListener(openDesktopRecording);
    openDesktopRecording();
  }

  @override
  void didUpdateWidget(Home oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.model != model) {
      oldWidget.model.removeListener(openDesktopRecording);
      model.addListener(openDesktopRecording);
      openedDesktopMeeting = null;
      openDesktopRecording();
    }
  }

  bool notifiedMicrophoneSelection = false;

  void openDesktopRecording() {
    if (model.desktopMicrophoneSelected && !notifiedMicrophoneSelection) {
      notifiedMicrophoneSelection = true;
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted && model.desktopMicrophoneSelected) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(
              content: Text(tr('电脑已选择此手机为声源')),
              duration: const Duration(seconds: 6),
            ),
          );
        }
      });
    } else if (!model.desktopMicrophoneSelected) {
      notifiedMicrophoneSelection = false;
    }
    final live = model.live;
    if (!model.foreground ||
        model.busy ||
        live?['desktopCapture'] != true ||
        live?['state'] == 'ended' ||
        live?['id'] == openedDesktopMeeting) {
      return;
    }
    final id = live!['id'] as String;
    openedDesktopMeeting = id;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted &&
          model.live?['id'] == id &&
          model.live?['state'] != 'ended' &&
          model.viewedMeetingId != id) {
        openMeeting(id);
      }
    });
  }

  @override
  void dispose() {
    model.removeListener(openDesktopRecording);
    super.dispose();
  }

  void openMeeting(String id) => Navigator.push(
    context,
    MaterialPageRoute(
      requestFocus: false,
      builder: (_) => MeetingPage(model: model, id: id),
    ),
  );
  Future<void> prepare() async {
    final active = model.live;
    if (active != null && active['state'] != 'ended') {
      openMeeting(active['id']);
      return;
    }
    await report(context, () async {
      Map<String, dynamic> options = {};
      if (model.desktop != null && model.connected) {
        try {
          options = Map<String, dynamic>.from(
            await model.desktop!.call('GET', '/options'),
          );
        } catch (_) {
          /* 电脑不可达时仍可准备本地录音。 */
        }
      }
      if (!mounted) return;
      final settings = await Navigator.push<Map<String, dynamic>>(
        context,
        MaterialPageRoute(
          requestFocus: false,
          builder: (_) => PrepareMeetingPage(
            options: options,
            computer: model.desktop?.name ?? '',
          ),
        ),
      );
      if (settings == null || !mounted) return;
      final id = await model.start(
        settings.remove('title'),
        offline: settings.remove('offline') == true,
        settings: settings,
      );
      if (mounted) openMeeting(id);
    });
  }

  Future<void> deleteRecord(Map<String, dynamic> m) async {
    await deleteLocalMeeting(context, model, m['id']);
  }

  Future<void> meetingMenu(Map<String, dynamic> m) async {
    final ready = m['state'] == 'ended' && m['finished'] == true;
    final online =
        ready &&
        m['remoteDeleted'] != true &&
        m['desktopCapture'] != true &&
        model.connected &&
        m['computer'] == model.desktop?.fingerprint;
    final processing = const {
      'running',
      'queued',
    }.contains(m['snapshot']?['task']?['state']);
    final action = await showModalBottomSheet<String>(
      requestFocus: false,
      context: context,
      sheetAnimationStyle: BreviaMotion.sheet(context),
      showDragHandle: true,
      isScrollControlled: true,
      constraints: BoxConstraints(
        maxHeight: MediaQuery.sizeOf(context).height * .82,
      ),
      builder: (ctx) => SafeArea(
        child: ListView(
          padding: EdgeInsets.fromLTRB(24, 0, 24, 16),
          shrinkWrap: true,
          children: [
            Padding(
              padding: const EdgeInsets.only(bottom: 16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      const BreviaGlyph(Icons.graphic_eq),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Text(
                          m['title'] ?? tr('会议'),
                          style: Theme.of(ctx).textTheme.titleLarge,
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 12),
                  Chip(
                    avatar: const Icon(Icons.schedule, size: 16),
                    label: Text(durationText(m['samples'] ?? 0)),
                  ),
                  const SizedBox(height: 4),
                  Text(
                    m['snapshot']?['task']?['state'] == 'failed'
                        ? remoteError(m['snapshot']['task']['error'] ?? '')
                        : ready
                        ? tr('会议操作')
                        : tr('结束录音并同步后可操作'),
                    style: Theme.of(ctx).textTheme.bodySmall,
                  ),
                ],
              ),
            ),
            Divider(height: 1),
            if (m['state'] == 'ended' && m['localOnly'] == true)
              ListTile(
                leading: BreviaIcon(Icons.upload_outlined),
                title: Text(tr('上传到电脑')),
                enabled: !model.busy,
                onTap: () => Navigator.pop(ctx, 'upload'),
              ),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                for (final (action, icon, label, enabled) in [
                  (
                    'summary',
                    Icons.auto_awesome,
                    '生成会议纪要',
                    ready &&
                        m['remoteDeleted'] != true &&
                        m['desktopCapture'] != true,
                  ),
                  (
                    'refine',
                    Icons.auto_fix_high_outlined,
                    '重新精修',
                    online && !processing,
                  ),
                  ('translate', Icons.translate, '翻译', online),
                  (
                    'workspace',
                    Icons.drive_file_move_outline,
                    '移动到工作区',
                    online,
                  ),
                ])
                  ActionChip(
                    avatar: BreviaIcon(icon, size: 18),
                    label: Text(tr(label)),
                    onPressed: enabled
                        ? () => Navigator.pop(ctx, action)
                        : null,
                  ),
              ],
            ),
            if (ready && !online)
              Padding(
                padding: EdgeInsets.symmetric(horizontal: 24, vertical: 8),
                child: Text(tr("连接原电脑后，可精修、翻译和移动会议。")),
              ),
            Divider(height: 1),
            ListTile(
              leading: BreviaIcon(
                Icons.delete_outline,
                color: Theme.of(ctx).colorScheme.error,
              ),
              title: Text(tr("删除本机记录")),
              enabled:
                  ready ||
                  (m['state'] == 'ended' &&
                      (m['remoteDeleted'] == true || m['localOnly'] == true)),
              onTap: () => Navigator.pop(ctx, 'delete'),
            ),
          ],
        ),
      ),
    );
    if (!mounted || action == null) return;
    if (action == 'upload') {
      await uploadRecording(context, model, m['id']);
      return;
    }
    if (action == 'delete') {
      await deleteRecord(m);
      return;
    }
    if (action == 'summary') {
      await Navigator.push<void>(
        context,
        MaterialPageRoute(
          builder: (_) => MeetingPage(
            model: model,
            id: m['id'],
            generateMinutes: !processing,
          ),
        ),
      );
      return;
    }
    if (action == 'refine') {
      await requestPhoneProcessing(context, model, m['id'], action);
      return;
    }
    await report(context, () async {
      String? selection;
      if (action == 'workspace' || action == 'translate') {
        Map<String, String> choices;
        if (action == 'workspace') {
          final options = await model.desktop!.call('GET', '/options');
          choices = {
            '': tr("未分区"),
            for (final w in options['workspaces'])
              w['id'] as String: w['name'] as String,
          };
        } else {
          choices = Map.from(_PrepareMeetingPageState.languages)
            ..remove('auto');
        }
        if (!mounted) return;
        selection = await showModalBottomSheet<String>(
          requestFocus: false,
          context: context,
          sheetAnimationStyle: BreviaMotion.sheet(context),
          showDragHandle: true,
          isScrollControlled: true,
          constraints: BoxConstraints(
            maxHeight: MediaQuery.sizeOf(context).height * .85,
          ),
          builder: (ctx) => SafeArea(
            child: ListView(
              padding: EdgeInsets.fromLTRB(24, 0, 24, 16),
              shrinkWrap: true,
              children: [
                ListTile(
                  title: Text(
                    action == 'workspace' ? tr("移动到工作区") : tr("选择翻译语言"),
                  ),
                  subtitle: action == 'translate'
                      ? Text(tr("使用电脑上的翻译模型处理字幕"))
                      : null,
                ),
                for (final entry in choices.entries)
                  ListTile(
                    title: Text(entry.value),
                    onTap: () => Navigator.pop(ctx, entry.key),
                  ),
              ],
            ),
          ),
        );
        if (selection == null || !mounted) return;
      }
      await model.meetingAction(
        m['id'],
        action,
        workspace: selection == '' ? null : selection,
        target: selection,
      );
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(action == 'workspace' ? tr("已移动会议") : tr("已提交到电脑处理")),
          ),
        );
      }
    });
  }

  void openConnection() => Navigator.push(
    context,
    MaterialPageRoute<void>(
      builder: (_) => Scaffold(
        appBar: AppBar(),
        body: SafeArea(child: ConnectionPage(model: model)),
      ),
    ),
  );

  Widget notesLibrary() {
    final records = model.meetings
        .where((m) => model.notesFor(m).trim().isNotEmpty)
        .toList();
    return ListView.builder(
      padding: const EdgeInsets.fromLTRB(20, 20, 20, 24),
      itemCount: records.length + 1,
      itemBuilder: (context, index) {
        if (index == 0) {
          return Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(tr('笔记'), style: Theme.of(context).textTheme.headlineLarge),
              const SizedBox(height: 24),
              if (records.isEmpty)
                Center(
                  child: Padding(
                    padding: const EdgeInsets.symmetric(vertical: 72),
                    child: Column(
                      children: [
                        const BreviaIcon(Icons.note_outlined, size: 32),
                        const SizedBox(height: 16),
                        Text(
                          tr('暂无笔记'),
                          style: Theme.of(context).textTheme.bodySmall,
                        ),
                      ],
                    ),
                  ),
                ),
            ],
          );
        }
        final meeting = records[index - 1];
        return Column(
          children: [
            ListTile(
              contentPadding: const EdgeInsets.symmetric(vertical: 8),

              title: Text(meeting['title']?.toString() ?? tr('会议')),
              subtitle: ClipRect(
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxHeight: 72),
                  child: MarkdownBody(
                    data: model.notesFor(meeting),
                    sizedImageBuilder: (img) => Text(img.alt ?? tr('图片')),
                  ),
                ),
              ),
              trailing: const BreviaIcon(Icons.chevron_right),
              onTap: () => Navigator.push(
                context,
                MaterialPageRoute<void>(
                  builder: (_) => MeetingPage(
                    model: model,
                    id: meeting['id'] as String,
                    initialTab: 1,
                  ),
                ),
              ),
            ),
            const Divider(height: 1),
          ],
        );
      },
    );
  }

  Widget library() {
    final theme = Theme.of(context);
    final computer = model.desktop;
    final filter = query.trim().toLowerCase();
    final onComputer = desktopLibrary && computer != null;
    final ongoing = <Map<String, dynamic>>[];
    final archive = <Map<String, dynamic>>[];
    if (onComputer || model.connected) {
      for (final m in model.desktopMeetings) {
        if (filter.isNotEmpty &&
            !"${m['title'] ?? ''}".toLowerCase().contains(filter)) {
          continue;
        }
        if (m['state'] == 'recording' || m['state'] == 'paused') {
          if (model.connected) ongoing.add(m);
        } else if (onComputer) {
          archive.add(m);
        }
      }
    }
    // 普通浏览不必为每场会议读取笔记并拼接搜索文本。
    final records = onComputer
        ? archive
        : filter.isEmpty
        ? model.meetings
        : model.meetings
              .where(
                (m) => "${m['title']} ${model.notesFor(m)}"
                    .toLowerCase()
                    .contains(filter),
              )
              .toList();
    void openRemote(Map m) => Navigator.push(
      context,
      MaterialPageRoute<void>(
        builder: (_) => DesktopMeetingPage(model: model, id: m['id'] as String),
      ),
    );
    DateTime? recordDate(Map m) {
      final value = m[onComputer ? 'created_at' : 'created'];
      if (value is num) {
        return DateTime.fromMillisecondsSinceEpoch(
          value.toInt() * (value < 100000000000 ? 1000 : 1),
        ).toLocal();
      }
      return DateTime.tryParse(value?.toString() ?? '')?.toLocal();
    }

    String dayLabel(DateTime date) {
      final today = DateUtils.dateOnly(DateTime.now());
      if (DateUtils.isSameDay(date, today)) return tr('今天');
      if (DateUtils.isSameDay(
        date,
        DateTime(today.year, today.month, today.day - 1),
      )) {
        return tr('昨天');
      }
      return MaterialLocalizations.of(context).formatShortDate(date);
    }

    return RefreshIndicator(
      onRefresh: model.refresh,
      child: CustomScrollView(
        key: const PageStorageKey('mobile-library'),
        physics: const AlwaysScrollableScrollPhysics(),
        slivers: [
          SliverPadding(
            padding: const EdgeInsets.fromLTRB(20, 12, 20, 0),
            sliver: SliverList.list(
              children: [
                OverflowBar(
                  alignment: computer == null
                      ? MainAxisAlignment.end
                      : MainAxisAlignment.spaceBetween,
                  overflowAlignment: OverflowBarAlignment.end,
                  overflowSpacing: 8,
                  children: [
                    if (computer != null)
                      Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          for (final (selected, icon, label) in [
                            (false, Icons.phone_iphone_outlined, '本机会议'),
                            (true, Icons.laptop_outlined, '电脑会议'),
                          ])
                            Padding(
                              padding: const EdgeInsetsDirectional.only(end: 4),
                              child: IconButton.filledTonal(
                                tooltip: tr(label),
                                isSelected: onComputer == selected,
                                style: IconButton.styleFrom(
                                  backgroundColor: onComputer == selected
                                      ? theme.colorScheme.inverseSurface
                                      : theme.colorScheme.surfaceContainerLow,
                                  foregroundColor: onComputer == selected
                                      ? theme.colorScheme.onInverseSurface
                                      : theme.colorScheme.onSurfaceVariant,
                                ),
                                icon: Icon(icon, size: 20),
                                onPressed: () =>
                                    setState(() => desktopLibrary = selected),
                              ),
                            ),
                        ],
                      ),
                    Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        IconButton(
                          tooltip: tr(searching ? '关闭' : '搜索会议'),
                          icon: BreviaIcon(
                            searching ? Icons.close : Icons.search,
                          ),
                          onPressed: () => setState(() {
                            searching = !searching;
                            if (!searching) query = '';
                          }),
                        ),
                        if (!searching &&
                            (model.live == null ||
                                model.live?['state'] == 'ended'))
                          Flexible(
                            child: FilledButton.icon(
                              onPressed: model.busy ? null : prepare,
                              icon: const Icon(Icons.mic_none, size: 18),
                              label: Text(
                                model.busy ? tr('正在准备…') : tr('新建录音'),
                                maxLines: 2,
                                overflow: TextOverflow.ellipsis,
                              ),
                            ),
                          ),
                      ],
                    ),
                  ],
                ),
                AnimatedSize(
                  duration: BreviaMotion.duration(context, BreviaMotion.state),
                  alignment: Alignment.topCenter,
                  child: searching
                      ? Padding(
                          padding: const EdgeInsets.only(top: 12),
                          child: TextFormField(
                            initialValue: query,
                            autofocus: true,
                            onChanged: (value) => setState(() => query = value),
                            decoration: InputDecoration(
                              hintText: tr('搜索会议'),
                              prefixIcon: const BreviaIcon(Icons.search),
                            ),
                          ),
                        )
                      : const SizedBox.shrink(),
                ),
                const SizedBox(height: 16),
                Padding(
                  padding: EdgeInsets.zero,
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      if (ongoing.isNotEmpty) ...[
                        const Divider(height: 1),
                        for (final m in ongoing)
                          ListTile(
                            leading: const BreviaIcon(
                              Icons.graphic_eq,
                              size: 22,
                            ),
                            title: Text(
                              m['title']?.toString() ?? tr('会议'),
                              maxLines: 2,
                              overflow: TextOverflow.ellipsis,
                            ),
                            subtitle: Text(
                              tr(m['state'] == 'paused' ? '录音已暂停' : '正在录音'),
                            ),
                            trailing: const BreviaIcon(
                              Icons.chevron_right,
                              size: 18,
                            ),
                            onTap: () => openRemote(m),
                          ),
                      ],
                    ],
                  ),
                ),
                const SizedBox(height: 8),
              ],
            ),
          ),
          if (records.isEmpty)
            SliverToBoxAdapter(
              child: Padding(
                padding: const EdgeInsets.symmetric(
                  horizontal: 24,
                  vertical: 32,
                ),
                child: Text(
                  tr(
                    filter.isNotEmpty
                        ? '没有找到会议'
                        : onComputer
                        ? '暂无共享会议'
                        : '还没有会议记录',
                  ),
                  textAlign: TextAlign.center,
                  style: theme.textTheme.bodySmall,
                ),
              ),
            )
          else
            SliverPadding(
              padding: const EdgeInsets.fromLTRB(20, 0, 20, 24),
              sliver: SliverList.builder(
                itemCount: records.length,
                itemBuilder: (context, i) {
                  final m = records[i];
                  final date = recordDate(m);
                  final task = m['snapshot']?['task'];
                  final state = m['state'];
                  final label = onComputer
                      ? null
                      : m['remoteDeleted'] == true
                      ? tr('会议已在电脑永久删除')
                      : task?['state'] == 'running'
                      ? tr('电脑处理中')
                      : task?['state'] == 'failed'
                      ? tr('处理失败 · 长按重试')
                      : state == 'recording'
                      ? tr('正在录音')
                      : state != 'ended'
                      ? tr('未完成 · 点此恢复')
                      : m['localOnly'] == true
                      ? tr('仅保存在手机')
                      : hasUnsyncedHighlights(m)
                      ? tr('重点未同步')
                      : m['finished'] == true
                      ? tr('已同步')
                      : tr('等待补传或电脑处理');
                  final duration = onComputer
                      ? durationText(
                          ((m['duration_ms'] as num? ?? 0) * 16).round(),
                        )
                      : durationText(m['samples'] ?? 0);
                  final row = ListTile(
                    tileColor: theme.colorScheme.surfaceContainerLow,
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(22),
                    ),
                    contentPadding: const EdgeInsets.fromLTRB(16, 4, 8, 4),
                    title: Text(
                      m['title']?.toString() ?? tr('会议'),
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                    ),
                    subtitle: Text(
                      [
                        if (date != null)
                          MaterialLocalizations.of(
                            context,
                          ).formatTimeOfDay(TimeOfDay.fromDateTime(date)),
                        duration,
                        ?label,
                      ].join(' · '),
                    ),
                    trailing: onComputer
                        ? const BreviaIcon(Icons.chevron_right, size: 16)
                        : IconButton(
                            tooltip: tr('会议操作'),
                            icon: const Icon(Icons.more_horiz),
                            onPressed: () => meetingMenu(m),
                          ),
                    onTap: () =>
                        onComputer ? openRemote(m) : openMeeting(m['id']),
                    onLongPress: onComputer
                        ? null
                        : () {
                            HapticFeedback.selectionClick();
                            meetingMenu(m);
                          },
                  );
                  return Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      if (date != null &&
                          (i == 0 ||
                              !DateUtils.isSameDay(
                                date,
                                recordDate(records[i - 1]),
                              )))
                        Padding(
                          padding: const EdgeInsets.fromLTRB(3, 12, 3, 4),
                          child: Text(
                            dayLabel(date),
                            style: theme.textTheme.bodySmall,
                          ),
                        ),
                      if (onComputer)
                        Material(color: Colors.transparent, child: row)
                      else
                        SwipeDelete(
                          key: ValueKey(m['id']),
                          enabled:
                              m['finished'] == true ||
                              (state == 'ended' &&
                                  (m['remoteDeleted'] == true ||
                                      m['localOnly'] == true)),
                          onDelete: () => deleteRecord(m),
                          child: Material(
                            color: Colors.transparent,
                            child: row,
                          ),
                        ),
                      const SizedBox(height: 10),
                    ],
                  );
                },
              ),
            ),
          const SliverToBoxAdapter(child: SizedBox(height: 16)),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) => AnimatedBuilder(
    animation: model,
    builder: (_, _) => PopScope(
      canPop: tab == 0,
      onPopInvokedWithResult: (didPop, result) {
        if (!didPop && tab != 0) setState(() => tab = 0);
      },
      child: Scaffold(
        appBar: AppBar(
          centerTitle: false,
          titleSpacing: 20,
          toolbarHeight: 48,
          title: Align(
            alignment: AlignmentDirectional.centerStart,
            child: breviaLogo(size: 28),
          ),
          bottom: PreferredSize(
            preferredSize: const Size.fromHeight(40),
            child: Align(
              alignment: AlignmentDirectional.centerStart,
              child: Padding(
                padding: const EdgeInsets.fromLTRB(20, 0, 20, 4),
                child: TextButton.icon(
                  onPressed: openConnection,
                  style: TextButton.styleFrom(
                    minimumSize: const Size(48, 32),
                    padding: const EdgeInsets.symmetric(
                      horizontal: 10,
                      vertical: 4,
                    ),
                    backgroundColor: Theme.of(
                      context,
                    ).colorScheme.surfaceContainerLow,
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(10),
                    ),
                  ),
                  icon: Icon(
                    model.connected ? Icons.link : Icons.link_off,
                    size: 16,
                  ),
                  label: Tooltip(
                    message: tr('连接电脑'),
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Container(
                          width: 5,
                          height: 5,
                          decoration: BoxDecoration(
                            shape: BoxShape.circle,
                            color:
                                (model.connected
                                        ? DeviceLinkPhase.online
                                        : DeviceLinkPhase.offline)
                                    .ink(context),
                          ),
                        ),
                        const SizedBox(width: 6),
                        Flexible(
                          child: Text(
                            tr(
                              model.desktop == null
                                  ? '连接电脑'
                                  : model.connected
                                  ? '已连接'
                                  : '离线',
                            ),
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: Theme.of(context).textTheme.bodySmall,
                          ),
                        ),
                        const SizedBox(width: 4),
                        const Icon(Icons.chevron_right, size: 14),
                      ],
                    ),
                  ),
                ),
              ),
            ),
          ),
        ),
        extendBody: true,
        bottomNavigationBar: SafeArea(
          top: false,
          minimum: const EdgeInsets.fromLTRB(20, 8, 20, 12),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              if (model.live != null && model.live?['state'] != 'ended')
                Padding(
                  padding: const EdgeInsets.only(bottom: 8),
                  child: RecordingReturnBar(
                    meeting: model.live!,
                    onTap: () => openMeeting(model.live!['id']),
                  ),
                ),
              Center(
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 360),
                  child: DecoratedBox(
                    decoration: BoxDecoration(
                      color: Theme.of(context).colorScheme.surfaceContainerLow,
                      borderRadius: BorderRadius.circular(100),
                      border: Border.all(
                        color: Theme.of(context).colorScheme.outlineVariant,
                      ),
                      boxShadow: [
                        BoxShadow(
                          color: Colors.black.withValues(alpha: .08),
                          blurRadius: 20,
                          offset: const Offset(0, 5),
                        ),
                      ],
                    ),
                    child: Padding(
                      padding: const EdgeInsets.all(6),
                      child: Row(
                        children: [
                          for (final (index, icon, label) in [
                            (0, Icons.graphic_eq, '会议'),
                            (1, Icons.edit_note, '笔记'),
                            (2, Icons.tune, '设置'),
                          ])
                            Expanded(
                              child: Semantics(
                                selected: tab == index,
                                child: AnimatedContainer(
                                  duration: BreviaMotion.duration(
                                    context,
                                    BreviaMotion.state,
                                  ),
                                  curve: BreviaMotion.out,
                                  decoration: BoxDecoration(
                                    color: tab == index
                                        ? Theme.of(
                                            context,
                                          ).colorScheme.inverseSurface
                                        : Colors.transparent,
                                    borderRadius: BorderRadius.circular(100),
                                  ),
                                  child: TextButton(
                                    onPressed: () =>
                                        setState(() => tab = index),
                                    style: TextButton.styleFrom(
                                      foregroundColor: tab == index
                                          ? Theme.of(
                                              context,
                                            ).colorScheme.onInverseSurface
                                          : Theme.of(
                                              context,
                                            ).colorScheme.onSurfaceVariant,
                                      padding: const EdgeInsets.symmetric(
                                        horizontal: 8,
                                        vertical: 8,
                                      ),
                                      shape: const StadiumBorder(),
                                    ),
                                    child: Tooltip(
                                      message: tr(label),
                                      child: Column(
                                        mainAxisSize: MainAxisSize.min,
                                        children: [
                                          Icon(icon, size: 22),
                                          const SizedBox(height: 3),
                                          Text(
                                            tr(label),
                                            maxLines: 1,
                                            overflow: TextOverflow.ellipsis,
                                            style: const TextStyle(
                                              fontSize: 12,
                                              fontWeight: FontWeight.w600,
                                            ),
                                          ),
                                        ],
                                      ),
                                    ),
                                  ),
                                ),
                              ),
                            ),
                        ],
                      ),
                    ),
                  ),
                ),
              ),
            ],
          ),
        ),
        body: SafeArea(
          child: AnimatedSwitcher(
            duration: BreviaMotion.duration(context, BreviaMotion.state),
            reverseDuration: BreviaMotion.duration(
              context,
              BreviaMotion.feedback,
            ),
            switchInCurve: BreviaMotion.out,
            switchOutCurve: BreviaMotion.into,
            layoutBuilder: breviaPageLayout,
            child: KeyedSubtree(
              key: ValueKey(tab),
              child: tab == 0
                  ? library()
                  : tab == 1
                  ? notesLibrary()
                  : SettingsPage(model: model),
            ),
          ),
        ),
      ),
    ),
  );
}

Future<bool> connectPairedComputer(
  BuildContext context,
  AppModel model,
  DesktopConnection candidate,
) async {
  try {
    await model.connect(candidate);
  } on UnsyncedDesktopDraftsException {
    if (!context.mounted) return false;
    final discard = await confirmMobileAction(
      context,
      tr('更换配对电脑？'),
      tr('此手机上原电脑的共享会议和未同步笔记将被移除。手机录音会保留。'),
      tr('更换电脑'),
      danger: true,
    );
    if (!discard || !context.mounted) return false;
    await model.connect(candidate, discardSharedDrafts: true);
  }
  return true;
}

class ConnectionPage extends StatefulWidget {
  final AppModel model;
  final VoidCallback? onConnected;
  final bool initialScan;
  final Widget? camera;
  const ConnectionPage({
    super.key,
    required this.model,
    this.onConnected,
    this.initialScan = false,
    this.camera,
  });
  @override
  State<ConnectionPage> createState() => _ConnectionPageState();
}

class _ConnectionPageState extends State<ConnectionPage> {
  final address = TextEditingController();
  final pin = TextEditingController();
  final cameraKey = GlobalKey<_ScannerPageState>();
  bool loading = false, manual = false;
  String? verification, result;

  @override
  void initState() {
    super.initState();
  }

  Future<void> pair({Map<String, dynamic>? qr}) async {
    final model = widget.model;
    DesktopConnection? provisional;
    setState(() {
      loading = true;
      result = null;
      verification = null;
    });
    try {
      final endpoint = DesktopConnection.endpoint(
        qr?['address'] ?? address.text.trim(),
      );
      final expected = qr?['fingerprint'] as String? ?? '';
      if (qr != null &&
          (qr['v'] != 1 || !RegExp(r'^[a-f0-9]{64}$').hasMatch(expected))) {
        throw FormatException(tr("不是有效的 Brevia 配对码"));
      }
      final previous = widget.model.desktop;
      if (previous != null) {
        try {
          await widget.model.updateAddress(endpoint.toString());
          if (mounted) {
            setState(() {
              manual = false;
              pin.clear();
              result = tr("已恢复连接 {0}", [previous.name]);
            });
            widget.onConnected?.call();
          }
          return;
        } catch (_) {
          if (widget.model.meetings.any(
            (m) =>
                m['localOnly'] != true &&
                m['finished'] != true &&
                m['remoteDeleted'] != true,
          )) {
            throw StateError(tr("请确认地址属于原电脑且连接服务已打开。未完成补传前不能更换电脑。"));
          }
        }
      }
      final candidate = provisional = DesktopConnection(
        address: endpoint.toString(),
        fingerprint: expected,
      );
      final identity = await candidate.call('GET', '/identity');
      if (identity['v'] != 1) throw FormatException(tr("电脑版协议不兼容"));
      final nonce = Uuid().v4().replaceAll('-', '');
      if (!mounted) return;
      setState(
        () => verification = sha256
            .convert(utf8.encode('${candidate.fingerprint}:$nonce'))
            .toString()
            .substring(0, 8)
            .toUpperCase(),
      );
      final response = await candidate.call('POST', '/pair', {
        'name': Platform.isIOS ? 'iPhone' : 'Android',
        'nonce': nonce,
        'code': qr?['secret'] ?? pin.text.trim(),
      });
      candidate.token = response['token'];
      candidate.name = response['name'];
      if (!mounted) return;
      if (!await connectPairedComputer(context, model, candidate)) {
        if (mounted) setState(() => verification = null);
        return;
      }
      if (mounted && widget.onConnected != null) {
        widget.onConnected!();
        return;
      }
      if (mounted) {
        setState(() {
          manual = false;
          pin.clear();
          result = null;
          verification = null;
        });
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          result = e.toString();
          verification = null;
          loading = false;
        });
        if (mobileErrorKind(e) == MobileErrorKind.pairingUnavailable) {
          await Navigator.push(
            context,
            MaterialPageRoute(
              requestFocus: false,
              builder: (ctx) => MobileRecoveryPage(
                kind: MobileErrorKind.pairingUnavailable,
                onPrimary: () {
                  Navigator.pop(ctx);
                  scan();
                },
                onSecondary: () {
                  setState(() {
                    manual = true;
                    pin.clear();
                    result = null;
                  });
                  Navigator.pop(ctx);
                },
              ),
            ),
          );
        }
      }
    } finally {
      if (!identical(model.desktop, provisional)) await provisional?.dispose();
      if (mounted) setState(() => loading = false);
    }
  }

  Future<void> scan() async {
    final raw = await Navigator.push<String>(
      context,
      MaterialPageRoute(requestFocus: false, builder: (_) => ScannerPage()),
    );
    if (raw == null || !mounted) return;
    if (raw == 'manual') {
      setState(() => manual = true);
      return;
    }
    await report(context, () async {
      await pair(qr: Map<String, dynamic>.from(jsonDecode(raw)));
    });
  }

  @override
  void dispose() {
    address.dispose();
    pin.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => AnimatedBuilder(
    animation: widget.model,
    builder: (context, _) => connectionBody(context),
  );

  Widget connectionBody(BuildContext context) {
    final model = widget.model;
    final computer = model.desktop;
    final waiting = loading && verification != null;
    final theme = Theme.of(context);
    Future<void> help() async {
      await cameraKey.currentState?.scanner?.stop();
      if (!context.mounted) return;
      await Navigator.push(
        context,
        MaterialPageRoute<void>(
          builder: (_) => ConnectionHelpPage(model: model),
        ),
      );
      if (mounted) await cameraKey.currentState?.scanner?.start();
    }

    void enterManual([String? endpoint]) => setState(() {
      if (endpoint != null) address.text = endpoint;
      result = null;
      manual = true;
    });
    final nearby = model.nearby.entries.toList();
    return SingleChildScrollView(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(20, 18, 20, 24),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                if (waiting) ...[
                  DeviceLinkHeader(
                    phase: DeviceLinkPhase.verify,
                    title: tr('请在电脑上允许连接'),
                    status: tr('仅在校验码一致时允许连接'),
                  ),
                  Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      const SizedBox(height: 18),
                      Text(
                        tr('校验码'),
                        style: theme.textTheme.bodySmall,
                        textAlign: TextAlign.center,
                      ),
                      const SizedBox(height: 4),
                      SelectableText(
                        verification!,
                        textAlign: TextAlign.center,
                        style: theme.textTheme.headlineLarge?.copyWith(
                          letterSpacing: 3,
                        ),
                      ),
                      const SizedBox(height: 12),
                    ],
                  ),
                ] else if (manual) ...[
                  DeviceLinkHeader(
                    phase: DeviceLinkPhase.pair,
                    title: tr('手动连接'),
                    status: tr('首次配对需同一 Wi-Fi'),
                  ),
                  const SizedBox(height: 16),
                  Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Text(tr('电脑的局域网地址'), style: theme.textTheme.titleSmall),
                      const SizedBox(height: 8),
                      TextField(
                        controller: address,
                        textInputAction: TextInputAction.next,
                        keyboardType: TextInputType.url,
                        autocorrect: false,
                        onChanged: (_) => setState(() {}),
                        decoration: const InputDecoration(
                          hintText: 'https://192.168.1.24:43187',
                        ),
                      ),
                      const SizedBox(height: 16),
                      Text(tr('6 位配对码'), style: theme.textTheme.titleSmall),
                      const SizedBox(height: 8),
                      TextField(
                        controller: pin,
                        keyboardType: TextInputType.number,
                        maxLength: 6,
                        inputFormatters: [
                          FilteringTextInputFormatter.digitsOnly,
                        ],
                        autofillHints: const [AutofillHints.oneTimeCode],
                        decoration: const InputDecoration(
                          hintText: '000000',
                          counterText: '',
                        ),
                        style: theme.textTheme.titleLarge?.copyWith(
                          letterSpacing: 5,
                        ),
                        onChanged: (_) => setState(() {}),
                      ),
                      const SizedBox(height: 18),
                      FilledButton(
                        onPressed:
                            loading ||
                                address.text.trim().isEmpty ||
                                pin.text.length != 6
                            ? null
                            : () => pair(),
                        child: Text(tr(loading ? '连接中…' : '连接电脑')),
                      ),
                    ],
                  ),
                  TextButton(
                    onPressed: loading ? null : scan,
                    child: Text(tr('改用扫码连接')),
                  ),
                ] else if (computer == null) ...[
                  Text(tr('扫描电脑二维码'), style: theme.textTheme.headlineSmall),
                  const SizedBox(height: 8),
                  Text(
                    tr('在电脑 Brevia 中打开「设备连接 → 连接新设备」。'),
                    style: theme.textTheme.bodySmall,
                  ),
                  const SizedBox(height: 20),
                  SizedBox(
                    height: 260,
                    child: ScannerPage(
                      key: cameraKey,
                      camera: widget.camera,
                      embedded: true,
                      onResult: (raw) async {
                        if (raw == 'manual') {
                          enterManual();
                          return;
                        }
                        try {
                          await pair(
                            qr: Map<String, dynamic>.from(jsonDecode(raw)),
                          );
                        } catch (error) {
                          if (mounted) {
                            setState(
                              () => result = remoteError(error.toString()),
                            );
                          }
                        }
                      },
                    ),
                  ),
                  const SizedBox(height: 12),
                  TextButton.icon(
                    icon: const BreviaIcon(Icons.dialpad_outlined),
                    label: Text(tr('输入配对码')),
                    onPressed: loading ? null : () => enterManual(),
                  ),
                  const SizedBox(height: 16),
                  for (final entry in nearby)
                    ListTile(
                      leading: const BreviaGlyph(Icons.laptop_outlined),
                      title: Text(entry.value),
                      trailing: const BreviaIcon(Icons.chevron_right, size: 18),
                      onTap: loading ? null : () => enterManual(entry.key),
                    ),
                ] else ...[
                  DeviceLinkHeader(
                    title: computer.name,
                    status: tr(model.connected ? '已连接' : '离线 · 已保留信任'),
                    phase: model.connected
                        ? DeviceLinkPhase.online
                        : DeviceLinkPhase.offline,
                    states: [tr('已连接'), tr('离线 · 已保留信任')],
                  ),
                  Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      if (model.desktopMicrophoneSelected) ...[
                        const Divider(),
                        Text(
                          tr(
                            model.capturePreview != null
                                ? '已准备作为电脑麦克风'
                                : '等待电脑开始录音',
                          ),
                          style: theme.textTheme.titleMedium,
                        ),
                        const SizedBox(height: 8),
                        Text(
                          tr(
                            model.capturePreview != null
                                ? '试音中，不保存录音'
                                : '尚未开始录音',
                          ),
                          style: theme.textTheme.bodySmall,
                        ),
                        const SizedBox(height: 12),
                        ValueListenableBuilder<double>(
                          valueListenable: model.inputLevel,
                          builder: (_, value, _) =>
                              MicrophoneLevel(level: value),
                        ),
                      ],
                    ],
                  ),
                  const SizedBox(height: 20),
                  BreviaPanel(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 14,
                      vertical: 3,
                    ),
                    child: Column(
                      children: [
                        ListTile(
                          leading: const BreviaIcon(Icons.sync),
                          title: Text(tr('自动重连')),
                          subtitle: Text(tr('录音期间断线后保留并补传')),
                          trailing: const BreviaIcon(Icons.check, size: 18),
                        ),
                        ListTile(
                          leading: const BreviaIcon(Icons.qr_code_scanner),
                          title: Text(tr('重新扫码连接')),
                          trailing: const BreviaIcon(
                            Icons.chevron_right,
                            size: 18,
                          ),
                          onTap: loading ? null : scan,
                        ),
                        ListTile(
                          leading: const BreviaIcon(Icons.edit_outlined),
                          title: Text(tr('更新电脑地址')),
                          trailing: const BreviaIcon(
                            Icons.chevron_right,
                            size: 18,
                          ),
                          onTap: () => Navigator.push(
                            context,
                            MaterialPageRoute<void>(
                              builder: (_) =>
                                  UpdateComputerAddressPage(model: model),
                            ),
                          ),
                        ),
                        ListTile(
                          leading: const BreviaIcon(Icons.help_outline),
                          title: Text(tr('连接帮助')),
                          trailing: const BreviaIcon(
                            Icons.chevron_right,
                            size: 18,
                          ),
                          onTap: help,
                        ),
                      ],
                    ),
                  ),
                ],
                if (result != null)
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 12),
                    child: Semantics(
                      liveRegion: true,
                      child: Text(result!, style: theme.textTheme.bodySmall),
                    ),
                  ),
                if (!waiting && (computer == null || manual))
                  BreviaPanel(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 14,
                      vertical: 3,
                    ),
                    child: ListTile(
                      leading: const BreviaIcon(Icons.help_outline),
                      title: Text(tr('连接帮助')),
                      trailing: const BreviaIcon(Icons.chevron_right, size: 18),
                      onTap: help,
                    ),
                  ),
                if (computer != null && !waiting && !manual)
                  TextButton(
                    onPressed: loading
                        ? null
                        : () async {
                            final confirmed = await confirmMobileAction(
                              context,
                              tr('取消信任这台电脑？'),
                              tr('此手机上原电脑的共享会议和未同步笔记将被移除。手机录音会保留。'),
                              tr('取消信任此电脑'),
                              danger: true,
                            );
                            if (confirmed && context.mounted) {
                              await report(context, model.forget);
                            }
                          },
                    child: Text(
                      tr('取消信任此电脑'),
                      style: TextStyle(color: theme.colorScheme.error),
                    ),
                  ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class UpdateComputerAddressPage extends StatefulWidget {
  final AppModel model;
  const UpdateComputerAddressPage({super.key, required this.model});
  @override
  State<UpdateComputerAddressPage> createState() =>
      _UpdateComputerAddressPageState();
}

class _UpdateComputerAddressPageState extends State<UpdateComputerAddressPage> {
  late String address = widget.model.desktop!.address;
  bool saving = false;
  Future<void> save() async {
    if (saving) return;
    setState(() => saving = true);
    try {
      await report(context, () async {
        await widget.model.updateAddress(address.trim());
        if (mounted) Navigator.pop(context);
      }, model: widget.model);
    } finally {
      if (mounted) setState(() => saving = false);
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(
      actions: [
        TextButton(
          onPressed: saving ? null : () => Navigator.pop(context),
          child: Text(tr('取消')),
        ),
      ],
    ),
    body: SafeArea(
      child: ListView(
        padding: EdgeInsets.all(24),
        children: [
          Text(tr('更新电脑地址'), style: Theme.of(context).textTheme.headlineSmall),
          SizedBox(height: 12),
          Text(
            tr('电脑的局域网地址变化后，可在此更新并重新连接。'),
            style: Theme.of(context).textTheme.bodySmall,
          ),
          SizedBox(height: 28),
          Container(
            decoration: BoxDecoration(
              color: Theme.of(context).colorScheme.surfaceContainerLowest,
              borderRadius: BorderRadius.circular(24),
            ),
            child: ListTile(
              contentPadding: EdgeInsets.all(16),
              minVerticalPadding: 8,
              leading: BreviaIcon(Icons.laptop_outlined),
              title: Text(widget.model.desktop!.name),
              subtitle: Text(widget.model.desktop!.address),
            ),
          ),
          SizedBox(height: 28),
          Text(tr('新的局域网地址')),
          SizedBox(height: 8),
          TextFormField(
            initialValue: address,
            onChanged: (value) => address = value,
            keyboardType: TextInputType.url,
            autocorrect: false,
            enabled: !saving,
          ),
          SizedBox(height: 24),
          Container(
            padding: EdgeInsets.all(16),
            decoration: BoxDecoration(
              color: Theme.of(context).colorScheme.surfaceContainerLowest,
              borderRadius: BorderRadius.circular(24),
            ),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                BreviaIcon(Icons.info_outline, size: 20),
                SizedBox(width: 12),
                Expanded(
                  child: Text(
                    tr('更新地址不会更改已保存的会议。'),
                    style: Theme.of(context).textTheme.bodySmall,
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    ),
    bottomNavigationBar: SafeArea(
      top: false,
      child: Padding(
        padding: EdgeInsets.all(24),
        child: FilledButton(
          onPressed: saving ? null : save,
          child: Text(tr(saving ? '连接中…' : '保存并连接')),
        ),
      ),
    ),
  );
}

class ConnectionHelpPage extends StatelessWidget {
  final AppModel model;
  const ConnectionHelpPage({super.key, required this.model});
  @override
  Widget build(BuildContext context) => AnimatedBuilder(
    animation: model,
    builder: (_, _) => Scaffold(
      appBar: AppBar(),
      body: SafeArea(
        child: ListView(
          padding: EdgeInsets.all(24),
          children: [
            Text(tr('连接帮助'), style: Theme.of(context).textTheme.headlineSmall),
            SizedBox(height: 12),
            Text(
              tr('无法连接电脑时，请检查以下项目。'),
              style: Theme.of(context).textTheme.bodySmall,
            ),
            SizedBox(height: 24),
            for (final (index, item) in [
              ('手机与电脑在同一局域网', '首次配对需同一 Wi-Fi'),
              ('电脑已开启局域网权限', '在电脑系统设置中允许 Brevia 访问局域网。'),
              ('电脑 Brevia 已开启', '在电脑「设备连接」中开启手机连接服务。'),
              ('防火墙允许连接', '请允许 Brevia 在本地网络中通信。'),
            ].indexed) ...[
              ListTile(
                minVerticalPadding: 12,
                leading: BreviaIcon(
                  [
                    Icons.wifi,
                    Icons.lock_outline,
                    Icons.laptop_outlined,
                    Icons.shield_outlined,
                  ][index],
                ),
                title: Text(tr(item.$1)),
                subtitle: Text(tr(item.$2)),
              ),
              Divider(height: 1),
            ],
            SizedBox(height: 24),
            Container(
              padding: EdgeInsets.all(16),
              decoration: BoxDecoration(
                color: Theme.of(context).colorScheme.surfaceContainerLowest,
                borderRadius: BorderRadius.circular(24),
              ),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  BreviaIcon(Icons.info_outline, size: 20),
                  SizedBox(width: 12),
                  Expanded(
                    child: Text(
                      tr('访客 Wi-Fi 可能隔离设备，可尝试电脑热点。'),
                      style: Theme.of(context).textTheme.bodySmall,
                    ),
                  ),
                ],
              ),
            ),
            if (model.discoveryError != null) ...[
              SizedBox(height: 16),
              Text(model.discoveryError!),
            ],
          ],
        ),
      ),
      bottomNavigationBar: SafeArea(
        top: false,
        child: Padding(
          padding: EdgeInsets.all(24),
          child: FilledButton(
            onPressed: model.discovering
                ? null
                : () {
                    if (model.desktop != null) {
                      Navigator.pop(context);
                      return;
                    }
                    report(context, () async {
                      await model.stopDiscovery();
                      await model.discover();
                      if (context.mounted) Navigator.pop(context);
                    });
                  },
            child: Text(tr(model.desktop == null ? '重新查找电脑' : '返回连接')),
          ),
        ),
      ),
    ),
  );
}

class ScannerPage extends StatefulWidget {
  final Widget? camera;
  final bool embedded;
  final Future<void> Function(String)? onResult;
  const ScannerPage({
    super.key,
    this.camera,
    this.embedded = false,
    this.onResult,
  });
  @override
  State<ScannerPage> createState() => _ScannerPageState();
}

class _ScannerPageState extends State<ScannerPage> {
  bool found = false;
  MobileScannerController? scanner;
  @override
  void dispose() {
    unawaited(scanner?.dispose());
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: widget.embedded ? null : AppBar(title: Text(tr('扫描电脑二维码'))),
    body: SafeArea(
      child: Padding(
        padding: widget.embedded
            ? EdgeInsets.zero
            : const EdgeInsets.fromLTRB(24, 12, 24, 16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            if (!widget.embedded)
              Text(
                tr('在电脑 Brevia 中打开「设备连接 → 连接新设备」。'),
                style: Theme.of(context).textTheme.bodySmall,
              ),
            if (!widget.embedded) const SizedBox(height: 20),
            Expanded(
              child: ClipRRect(
                borderRadius: BorderRadius.circular(24),
                child: Theme(
                  data: Theme.of(context).brightness == Brightness.dark
                      ? Theme.of(context)
                      : breviaTheme(Brightness.dark),
                  child: Stack(
                    fit: StackFit.expand,
                    children: [
                      widget.camera ??
                          (!Platform.isIOS && !Platform.isAndroid
                              ? const ColoredBox(
                                  color: Colors.black,
                                  child: Center(
                                    child: Icon(
                                      Icons.qr_code_scanner,
                                      color: Colors.white,
                                      size: 48,
                                    ),
                                  ),
                                )
                              : MobileScanner(
                                  controller: scanner ??=
                                      MobileScannerController(),
                                  errorBuilder: (_, error) => Center(
                                    child: Padding(
                                      padding: EdgeInsets.all(24),
                                      child: Column(
                                        mainAxisSize: MainAxisSize.min,
                                        children: [
                                          Text(tr("无法使用相机。可以返回并输入配对码。")),
                                          TextButton(
                                            onPressed: openAppSettings,
                                            child: Text(tr("前往系统设置")),
                                          ),
                                        ],
                                      ),
                                    ),
                                  ),
                                  onDetect: (capture) async {
                                    if (ModalRoute.of(context)?.isCurrent !=
                                        true) {
                                      return;
                                    }
                                    for (final barcode in capture.barcodes) {
                                      final raw = barcode.rawValue;
                                      if (!found && raw != null) {
                                        try {
                                          final v = jsonDecode(raw);
                                          if (v is Map &&
                                              v['v'] == 1 &&
                                              v['secret'] is String) {
                                            found = true;
                                            if (widget.onResult != null) {
                                              await scanner?.stop();
                                              await widget.onResult!(raw);
                                              if (mounted) {
                                                found = false;
                                                await scanner?.start();
                                              }
                                            } else {
                                              Navigator.pop(context, raw);
                                            }
                                          }
                                        } catch (_) {}
                                      }
                                    }
                                  },
                                )),
                      Center(
                        child: IgnorePointer(
                          child: SizedBox.square(
                            dimension: 240,
                            child: DecoratedBox(
                              decoration: BoxDecoration(
                                border: Border.all(
                                  color: Colors.white,
                                  width: 2,
                                ),
                                borderRadius: BorderRadius.circular(24),
                              ),
                            ),
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ),
            if (!widget.embedded) const SizedBox(height: 16),
            if (!widget.embedded)
              Text(
                tr('对准电脑上的二维码，将自动识别。'),
                textAlign: TextAlign.center,
                style: Theme.of(context).textTheme.bodySmall,
              ),
            if (!widget.embedded) const SizedBox(height: 20),
            if (!widget.embedded)
              OutlinedButton(
                onPressed: () => Navigator.pop(context, 'manual'),
                child: Text(tr('改用配对码')),
              ),
          ],
        ),
      ),
    ),
  );
}

class MeetingPage extends StatefulWidget {
  final AppModel model;
  final String id;
  const MeetingPage({
    super.key,
    required this.model,
    required this.id,
    this.generateMinutes = false,
    this.initialTab,
  });
  final bool generateMinutes;
  final int? initialTab;
  @override
  State<MeetingPage> createState() => _MeetingPageState();
}

class _MeetingPageState extends State<MeetingPage> {
  bool requestingSummary = false;
  Object? shownSummaryFailure;

  Future<void> generateSummary() async {
    if (requestingSummary) return;
    setState(() => requestingSummary = true);
    try {
      await requestPhoneProcessing(context, widget.model, widget.id, 'summary');
    } finally {
      if (mounted) setState(() => requestingSummary = false);
    }
  }

  final phoneNotes = GlobalKey<_PhoneMeetingNotesState>();
  bool phoneNoteDirty = false;
  int tab = 0;
  Future<void> selectTab(int next) async {
    if (tab == next) return;
    await report(context, () async {
      if (phoneNoteDirty) await phoneNotes.currentState?.flush();
      if (mounted && !phoneNoteDirty) {
        setState(() {
          HapticFeedback.selectionClick();
          tab = next;
          compactNavigation = false;
          readingLimit = null;
        });
      }
    });
  }

  String query = '';
  final scroll = ScrollController();
  final searchFocus = FocusNode();
  // 回看时锁定倒序列表的末段，避免新字幕把正在阅读的文字推离屏幕。
  int? readingLimit;
  bool waveformCollapsed = false;
  bool compactNavigation = false;
  AudioPlayer? _player;
  AudioPlayer get player => _player ??= AudioPlayer();
  bool loadedAudio = false, loadingAudio = false;
  Map<String, dynamic> get meeting =>
      widget.model.meeting(widget.id) ?? {'title': tr("会议"), 'samples': 0};
  @override
  void initState() {
    super.initState();
    tab =
        widget.initialTab ??
        (meeting['state'] == 'ended'
            ? (meeting['localOnly'] == true ? 1 : 3)
            : 0);
    widget.model.viewedMeetingId = widget.id;
    unawaited(widget.model.loadMeetingSnapshot(widget.id));
    if (widget.generateMinutes) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) unawaited(generateSummary());
      });
    }
    scroll.addListener(() {
      if (tab == 0 &&
          scroll.positions.length == 1 &&
          !searchFocus.hasFocus &&
          scroll.position.userScrollDirection.name != 'idle') {
        final collapsed = scroll.position.userScrollDirection.name == 'reverse';
        if (collapsed != waveformCollapsed) {
          setState(() => waveformCollapsed = collapsed);
        }
      }
      if (tab != 0 ||
          scroll.positions.length != 1 ||
          widget.model.live?['id'] != widget.id ||
          widget.model.live?['state'] == 'ended') {
        return;
      }
      if (readingLimit == null && scroll.position.extentBefore >= 80) {
        final segments = meeting['snapshot']?['segments'] as List?;
        if (segments != null) setState(() => readingLimit = segments.length);
      } else if (readingLimit != null && scroll.position.extentBefore <= 1) {
        setState(() => readingLimit = null);
      }
    });
  }

  @override
  void dispose() {
    if (widget.model.viewedMeetingId == widget.id) {
      widget.model.viewedMeetingId = null;
    }
    scroll.dispose();
    searchFocus.dispose();
    unawaited(_player?.dispose());
    super.dispose();
  }

  bool ending = false;
  bool recordingCommandPending = false;
  Object? dismissedRecoveryError;

  Future<void> toggleRecording() async {
    if (recordingCommandPending || ending) return;
    setState(() => recordingCommandPending = true);
    try {
      await report(context, () async {
        final m = meeting;
        final active =
            widget.model.live?['id'] == widget.id &&
            (widget.model.serviceRunning || widget.model.engine != null);
        if (!active) {
          await widget.model.start(m['title'], existing: widget.id);
        } else {
          await widget.model.command(
            widget.id,
            m['state'] == 'recording' ? 'pause' : 'resume',
          );
        }
      });
    } finally {
      if (mounted) setState(() => recordingCommandPending = false);
    }
  }

  Future<void> end() async {
    if (ending) return;
    setState(() => ending = true);
    try {
      await report(context, () async {
        if (phoneNoteDirty) {
          final editor = phoneNotes.currentState;
          if (editor == null) {
            setState(() => tab = 1);
            return;
          }
          await editor.flush();
        }
        await widget.model.command(widget.id, 'end');
        if (mounted) {
          Navigator.pushReplacement(
            context,
            MaterialPageRoute(
              requestFocus: false,
              builder: (_) =>
                  SavedMeetingPage(model: widget.model, id: widget.id),
            ),
          );
        }
      });
    } finally {
      if (mounted) setState(() => ending = false);
    }
  }

  Future<void> mark([Map? previous]) async {
    final sample =
        (previous?['sample'] as int?) ??
        (widget.model.meeting(widget.id)?['samples'] as num?)?.toInt() ??
        0;
    var text = previous?['note'] as String? ?? '';
    final note = await showModalBottomSheet<String>(
      requestFocus: false,
      context: context,
      sheetAnimationStyle: BreviaMotion.sheet(context),
      showDragHandle: true,
      isScrollControlled: true,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, update) => SingleChildScrollView(
          padding: EdgeInsets.fromLTRB(
            24,
            16,
            24,
            MediaQuery.viewInsetsOf(ctx).bottom + 24,
          ),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                children: [
                  Expanded(
                    child: Text(
                      tr("记录重点 · {0}", [durationText(sample)]),
                      style: Theme.of(ctx).textTheme.titleLarge,
                    ),
                  ),
                  IconButton(
                    tooltip: tr('取消'),
                    onPressed: () => Navigator.pop(ctx),
                    icon: const BreviaIcon(Icons.close, size: 20),
                  ),
                ],
              ),
              SizedBox(height: 24),
              Text(tr("备注（选填）")),
              SizedBox(height: 8),
              TextFormField(
                initialValue: text,
                onChanged: (value) => update(() => text = value),
                maxLength: 200,
                maxLengthEnforcement: previous == null
                    ? null
                    : MaxLengthEnforcement.none,
                minLines: 4,
                maxLines: 6,
                decoration: InputDecoration(
                  hintText: tr("记录这一刻的重要信息"),
                  fillColor: Theme.of(ctx).colorScheme.surface,
                ),
              ),
              SizedBox(height: 16),
              FilledButton(
                onPressed: text.characters.length > 200
                    ? null
                    : () => Navigator.pop(ctx, text),
                child: Text(tr(previous == null ? '保存重点' : '编辑并重试')),
              ),
            ],
          ),
        ),
      ),
    );
    if (mounted && note != null) {
      if (previous == null) {
        await widget.model.command(
          widget.id,
          'mark',
          note: note,
          sample: sample,
        );
      } else {
        await widget.model.retryMark(widget.id, previous['id'], note);
      }
      HapticFeedback.selectionClick();
    }
  }

  Future<void> play({int? milliseconds}) async {
    if (loadingAudio) return;
    await report(context, () async {
      if (!loadedAudio) {
        setState(() => loadingAudio = true);
        try {
          final wav = await audioFile();
          if (!mounted) return;
          await player.setFilePath(wav.path);
          if (!mounted) return;
          loadedAudio = true;
        } finally {
          if (mounted) setState(() => loadingAudio = false);
        }
      }
      if (milliseconds != null) {
        await player.seek(Duration(milliseconds: milliseconds));
        if (!mounted) return;
      }
      if (player.playing && milliseconds == null) {
        await player.pause();
      } else {
        await player.play();
      }
    });
  }

  Future<File> audioFile() async {
    final id = widget.id;
    final root = await recordingsRoot();
    final store = await RecordingStore.load(Directory('${root.path}/$id'));
    if (store.count == 0) throw StateError(tr('本机没有音频'));
    return store.wav(await getTemporaryDirectory());
  }

  @override
  Widget build(BuildContext context) => AnimatedBuilder(
    animation: widget.model,
    builder: (_, _) {
      final m = meeting;
      final snapshot = Map<String, dynamic>.from(m['snapshot'] as Map? ?? {});
      final desktopMicrophone = m['desktopCapture'] == true;
      final editingNotes = phoneNoteDirty
          ? phoneNotes.currentState?.editor
          : null;
      final artifacts = <String, dynamic>{
        if (!desktopMicrophone) ...m,
        if (!desktopMicrophone) ...snapshot,
        if (!desktopMicrophone) 'notes': widget.model.notesFor(m),
        'id': widget.id,
        'title': m['title'],
      };
      final markdown = meetingSummaryMarkdown(artifacts);
      final processing = const {
        'queued',
        'running',
      }.contains(snapshot['task']?['state']);
      final task = snapshot['task'];
      if (task is Map &&
          task['action'] == 'summary' &&
          task['state'] == 'failed' &&
          task['id'] != null &&
          task['id'] != shownSummaryFailure &&
          RegExp(
            '模型|model',
            caseSensitive: false,
          ).hasMatch('${task['error']}')) {
        WidgetsBinding.instance.addPostFrameCallback((_) {
          if (!mounted ||
              ModalRoute.of(context)?.isCurrent != true ||
              shownSummaryFailure == task['id']) {
            return;
          }
          shownSummaryFailure = task['id'];
          showDialog<void>(
            context: context,
            builder: (ctx) => AlertDialog(
              content: Text(remoteError(task['error'] ?? '')),
              actions: [
                TextButton(
                  onPressed: () => Navigator.pop(ctx),
                  child: Text(tr('关闭')),
                ),
              ],
            ),
          );
        });
      }
      final desktop = widget.model.desktop;
      final ownsRecording =
          desktop != null &&
          m['computer'] == desktop.fingerprint &&
          m['finished'] == true &&
          m['remoteDeleted'] != true &&
          m['desktopCapture'] != true;
      final readImage =
          desktop != null &&
              widget.model.connected &&
              m['computer'] == desktop.fingerprint &&
              m['remoteDeleted'] != true &&
              m['desktopCapture'] != true
          ? (String name) => desktop.noteImage(widget.id, name)
          : null;
      final canProcess = ownsRecording && widget.model.connected && !processing;
      final sharedOnComputer =
          m['desktopCapture'] == true &&
          widget.model.desktopLibrary?.visible(widget.id) == true &&
          desktop?.fingerprint == m['computer'];
      final state = m['state'];
      final ended = state == 'ended';
      final live =
          widget.model.live?['id'] == widget.id &&
          (widget.model.serviceRunning || widget.model.engine != null);
      final canReview =
          !ended &&
          live &&
          m['desktopCapture'] != true &&
          m['localOnly'] != true;
      final recordingFocus =
          desktopMicrophone ||
          (!ended && ((m['localOnly'] == true && tab != 1) || !live));
      final localErrorKind = mobileErrorKind(m['error'] ?? '');
      if (m['error'] == null) dismissedRecoveryError = null;
      if (!ended &&
          m['error'] != dismissedRecoveryError &&
          (localErrorKind == MobileErrorKind.storageFull ||
              localErrorKind == MobileErrorKind.microphone)) {
        return MobileRecoveryPage(
          kind: localErrorKind!,
          savedSamples: localErrorKind == MobileErrorKind.storageFull
              ? m['samples'] ?? 0
              : 0,
          onPrimary: () {
            if (localErrorKind == MobileErrorKind.microphone) {
              openAppSettings();
            } else if ((m['samples'] as num? ?? 0) > 0) {
              exportSavedRecording(context, widget.model, widget.id);
            } else {
              SettingsPage(model: widget.model).storagePage(context);
            }
          },
          onSecondary:
              localErrorKind == MobileErrorKind.storageFull &&
                  (m['samples'] as num? ?? 0) > 0
              ? () => SettingsPage(model: widget.model).storagePage(context)
              : null,
          onReturn: () => setState(() => dismissedRecoveryError = m['error']),
        );
      }
      final label = state == 'recording' && live
          ? tr("录音中")
          : ended
          ? tr("录音已结束")
          : state == 'starting' && live
          ? tr("正在开始")
          : tr("录音已暂停");
      Widget meetingDocument({required List<Widget> children}) {
        if (!recordingFocus && tab == 0) {
          return MeetingTranscript(
            key: ValueKey(tab),
            segments: snapshot['segments'] as List? ?? const [],
            readingLimit: ended ? null : readingLimit,
            ended: ended,
            query: query,
            controller: scroll,
            onSeek: (ms) => play(milliseconds: ms),
            activity: waitingForComputer(m, widget.model)
                ? TranscriptionActivity(meeting: m, model: widget.model)
                : null,
          );
        }
        return ListView(
          key: ValueKey(tab),
          primary: false,
          padding: const EdgeInsets.all(20),
          children: children,
        );
      }

      const toolbarHeight = kToolbarHeight;
      final contentHeight =
          (MediaQuery.sizeOf(context).height -
                  MediaQuery.paddingOf(context).vertical -
                  MediaQuery.viewInsetsOf(context).bottom -
                  toolbarHeight)
              .clamp(0.0, double.infinity);
      // 软键盘挤占高度时优先保留编辑区和录音控制，收起后恢复导航及播放器。
      final compactInput =
          MediaQuery.viewInsetsOf(context).bottom > 0 && contentHeight < 360;
      return PopScope(
        canPop: !phoneNoteDirty,
        onPopInvokedWithResult: (didPop, _) {
          if (!didPop && phoneNoteDirty) {
            setState(() {
              tab = 1;
            });
            ScaffoldMessenger.of(
              context,
            ).showSnackBar(SnackBar(content: Text(tr('请先保存笔记'))));
          }
        },
        child: Scaffold(
          appBar: AppBar(
            toolbarHeight: toolbarHeight,
            centerTitle: false,
            title: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(
                  m['title'] ?? tr("会议"),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                ),
                if (ended)
                  Text(
                    '${durationText(m["samples"] ?? 0)} · ${m['remoteDeleted'] == true
                        ? tr('会议已在电脑永久删除')
                        : m["localOnly"] == true
                        ? tr("仅保存在手机")
                        : hasUnsyncedHighlights(m)
                        ? tr('重点未同步')
                        : m["finished"] == true
                        ? tr("已同步")
                        : tr("待补传")}',
                    style: Theme.of(context).textTheme.bodySmall,
                  ),
              ],
            ),
            actions: [
              if (sharedOnComputer)
                IconButton(
                  icon: const BreviaIcon(Icons.laptop_outlined),
                  tooltip: tr('电脑会议'),
                  onPressed: () => Navigator.push(
                    context,
                    MaterialPageRoute<void>(
                      builder: (_) => DesktopMeetingPage(
                        model: widget.model,
                        id: widget.id,
                      ),
                    ),
                  ),
                ),
              if (!ended &&
                  live &&
                  m['localOnly'] == true &&
                  !desktopMicrophone &&
                  RegExp(r'^[a-f0-9-]{36}$').hasMatch(widget.id))
                IconButton(
                  tooltip: tr('笔记'),
                  onPressed: () => selectTab(tab == 1 ? 0 : 1),
                  icon: const BreviaIcon(Icons.edit_outlined),
                ),
              PopupMenuButton<String>(
                popUpAnimationStyle: AnimationStyle(
                  duration: BreviaMotion.duration(
                    context,
                    BreviaMotion.feedback,
                  ),
                  reverseDuration: BreviaMotion.duration(
                    context,
                    BreviaMotion.press,
                  ),
                  curve: BreviaMotion.out,
                  reverseCurve: BreviaMotion.into,
                ),
                icon: const Icon(Icons.more_horiz),
                tooltip: tr("会议操作"),
                onSelected: (action) async {
                  if (action == 'mark') {
                    await report(context, mark);
                    return;
                  }
                  if (action == 'marks') {
                    await showModalBottomSheet(
                      requestFocus: false,
                      context: context,
                      sheetAnimationStyle: BreviaMotion.sheet(context),
                      showDragHandle: true,
                      builder: (ctx) => SafeArea(
                        child: ListView(
                          shrinkWrap: true,
                          padding: EdgeInsets.all(24),
                          children: [
                            Text(
                              tr("已记重点"),
                              style: Theme.of(ctx).textTheme.headlineSmall,
                            ),
                            SizedBox(height: 24),
                            for (final mark in (m['marks'] as List? ?? []))
                              ListTile(
                                title: Text(
                                  mark['note'].toString().isEmpty
                                      ? tr("重点")
                                      : mark['note'],
                                ),
                                subtitle: Text(durationText(mark['sample'])),
                              ),
                            if ((m['marks'] as List? ?? []).isEmpty)
                              Text(tr("尚未记录重点")),
                          ],
                        ),
                      ),
                    );
                    return;
                  }
                  await _player?.stop();
                  if (!context.mounted) return;
                  final deleted = await deleteLocalMeeting(
                    context,
                    widget.model,
                    widget.id,
                  );
                  if (deleted && context.mounted) Navigator.pop(context);
                },
                itemBuilder: (_) => [
                  if (!ended && live && !recordingFocus)
                    PopupMenuItem(value: 'mark', child: Text(tr('重点'))),
                  if (!ended)
                    PopupMenuItem(value: 'marks', child: Text(tr("查看已记重点"))),
                  PopupMenuItem(
                    value: 'delete',
                    enabled:
                        ended &&
                        (m['finished'] == true ||
                            m['remoteDeleted'] == true ||
                            m['localOnly'] == true),
                    child: Text(
                      ended &&
                              (m['finished'] == true ||
                                  m['remoteDeleted'] == true ||
                                  m['localOnly'] == true)
                          ? tr("删除本机记录")
                          : tr("同步完成后可删除"),
                    ),
                  ),
                ],
              ),
              if (ended)
                ListenableBuilder(
                  // 保存前的最后一次输入也可导出，无需每次按键重建整页。
                  listenable:
                      editingNotes ?? const AlwaysStoppedAnimation(null),
                  builder: (_, _) {
                    final data = editingNotes == null
                        ? artifacts
                        : {...artifacts, 'notes': editingNotes.text};
                    return MeetingExportButton(
                      snapshot: data,
                      imageBytes: readImage,
                      documentNotesCurrent: data['notes'] == snapshot['notes'],
                      documentFile: ownsRecording && widget.model.connected
                          ? (content, format) =>
                                desktop.document(widget.id, content, format)
                          : null,
                      audioFile: (m['samples'] as num? ?? 0) > 0
                          ? audioFile
                          : null,
                    );
                  },
                ),
            ],
          ),
          body: SafeArea(
            child: recordingFocus && !ended
                ? RecordingFocus(
                    meeting: m,
                    desktopName: widget.model.desktop?.name,
                    live: live,
                    pending: recordingCommandPending || ending,
                    level: widget.model.inputLevel,
                    onPause: toggleRecording,
                    onMark: live ? () => report(context, mark) : null,
                    onEnd: end,
                  )
                : Column(
                    children: [
                      if (!compactInput &&
                          !recordingFocus &&
                          (ended || m['localOnly'] != true))
                        Padding(
                          padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
                          child: MeetingDestinations(
                            compact: compactNavigation,
                            entries: [
                              if (ended || canReview) ...[
                                (3, tr('会议纪要')),
                                (4, tr('鱼骨图')),
                              ],
                              (0, tr('转写')),
                              (1, tr('笔记')),
                              if (ended) (2, tr('重点')),
                            ],
                            selected: tab,
                            onSelect: selectTab,
                          ),
                        ),
                      if (ended && tab == 0)
                        AnimatedSize(
                          key: const ValueKey('transcript-search'),
                          duration: BreviaMotion.duration(
                            context,
                            BreviaMotion.spatial,
                          ),
                          alignment: Alignment.topCenter,
                          curve: Curves.easeInOutCubic,
                          child: Padding(
                            padding: EdgeInsets.fromLTRB(
                              20,
                              waveformCollapsed ? 0 : 4,
                              20,
                              6,
                            ),
                            child: TextFormField(
                              initialValue: query,
                              focusNode: searchFocus,
                              onChanged: (v) {
                                if (scroll.hasClients) scroll.jumpTo(0);
                                setState(() => query = v);
                              },
                              style: Theme.of(context).textTheme.bodySmall,
                              decoration: InputDecoration(
                                hintText: tr('搜索转写'),
                                prefixIcon: const BreviaIcon(
                                  Icons.search,
                                  size: 16,
                                ),
                                prefixIconConstraints: const BoxConstraints(
                                  minWidth: 34,
                                ),
                                contentPadding: EdgeInsets.symmetric(
                                  vertical: waveformCollapsed ? 5 : 9,
                                  horizontal: 8,
                                ),
                                isDense: true,
                              ),
                            ),
                          ),
                        ),
                      Expanded(
                        key: const ValueKey('meeting-document'),
                        child: NotificationListener<ScrollUpdateNotification>(
                          onNotification: (event) {
                            if (event.depth == 0 &&
                                event.metrics.axis == Axis.vertical &&
                                event.dragDetails != null) {
                              final compact =
                                  (event.scrollDelta ?? 0) > 0 &&
                                  event.metrics.pixels > 32;
                              if (compact != compactNavigation) {
                                setState(() => compactNavigation = compact);
                              }
                            }
                            return false;
                          },
                          child: AnimatedSwitcher(
                            duration: BreviaMotion.duration(
                              context,
                              BreviaMotion.feedback,
                            ),
                            reverseDuration: BreviaMotion.duration(
                              context,
                              BreviaMotion.press,
                            ),
                            switchInCurve: BreviaMotion.out,
                            layoutBuilder: breviaPageLayout,
                            child: meetingDocument(
                              children: [
                                if (recordingFocus) ...[
                                  if (m['desktopCapture'] == true) ...[
                                    StableStatusText(
                                      tr(
                                        ended
                                            ? '录音已结束'
                                            : !live
                                            ? '录音已中断'
                                            : state != 'recording'
                                            ? '录音已暂停'
                                            : m['connected'] == false
                                            ? '正在录音，等待电脑连接'
                                            : '电脑正在使用\n手机麦克风',
                                      ),
                                      states: [
                                        for (final value in [
                                          '录音已结束',
                                          '录音已中断',
                                          '录音已暂停',
                                          '正在录音，等待电脑连接',
                                          '电脑正在使用\n手机麦克风',
                                        ])
                                          tr(value),
                                      ],
                                      style: Theme.of(
                                        context,
                                      ).textTheme.headlineLarge,
                                    ),
                                    const SizedBox(height: 20),
                                    if (!ended && widget.model.desktop != null)
                                      ListTile(
                                        leading: const BreviaIcon(
                                          Icons.laptop_outlined,
                                        ),
                                        title: Text(widget.model.desktop!.name),
                                        subtitle: Text(tr('由电脑发起')),
                                      ),
                                    const SizedBox(height: 24),
                                  ] else
                                    const SizedBox(height: 48),
                                  Row(
                                    mainAxisAlignment: MainAxisAlignment.center,
                                    children: [
                                      BreviaIcon(
                                        live && state == 'recording'
                                            ? Icons.circle
                                            : Icons.pause,
                                        size: 12,
                                        color: live && state == 'recording'
                                            ? const Color(0xffff3b30)
                                            : Theme.of(
                                                context,
                                              ).colorScheme.onSurfaceVariant,
                                      ),
                                      const SizedBox(width: 8),
                                      Flexible(
                                        child: StableStatusText(
                                          tr(
                                            ended
                                                ? '录音已结束'
                                                : !live
                                                ? '录音已中断'
                                                : state != 'recording'
                                                ? '录音已暂停'
                                                : m['connected'] == false &&
                                                      m['localOnly'] != true
                                                ? '仍在本机录音'
                                                : '录音中',
                                          ),
                                          states: [
                                            for (final value in [
                                              '录音已结束',
                                              '录音已中断',
                                              '录音已暂停',
                                              '仍在本机录音',
                                              '录音中',
                                            ])
                                              tr(value),
                                          ],
                                          style: Theme.of(
                                            context,
                                          ).textTheme.titleLarge,
                                        ),
                                      ),
                                    ],
                                  ),
                                  const SizedBox(height: 16),
                                  Text(
                                    durationText(m['samples'] ?? 0),
                                    textAlign: TextAlign.center,
                                    style: Theme.of(context)
                                        .textTheme
                                        .headlineLarge
                                        ?.copyWith(
                                          fontSize: 48,
                                          fontFeatures: const [
                                            FontFeature.tabularFigures(),
                                          ],
                                        ),
                                  ),
                                  const SizedBox(height: 20),
                                  const Center(
                                    child: BreviaIcon(Icons.mic_none, size: 32),
                                  ),
                                  const SizedBox(height: 16),
                                  const SizedBox(height: 12),
                                  StableStatusText(
                                    [
                                      if (live &&
                                          m['desktopCapture'] == true &&
                                          m['connected'] == false)
                                        tr('音频保留在手机，恢复连接后自动补传。'),
                                    ].join('\n'),
                                    states: [
                                      [
                                        tr('暂停期间不采集音频'),
                                        if (m['desktopCapture'] == true)
                                          tr('音频保留在手机，恢复连接后自动补传。'),
                                      ].join('\n'),
                                    ],
                                    textAlign: TextAlign.center,
                                    style: Theme.of(
                                      context,
                                    ).textTheme.bodySmall,
                                  ),
                                  const SizedBox(height: 28),
                                  Container(
                                    padding: EdgeInsets.all(16),
                                    decoration: BoxDecoration(
                                      color: Theme.of(
                                        context,
                                      ).colorScheme.surfaceContainerLowest,
                                      borderRadius: BorderRadius.circular(24),
                                    ),
                                    child: Row(
                                      children: [
                                        BreviaIcon(Icons.phone_iphone_outlined),
                                        SizedBox(width: 12),
                                        Expanded(
                                          child: Column(
                                            crossAxisAlignment:
                                                CrossAxisAlignment.start,
                                            children: [
                                              Text(
                                                tr(
                                                  m['desktopCapture'] == true
                                                      ? '电脑会议的手机录音'
                                                      : '仅保存在手机',
                                                ),
                                              ),
                                              SizedBox(height: 6),
                                              Text(
                                                tr(
                                                  m['desktopCapture'] == true
                                                      ? '这场会议由电脑发起，逐字稿和笔记保存在电脑。录音保留在手机，断线后可补传。'
                                                      : !live
                                                      ? '上次录音已中断。已录内容保留，中断期间没有录音。'
                                                      : '无需连接电脑。录音保存在本机，连接后由你主动上传。',
                                                ),
                                                style: Theme.of(
                                                  context,
                                                ).textTheme.bodySmall,
                                              ),
                                            ],
                                          ),
                                        ),
                                      ],
                                    ),
                                  ),
                                ],
                                if (!recordingFocus && tab == 3) ...[
                                  if (ended &&
                                      m['finished'] == true &&
                                      m['desktopCapture'] != true)
                                    MeetingArtifactActions(
                                      hasSummary: markdown.isNotEmpty,
                                      busy: processing || requestingSummary,
                                      onGenerate: generateSummary,
                                      onRefine: canProcess
                                          ? () => requestPhoneProcessing(
                                              context,
                                              widget.model,
                                              widget.id,
                                              'refine',
                                            )
                                          : null,
                                    ),
                                  if (processing || requestingSummary)
                                    Padding(
                                      padding: const EdgeInsets.only(top: 12),
                                      child: MeetingTaskProgress(
                                        task: snapshot['task'] as Map?,
                                      ),
                                    )
                                  else if (snapshot['task']?['state'] ==
                                      'failed')
                                    Text(
                                      remoteError(
                                        snapshot['task']['error'] ?? '',
                                      ),
                                    ),
                                  const SizedBox(height: 12),
                                  if (markdown.trim().isNotEmpty)
                                    MinutesDocument(
                                      child: SelectionArea(
                                        child: MarkdownBody(
                                          styleSheet: MarkdownStyleSheet(
                                            p: Theme.of(context)
                                                .textTheme
                                                .bodyLarge
                                                ?.copyWith(height: 1.65),
                                            blockSpacing: 16,
                                          ),
                                          data: markdown,
                                          sizedImageBuilder: (img) =>
                                              MeetingNoteImage(
                                                id: widget.id,
                                                uri: img.uri,
                                                alt: img.alt,
                                                load: readImage,
                                              ),
                                        ),
                                      ),
                                    )
                                  else if (!processing)
                                    Text(
                                      tr('暂无会议纪要'),
                                      style: Theme.of(
                                        context,
                                      ).textTheme.bodySmall,
                                    ),
                                ],
                                if (!recordingFocus && tab == 4)
                                  MeetingEvidenceTree(
                                    snapshot: artifacts,
                                    onSeek: ended
                                        ? (ms) => play(milliseconds: ms)
                                        : null,
                                  ),
                                if (!recordingFocus &&
                                    tab == 1 &&
                                    RegExp(
                                      r'^[a-f0-9-]{36}$',
                                    ).hasMatch(widget.id))
                                  _PhoneMeetingNotes(
                                    key: phoneNotes,
                                    loadImage: readImage,
                                    id: widget.id,
                                    model: widget.model,
                                    onDirty: (dirty) {
                                      if (mounted && phoneNoteDirty != dirty) {
                                        setState(() => phoneNoteDirty = dirty);
                                      }
                                    },
                                  ),
                                if (!recordingFocus &&
                                    tab == 1 &&
                                    !RegExp(
                                      r'^[a-f0-9-]{36}$',
                                    ).hasMatch(widget.id) &&
                                    ((snapshot['notes'] as String? ?? '')
                                            .isNotEmpty ||
                                        !waitingForComputer(m, widget.model)))
                                  Container(
                                    padding: ended
                                        ? EdgeInsets.zero
                                        : const EdgeInsets.all(16),
                                    decoration: ended
                                        ? null
                                        : BoxDecoration(
                                            color: Theme.of(context)
                                                .colorScheme
                                                .surfaceContainerLowest,
                                            border: Border.all(
                                              color: Theme.of(
                                                context,
                                              ).dividerColor,
                                            ),
                                            borderRadius: BorderRadius.circular(
                                              8,
                                            ),
                                          ),
                                    child: SelectionArea(
                                      child: MarkdownBody(
                                        data:
                                            (snapshot['notes'] as String? ?? '')
                                                .isEmpty
                                            ? tr("电脑生成或保存笔记后会显示在这里。")
                                            : snapshot['notes'],
                                        sizedImageBuilder: (img) =>
                                            MeetingNoteImage(
                                              id: widget.id,
                                              uri: img.uri,
                                              alt: img.alt,
                                              load: readImage,
                                            ),
                                        styleSheet: MarkdownStyleSheet(
                                          p: Theme.of(
                                            context,
                                          ).textTheme.bodyLarge,
                                          h2: Theme.of(
                                            context,
                                          ).textTheme.titleLarge,
                                          h2Padding: EdgeInsets.only(
                                            top: 16,
                                            bottom: 8,
                                          ),
                                          blockSpacing: 12,
                                        ),
                                      ),
                                    ),
                                  ),
                                if (!recordingFocus && tab == 1)
                                  TranscriptionActivity(
                                    meeting: m,
                                    model: widget.model,
                                  ),
                                if ((!recordingFocus && tab == 2) ||
                                    (desktopMicrophone &&
                                        ended &&
                                        (m['marks'] as List? ?? [])
                                            .isNotEmpty)) ...[
                                  for (final highlight
                                      in (m['marks'] as List? ?? []))
                                    ListTile(
                                      contentPadding: EdgeInsets.zero,
                                      title: Text(
                                        highlight['note'].toString().isEmpty
                                            ? tr("重点")
                                            : highlight['note'],
                                      ),
                                      subtitle: Text(
                                        durationText(highlight['sample']),
                                      ),
                                      trailing:
                                          highlight['synced'] == false &&
                                              m['finished'] == true &&
                                              m['remoteDeleted'] != true
                                          ? IconButton(
                                              tooltip: tr('编辑并重试'),
                                              onPressed:
                                                  widget.model.busy || live
                                                  ? null
                                                  : () => report(
                                                      context,
                                                      () => mark(highlight),
                                                    ),
                                              icon: const BreviaIcon(
                                                Icons.edit_outlined,
                                              ),
                                            )
                                          : null,
                                      onTap: ended
                                          ? () => play(
                                              milliseconds:
                                                  ((highlight['sample']
                                                              as num) /
                                                          16)
                                                      .round(),
                                            )
                                          : null,
                                    ),
                                  if ((m['marks'] as List? ?? []).isEmpty)
                                    Text(tr("点击“重点”记录值得回看的时刻。")),
                                ],
                              ],
                            ),
                          ),
                        ),
                      ),
                      if (!ended &&
                          !recordingFocus &&
                          tab == 0 &&
                          readingLimit != null)
                        Align(
                          alignment: Alignment.centerRight,
                          child: TextButton(
                            onPressed: () {
                              setState(() => readingLimit = null);
                              if (scroll.hasClients) scroll.jumpTo(0);
                            },
                            child: Text(tr("回到最新")),
                          ),
                        ),
                      if (!compactInput || !ended)
                        Padding(
                          padding: const EdgeInsets.fromLTRB(12, 4, 12, 10),
                          child: Material(
                            color: Theme.of(
                              context,
                            ).colorScheme.surfaceContainerLow,
                            shape: RoundedRectangleBorder(
                              borderRadius: const BorderRadius.vertical(
                                top: Radius.circular(26),
                                bottom: Radius.circular(26),
                              ),
                              side: BorderSide(
                                color: Theme.of(
                                  context,
                                ).colorScheme.outlineVariant,
                              ),
                            ),
                            clipBehavior: Clip.antiAlias,
                            child: Column(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                ConstrainedBox(
                                  constraints: BoxConstraints(
                                    maxHeight: compactInput
                                        ? 0
                                        : contentHeight * .32,
                                  ),
                                  child: SingleChildScrollView(
                                    primary: false,
                                    child: Container(
                                      padding: EdgeInsets.symmetric(
                                        horizontal: 20,
                                        vertical: ended ? 0 : 6,
                                      ),
                                      child: Column(
                                        crossAxisAlignment:
                                            CrossAxisAlignment.stretch,
                                        children: [
                                          if (!ended)
                                            RecordingSignal(
                                              status: label,
                                              time: durationText(
                                                m['samples'] ?? 0,
                                              ),
                                              recording:
                                                  state == 'recording' && live,
                                              connection:
                                                  MeetingConnectionStatus(
                                                    meeting: m,
                                                  ),
                                            ),
                                          if (ended && m['localOnly'] == true)
                                            Padding(
                                              padding: EdgeInsets.only(top: 16),
                                              child: FilledButton.icon(
                                                onPressed: widget.model.busy
                                                    ? null
                                                    : () => uploadRecording(
                                                        context,
                                                        widget.model,
                                                        widget.id,
                                                      ),
                                                icon: BreviaIcon(
                                                  Icons.upload_outlined,
                                                ),
                                                label: Text(tr('上传到电脑')),
                                              ),
                                            ),

                                          if (ended &&
                                              m['localOnly'] != true &&
                                              m['finished'] != true &&
                                              m['remoteDeleted'] != true &&
                                              m['connected'] == false)
                                            const ConnectionRecoveryNotice(),
                                          if (m['remoteDeleted'] == true ||
                                              m['error'] != null ||
                                              snapshot['error'] != null)
                                            Padding(
                                              padding: EdgeInsets.only(top: 16),
                                              child: Text(
                                                m['remoteDeleted'] == true
                                                    ? tr('会议已在电脑永久删除')
                                                    : m['error']?.toString() ??
                                                          remoteError(
                                                            snapshot['error']
                                                                .toString(),
                                                          ),
                                                maxLines: 3,
                                                overflow: TextOverflow.ellipsis,
                                              ),
                                            ),
                                          if ((m['gaps'] as List? ?? [])
                                              .isNotEmpty)
                                            Text(
                                              tr("本次录音包含中断缺口"),
                                              style: TextStyle(fontSize: 13),
                                            ),
                                        ],
                                      ),
                                    ),
                                  ),
                                ),
                                if (!ended)
                                  Padding(
                                    padding: const EdgeInsets.symmetric(
                                      vertical: 4,
                                    ),
                                    child: RecordingControls(
                                      paused: state != 'recording' || !live,
                                      pending:
                                          recordingCommandPending || ending,
                                      onPause: toggleRecording,
                                      onEnd: end,
                                      onMark: live
                                          ? () => report(context, mark)
                                          : null,
                                    ),
                                  ),
                              ],
                            ),
                          ),
                        ),
                      if (ended && !compactInput)
                        Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 20,
                            vertical: 8,
                          ),
                          decoration: BoxDecoration(
                            color: Theme.of(context).scaffoldBackgroundColor,
                            border: Border(
                              top: BorderSide(
                                color: Theme.of(context).dividerColor,
                              ),
                            ),
                          ),
                          child: Column(
                            children: [
                              Row(
                                children: [
                                  StreamBuilder<PlayerState>(
                                    stream: _player?.playerStateStream,
                                    builder: (_, value) =>
                                        IconButton.filledTonal(
                                          style: IconButton.styleFrom(
                                            backgroundColor: Theme.of(context)
                                                .colorScheme
                                                .surfaceContainerLowest,
                                          ),
                                          tooltip: value.data?.playing == true
                                              ? tr("暂停回听")
                                              : tr("回听本机录音"),
                                          onPressed: loadingAudio ? null : play,
                                          icon: BreviaIcon(
                                            value.data?.playing == true
                                                ? Icons.pause
                                                : Icons.play_arrow,
                                            size: 24,
                                          ),
                                        ),
                                  ),
                                  Expanded(
                                    child: StreamBuilder<Duration>(
                                      stream: _player?.positionStream,
                                      builder: (_, pos) => LayoutBuilder(
                                        builder: (context, constraints) {
                                          final time = Text(
                                            '${durationText((pos.data?.inMilliseconds ?? 0) * 16)} / ${durationText(m['samples'] ?? 0)}',
                                            style: Theme.of(context)
                                                .textTheme
                                                .bodySmall
                                                ?.copyWith(fontSize: 12),
                                          );
                                          final track = SizedBox(
                                            height: 32,
                                            child: Slider(
                                              value:
                                                  (pos.data?.inMilliseconds
                                                              .toDouble() ??
                                                          0)
                                                      .clamp(
                                                        0,
                                                        (_player
                                                                    ?.duration
                                                                    ?.inMilliseconds
                                                                    .toDouble() ??
                                                                1)
                                                            .clamp(
                                                              1,
                                                              double.infinity,
                                                            ),
                                                      ),
                                              max:
                                                  (_player
                                                              ?.duration
                                                              ?.inMilliseconds
                                                              .toDouble() ??
                                                          1)
                                                      .clamp(
                                                        1,
                                                        double.infinity,
                                                      ),
                                              onChanged: loadedAudio
                                                  ? (v) => player.seek(
                                                      Duration(
                                                        milliseconds: v.toInt(),
                                                      ),
                                                    )
                                                  : null,
                                            ),
                                          );
                                          // 小屏/系统大字保留完整时间，将播放轨道放到下一行。
                                          if (constraints.maxWidth < 200 ||
                                              MediaQuery.textScalerOf(
                                                    context,
                                                  ).scale(12) >
                                                  15) {
                                            return Column(
                                              crossAxisAlignment:
                                                  CrossAxisAlignment.stretch,
                                              children: [
                                                FittedBox(
                                                  fit: BoxFit.scaleDown,
                                                  alignment:
                                                      Alignment.centerLeft,
                                                  child: time,
                                                ),
                                                track,
                                              ],
                                            );
                                          }
                                          return Row(
                                            children: [
                                              time,
                                              const SizedBox(width: 8),
                                              Expanded(child: track),
                                            ],
                                          );
                                        },
                                      ),
                                    ),
                                  ),
                                  TextButton(
                                    onPressed: () => setState(() {
                                      player.setSpeed(
                                        player.speed == 1
                                            ? 1.5
                                            : player.speed == 1.5
                                            ? 2
                                            : 1,
                                      );
                                    }),
                                    child: Text('${_player?.speed ?? 1.0}×'),
                                  ),
                                ],
                              ),
                              TranscriptionActivity(
                                meeting: m,
                                model: widget.model,
                              ),
                              ConstrainedBox(
                                constraints: BoxConstraints(
                                  maxHeight: contentHeight * .12,
                                ),
                                child: SingleChildScrollView(
                                  primary: false,
                                  child: Text(
                                    m['finished'] == true
                                        ? tr("电脑已完成处理")
                                        : m['localOnly'] == true
                                        ? tr("仅保存在手机")
                                        : tr("待补传或等待电脑处理，音频保留在手机"),
                                    style: Theme.of(
                                      context,
                                    ).textTheme.bodySmall,
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ),
                    ],
                  ),
          ),
        ),
      );
    },
  );
}

class _PhoneMeetingNotes extends StatefulWidget {
  const _PhoneMeetingNotes({
    super.key,
    required this.id,
    required this.model,
    required this.onDirty,
    required this.loadImage,
  });

  final String id;
  final AppModel model;
  final ValueChanged<bool> onDirty;
  final Future<Uint8List> Function(String)? loadImage;

  @override
  State<_PhoneMeetingNotes> createState() => _PhoneMeetingNotesState();
}

class _PhoneMeetingNotesState extends State<_PhoneMeetingNotes> {
  final editor = TextEditingController();
  File? file;
  String base = '', saved = '';
  String? revision, computer;
  Map<String, dynamic>? conflict;
  Timer? debounce, poll;
  Future<void> writes = Future.value();
  bool syncing = false;
  bool connected = false;
  bool failed = false;

  bool preview = false;

  @override
  void initState() {
    super.initState();
    widget.model.editingPhoneNotes.add(widget.id);
    widget.model.addListener(saveInBackground);
    unawaited(load());
    poll = Timer.periodic(const Duration(seconds: 2), (_) => sync());
  }

  void saveInBackground() {
    if (!widget.model.foreground && debounce?.isActive == true) {
      unawaited(report(context, flush));
    }
  }

  Future<void> load() async {
    try {
      await widget.model.syncingPhoneNotes[widget.id];
      if (!mounted) return;
      final root = await recordingsRoot();
      final target = File('${root.path}/${widget.id}/phone-notes.json');
      final data = await readPhoneDraft(target);
      if (!mounted) return;
      setState(() {
        if (data == null) {
          final meeting = widget.model.meeting(widget.id);
          base = (meeting?['snapshot']?['notes'] as String?) ?? '';
          saved = base;
        } else {
          saved = data['text'];
          base = data['base'] as String? ?? '';
          revision = data['revision'] as String?;
          computer = data['computer'] as String?;
        }
        editor.text = saved;
        preview = saved.trim().isNotEmpty;
        file = target;
        failed = false;
      });
      if (data != null) widget.model.savedPhoneNotes(widget.id, saved);
      unawaited(sync());
    } catch (_) {
      if (mounted) setState(() => failed = true);
    }
  }

  Future<void> flush() async {
    debounce?.cancel();
    final target = file;
    if (target == null) return;
    final text = editor.text;
    final model = widget.model;
    final id = widget.id;
    final data = {
      'text': text,
      'base': base,
      'revision': revision,
      'computer': computer,
    };
    writes = writes.catchError((_) {}).then((_) => writeJson(target, data));
    await writes;
    model.savedPhoneNotes(id, text);
    if (!mounted) return;
    setState(() => saved = text);
    widget.onDirty(editor.text != saved);
  }

  void change(String text) {
    setState(() {});
    widget.onDirty(text != saved);
    debounce?.cancel();
    debounce = Timer(const Duration(milliseconds: 350), () async {
      if (!mounted) return;
      await report(context, flush);
      if (mounted) unawaited(sync());
    });
  }

  Future<void> sync() async {
    final desktop = widget.model.desktop;
    final meeting = widget.model.meeting(widget.id);
    if (!mounted ||
        file == null ||
        syncing ||
        conflict != null ||
        desktop == null ||
        !widget.model.connected ||
        meeting?['computer'] != desktop.fingerprint ||
        (computer != null && computer != desktop.fingerprint)) {
      if (mounted &&
          connected &&
          (desktop == null ||
              !widget.model.connected ||
              meeting?['computer'] != desktop.fingerprint)) {
        setState(() => connected = false);
      }
      return;
    }
    final endpoint = '/desktop-meetings/${widget.id}/notes';
    syncing = true;
    try {
      final remote = Map<String, dynamic>.from(
        await desktop.call('GET', endpoint),
      );
      if (!mounted || widget.model.desktop != desktop) return;
      final remoteText = remote['notes'] as String;
      final remoteRevision = remote['revision'] as String;
      final local = editor.text;
      if (local != base && remoteText != base && remoteText != local) {
        setState(() {
          conflict = remote;
          connected = true;
        });
        return;
      }
      if (local == base || local == remoteText) {
        if (local == base && local != remoteText) editor.text = remoteText;
        if (base == remoteText && revision == remoteRevision && connected) {
          return;
        }
        base = remoteText;
        revision = remoteRevision;
      } else {
        await flush();
        if (!mounted ||
            widget.model.desktop != desktop ||
            editor.text != local) {
          return;
        }
        final response = Map<String, dynamic>.from(
          await desktop.call('POST', endpoint, {
            'base_revision': remoteRevision,
            'notes': local,
          }),
        );
        if (!mounted || widget.model.desktop != desktop) return;
        base = response['notes'] as String;
        revision = response['revision'] as String;
      }
      computer = desktop.fingerprint;
      setState(() => connected = true);
      await flush();
    } catch (_) {
      if (mounted) setState(() => connected = false);
    } finally {
      syncing = false;
    }
  }

  Future<void> compare() async {
    final remote = conflict;
    if (remote == null) return;
    final choice = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(tr('电脑笔记已更新')),
        content: SingleChildScrollView(
          child: SelectableText(remote['notes'] as String),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: Text(tr('取消')),
          ),
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: Text(tr('电脑版本')),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: Text(tr('保留手机版本')),
          ),
        ],
      ),
    );
    if (!mounted || choice == null) return;
    setState(() {
      computer = widget.model.desktop?.fingerprint;
      base = remote['notes'] as String;
      revision = remote['revision'] as String;
      if (!choice) editor.text = base;
      conflict = null;
    });
    widget.onDirty(editor.text != saved);
    await report(context, flush);
    if (mounted) unawaited(sync());
  }

  @override
  void dispose() {
    widget.model.removeListener(saveInBackground);
    widget.model.editingPhoneNotes.remove(widget.id);
    debounce?.cancel();
    poll?.cancel();
    if (file != null && editor.text != saved) {
      unawaited(flush().catchError((_) {}));
    }
    editor.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    if (failed) {
      return OutlinedButton(onPressed: load, child: Text(tr('重新加载笔记')));
    }
    if (file == null) return const LinearProgressIndicator();
    return BreviaPanel(
      padding: const EdgeInsets.all(8),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Expanded(
                child: Align(
                  alignment: AlignmentDirectional.centerStart,
                  child: TextButton.icon(
                    onPressed: () => setState(() => preview = !preview),
                    icon: BreviaIcon(
                      preview ? Icons.edit_outlined : Icons.visibility_outlined,
                    ),
                    label: Text(tr(preview ? '编辑' : '预览')),
                  ),
                ),
              ),
              if (conflict != null)
                TextButton(onPressed: compare, child: Text(tr('查看更新')))
              else
                Flexible(
                  child: Text(
                    tr(
                      editor.text != saved
                          ? '正在保存…'
                          : connected && editor.text == base
                          ? '已同步'
                          : widget.model.meeting(widget.id)?['localOnly'] ==
                                true
                          ? '仅保存在手机'
                          : '已保存 · 待同步',
                    ),
                    style: theme.textTheme.bodySmall,
                    textAlign: TextAlign.end,
                  ),
                ),
            ],
          ),
          if (preview)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 12),
              child: MarkdownBody(
                data: editor.text.isEmpty ? tr('暂无笔记') : editor.text,
                selectable: true,
                sizedImageBuilder: (img) => MeetingNoteImage(
                  id: widget.id,
                  uri: img.uri,
                  alt: img.alt,
                  load: widget.loadImage,
                ),
              ),
            )
          else
            NoteComposer(editor: editor, onChanged: change),
        ],
      ),
    );
  }
}

class SettingsPage extends StatelessWidget {
  final AppModel model;
  const SettingsPage({super.key, required this.model});
  Widget preferenceValue(BuildContext context, String value) => SizedBox(
    width: MediaQuery.sizeOf(context).width * .36,
    child: Row(
      children: [
        Expanded(
          child: Text(
            value,
            textAlign: TextAlign.right,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: Theme.of(context).textTheme.bodySmall,
          ),
        ),
        const SizedBox(width: 8),
        const BreviaIcon(Icons.chevron_right, size: 18),
      ],
    ),
  );
  void info(BuildContext context, String title, Widget content) =>
      Navigator.push(
        context,
        MaterialPageRoute(
          requestFocus: false,
          builder: (_) => Scaffold(
            body: SafeArea(
              child: CustomScrollView(
                slivers: [
                  SliverAppBar.large(title: Text(title), pinned: true),
                  SliverPadding(
                    padding: const EdgeInsets.fromLTRB(20, 12, 20, 32),
                    sliver: SliverToBoxAdapter(child: content),
                  ),
                ],
              ),
            ),
          ),
        ),
      );
  Widget updateEntry(BuildContext context) => ListTile(
    leading: const BreviaIcon(Icons.system_update),
    title: Text(tr('检查更新')),
    trailing: const BreviaIcon(Icons.chevron_right),
    onTap: () => info(
      context,
      tr('检查更新'),
      Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const SizedBox(height: 24),
          Center(child: breviaLogo(size: 64)),
          const SizedBox(height: 16),
          const Text(
            'Brevia',
            textAlign: TextAlign.center,
            style: TextStyle(fontSize: 28, fontWeight: FontWeight.w600),
          ),
          const SizedBox(height: 32),
          const AppUpdateTile(),
          if (Platform.isIOS) ...[
            const SizedBox(height: 24),
            Text(
              tr('更新通过 App Store 提供。'),
              style: Theme.of(context).textTheme.bodySmall,
            ),
          ],
        ],
      ),
    ),
  );

  void storagePage(BuildContext context) =>
      info(context, tr("本地存储"), storageContent(context));
  Widget storageContent(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      Container(
        width: double.infinity,
        padding: EdgeInsets.all(20),
        decoration: BoxDecoration(
          color: Theme.of(context).colorScheme.surfaceContainerLowest,
          borderRadius: BorderRadius.circular(24),
          border: Border.all(color: Theme.of(context).dividerColor),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(tr("本地存储"), style: Theme.of(context).textTheme.titleMedium),
            SizedBox(height: 12),
            Text(
              '${(model.meetings.fold<num>(0, (total, m) => total + (m['samples'] ?? 0)) * 2 / 1000000).toStringAsFixed(1)} MB',
              style: Theme.of(context).textTheme.headlineSmall,
            ),
            SizedBox(height: 12),
            Text(
              tr("原始录音保留在本机；未补传的录音不会自动删除。卸载应用会删除本机数据。"),
              style: Theme.of(context).textTheme.bodySmall,
            ),
          ],
        ),
      ),
      SizedBox(height: 24),
      Text(tr("会议录音"), style: Theme.of(context).textTheme.titleMedium),
      SizedBox(height: 8),
      for (final m in model.meetings)
        ListTile(
          contentPadding: EdgeInsets.symmetric(horizontal: 16),
          shape: Border(
            bottom: BorderSide(color: Theme.of(context).dividerColor),
          ),
          title: Text(m['title']),
          subtitle: Text(
            m['finished'] == true ? tr("已同步 · 可导出本地音频") : tr("待同步 · 受保护"),
          ),
          trailing: IconButton(
            tooltip: tr("导出音频"),
            icon: BreviaIcon(Icons.ios_share),
            onPressed: () => exportSavedRecording(context, model, m['id']),
          ),
        ),
    ],
  );

  Widget group(BuildContext context, List<Widget> children) => Material(
    color: Theme.of(context).colorScheme.surface,
    borderRadius: BorderRadius.circular(20),
    clipBehavior: Clip.antiAlias,
    child: Column(children: [for (final child in children) child]),
  );

  Widget entry(
    BuildContext context,
    IconData icon,
    String title, {
    String? value,
    String? subtitle,
    VoidCallback? onTap,
  }) => ListTile(
    contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 3),
    minTileHeight: 60,
    leading: BreviaIcon(icon, size: 21),
    title: Text(tr(title), style: Theme.of(context).textTheme.bodyLarge),
    subtitle: subtitle == null
        ? null
        : Padding(
            padding: const EdgeInsets.only(top: 6),
            child: Text(tr(subtitle)),
          ),
    trailing: value != null
        ? preferenceValue(context, value)
        : onTap == null
        ? null
        : const BreviaIcon(Icons.chevron_right, size: 17),
    onTap: onTap,
  );

  void choices(
    BuildContext context,
    String title,
    String current,
    Map<String, String> values,
    ValueChanged<String> select,
  ) => info(
    context,
    tr(title),
    group(context, [
      for (final item in values.entries)
        ListTile(
          minTileHeight: 48,
          contentPadding: const EdgeInsets.symmetric(horizontal: 16),
          title: Text(item.key == 'ko' ? '한국어 · Korean' : item.value),
          trailing: item.key == current
              ? const BreviaIcon(Icons.check, size: 20)
              : null,
          onTap: () {
            select(item.key);
            Navigator.pop(context);
          },
        ),
    ]),
  );

  void recordingPage(BuildContext context) => info(
    context,
    tr('录音与后台'),
    Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: const EdgeInsets.symmetric(vertical: 20),
          child: Row(
            children: [
              const BreviaGlyph(Icons.mic_none),
              const SizedBox(width: 14),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      tr('麦克风'),
                      style: Theme.of(context).textTheme.titleLarge,
                    ),
                    const SizedBox(height: 4),
                    Text(
                      tr('手机内置'),
                      style: Theme.of(context).textTheme.bodySmall,
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
        group(context, [
          entry(
            context,
            Icons.shield_outlined,
            '麦克风权限',
            onTap: openAppSettings,
          ),
          entry(
            context,
            Icons.storage_outlined,
            '本地存储',
            onTap: () => storagePage(context),
          ),
        ]),
        const SizedBox(height: 28),
        Text(
          tr('锁屏后可继续录音。来电或系统限制可能中断录音，恢复后会标记缺口。'),
          style: Theme.of(context).textTheme.bodyMedium,
        ),
        const SizedBox(height: 16),
        ExpansionTile(
          tilePadding: EdgeInsets.zero,
          title: Text(
            tr('后台录音说明'),
            style: Theme.of(context).textTheme.bodyMedium,
          ),
          childrenPadding: const EdgeInsets.only(bottom: 20),
          children: [
            Text(
              tr(
                '锁屏后可继续录音。来电、强制停止或系统限制仍可能中断录音，返回后请检查状态。\n\nAndroid 使用麦克风前台服务。请允许录音通知；如厂商省电策略终止应用，可在系统设置中调整。暂停后请回到应用继续。',
              ),
              style: Theme.of(context).textTheme.bodySmall,
            ),
          ],
        ),
      ],
    ),
  );

  void aboutPage(BuildContext context) => info(
    context,
    tr('隐私与关于'),
    Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: const EdgeInsets.symmetric(vertical: 24),
          child: Row(
            children: [
              breviaLogo(size: 44),
              const SizedBox(width: 16),
              Text('Brevia', style: Theme.of(context).textTheme.headlineSmall),
            ],
          ),
        ),
        group(context, [
          entry(
            context,
            Icons.phone_iphone_outlined,
            '仅保存在手机',
            subtitle: '原始录音保留在本机；未补传的录音不会自动删除。卸载应用会删除本机数据。',
          ),
          entry(
            context,
            Icons.laptop_outlined,
            '上传到电脑',
            subtitle: '选择实时转写时，音频传到已配对电脑；离线录音只在你确认上传后同步。',
          ),
          entry(
            context,
            Icons.shield_outlined,
            '在线 AI',
            subtitle: '电脑启用在线 AI 时，相关文字按电脑设置发送给所选服务商。',
          ),
        ]),
        const SizedBox(height: 24),
        group(context, [
          entry(
            context,
            Icons.description_outlined,
            '完整隐私政策',
            onTap: () => info(
              context,
              tr('完整隐私政策'),
              SelectableText(
                tr(
                  "Brevia 隐私政策\n更新日期：2026-10-16\n\n提供者与范围\nBrevia 由 YANG ZHOU 提供。手机录音和本地回看无需账号。应用不含广告或行为分析 SDK，不会自动向开发者上传会议。Brevia 不提供在线 AI 代理或统一 AI 账号；在线 AI 地址与账号均由用户自行配置。\n\n录音、转写与同步\n录音、笔记、逐字稿和会议设置保存在你的设备上。离线录音只有在你选择电脑并确认上传后才同步；选择实时转写或将手机用作电脑麦克风时，音频及必要的会议资料会发送到已配对电脑，语音识别在电脑执行。配对和同步需要手机与电脑处于同一局域网；首次配对还需电脑确认，配对本身不会上传已有离线录音。\n\n可选在线 AI\n本地 AI 在电脑运行。选择在线 AI 后，电脑可能发送会议标题、逐字稿（含说话人和时间点）、笔记及 AI 上下文，用于生成纪要和实时 AI 笔记；这些 AI 请求不发送原始录音。请在电脑配置中核对服务商、地址和模型；启用在线 AI 或生成在线纪要后，相关文字会按该配置发送。不启用在线 AI 仍可使用录音、本地转写和本地 AI。关闭实时 AI 可停止后续自动请求，已发出的请求无法撤回。服务商可能按其政策保留请求、日志及生成结果；请在配置和使用前核对其隐私政策，并直接向所选服务管理或删除数据。自备 API Key 不代表服务商不会保留数据。\n\n连接安全\n手机与电脑仅通过局域网 HTTPS 通信，并校验已配对电脑的证书指纹。\n\n权限与更新检查\n麦克风用于录音和试音，相机仅用于扫码配对，局域网权限用于发现和连接电脑。手动配对可替代扫码。权限可在系统设置撤销；来电、强制停止或系统限制可能中断录音。在 iOS 主动检查更新时，应用向 Apple 查询公开 App ID 与商店地区，不发送会议内容；Apple 可接触请求的网络信息。\n\n保存、删除与导出\n手机配对凭据存入系统安全存储；iOS 录音目录使用系统文件保护并排除应用配置的系统备份。会议保留至你删除或卸载应用。删除手机副本不会删除电脑副本，取消配对不会删除已保存的会议，也不会删除第三方已收到的数据。卸载前请先导出或同步尚未上传的录音。自行创建的备份、导出文件及在线 AI 服务上的数据需分别管理。\n\n支持与政策变更\n支持和隐私咨询：https://github.com/zerolovesea/Brevia/issues 。反馈由你主动提供；公开反馈中不要包含录音、凭据或个人信息。请在录音前取得参与者同意。功能或数据处理方式变化时，我们会更新本政策及日期。政策网页：https://brevia.work/privacy.html",
                ),
              ),
            ),
          ),
          entry(
            context,
            Icons.help_outline,
            '反馈与支持',
            onTap: () => info(
              context,
              tr('反馈与支持'),
              Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  const SelectableText(
                    'https://github.com/zerolovesea/Brevia/issues',
                  ),
                  const SizedBox(height: 24),
                  IconButton.filledTonal(
                    tooltip: tr('复制反馈地址'),
                    icon: const BreviaIcon(Icons.copy_outlined),
                    onPressed: () => report(context, () async {
                      await Clipboard.setData(
                        const ClipboardData(
                          text: 'https://github.com/zerolovesea/Brevia/issues',
                        ),
                      );
                      if (context.mounted) {
                        ScaffoldMessenger.of(
                          context,
                        ).showSnackBar(SnackBar(content: Text(tr('已复制反馈地址'))));
                      }
                    }),
                  ),
                ],
              ),
            ),
          ),
          if (Platform.isAndroid || Platform.isIOS) updateEntry(context),
        ]),
      ],
    ),
  );

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    Widget tile(
      IconData icon,
      String label,
      String? value,
      VoidCallback action,
    ) => ListTile(
      contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 2),
      leading: BreviaIcon(icon, size: 20),
      title: Text(tr(label)),
      subtitle: value == null ? null : Text(value),
      trailing: const BreviaIcon(Icons.chevron_right, size: 16),
      onTap: action,
    );
    final items = [
      tile(
        Icons.brightness_6_outlined,
        '外观',
        tr({'system': '跟随系统', 'light': '浅色', 'dark': '深色'}[model.appearance]!),
        () => choices(context, '外观', model.appearance, {
          'system': tr('跟随系统'),
          'light': tr('浅色'),
          'dark': tr('深色'),
        }, model.setAppearance),
      ),
      tile(
        Icons.language,
        '界面语言',
        uiLanguage == 'system' ? tr('跟随系统') : languageNames[uiLanguage],
        () => choices(context, '界面语言', uiLanguage, {
          'system': tr('跟随系统'),
          ...languageNames,
        }, model.setLanguage),
      ),
      tile(Icons.mic_none, '录音与后台', null, () => recordingPage(context)),
      tile(Icons.storage_outlined, '本地存储', null, () => storagePage(context)),
    ];
    return ListView(
      padding: const EdgeInsets.fromLTRB(20, 16, 20, 32),
      children: [
        Material(
          color: theme.colorScheme.surfaceContainer,
          borderRadius: BorderRadius.circular(24),
          clipBehavior: Clip.antiAlias,
          child: ListTile(
            contentPadding: const EdgeInsets.all(16),
            textColor: theme.colorScheme.onSurface,
            iconColor: theme.colorScheme.primary,
            leading: const BreviaIcon(Icons.devices_outlined, size: 32),
            title: Text(tr('连接与设备')),
            subtitle: Text(model.desktop?.name ?? tr('连接电脑')),
            trailing: const BreviaIcon(Icons.chevron_right),
            onTap: () => Navigator.push(
              context,
              MaterialPageRoute<void>(
                builder: (_) => Scaffold(
                  appBar: AppBar(),
                  body: SafeArea(child: ConnectionPage(model: model)),
                ),
              ),
            ),
          ),
        ),
        const SizedBox(height: 12),
        Material(
          color: theme.colorScheme.surfaceContainerLow,
          borderRadius: BorderRadius.circular(20),
          clipBehavior: Clip.antiAlias,
          child: Column(
            children: [
              ...items,
              tile(
                Icons.privacy_tip_outlined,
                '隐私与关于',
                null,
                () => aboutPage(context),
              ),
            ],
          ),
        ),
      ],
    );
  }
}

class PrepareMeetingPage extends StatefulWidget {
  final Map<String, dynamic> options;
  final String computer;
  final Map<String, dynamic> initial;
  final bool upload;
  const PrepareMeetingPage({
    super.key,
    required this.options,
    required this.computer,
    this.initial = const {},
    this.upload = false,
  });
  @override
  State<PrepareMeetingPage> createState() => _PrepareMeetingPageState();
}

class _PrepareMeetingPageState extends State<PrepareMeetingPage> {
  final title = TextEditingController(text: defaultMeetingTitle());
  String language = 'zh', translation = '', workspace = '', modelId = '';
  late final bool offline;
  final participants = TextEditingController();
  static Map<String, String> get languages => {
    'zh': tr("中文"),
    'en': tr("英语"),
    'es': tr("西班牙语"),
    'ja': tr("日语"),
    'ko': tr("韩语"),
    'fr': tr("法语"),
    'de': tr("德语"),
    'ru': tr("俄语"),
    'auto': tr("多语言混说"),
  };
  List<Map<String, dynamic>> get models =>
      (widget.options['models'] as List? ?? [])
          .map((m) => Map<String, dynamic>.from(m))
          .where((m) => (m['languages'] as List).contains(language))
          .toList();
  void selectDefault() {
    final candidates = models;
    modelId =
        candidates
            .where(
              (m) =>
                  m['status'] == 'ready' &&
                  (m['default_for_languages'] as List? ?? []).contains(
                    language,
                  ),
            )
            .firstOrNull?['id'] ??
        candidates.where((m) => m['status'] == 'ready').firstOrNull?['id'] ??
        candidates.firstOrNull?['id'] ??
        '';
  }

  @override
  void initState() {
    super.initState();
    offline = !widget.upload && widget.options.isEmpty;
    title.text = widget.initial['title'] ?? defaultMeetingTitle();
    language = widget.initial['language'] ?? 'zh';
    final target = widget.initial['target_language'];
    if (target is String && target != 'auto' && languages.containsKey(target)) {
      translation = target;
    }
    final count = widget.initial['num_speakers'] as int? ?? -1;
    participants.text = count > 0 ? '$count' : '';
    selectDefault();
  }

  @override
  void dispose() {
    title.dispose();
    participants.dispose();
    super.dispose();
  }

  Widget select(
    String label,
    String value,
    Map<String, String> choices,
    void Function(String) changed,
  ) => Padding(
    padding: EdgeInsets.only(bottom: 12),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(label),
        SizedBox(height: 8),
        OutlinedButton(
          style: OutlinedButton.styleFrom(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
          ),
          onPressed: () async {
            final selected = await showModalBottomSheet<String>(
              requestFocus: false,
              context: context,
              showDragHandle: true,
              isScrollControlled: true,
              sheetAnimationStyle: BreviaMotion.sheet(context),
              constraints: BoxConstraints(
                maxHeight: MediaQuery.sizeOf(context).height * .65,
                maxWidth: 520,
              ),
              builder: (ctx) => SafeArea(
                child: ListView(
                  shrinkWrap: true,
                  padding: const EdgeInsets.fromLTRB(20, 0, 20, 12),
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: Text(
                            label,
                            style: Theme.of(ctx).textTheme.titleLarge,
                          ),
                        ),
                        CloseButton(onPressed: () => Navigator.pop(ctx)),
                      ],
                    ),
                    if (label == tr('识别模型')) ...[
                      Text(
                        tr('手机采集音频，电脑完成转写'),
                        style: Theme.of(ctx).textTheme.bodySmall,
                      ),
                      const SizedBox(height: 16),
                    ],
                    for (final entry in choices.entries) ...[
                      ListTile(
                        contentPadding: const EdgeInsets.symmetric(
                          horizontal: 16,
                          vertical: 4,
                        ),
                        title: Text(entry.value),
                        enabled:
                            widget.upload ||
                            label != tr('识别模型') ||
                            models.any(
                              (m) =>
                                  m['id'] == entry.key &&
                                  m['status'] == 'ready',
                            ),
                        selected: entry.key == value,
                        selectedColor: Theme.of(
                          ctx,
                        ).colorScheme.onInverseSurface,
                        selectedTileColor: Theme.of(
                          ctx,
                        ).colorScheme.inverseSurface,
                        trailing: entry.key == value
                            ? const BreviaIcon(Icons.check)
                            : null,
                        onTap: () => Navigator.pop(ctx, entry.key),
                      ),
                      const SizedBox(height: 6),
                    ],
                  ],
                ),
              ),
            );
            if (selected != null && mounted) setState(() => changed(selected));
          },
          child: Row(
            children: [
              Expanded(
                child: Text(
                  choices[value] ?? '',
                  style: Theme.of(context).textTheme.bodyMedium,
                ),
              ),
              const SizedBox(width: 8),
              const BreviaIcon(Icons.chevron_right, size: 20),
            ],
          ),
        ),
      ],
    ),
  );
  @override
  Widget build(BuildContext context) {
    final ready =
        offline ||
        (widget.upload && models.any((m) => m['id'] == modelId)) ||
        models.any((m) => m['id'] == modelId && m['status'] == 'ready');
    return Scaffold(
      appBar: AppBar(title: Text(tr(widget.upload ? "上传录音" : "新建录音"))),
      bottomNavigationBar: SafeArea(
        top: false,
        child: Padding(
          padding: EdgeInsets.fromLTRB(24, 12, 24, 20),
          child: FilledButton.icon(
            icon: BreviaIcon(
              widget.upload ? Icons.upload_outlined : Icons.mic_none,
              size: 24,
            ),
            style: widget.upload
                ? null
                : FilledButton.styleFrom(
                    backgroundColor: const Color(0xffbb3038),
                    foregroundColor: Colors.white,
                    minimumSize: const Size(48, 54),
                  ),
            onPressed:
                ready &&
                    (participants.text.isEmpty ||
                        (int.tryParse(participants.text) ?? 0) >= 1)
                ? () => Navigator.pop(context, <String, dynamic>{
                    'title': title.text.trim().isEmpty
                        ? defaultMeetingTitle()
                        : title.text.trim(),
                    'language': language,
                    'num_speakers': int.tryParse(participants.text) ?? -1,
                    'offline': offline,
                    if (!offline) ...{
                      'workspace_id': workspace.isEmpty ? null : workspace,
                      'target_language': translation.isEmpty
                          ? null
                          : translation,
                      'refined_model_id': modelId,
                    },
                  })
                : null,
            label: Text(tr(widget.upload ? "上传到这台电脑" : "开始录音")),
          ),
        ),
      ),
      body: SafeArea(
        child: ListView(
          padding: EdgeInsets.all(24),
          children: [
            BreviaPanel(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Row(
                    children: [
                      const BreviaGlyph(Icons.mic_none),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Text(
                          tr('会议标题'),
                          style: Theme.of(context).textTheme.titleMedium,
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 14),

                  TextField(
                    controller: title,
                    style: Theme.of(context).textTheme.titleLarge,
                    maxLength: 120,
                    decoration: InputDecoration(
                      isDense: true,
                      contentPadding: EdgeInsets.symmetric(
                        horizontal: 16,
                        vertical: 12,
                      ),
                      counterText: '',
                      suffixIcon: IconButton(
                        tooltip: tr("清空标题"),
                        onPressed: title.clear,
                        icon: BreviaIcon(Icons.close, size: 18),
                      ),
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 18),
            BreviaPanel(
              child: ListTile(
                contentPadding: EdgeInsets.zero,
                leading: Icon(
                  offline ? Icons.phone_iphone_outlined : Icons.laptop_outlined,
                ),
                title: Text(offline ? tr('仅保存在手机') : widget.computer),
                subtitle: Text(tr(offline ? '连接电脑后可上传' : '手机采集音频，电脑完成转写')),
              ),
            ),
            const SizedBox(height: 16),
            BreviaPanel(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  select(tr("会议语言"), language, languages, (v) {
                    language = v;
                    selectDefault();
                  }),
                  Text(tr("参会人数")),
                  SizedBox(height: 8),
                  TextField(
                    controller: participants,
                    style: Theme.of(context).textTheme.bodyMedium,
                    keyboardType: TextInputType.number,
                    inputFormatters: [
                      FilteringTextInputFormatter.digitsOnly,
                      LengthLimitingTextInputFormatter(3),
                    ],
                    onChanged: (_) => setState(() {}),
                    decoration: InputDecoration(
                      isDense: true,
                      contentPadding: EdgeInsets.symmetric(
                        horizontal: 16,
                        vertical: 12,
                      ),
                      hintText: tr("自动识别"),
                      helperText: tr("用于会后整理，实时转写不标注说话人。"),
                      helperMaxLines: 3,
                    ),
                  ),
                  SizedBox(height: 12),
                  if (!offline) ...[
                    select(tr("工作区"), workspace, {
                      '': tr("不指定工作区"),
                      for (final w in widget.options['workspaces'])
                        w['id']: w['name'],
                    }, (v) => workspace = v),
                    select(tr("翻译为"), translation, {
                      '': tr("不翻译"),
                      for (final e in languages.entries.where(
                        (e) => e.key != 'auto',
                      ))
                        e.key: e.value,
                    }, (v) => translation = v),
                    select(
                      tr("识别模型"),
                      modelId,
                      models.isEmpty
                          ? {'': tr("电脑暂无支持此语言的模型")}
                          : {
                              for (final m in models)
                                m['id']:
                                    '${m['name']}${m['status'] == 'ready' ? '' : tr(" · 未安装")}',
                            },
                      (v) => modelId = v,
                    ),
                  ],
                  SizedBox(height: 8),
                  SizedBox(height: 16),
                  if (!ready)
                    Padding(
                      padding: EdgeInsets.only(bottom: 16),
                      child: Text(tr("请先在电脑的模型库安装所选识别模型，然后返回重新准备会议。")),
                    ),

                  SizedBox(height: 32),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// The same simple phone → transcript diagram as the connection reference.
bool waitingForComputer(Map<String, dynamic> meeting, AppModel? model) {
  final snapshot = meeting['snapshot'] as Map? ?? {};
  final task = snapshot['task'] as Map? ?? {};
  final connected = model != null && meeting['computer'] != null
      ? model.connected && meeting['computer'] == model.desktop?.fingerprint
      : meeting['connected'] == true;
  if (!connected ||
      meeting['localOnly'] == true ||
      meeting['remoteDeleted'] == true ||
      meeting['error'] != null ||
      snapshot['error'] != null ||
      task['state'] == 'failed') {
    return false;
  }
  return task['state'] == 'running' ||
      task['state'] == 'queued' ||
      (meeting['finished'] != true &&
          (['starting', 'recording', 'ended'].contains(meeting['state']) ||
              (snapshot['processed'] as num? ?? 0) <
                  (snapshot['next'] as num? ?? 0)));
}

class TranscriptionActivity extends StatelessWidget {
  final Map<String, dynamic> meeting;
  final AppModel? model;
  const TranscriptionActivity({super.key, required this.meeting, this.model});

  @override
  Widget build(BuildContext context) {
    if (!waitingForComputer(meeting, model)) return const SizedBox.shrink();
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 8),
      child: const _TranscriptionDots(),
    );
  }
}

class _TranscriptionDots extends StatefulWidget {
  const _TranscriptionDots();

  @override
  State<_TranscriptionDots> createState() => _TranscriptionDotsState();
}

class _TranscriptionDotsState extends State<_TranscriptionDots>
    with SingleTickerProviderStateMixin {
  late final controller = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 1200),
  );

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (MediaQuery.disableAnimationsOf(context)) {
      controller.stop();
    } else if (!controller.isAnimating) {
      controller.repeat();
    }
  }

  @override
  void dispose() {
    controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final reduced = MediaQuery.disableAnimationsOf(context);
    return AnimatedBuilder(
      animation: controller,
      builder: (_, _) => Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          for (var i = 0; i < 3; i++)
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 3, vertical: 6),
              child: Opacity(
                opacity: reduced
                    ? 0.6
                    : 0.25 +
                          0.75 *
                              Curves.easeInOut.transform(
                                1 -
                                    (2 * ((controller.value - i * 0.18) % 1) -
                                            1)
                                        .abs(),
                              ),
                child: Container(
                  width: 6,
                  height: 6,
                  decoration: BoxDecoration(
                    shape: BoxShape.circle,
                    color: Theme.of(context).colorScheme.onSurfaceVariant,
                  ),
                ),
              ),
            ),
        ],
      ),
    );
  }
}

class MeetingConnectionStatus extends StatelessWidget {
  final Map<String, dynamic> meeting;
  const MeetingConnectionStatus({super.key, required this.meeting});

  @override
  Widget build(BuildContext context) {
    final connected = meeting['connected'] == true;
    final phase = connected
        ? DeviceLinkPhase.online
        : DeviceLinkPhase.reconnect;
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 8),
      child: Tooltip(
        message: tr(connected ? '已连接' : '正在重新连接'),
        child: Icon(phase.icon, color: phase.ink(context), size: 16),
      ),
    );
  }
}

class ConnectionRecoveryNotice extends StatelessWidget {
  const ConnectionRecoveryNotice({super.key});
  @override
  Widget build(BuildContext context) => Container(
    margin: EdgeInsets.only(top: 20),
    padding: EdgeInsets.all(16),
    decoration: BoxDecoration(
      color: Theme.of(context).colorScheme.surfaceContainerLowest,
      borderRadius: BorderRadius.circular(24),
    ),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        TickerMode(
          enabled: !MediaQuery.disableAnimationsOf(context),
          child: LinearProgressIndicator(semanticsLabel: tr('正在重新连接')),
        ),
        SizedBox(height: 12),
        Text(tr('电脑已休眠或断开，等待开盖或恢复连接')),
        SizedBox(height: 8),
        Text(tr('录音保留在手机，恢复连接后自动补传。')),
      ],
    ),
  );
}

class SavedMeetingPage extends StatelessWidget {
  final AppModel model;
  final String id;
  const SavedMeetingPage({super.key, required this.model, required this.id});
  @override
  Widget build(BuildContext context) => AnimatedBuilder(
    animation: model,
    builder: (_, _) {
      final m = model.meeting(id) ?? <String, dynamic>{};
      final snapshot = m['snapshot'] as Map? ?? {};
      final pending =
          ((m['samples'] as num? ?? 0) - (snapshot['samples'] as num? ?? 0))
              .clamp(0, double.infinity);
      return Scaffold(
        appBar: AppBar(title: Text(m['title'] ?? tr("会议"))),
        body: SafeArea(
          child: ListView(
            padding: EdgeInsets.all(24),
            children: [
              BreviaPanel(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        const BreviaGlyph(Icons.check),
                        const SizedBox(width: 12),
                        Expanded(
                          child: Text(
                            tr('录音已结束'),
                            style: Theme.of(context).textTheme.titleLarge,
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 18),
                    Text(
                      durationText(m['samples'] ?? 0),
                      style: Theme.of(context).textTheme.headlineLarge
                          ?.copyWith(
                            fontSize: 40,
                            fontFeatures: const [FontFeature.tabularFigures()],
                          ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 16),
              BreviaPanel(
                padding: const EdgeInsets.symmetric(
                  horizontal: 14,
                  vertical: 6,
                ),
                child: Column(
                  children: [
                    ListTile(
                      leading: const BreviaIcon(Icons.phone_iphone_outlined),
                      title: Text(tr('手机录音')),
                      trailing: Text(tr('已保存')),
                    ),
                    ListTile(
                      leading: const BreviaIcon(Icons.laptop_outlined),
                      title: Text(tr('传到电脑')),
                      subtitle: Text(
                        m['localOnly'] == true
                            ? tr('尚未上传')
                            : pending > 0
                            ? tr('待补传 {0}', [durationText(pending)])
                            : tr('音频已传输'),
                      ),
                    ),
                    ListTile(
                      leading: const BreviaIcon(Icons.description_outlined),
                      title: Text(tr('会议笔记')),
                      subtitle: Text(
                        m['desktopCapture'] == true
                            ? tr('这场会议由电脑发起，逐字稿和笔记保存在电脑。录音保留在手机，断线后可补传。')
                            : (snapshot['notes'] ?? '').toString().isEmpty
                            ? tr('等待电脑整理')
                            : tr('已收到电脑笔记'),
                      ),
                      trailing: m['desktopCapture'] == true
                          ? null
                          : TranscriptionActivity(meeting: m, model: model),
                    ),
                  ],
                ),
              ),
              if (m['localOnly'] != true &&
                  m['finished'] != true &&
                  m['remoteDeleted'] != true &&
                  m['connected'] == false)
                const ConnectionRecoveryNotice(),
              if (hasUnsyncedHighlights(m)) Text(tr('重点未同步')),
              if (m['remoteDeleted'] == true ||
                  m['error'] != null ||
                  snapshot['error'] != null)
                Padding(
                  padding: EdgeInsets.only(top: 16),
                  child: Text(
                    m['remoteDeleted'] == true
                        ? tr('会议已在电脑永久删除')
                        : m['error']?.toString() ??
                              remoteError(snapshot['error'].toString()),
                    style: TextStyle(
                      color: Theme.of(context).colorScheme.error,
                    ),
                  ),
                ),
              const SizedBox(height: 24),
              if (m['localOnly'] == true) ...[
                FilledButton.icon(
                  onPressed: model.busy
                      ? null
                      : () => uploadRecording(context, model, id),
                  icon: BreviaIcon(Icons.upload_outlined),
                  label: Text(tr("上传到电脑")),
                ),
                SizedBox(height: 12),
              ],
              if (m['localOnly'] != true)
                FilledButton(
                  onPressed: () => Navigator.pushReplacement(
                    context,
                    MaterialPageRoute(
                      requestFocus: false,
                      builder: (_) => MeetingPage(model: model, id: id),
                    ),
                  ),
                  child: Text(
                    tr(m['desktopCapture'] == true ? '手机录音' : '查看转写与笔记'),
                  ),
                )
              else
                OutlinedButton(
                  onPressed: () => Navigator.pushReplacement(
                    context,
                    MaterialPageRoute(
                      requestFocus: false,
                      builder: (_) => MeetingPage(model: model, id: id),
                    ),
                  ),
                  child: Text(tr('手机录音')),
                ),
              TextButton(
                onPressed: () => Navigator.pop(context),
                child: Text(tr('返回会议列表')),
              ),
              if (pending > 0)
                Text(
                  tr("关闭页面不会删除待传录音。"),
                  textAlign: TextAlign.center,
                  style: Theme.of(context).textTheme.bodySmall,
                ),
            ],
          ),
        ),
      );
    },
  );
}
