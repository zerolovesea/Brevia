import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:flutter/widgets.dart';
import 'package:flutter_foreground_task/flutter_foreground_task.dart';
import 'package:nsd/nsd.dart' as nsd;
import 'package:path_provider/path_provider.dart';
import 'package:record/record.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:uuid/uuid.dart';

import 'connection.dart';
import 'desktop_library.dart';
import 'i18n.dart';
import 'recorder.dart';
import 'storage.dart';

class UnsyncedDesktopDraftsException implements Exception {}

class AppModel extends ChangeNotifier with WidgetsBindingObserver {
  DesktopConnection? desktop;
  DesktopLibrary? _library;
  DesktopLibrary? get desktopLibrary {
    final connection = desktop;
    if (connection == null) return _library = null;
    if (_library?.connection != connection) {
      _library = DesktopLibrary(connection);
    }
    return _library;
  }

  List<MeetingData> get desktopMeetings => desktopLibrary?.meetings ?? const [];
  DesktopLibrary? _refreshingLibrary;
  Future<void> refreshLibrary() async {
    final library = desktopLibrary;
    if (library == null || _refreshingLibrary == library || disposed) return;
    _refreshingLibrary = library;
    try {
      await library.refresh();
    } catch (_) {
      // 暂时离线时保留已同步到本机的回看内容。
    } finally {
      if (_refreshingLibrary == library) _refreshingLibrary = null;
    }
    if (!disposed && identical(library, desktopLibrary)) notifyListeners();
  }

  List<Map<String, dynamic>> meetings = [];
  Map<String, dynamic>? live;
  RecordingEngine? engine;
  final inputLevel = ValueNotifier<double>(0);
  Timer? timer;
  bool disposed = false;
  String? _viewedMeetingId;
  String? get viewedMeetingId => _viewedMeetingId;
  set viewedMeetingId(String? value) {
    if (value == _viewedMeetingId) return;
    final previous = _viewedMeetingId;
    _viewedMeetingId = value;
    final cached = _snapshots[previous];
    if (previous != null && cached != null && cached.full) {
      final index = snapshotIndex(cached.data);
      _snapshots[previous] = (
        modified: cached.modified,
        size: cached.size,
        full: false,
        data: index,
      );
      for (final record in meetings.where(
        (record) => record['id'] == previous,
      )) {
        record['snapshot'] = index;
      }
    }
  }

  final Map<
    String,
    ({DateTime modified, int size, bool full, Map<String, dynamic> data})
  >
  _snapshots = {};
  final _phoneNotes = <String, String?>{};
  String notesFor(Map record) =>
      _phoneNotes[record['id']] ??
      record['snapshot']?['notes'] ??
      record['notes'] ??
      '';

  void savedPhoneNotes(String id, String text) {
    _refreshedSnapshots.remove(id);
    if (disposed || meeting(id) == null || _phoneNotes[id] == text) return;
    _phoneNotes[id] = text;
    notifyListeners();
  }

  final Map<String, RecordingEngine> senders = {};
  final Map<String, Completer<void>> pendingCommands = {};

  @override
  void notifyListeners() {
    if (!disposed) super.notifyListeners();
  }

  Future<void> sendCommand(Map<String, dynamic> value) async {
    final id = Uuid().v4();
    final done = Completer<void>();
    pendingCommands[id] = done;
    try {
      FlutterForegroundTask.sendDataToTask({...value, 'commandId': id});
      await done.future.timeout(
        Duration(seconds: 30),
        onTimeout: () {
          throw StateError(tr("录音操作尚未确认，请检查录音状态后重试"));
        },
      );
    } finally {
      pendingCommands.remove(id);
    }
  }

  Future<void> releaseEngines() async {
    await setCapturePreview(false);
    final current = engine;
    if (current != null) {
      await current.dispose();
      engine = null;
    }
    for (final sender in senders.values) {
      await sender.dispose();
    }
    senders.clear();
    live = null;
  }

  bool serviceRunning = false, refreshing = false, busy = false;
  bool foreground = true, checkingDesktop = false;
  AudioRecorder? capturePreview;
  bool desktopMicrophoneSelected = false;
  StreamSubscription<Uint8List>? previewAudio;
  double? previewLevel;
  Future<void> previewChanges = Future.value();

  Future<void> setCapturePreview(bool enabled) {
    final change = previewChanges.then((_) async {
      final wanted =
          enabled &&
          foreground &&
          !busy &&
          !disposed &&
          engine == null &&
          !serviceRunning;
      desktopMicrophoneSelected = wanted;
      if (wanted == (capturePreview != null)) return;
      final previous = capturePreview;
      capturePreview = null;
      previewLevel = null;
      if (!disposed) inputLevel.value = 0;
      await previewAudio?.cancel();
      previewAudio = null;
      await previous?.dispose();
      if (!wanted) return;
      final recorder = AudioRecorder();
      try {
        // 试音不弹权限框；正式开始录音仍走已有的权限确认。
        if (!await recorder.hasPermission(request: false)) {
          await recorder.dispose();
          return;
        }
        final stream = await recorder.startStream(
          RecordConfig(
            encoder: AudioEncoder.pcm16bits,
            sampleRate: 16000,
            numChannels: 1,
            streamBufferSize: 3200,
            androidConfig: AndroidRecordConfig(manageBluetooth: false),
          ),
        );
        capturePreview = recorder;
        notifyListeners();
        previewAudio = stream.listen(
          (bytes) {
            previewLevel = pcmLevel(bytes);
            if (!disposed) inputLevel.value = previewLevel!;
          },
          onError: (Object _) => unawaited(setCapturePreview(false)),
          onDone: () => unawaited(setCapturePreview(false)),
        );
      } catch (_) {
        await recorder.dispose();
      }
    });
    previewChanges = change.catchError(
      (Object e) => debugPrint('Microphone preview unavailable: $e'),
    );
    return previewChanges;
  }

  String? error;
  String appearance = 'system';
  bool desktopOnline = false;
  bool get connected =>
      desktop != null &&
      (live != null ? live!['connected'] == true : desktopOnline);
  nsd.Discovery? discovery;
  Timer? discoveryTimer;
  final Map<String, String> nearby = {};
  final Set<String> greeted = {};
  String? discoveryError;
  bool discovering = false;
  Future<void> discover() async {
    if (discovering || discovery != null || desktop != null) return;
    discovering = true;
    discoveryError = null;
    try {
      discovery = await nsd.startDiscovery(
        '_brevia._tcp',
        ipLookupType: nsd.IpLookupType.v4,
      );
      if (disposed || desktop != null) {
        await stopDiscovery();
        return;
      }
      void found() {
        for (final service in discovery?.services ?? <nsd.Service>[]) {
          for (final ip in service.addresses ?? <InternetAddress>[]) {
            final address = 'https://${ip.address}:${service.port}';
            try {
              DesktopConnection.endpoint(address);
            } catch (_) {
              continue;
            }
            nearby[address] = service.name ?? tr("Brevia 电脑");
            if (greeted.add(address)) {
              unawaited(
                DesktopConnection(
                  address: address,
                  fingerprint: '',
                ).call('GET', '/identity').catchError((Object _) => null),
              );
            }
          }
        }
        notifyListeners();
      }

      discovery!.addListener(found);
      found();
      discoveryTimer = Timer(
        Duration(seconds: 30),
        () => unawaited(stopDiscovery()),
      );
    } catch (_) {
      discoveryError = tr("未能自动发现电脑，请允许局域网访问，或扫码连接。");
    } finally {
      discovering = false;
      notifyListeners();
    }
  }

  Future<void> stopDiscovery() async {
    discoveryTimer?.cancel();
    final current = discovery;
    discovery = null;
    if (current != null) {
      try {
        await nsd.stopDiscovery(current);
      } catch (_) {}
    }
  }

  Future<void>? _initializing;
  Future<void> initialize() => _initializing ??= _initialize().whenComplete(() {
    _initializing = null;
  });

  Future<void> _initialize() async {
    if (disposed || timer != null) return;
    final preferences = await SharedPreferences.getInstance();
    final connection = desktop ?? await DesktopConnection.load();
    if (disposed) {
      if (!identical(connection, desktop)) await connection?.dispose();
      return;
    }
    desktop = connection;
    uiLanguage = preferences.getString('uiLanguage') ?? 'system';
    appearance = preferences.getString('appearance') ?? 'system';
    FlutterForegroundTask.initCommunicationPort();
    FlutterForegroundTask.init(
      androidNotificationOptions: AndroidNotificationOptions(
        channelId: 'brevia_recording',
        channelName: tr("会议录音"),
        onlyAlertOnce: true,
      ),
      iosNotificationOptions: IOSNotificationOptions(
        showNotification: false,
        playSound: false,
      ),
      foregroundTaskOptions: ForegroundTaskOptions(
        eventAction: ForegroundTaskEventAction.repeat(5000),
        autoRunOnBoot: false,
        autoRunOnMyPackageReplaced: false,
        allowWakeLock: true,
        allowWifiLock: true,
      ),
    );
    FlutterForegroundTask.addTaskDataCallback(receive);
    try {
      await desktopLibrary?.load();
    } on FileSystemException catch (e) {
      debugPrint('Could not open the shared meeting cache: $e');
    }
    await refresh(localOnly: true);
    if (disposed) return;
    final lifecycle = WidgetsBinding.instance.lifecycleState;
    if (lifecycle != null) foreground = lifecycle == AppLifecycleState.resumed;
    WidgetsBinding.instance.addObserver(this);
    unawaited(refreshLibrary());
    unawaited(refresh());
    if (desktop == null) unawaited(discover());
    timer = Timer.periodic(Duration(milliseconds: 250), (tick) {
      if (foreground) {
        if (tick.tick % 8 != 0) {
          if (capturePreview != null) unawaited(refresh());
          return;
        }
        unawaited(refreshLibrary());
        if (serviceRunning) {
          unawaited(
            sendCommand({'action': 'reconnect'}).catchError((Object _) {}),
          );
        } else {
          unawaited(desktop?.reconnect() ?? Future.value());
        }
        for (final sender in senders.values) {
          sender.retryAt = DateTime.fromMillisecondsSinceEpoch(0);
        }
        unawaited(refresh());
      }
    });
  }

  void receive(Object data) {
    if (disposed || data is! Map) return;
    final value = Map<String, dynamic>.from(data);
    if (value.containsKey('inputLevel') && !value.containsKey('state')) {
      if (live?['id'] == value['id']) {
        inputLevel.value = (value['inputLevel'] as num).toDouble();
      }
      return;
    }
    if (value.containsKey('commandId')) {
      final done = pendingCommands[value['commandId']];
      if (done != null && !done.isCompleted) {
        if (value['commandError'] != null) {
          done.completeError(StateError(value['commandError']));
        } else {
          done.complete();
        }
      }
      return;
    }
    if (value['fatal'] != null) {
      error = value['fatal'];
      live = null;
    } else {
      live = value;
    }
    inputLevel.value = live?['state'] == 'recording'
        ? (live?['inputLevel'] as num? ?? 0).toDouble()
        : 0;
    notifyListeners();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    foreground = state == AppLifecycleState.resumed;
    if (foreground) {
      unawaited(refreshLibrary());
      unawaited(refresh());
    } else {
      unawaited(setCapturePreview(false));
    }
    notifyListeners();
  }

  Future<void> refresh({bool localOnly = false}) async {
    if (refreshing || checkingDesktop || disposed) return;
    if (busy && (localOnly || capturePreview == null)) return;
    // 连通性探测不持有本地录音锁；离线启动和开始录音不等待网络超时。
    if (!localOnly && desktop != null && !serviceRunning && engine == null) {
      final connection = desktop!;
      final preview = capturePreview;
      bool isCurrent() => !disposed && identical(desktop, connection);
      bool samePreview() => isCurrent() && identical(preview, capturePreview);
      checkingDesktop = true;
      Map<String, dynamic>? captureRequest;
      try {
        await connection.call('GET', '/meetings');
        if (!samePreview()) return;
        desktopOnline = true;
        try {
          final capture = await connection.call('POST', '/capture', {
            'available':
                !busy &&
                foreground &&
                !serviceRunning &&
                engine == null &&
                !meetings.any((m) => m['state'] != 'ended'),
            'level': previewLevel,
          });
          if (!samePreview()) return;
          if (capture['request'] is Map) {
            captureRequest = Map<String, dynamic>.from(capture['request']);
          }
          // 忙碌时仍要执行停止试音；旧连接和已被接管的预览不能影响新会话。
          await setCapturePreview(
            !busy && capture['preview'] == true && captureRequest == null,
          );
        } catch (_) {
          if (samePreview()) await setCapturePreview(false);
          // 旧版电脑没有手机麦克风接口，仍保留原来的手机会议流程。
        }
      } catch (_) {
        if (samePreview()) {
          desktopOnline = false;
          await setCapturePreview(false);
        }
      } finally {
        checkingDesktop = false;
      }
      if (!isCurrent() || busy || serviceRunning || engine != null) return;
      if (captureRequest != null && foreground) {
        try {
          final request = captureRequest;
          await start(
            request['title'],
            desktopRequest: request,
            settings: {
              for (final key in [
                'language',
                'num_speakers',
                'target_language',
                'workspace_id',
                'refined_model_id',
                'speaker_segmentation_model_id',
                'vad_model_id',
              ])
                if (request[key] != null) key: request[key],
            },
          );
        } catch (e) {
          error = e.toString();
          try {
            await connection.call(
              'POST',
              '/meetings/${captureRequest['id']}/state',
              {
                'state': 'interrupted',
                'error': tr('手机未能开始录音，请打开手机 Brevia 后重试'),
              },
            );
          } catch (_) {
            // 桌面开始请求有超时兜底，连接失败不会无限等待。
          }
        }
        notifyListeners();
        return;
      }
      if (capturePreview != null) {
        notifyListeners();
        return;
      }
    }
    if (busy) return;
    refreshing = true;
    try {
      serviceRunning =
          Platform.isAndroid && await FlutterForegroundTask.isRunningService;
      if (engine?.store.meta['finished'] == true ||
          engine?.store.meta['remoteDeleted'] == true ||
          (engine?.store.meta['localOnly'] == true &&
              engine?.store.meta['state'] == 'ended')) {
        await engine!.dispose();
        engine = null;
        live = null;
      }
      final root = await recordingsRoot();
      final records = <Map<String, dynamic>>[];
      for (final dir in await root.list().toList()) {
        if (dir is! Directory) continue;
        try {
          if (!await File('${dir.path}/session.json').exists()) continue;
          final meta = await RecordingStore.metadata(dir);
          final id = meta['id'];
          if (id is! String || dir.path != '${root.path}/$id') {
            throw FormatException(tr('本机数据暂时无法读取，请重试。'));
          }
          // 先收录会话；即使快照或本地草稿暂时不可读，音频仍然可以恢复。
          final record = {...meta, 'snapshot': <String, dynamic>{}};
          records.add(record);
          try {
            record['snapshot'] = await readSnapshot(dir, id);
          } on FileSystemException catch (e) {
            // 笔记和录音保存在独立文件，快照读失败仍要加载。
            error = e.toString();
          }
          if (!_phoneNotes.containsKey(id)) {
            final draft = await readPhoneDraft(
              File('${dir.path}/phone-notes.json'),
            );
            _phoneNotes.putIfAbsent(id, () => draft?['text']);
          }
        } on FormatException catch (e) {
          error = e.toString();
        } on FileSystemException catch (e) {
          error = e.toString();
        }
      }
      final ids = records.map((record) => record['id']).toSet();
      _snapshots.removeWhere((id, _) => !ids.contains(id));
      _phoneNotes.removeWhere((id, _) => !ids.contains(id));
      _refreshedSnapshots.retainAll(ids);
      records.sort(
        (a, b) => '${b['created'] ?? ''}'.compareTo('${a['created'] ?? ''}'),
      );
      if (disposed) return;
      if (!localOnly && desktopOnline && desktop != null && !serviceRunning) {
        final connection = desktop!;
        for (final record in records.where(
          (m) =>
              m['computer'] == connection.fingerprint &&
              m['remoteDeleted'] != true &&
              m['id'] != engine?.store.meta['id'],
        )) {
          final id = record['id'] as String;
          final finished = record['finished'] == true;
          final watch =
              [
                'running',
                'queued',
              ].contains(record['snapshot']?['task']?['state']) ||
              (finished &&
                  (id == viewedMeetingId ||
                      (record['snapshot'] as Map).isEmpty));
          // 异步补传可能在两次刷新之间收尾；先等发送器释放，避免并发改写同一份清单。
          if (finished && senders.containsKey(id)) {
            await senders.remove(id)!.dispose();
            continue;
          }
          final marks = finished ? pendingMarks(record) : <Map>[];
          if (!watch && marks.isEmpty) continue;
          if (marks.isNotEmpty) {
            try {
              await sendMarks(connection, id, marks);
            } on MeetingDeletedException {
              record['remoteDeleted'] = true;
            } catch (_) {
              // 暂时无法补传重点，不妨碍更新任务进度或重建快照。
            }
          }
          if (watch && record['remoteDeleted'] != true) {
            try {
              final snapshot = await connection.call(
                'GET',
                '/meetings/$id/snapshot',
              );
              record['snapshot'] = id == viewedMeetingId
                  ? snapshot
                  : snapshotIndex(snapshot);
              await _saveSnapshot(
                File('${root.path}/$id/snapshot.json'),
                id,
                snapshot,
              );
            } on MeetingDeletedException {
              record['remoteDeleted'] = true;
            } catch (_) {
              // 保留上一次成功的状态，重连后再同步。
            }
          }
          if (record['remoteDeleted'] == true ||
              marks.any((mark) => mark['synced'] != null)) {
            await writeJson(
              File('${root.path}/$id/session.json'),
              {...record}..remove('snapshot'),
            );
          }
        }
      }
      if (!localOnly) await retryPhoneNotes(root, records);
      if (disposed) return;
      meetings = records;
      if (!serviceRunning && engine == null) live = null;
      // 仅为待补传会议保留发送器，复用恢复清单与重试退避；不遍历历史 PCM。
      if (!localOnly && desktopOnline && !serviceRunning && desktop != null) {
        final pending = meetings
            .where(
              (m) =>
                  m['state'] == 'ended' &&
                  m['finished'] != true &&
                  m['remoteDeleted'] != true &&
                  m['computer'] == desktop!.fingerprint &&
                  m['id'] != engine?.store.meta['id'],
            )
            .toList()
            .reversed;
        for (final record in pending) {
          if (disposed) return;
          final id = record['id'] as String;
          var sender = senders[id];
          if (sender == null) {
            final store = await RecordingStore.load(
              Directory('${root.path}/$id'),
            );
            sender = RecordingEngine(store, desktop!, (_) {});
            senders[id] = sender;
          }
          await sender.sync();
          record.addAll(sender.view);
          desktopOnline = sender.connected;
          if (record['finished'] == true || record['remoteDeleted'] == true) {
            await sender.dispose();
            senders.remove(id);
          }
          if (!sender.connected) break;
        }
      }
    } catch (e) {
      error = e.toString();
    } finally {
      refreshing = false;
      notifyListeners();
    }
  }

  Map<String, dynamic>? meeting(String id) {
    if (live?['id'] == id) return live;
    for (final value in meetings) {
      if (value['id'] == id) return value;
    }
    return null;
  }

  Map<String, dynamic> snapshotIndex(Map<String, dynamic> snapshot) =>
      {...snapshot}
        ..remove('segments')
        ..remove('summary');

  final editingPhoneNotes = <String>{};
  final syncingPhoneNotes = <String, Future<void>>{};
  final _refreshedSnapshots = <String>{};

  Future<void> _saveSnapshot(File file, String id, Map snapshot) async {
    await writeJson(file, snapshot);
    _snapshots.remove(id);
    _refreshedSnapshots.add(id);
  }

  Future<void> retryPhoneNotes(
    Directory root,
    List<Map<String, dynamic>> records,
  ) async {
    final connection = desktop;
    if (connection == null || (!connected && _refreshedSnapshots.isEmpty)) {
      return;
    }
    for (final record in records) {
      final id = record['id'] as String;
      final refreshed = _refreshedSnapshots.remove(id);
      if ((!connected && !refreshed) ||
          editingPhoneNotes.contains(id) ||
          record['remoteDeleted'] == true ||
          record['computer'] != connection.fingerprint ||
          !RegExp(r'^[a-f0-9-]{36}$').hasMatch(id)) {
        continue;
      }
      final pending = _retryPhoneNote(
        root,
        id,
        connection,
        record['snapshot']?['notes'],
        refreshed,
      );
      syncingPhoneNotes[id] = pending;
      try {
        await pending;
      } finally {
        syncingPhoneNotes.remove(id);
      }
    }
  }

  Future<void> _retryPhoneNote(
    Directory root,
    String id,
    DesktopConnection connection,
    String? snapshotNotes,
    bool refreshed,
  ) async {
    final file = File('${root.path}/$id/phone-notes.json');
    try {
      if (!await file.exists()) return;
      final raw = await file.readAsString();
      final draft = jsonDecode(raw);
      if (draft is! Map ||
          draft['text'] is! String ||
          (draft['computer'] != null &&
              draft['computer'] != connection.fingerprint)) {
        return;
      }
      final clean = draft['text'] == draft['base'];
      // 新快照与已同步副本不一致时才复核；断线留下的空版本号在重连后继续复核。
      final unverified =
          draft.containsKey('revision') && draft['revision'] == null;
      if (clean && !unverified) {
        if (snapshotNotes == null || snapshotNotes == draft['text']) return;
        if (!refreshed) {
          final cache = File('${root.path}/$id/snapshot.json');
          if (!(await cache.lastModified()).isAfter(
            await file.lastModified(),
          )) {
            return;
          }
        }
      }
      final endpoint = '/desktop-meetings/$id/notes';
      Map? remote;
      if (connected) {
        try {
          remote = await connection.call('GET', endpoint);
        } on MeetingDeletedException {
          rethrow;
        } catch (_) {
          // 与刚取得快照就断网的情况一样，在本机复核。
        }
      }
      if (remote == null) {
        // 新取得的非空笔记可以离线使用。电脑暂时读不到会议时也会返回空串，
        // 此时保留上次确认的正文。未确认版本不会用于提交编辑。
        if (!clean || !refreshed || snapshotNotes == null) return;
        final preview = snapshotNotes.isEmpty ? draft['text'] : snapshotNotes;
        if (unverified && preview == draft['text']) return;
        remote = {'notes': preview};
      }
      // 读取版本和提交期间，编辑器可能已打开或有更晚的保存排队。
      Future<bool> unchanged() async =>
          await file.readAsString() == raw &&
          !hasPendingJsonWrite(file) &&
          !disposed &&
          desktop == connection &&
          !editingPhoneNotes.contains(id);
      if (!clean && remote['notes'] != draft['text']) {
        if (remote['notes'] != draft['base'] || !await unchanged()) return;
        remote = await connection.call('POST', endpoint, {
          'base_revision': remote['revision'],
          'notes': draft['text'],
        });
      }
      if (remote == null || remote['notes'] is! String || !await unchanged()) {
        return;
      }
      await writeJson(file, {
        'base': remote['notes'],
        'text': remote['notes'],
        'revision': remote['revision'],
        'computer': connection.fingerprint,
      });
      _phoneNotes[id] = remote['notes'];
    } catch (_) {
      // 保留草稿；重连重试，冲突交给编辑器。
    }
  }

  Future<void> loadMeetingSnapshot(String id) async {
    final record = meeting(id);
    if (record == null ||
        (record['snapshot'] as Map?)?.containsKey('segments') == true) {
      return;
    }
    try {
      final root = await recordingsRoot();
      final directory = Directory('${root.path}/$id');
      if (!await File('${directory.path}/snapshot.json').exists()) return;
      final snapshot = await readSnapshot(directory, id);
      if (disposed || viewedMeetingId != id) return;
      meeting(id)?['snapshot'] = snapshot;
      notifyListeners();
    } catch (e) {
      error = e.toString();
      notifyListeners();
    }
  }

  Future<Map<String, dynamic>> readSnapshot(
    Directory directory,
    String id,
  ) async {
    final file = File('${directory.path}/snapshot.json');
    final stat = await file.stat();
    if (stat.type != FileSystemEntityType.file) {
      _snapshots.remove(id);
      return {};
    }
    final full = id == viewedMeetingId;
    final cached = _snapshots[id];
    Map<String, dynamic> data;
    if (cached != null &&
        cached.modified == stat.modified &&
        cached.size == stat.size &&
        (!full || cached.full)) {
      if (cached.full == full) return cached.data;
      data = snapshotIndex(cached.data);
    } else {
      data = await readCachedSnapshot(file);
      if (!full) data = snapshotIndex(data);
    }
    _snapshots[id] = (
      modified: stat.modified,
      size: stat.size,
      full: full,
      data: data,
    );
    return data;
  }

  @override
  void didChangeLocales(List<Locale>? locales) {
    if (uiLanguage == 'system') updateRecordingLanguage();
    notifyListeners();
  }

  void updateRecordingLanguage() {
    if (serviceRunning) {
      unawaited(
        sendCommand({
          'action': 'ui-language',
          'language': languageCode,
        }).catchError((Object e) {
          error = e.toString();
          notifyListeners();
        }),
      );
    }
  }

  Future<void> setLanguage(String value) async {
    uiLanguage = value;
    await (await SharedPreferences.getInstance()).setString(
      'uiLanguage',
      value,
    );
    updateRecordingLanguage();
    notifyListeners();
  }

  Future<void> setAppearance(String value) async {
    appearance = value;
    await (await SharedPreferences.getInstance()).setString(
      'appearance',
      value,
    );
    notifyListeners();
  }

  Future<String> start(
    String title, {
    String? existing,
    bool offline = false,
    Map<String, dynamic> settings = const {},
    Map<String, dynamic>? desktopRequest,
  }) async {
    if (busy ||
        serviceRunning ||
        (engine != null && engine!.store.meta['state'] != 'ended')) {
      throw StateError(tr("已有正在进行的录音"));
    }
    if (meetings.any((m) => m['state'] != 'ended' && m['id'] != existing)) {
      throw StateError(tr("请先处理未完成的录音"));
    }
    busy = true;
    notifyListeners();
    try {
      await setCapturePreview(false);
      while (refreshing) {
        await Future<void>.delayed(Duration(milliseconds: 50));
      }
      final permissionRecorder = AudioRecorder();
      final bool allowed;
      try {
        allowed = await permissionRecorder.hasPermission();
      } finally {
        await permissionRecorder.dispose();
      }
      if (!allowed) throw StateError(tr("需要麦克风权限，请前往系统设置"));
      if (Platform.isAndroid) {
        await FlutterForegroundTask.requestNotificationPermission();
      }
      await engine?.dispose();
      engine = null;
      final root = await recordingsRoot();
      final id = existing ?? desktopRequest?['id'] ?? Uuid().v4();
      if (!RegExp(r'^[a-f0-9-]{36}$').hasMatch(id)) {
        throw FormatException(tr('无效会议'));
      }
      final directory = await Directory(
        '${root.path}/$id',
      ).create(recursive: true);
      RecordingStore store;
      if (existing != null) {
        store = await RecordingStore.load(directory);
        offline = store.meta['localOnly'] == true;
        if (!offline &&
            (desktop == null ||
                store.meta['computer'] != desktop!.fingerprint)) {
          throw StateError(tr("请连接这场会议原来的电脑"));
        }
        if (store.meta['state'] == 'ended') throw StateError(tr("这场录音已经结束"));
      } else {
        if (!offline && desktop == null) throw StateError(tr("请先连接电脑"));
        store = RecordingStore(directory, {
          'id': id,
          'title': title.trim().isEmpty ? defaultMeetingTitle() : title.trim(),
          'created': DateTime.now().toIso8601String(),
          'computer': offline ? null : desktop!.fingerprint,
          'localOnly': offline,
          if (desktopRequest != null) 'desktopCapture': true,
          'state': 'starting',
          ...settings,
          'language': settings['language'] ?? 'zh',
          'marks': [],
          'uploaded': 0,
        });
        final request = <String, dynamic>{
          'id': id,
          'title': store.meta['title'],
          ...settings,
          'language': settings['language'] ?? 'zh',
        };
        if (desktopRequest != null) {
          final snapshot = await desktop!.call('GET', '/meetings/$id/snapshot');
          if (snapshot['desktopCapture'] != true ||
              snapshot['stopRequested'] == true ||
              snapshot['ended'] == true) {
            throw StateError(tr('这场录音已经结束'));
          }
        } else if (!offline) {
          await desktop!.call('POST', '/prepare', request);
        }
        await store.save();
        if (!offline) await desktop!.call('POST', '/meetings', request);
      }
      if (existing != null) {
        final gaps = List<dynamic>.from(store.meta['gaps'] ?? []);
        gaps.add({
          'sample': store.samples,
          'resumedAt': DateTime.now().toIso8601String(),
        });
        store.meta['gaps'] = gaps;
        await store.save();
      }
      live = {...store.meta, 'samples': store.samples};
      if (Platform.isAndroid) {
        await FlutterForegroundTask.saveData(key: 'sessionId', value: id);
        final result = await FlutterForegroundTask.startService(
          serviceId: 43187,
          serviceTypes: [ForegroundServiceTypes.microphone],
          notificationTitle: tr("Brevia · 正在开始录音"),
          notificationIcon: NotificationIcon(
            metaDataName: 'com.brevia.recordingIcon',
          ),
          notificationText: tr("点击返回会议"),
          notificationButtons: [
            NotificationButton(id: 'pause', text: tr("暂停")),
            NotificationButton(id: 'return', text: tr("返回会议")),
          ],
          callback: recordingTask,
        );
        if (result is ServiceRequestFailure) {
          throw StateError(result.error.toString());
        }
        serviceRunning = true;
      } else {
        engine = RecordingEngine(store, offline ? null : desktop!, receive);
        await engine!.initialize();
      }
      return id;
    } catch (e) {
      error = e.toString();
      rethrow;
    } finally {
      busy = false;
      notifyListeners();
    }
  }

  Future<void> command(
    String id,
    String action, {
    String note = '',
    int? sample,
  }) async {
    if (live?['id'] == id && (serviceRunning || engine != null)) {
      final data = {'action': action, 'note': note, 'sample': sample};
      if (serviceRunning) {
        await sendCommand(data);
      } else {
        await engine!.command(data);
      }
    } else if (action == 'end') {
      final root = await recordingsRoot();
      final store = await RecordingStore.load(Directory('${root.path}/$id'));
      store.meta['state'] = 'ended';
      await store.save();
      await refresh();
    }
  }

  Future<void> retryMark(String id, String markId, String note) async {
    if (busy || serviceRunning || engine?.store.meta['id'] == id) {
      throw StateError(tr('请等待当前操作完成'));
    }
    if (!Uuid.isValidUUID(fromString: id)) throw FormatException(tr('无效会议'));
    busy = true;
    try {
      while (refreshing) {
        await Future<void>.delayed(const Duration(milliseconds: 50));
      }
      final root = await recordingsRoot();
      final directory = Directory('${root.path}/$id');
      final meta = await RecordingStore.metadata(directory);
      if (meta['state'] != 'ended' ||
          meta['finished'] != true ||
          meta['remoteDeleted'] == true) {
        throw StateError(tr('请先结束录音并完成同步'));
      }
      final mark = (meta['marks'] as List).singleWhere(
        (m) => m['id'] == markId,
      );
      if (mark['synced'] != false) return;
      mark['note'] = note;
      mark.remove('synced');
      await writeJson(File('${directory.path}/session.json'), meta);
      meeting(id)?['marks'] = meta['marks'];
    } finally {
      busy = false;
      notifyListeners();
    }
    await refresh();
  }

  Future<void> updateAddress(String address) async {
    final current = desktop!;
    final candidate = DesktopConnection.fromJson(current.toJson())
      ..address = address;
    await candidate.call('GET', '/meetings');
    current.address = address;
    await current.save();
    if (serviceRunning) {
      await sendCommand({'action': 'address', 'address': address});
    } else if (engine != null) {
      await engine!.command({'action': 'address', 'address': address});
    }
    await refresh();
  }

  Future<void> upload(String id, Map<String, dynamic> settings) async {
    if (busy ||
        serviceRunning ||
        (engine != null && engine!.store.meta['state'] != 'ended')) {
      throw StateError(tr("请先结束录音"));
    }
    final connection = desktop;
    if (connection == null) throw StateError(tr("请先连接电脑"));
    busy = true;
    notifyListeners();
    try {
      while (refreshing) {
        await Future<void>.delayed(Duration(milliseconds: 50));
      }
      if (!RegExp(r'^[a-f0-9-]{36}$').hasMatch(id)) {
        throw FormatException(tr("无效会议"));
      }
      final root = await recordingsRoot();
      final store = await RecordingStore.load(Directory('${root.path}/$id'));
      if (store.meta['localOnly'] != true || store.meta['state'] != 'ended') {
        throw StateError(tr("请先结束录音"));
      }
      final request = {
        'id': id,
        'title': store.meta['title'],
        ...settings,
        'transfer_mode': 'import',
        'num_speakers':
            settings['num_speakers'] ?? store.meta['num_speakers'] ?? -1,
      };
      await connection.call('POST', '/prepare', request);
      if (engine?.store.meta['id'] == id) {
        await engine!.dispose();
        engine = null;
        live = null;
      }
      // 用户确认目标电脑后再持久化绑定；后续失败由原有分片补传恢复。
      store.meta.addAll({
        ...settings,
        'localOnly': false,
        'transfer_mode': 'import',
        'computer': connection.fingerprint,
      });
      await store.save();
    } finally {
      busy = false;
      notifyListeners();
    }
    await refresh();
  }

  Future<void> meetingAction(
    String id,
    String action, {
    String? workspace,
    String? target,
    bool consent = false,
  }) async {
    final record = meeting(id);
    if (record == null || record['finished'] != true) {
      throw StateError(tr("请先结束录音并完成同步"));
    }
    if (desktop == null || record['computer'] != desktop!.fingerprint) {
      throw StateError(tr("请连接这场会议原来的电脑"));
    }
    if (action == 'summary' && !consent) throw StateError(tr('请确认使用电脑生成纪要'));
    final connection = desktop!;
    if (busy) throw StateError(tr('请等待当前操作完成'));
    busy = true;
    try {
      while (refreshing) {
        await Future<void>.delayed(const Duration(milliseconds: 50));
      }
      final receipt = await connection.call('POST', '/meetings/$id/action', {
        if (action == 'summary') 'consent': true,
        'action': action,
        if (action == 'workspace') 'workspace_id': workspace,
        if (action != 'workspace') 'request_id': Uuid().v4(),
        if (action == 'translate') ...{
          'target_language': target,
          'consent': true,
        },
      });
      final root = await recordingsRoot();
      final file = File('${root.path}/$id/snapshot.json');
      // 电脑已接单后就记住任务；即使下一次取结果断线，重开应用也会继续跟进。
      if (receipt is Map && receipt['task'] is Map) {
        final saved = await readCachedSnapshot(file);
        saved['task'] = receipt['task'];
        await writeJson(file, saved);
        record['snapshot'] = id == viewedMeetingId
            ? saved
            : snapshotIndex(saved);
      }
      final snapshot = Map<String, dynamic>.from(
        await connection.call('GET', '/meetings/$id/snapshot'),
      );
      await _saveSnapshot(file, id, snapshot);
      if (live?['id'] == id) live = {...live!, 'snapshot': snapshot};
      if (engine?.store.meta['id'] == id) engine!.snapshot = snapshot;
    } finally {
      busy = false;
      notifyListeners();
    }
    await refresh();
  }

  Future<void> deleteMeeting(String id) async {
    if (busy ||
        serviceRunning ||
        (live?['id'] == id && live?['state'] != 'ended')) {
      throw StateError(tr("请先结束录音并完成同步"));
    }
    busy = true;
    try {
      while (refreshing) {
        await Future<void>.delayed(Duration(milliseconds: 50));
      }
      if (engine?.store.meta['id'] == id) {
        await engine!.dispose();
        engine = null;
        live = null;
      }
      if (!RegExp(r'^[a-f0-9-]{36}$').hasMatch(id)) {
        throw FormatException(tr("无效会议"));
      }
      final root = await recordingsRoot();
      final store = await RecordingStore.load(Directory('${root.path}/$id'));
      await senders.remove(id)?.dispose();
      await store.deleteLocal();
      final temporary = await getTemporaryDirectory();
      for (final extension in ['wav', 'md', 'txt']) {
        final file = File('${temporary.path}/$id.$extension');
        if (await file.exists()) await file.delete();
      }
      meetings.removeWhere((m) => m['id'] == id);
      _phoneNotes.remove(id);
      _snapshots.remove(id);
      _refreshedSnapshots.remove(id);
    } finally {
      busy = false;
      notifyListeners();
    }
  }

  void _checkRecordingBeforeConnectionChange() {
    if (busy ||
        serviceRunning ||
        (engine != null &&
            (engine!.store.meta['state'] != 'ended' ||
                (engine!.store.meta['localOnly'] != true &&
                    engine!.store.meta['finished'] != true &&
                    engine!.store.meta['remoteDeleted'] != true))) ||
        meetings.any(
          (m) =>
              desktop != null &&
              m['computer'] == desktop!.fingerprint &&
              m['finished'] != true &&
              m['remoteDeleted'] != true,
        )) {
      throw StateError(tr("请先完成当前电脑的录音与补传，未传音频会继续保留"));
    }
  }

  Future<void> connect(
    DesktopConnection connection, {
    bool discardSharedDrafts = false,
  }) async {
    _checkRecordingBeforeConnectionChange();
    busy = true;
    try {
      final previous = desktop;
      final switching =
          previous != null &&
          (previous.token != connection.token ||
              previous.fingerprint != connection.fingerprint);
      final oldLibrary = switching ? desktopLibrary : null;
      if (!discardSharedDrafts &&
          await oldLibrary?.hasUnsyncedDrafts() == true) {
        throw UnsyncedDesktopDraftsException();
      }
      await setCapturePreview(false);
      while (refreshing) {
        await Future<void>.delayed(Duration(milliseconds: 50));
      }
      await releaseEngines();
      await connection.save();
      desktop = connection;
      desktopOnline = true;
      if (!identical(previous, connection)) await previous?.dispose();
      await oldLibrary?.forget();
      await stopDiscovery();
    } finally {
      busy = false;
      notifyListeners();
    }
    unawaited(refreshLibrary());
    await refresh();
  }

  Future<void> forget() async {
    _checkRecordingBeforeConnectionChange();
    busy = true;
    try {
      while (refreshing) {
        await Future<void>.delayed(Duration(milliseconds: 50));
      }
      await releaseEngines();
      await desktop?.dispose();
      await vault.delete(key: 'desktop');
      final oldLibrary = _library;
      desktop = null;
      await oldLibrary?.forget();
      desktopOnline = false;
    } finally {
      busy = false;
      notifyListeners();
    }
  }

  @override
  void dispose() {
    disposed = true;
    inputLevel.dispose();
    timer?.cancel();
    for (final done in pendingCommands.values) {
      if (!done.isCompleted) {
        done.completeError(StateError(tr("录音操作尚未确认，请检查录音状态后重试")));
      }
    }
    pendingCommands.clear();
    unawaited(
      () async {
        while (refreshing) {
          await Future<void>.delayed(Duration(milliseconds: 50));
        }
        await releaseEngines();
        await desktop?.dispose();
      }().catchError((Object e) => debugPrint('Recording cleanup failed: $e')),
    );
    unawaited(stopDiscovery());
    WidgetsBinding.instance.removeObserver(this);
    FlutterForegroundTask.removeTaskDataCallback(receive);
    super.dispose();
  }
}
