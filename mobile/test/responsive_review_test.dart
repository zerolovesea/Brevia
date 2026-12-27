import 'package:brevia_mobile/app_model.dart';
import 'package:brevia_mobile/connection.dart';
import 'package:brevia_mobile/design_system.dart';
import 'package:brevia_mobile/i18n.dart';
import 'package:brevia_mobile/main.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'phone_notes_fixture.dart';

void main() {
  setUp(() => uiLanguage = 'zh');
  tearDown(() => uiLanguage = 'system');

  Future<void> show(
    WidgetTester tester,
    Widget page, {
    double scale = 1,
    Finder? waitFor,
  }) async {
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = const Size(320, 568);
    addTearDown(tester.view.reset);
    await tester.pumpWidget(
      MaterialApp(
        theme: breviaTheme(Brightness.light),
        builder: (context, child) => MediaQuery(
          data: MediaQuery.of(
            context,
          ).copyWith(textScaler: TextScaler.linear(scale)),
          child: child!,
        ),
        home: page,
      ),
    );
    if (waitFor != null) {
      await waitForNotes(tester, () => waitFor.evaluate().isNotEmpty);
    }
    await tester.pumpAndSettle();
  }

  AppModel library(int count) {
    final model = AppModel()
      ..meetings = [
        {
          'id': 'fixture',
          'title': 'Review',
          'state': 'ended',
          'finished': true,
          'samples': 5000000,
          'snapshot': {
            'segments': [
              for (var i = 0; i < count; i++)
                {'start_ms': i * 1000, 'text': 'Line $i.'},
            ],
          },
        },
      ];
    addTearDown(model.dispose);
    return model;
  }

  testWidgets('long transcripts mount only the visible rows and scroll cache', (
    tester,
  ) async {
    final model = library(500);
    await show(tester, MeetingPage(model: model, id: 'fixture', initialTab: 0));
    expect(find.byType(SelectableText).evaluate().length, lessThan(30));
    expect(find.text('Line 0.'), findsOneWidget);
    await tester.enterText(find.byType(TextField), '499');
    await tester.pumpAndSettle();
    expect(find.text('Line 499.').hitTestable(), findsOneWidget);
    expect(find.text('Line 0.'), findsNothing);
  });

  testWidgets('returning to a filtered transcript restores its visible query', (
    tester,
  ) async {
    await show(
      tester,
      MeetingPage(model: library(3), id: 'fixture', initialTab: 0),
    );
    await tester.enterText(find.byType(TextField), 'Line 1');
    await tester.pumpAndSettle();
    await tester.tap(find.text(tr('会议纪要')));
    await tester.pumpAndSettle();
    await tester.tap(find.text(tr('转写')));
    await tester.pumpAndSettle();
    expect(
      tester
          .widget<EditableText>(find.byType(EditableText).first)
          .controller
          .text,
      'Line 1',
    );
    expect(find.text('Line 0.'), findsNothing);
    await tester.enterText(find.byType(TextField), '');
    await tester.pumpAndSettle();
    expect(find.text('Line 0.'), findsOneWidget);
  });

  testWidgets(
    'paired home keeps the three destinations aligned with larger text',
    (tester) async {
      uiLanguage = 'de';
      final model = library(1)
        ..desktop = DesktopConnection(
          address: 'https://192.168.0.1',
          fingerprint: 'fixture',
        );
      await show(tester, Home(model: model), scale: 1.6);
      final buttons = [
        for (final label in ['会议', '笔记', '设置'])
          find.widgetWithText(TextButton, tr(label)),
      ];
      expect(buttons.map((b) => tester.getRect(b).top).toSet(), hasLength(1));
      for (final b in buttons) {
        expect(b.hitTestable(), findsOneWidget);
      }
      final search = find.byTooltip(tr('搜索会议'));
      expect(search.hitTestable(), findsOneWidget);
      final create = find.widgetWithText(FilledButton, tr('新建录音'));
      expect(create.hitTestable(), findsOneWidget);
      expect(
        tester.getTopLeft(create).dy,
        greaterThanOrEqualTo(
          tester.getBottomLeft(find.byTooltip(tr('本机会议'))).dy,
        ),
      );
      await tester.tap(search);
      await tester.pumpAndSettle();
      await tester.enterText(find.byType(TextField), 'review');
      await tester.pumpAndSettle();
      expect(find.text('Review'), findsOneWidget);
      await tester.tap(find.byTooltip(tr('关闭')).first);
      await tester.pumpAndSettle();
      expect(create.hitTestable(), findsOneWidget);
    },
  );

  testWidgets('narrow meeting opens with current destination visible', (
    tester,
  ) async {
    uiLanguage = 'de';
    await show(
      tester,
      MeetingPage(model: library(1), id: 'fixture', initialTab: 1),
      scale: 1.5,
    );
    final selected = find.descendant(
      of: find.byType(MeetingDestinations),
      matching: find.text(tr('笔记')),
    );
    expect(selected.hitTestable(), findsOneWidget);
  });

  testWidgets(
    'live transcript follows the tail until the reader scrolls back',
    (tester) async {
      final model = library(100)..serviceRunning = true;
      final rows = model.meetings.first['snapshot']['segments'] as List;
      for (var i = 10; i < rows.length - 1; i++) {
        rows[i]['text'] =
            'A much longer line of spoken text that wraps on small phones. ' *
            3;
      }
      model.live = model.meetings.removeAt(0)..['state'] = 'recording';
      await show(tester, MeetingPage(model: model, id: 'fixture'));
      expect(find.text('Line 99.').hitTestable(), findsOneWidget);
      await tester.drag(find.byType(ListView).last, const Offset(0, 230));
      await tester.pumpAndSettle();
      expect(find.text(tr('回到最新')), findsOneWidget);
      rows.add({'start_ms': 100000, 'text': 'New tail'});
      model.notifyListeners();
      await tester.pumpAndSettle();
      expect(find.text('New tail').hitTestable(), findsNothing);
      await tester.tap(find.text(tr('回到最新')));
      await tester.pumpAndSettle();
      expect(find.text('New tail').hitTestable(), findsOneWidget);
    },
  );

  testWidgets('appending live segments preserves the line being read', (
    tester,
  ) async {
    final model = library(500)..serviceRunning = true;
    final rows = model.meetings.first['snapshot']['segments'] as List;
    model.live = model.meetings.removeAt(0)..['state'] = 'recording';
    await show(tester, MeetingPage(model: model, id: 'fixture'));
    expect(find.text('Line 499.').hitTestable(), findsOneWidget);
    expect(find.byType(SelectableText).evaluate().length, lessThan(30));
    await tester.drag(find.byType(ListView).last, const Offset(0, 420));
    await tester.pumpAndSettle();
    final visible = find.byType(SelectableText).hitTestable().first;
    final anchor = find.text(tester.widget<SelectableText>(visible).data!);
    final position = tester.getTopLeft(anchor);
    for (var i = 0; i < 5; i++) {
      rows.add({'start_ms': (500 + i) * 1000, 'text': 'New $i'});
      model.notifyListeners();
      await tester.pumpAndSettle();
      expect(tester.getTopLeft(anchor), position);
    }
    await tester.tap(find.text(tr('回到最新')));
    await tester.pumpAndSettle();
    expect(find.text('New 4').hitTestable(), findsOneWidget);
  });

  for (final lang in ['zh', 'de', 'ru']) {
    testWidgets('live notes with keyboard $lang', (tester) async {
      uiLanguage = lang;
      const id = 'b46cbe75-c097-436b-9322-55c336203f38';
      final draft = createNotesDraft(id);
      final model = library(10)..serviceRunning = true;
      model.live = model.meetings.removeAt(0)
        ..['id'] = id
        ..['state'] = 'recording'
        ..['finished'] = false;
      final editor = find.byType(EditableText);
      await show(
        tester,
        MeetingPage(model: model, id: id, initialTab: 1),
        scale: 1.6,
        waitFor: editor,
      );
      final list = find
          .ancestor(of: editor, matching: find.byType(ListView))
          .first;
      await tester.ensureVisible(editor);
      await tester.pumpAndSettle();
      final visibleEditor = tester
          .getRect(editor)
          .intersect(tester.getRect(list));
      expect(visibleEditor.isEmpty, isFalse);
      await tester.tapAt(visibleEditor.center);
      await tester.pump();
      tester.view.padding = const FakeViewPadding(top: 24);
      tester.view.viewInsets = const FakeViewPadding(bottom: 310);
      await tester.pumpAndSettle();
      expect(tester.widget<EditableText>(editor).focusNode.hasFocus, isTrue);
      expect(find.byTooltip(tr('暂停')).hitTestable(), findsOneWidget);
      tester.testTextInput.enterText('Meeting');
      await tester.pumpAndSettle();
      expect(find.text('Meeting'), findsOneWidget);
      final render = tester.state<EditableTextState>(editor).renderEditable;
      final caret = render.getLocalRectForCaret(const TextPosition(offset: 7));
      final viewport = tester.getRect(list);
      expect(viewport.height, greaterThan(48));
      expect(
        viewport.bottom,
        lessThanOrEqualTo(
          tester.view.physicalSize.height - tester.view.viewInsets.bottom,
        ),
      );
      expect(
        render.localToGlobal(caret.topLeft).dy,
        greaterThanOrEqualTo(viewport.top),
      );
      expect(
        render.localToGlobal(caret.bottomLeft).dy,
        lessThanOrEqualTo(viewport.bottom),
      );
      await tester.pump(const Duration(milliseconds: 400));
      await waitForNotes(
        tester,
        () => model.notesFor(model.live!) == 'Meeting',
      );
      expect(savedNoteText(draft), 'Meeting');
      await tester.pumpWidget(const SizedBox.shrink());
    });
    testWidgets('pending transfer leaves room for transcription in $lang', (
      tester,
    ) async {
      uiLanguage = lang;
      final model = library(10);
      model.meetings.first['finished'] = false;
      await show(
        tester,
        MeetingPage(model: model, id: 'fixture', initialTab: 0),
        scale: 2.0,
      );
      tester.view.padding = const FakeViewPadding(top: 24);
      await tester.pumpAndSettle();
      expect(find.text('Line 0.').hitTestable(), findsOneWidget);
    });
    testWidgets('home actions remain reachable in $lang', (tester) async {
      uiLanguage = lang;
      final model = library(10);
      await show(tester, Home(model: model), scale: 2.0);
      tester.view.padding = const FakeViewPadding(top: 24);
      await tester.pumpAndSettle();
      expect(find.byTooltip(tr('搜索会议')).hitTestable(), findsOneWidget);
      expect(
        find.widgetWithText(FilledButton, tr('新建录音')).hitTestable(),
        findsOneWidget,
      );
    });
  }
  for (final scale in [1.3, 2.0]) {
    testWidgets(
      'keyboard leaves the first match reachable at text scale $scale',
      (tester) async {
        await show(
          tester,
          MeetingPage(model: library(10), id: 'fixture', initialTab: 0),
          scale: scale,
        );
        tester.view.padding = const FakeViewPadding(top: 24);
        await tester.tap(find.byType(TextField));
        tester.view.viewInsets = const FakeViewPadding(bottom: 310);
        await tester.enterText(find.byType(TextField), 'Line 1');
        await tester.pumpAndSettle();
        expect(find.text('Line 1.').hitTestable(), findsOneWidget);
        expect(find.text('Line 0.'), findsNothing);
        tester.view.viewInsets = FakeViewPadding.zero;
        await tester.pumpAndSettle();
        expect(find.byType(MeetingDestinations), findsOneWidget);
        expect(find.text('Line 1.'), findsOneWidget);
        expect(find.text('Line 0.'), findsNothing);
      },
    );
  }
}
