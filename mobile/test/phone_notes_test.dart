import 'dart:convert';
import 'dart:io';

import 'package:brevia_mobile/app_model.dart';
import 'package:brevia_mobile/connection.dart';
import 'package:brevia_mobile/i18n.dart';
import 'package:brevia_mobile/main.dart';
import 'package:brevia_mobile/meeting_artifacts.dart';
import 'package:brevia_mobile/storage.dart';
import 'package:flutter/material.dart';
import 'package:flutter_markdown/flutter_markdown.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';

import 'phone_notes_fixture.dart';

class NotesDesktop extends DesktopConnection {
  NotesDesktop() : super(address: 'https://192.168.1.2', fingerprint: 'test');
  String notes = 'desktop update';
  bool offlineAfterSnapshot = false;
  bool disconnectAfterSnapshot = false, offline = false;
  int reads = 0, writes = 0;
  Future<void> Function()? onRead;

  @override
  Future<dynamic> call(String method, String route, [Object? data]) async {
    if (offline) throw const SocketException('offline');
    if (route == '/meetings') return [];
    if (route == '/capture') return {'preview': false};
    if (route.endsWith('/action')) return {'saved': true};
    if (route.endsWith('/snapshot')) {
      offline = disconnectAfterSnapshot;
      return {
        'notes': notes,
        'segments': [],
        'task': {'state': 'done'},
      };
    }
    if (route.endsWith('/notes')) {
      if (method == 'POST') {
        writes++;
        notes = (data as Map)['notes'];
      } else {
        reads++;
        await onRead?.call();
      }
      if (offlineAfterSnapshot) throw const SocketException('offline');
      return {'notes': notes, 'revision': 'confirmed'};
    }
    throw StateError(route);
  }
}

void main() {
  const id = 'b46cbe75-c097-436b-9322-55c336203f38';
  const share = MethodChannel('dev.fluttercommunity.plus/share');
  setUp(() => uiLanguage = 'zh');
  tearDown(() => uiLanguage = 'system');

  Future<File> createMeeting(Directory root, {required bool running}) async {
    final dir = await Directory(
      '${root.path}/recordings/$id',
    ).create(recursive: true);
    await RecordingStore(dir, {
      'id': id,
      'computer': 'test',
      'title': 'Notes',
      'state': 'ended',
      'finished': true,
    }).save();
    await writeJson(File('${dir.path}/snapshot.json'), {
      'notes': 'old',
      'task': {'state': running ? 'running' : 'done'},
    });
    final draft = File('${dir.path}/phone-notes.json');
    await writeJson(draft, {
      'text': 'old',
      'base': 'old',
      'revision': 'previous',
    });
    return draft;
  }

  for (final (scenario, move, disconnect) in [
    ('workspace move', true, false),
    ('workspace move followed by a disconnect', true, true),
    ('completed task and lost notes response', false, false),
  ]) {
    testWidgets('offline Markdown follows a $scenario', (tester) async {
      final root = useNotesStorage();
      final messenger = tester.binding.defaultBinaryMessenger;
      String? exported;
      messenger.setMockMethodCallHandler(share, (call) async {
        final path = (call.arguments['paths'] as List).single as String;
        expect(path, endsWith('.md'));
        exported = File(path).readAsStringSync();
        return 'ok';
      });
      addTearDown(() => messenger.setMockMethodCallHandler(share, null));
      final host = NotesDesktop()
        ..offlineAfterSnapshot = !move
        ..disconnectAfterSnapshot = disconnect;
      final model = (await tester.runAsync(() async {
        await createMeeting(root, running: !move);
        final phone = AppModel()..desktop = host;
        await phone.refresh();
        if (move) await phone.meetingAction(id, 'workspace', workspace: null);
        expect(host.reads, disconnect ? 0 : 1);
        expect(phone.connected, !disconnect);
        phone.dispose();
        final reopened = AppModel();
        await reopened.refresh(localOnly: true);
        return reopened;
      }))!;
      addTearDown(model.dispose);
      await tester.pumpWidget(
        MaterialApp(
          theme: breviaTheme(Brightness.light),
          home: MeetingPage(model: model, id: id, initialTab: 1),
        ),
      );
      await waitForNotes(
        tester,
        () => find.byType(MarkdownBody).evaluate().isNotEmpty,
      );
      expect(
        tester.widget<MarkdownBody>(find.byType(MarkdownBody)).data,
        host.notes,
      );
      await tester.tap(find.byTooltip('导出'));
      await tester.pumpAndSettle();
      await tester.tap(find.widgetWithText(FilledButton, '导出'));
      await waitForNotes(tester, () => exported != null);
      expect(exported, host.notes);
      await tester.pumpWidget(const SizedBox.shrink());
      host.offlineAfterSnapshot = host.offline = false;
      model.desktop = host;
      await tester.runAsync(() async {
        await model.refresh();
        await model.refresh();
      });
      expect(host.reads, move ? 1 : 2);
      expect(host.writes, 0);
    });
  }

  test(
    'an unavailable snapshot cannot clear notes or overwrite divergent edits',
    () async {
      final root = useNotesStorage();
      final draft = await createMeeting(root, running: true);
      final host = NotesDesktop()
        ..notes = ''
        ..offlineAfterSnapshot = true;
      final phone = AppModel()..desktop = host;
      addTearDown(phone.dispose);
      await phone.refresh();
      expect((await readPhoneDraft(draft))?['text'], 'old');
      host.offlineAfterSnapshot = false;
      await phone.refresh();
      expect((await readPhoneDraft(draft))?['text'], '');
      await writeJson(draft, {'text': 'offline edit', 'base': ''});
      host.notes = 'another desktop edit';
      phone.viewedMeetingId = id;
      await phone.refresh();
      expect(host.writes, 0);
      expect((await readPhoneDraft(draft))?['text'], 'offline edit');
      expect(host.notes, 'another desktop edit');
      // 电脑回到同一基线也不能上传读取版本期间已经被替换的旧编辑。
      host.notes = '';
      host.onRead = () => writeJson(draft, {'text': 'newer edit', 'base': ''});
      await phone.refresh();
      expect(host.writes, 0);
      expect((await readPhoneDraft(draft))?['text'], 'newer edit');
      host.onRead = null;
      await phone.refresh();
      expect(host.writes, 1);
      expect(host.notes, 'newer edit');
    },
  );

  testWidgets('phone notes save on background before the debounce fires', (
    tester,
  ) async {
    final file = createNotesDraft(id);
    await tester.runAsync(() async {
      await file.writeAsString(
        jsonEncode({'text': '# 标题\n\n**重点**', 'base': ''}),
      );
    });
    final model = AppModel()
      ..meetings = [
        {
          'id': id,
          'title': 'Local notes',
          'state': 'ended',
          'localOnly': true,
          'samples': 16000,
          'snapshot': {'segments': []},
        },
      ];
    addTearDown(model.dispose);
    await tester.pumpWidget(
      MaterialApp(
        theme: breviaTheme(Brightness.light),
        home: MeetingPage(model: model, id: id, initialTab: 1),
      ),
    );
    await waitForNotes(tester, () => find.text('编辑').evaluate().isNotEmpty);
    expect(find.byType(TextField), findsNothing);
    expect(
      tester.widget<MarkdownBody>(find.byType(MarkdownBody)).data,
      '# 标题\n\n**重点**',
    );
    await tester.tap(find.byTooltip('导出'));
    await tester.pumpAndSettle();
    expect(find.text('我的笔记'), findsOneWidget);
    expect(find.text('会议录音'), findsOneWidget);
    Navigator.pop(tester.element(find.text('我的笔记')));
    await tester.pumpAndSettle();
    await tester.tap(find.text('编辑'));
    await tester.pump();
    await tester.enterText(find.byType(TextField).first, 'before');
    await tester.pump();
    await tester.enterText(find.byType(TextField).first, 'before + last edit');
    await tester.pump();
    final export = tester.widget<MeetingExportButton>(
      find.byType(MeetingExportButton),
    );
    expect(export.snapshot['notes'], 'before + last edit');
    expect(export.documentNotesCurrent, false);
    model.didChangeAppLifecycleState(AppLifecycleState.paused);
    await waitForNotes(
      tester,
      () => model.notesFor(model.meetings.single) == 'before + last edit',
    );
    expect(savedNoteText(file), 'before + last edit');
    await tester.pumpWidget(const SizedBox.shrink());
    expect(tester.takeException(), isNull);
  });
}
