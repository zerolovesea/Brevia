import 'dart:convert';
import 'dart:io';

import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';

/// 笔记读写和导出都使用本用例独有的文件目录。
Directory useNotesStorage() {
  const paths = MethodChannel('plugins.flutter.io/path_provider');
  final root = Directory.systemTemp.createTempSync('brevia-notes-');
  final messenger =
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
  messenger.setMockMethodCallHandler(paths, (_) async => root.path);
  addTearDown(() {
    messenger.setMockMethodCallHandler(paths, null);
    root.deleteSync(recursive: true);
  });
  return root;
}

File createNotesDraft(String id) {
  final draft = File(
    '${useNotesStorage().path}/recordings/$id/phone-notes.json',
  );
  draft.parent.createSync(recursive: true);
  return draft;
}

/// 等待真实文件操作完成，保持测试时钟不变，避免意外触发防抖保存。
Future<void> waitForNotes(WidgetTester tester, bool Function() ready) async {
  for (var i = 0; i < 50 && !ready(); i++) {
    await tester.runAsync(
      () => Future<void>.delayed(const Duration(milliseconds: 10)),
    );
    await tester.pump();
  }
  expect(ready(), isTrue, reason: '笔记文件操作未完成');
}

String? savedNoteText(File draft) => draft.existsSync()
    ? jsonDecode(draft.readAsStringSync())['text'] as String?
    : null;
