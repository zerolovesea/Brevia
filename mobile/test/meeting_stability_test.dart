import 'package:brevia_mobile/app_model.dart';
import 'package:brevia_mobile/connection.dart';
import 'package:brevia_mobile/i18n.dart';
import 'package:brevia_mobile/main.dart';
import 'package:brevia_mobile/recording_controls.dart';
import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_test/flutter_test.dart';

/// 原生截图与组件测试共用相同状态序列和几何断言。
Future<void> verifyMeetingStability(
  WidgetTester tester, {
  required Brightness brightness,
  required double scale,
  required String language,
  Future<void> Function(String)? capture,
}) async {
  uiLanguage = language;
  Future<void> show(Widget child) async {
    await tester.pumpWidget(
      MaterialApp(
        key: UniqueKey(),
        debugShowCheckedModeBanner: false,
        theme: breviaTheme(brightness),
        locale: Locale(languageCode),
        supportedLocales: languageNames.keys.map(Locale.new).toList(),
        localizationsDelegates: GlobalMaterialLocalizations.delegates,
        builder: (context, child) => MediaQuery(
          data: MediaQuery.of(
            context,
          ).copyWith(textScaler: TextScaler.linear(scale)),
          child: child!,
        ),
        home: child,
      ),
    );
    await tester.pump(const Duration(milliseconds: 240));
  }

  const initial = 12096000; // 12:36
  const later = initial + 16000; // 12:37
  for (final mode in ['online', 'local', 'desktop']) {
    final model = AppModel()
      ..serviceRunning = true
      ..desktop = DesktopConnection(
        address: 'https://192.168.1.24:43187',
        fingerprint: 'stability-fixture',
        name: 'MacBook Pro',
      );
    model.live = {
      'id': 'stability',
      'title': '产品周会',
      'state': 'recording',
      'localOnly': mode == 'local',
      'desktopCapture': mode == 'desktop',
      'connected': true,
      'samples': initial,
      'inputLevel': .5,
      'marks': <Map<String, dynamic>>[],
      'snapshot': {
        'samples': initial,
        'segments': [
          {'start_ms': 0, 'text': '保留的转写'},
        ],
      },
    };
    await show(MeetingPage(model: model, id: 'stability'));
    final clock = find.descendant(
      of: find.byType(RecordingSignal),
      matching: find.textContaining(RegExp(r'^12:3[67]$')),
    );
    if (mode != 'online') {
      final scrollable = find.descendant(
        of: find.byKey(const ValueKey('recording-focus-scroll')),
        matching: find.byType(Scrollable),
      );
      // 超大字体仍可滚动访问所有操作，默认字号应单屏可用。
      await tester.scrollUntilVisible(
        clock,
        150,
        scrollable: scrollable.first,
        maxScrolls: 30,
      );
      await tester.pumpAndSettle();
    }
    final controls = tester.getRect(find.byType(RecordingControls));
    final tabs = mode == 'online' ? tester.getRect(find.text(tr('转写'))) : null;
    final clockTop = mode == 'online' ? null : tester.getTopLeft(clock).dy;
    // 断连时手机继续录音，重连后电脑侧才追平。本机录音无需模拟网络切换。
    for (final (state, connected, samples, transferred) in [
      ('recording', true, initial, initial),
      ('paused', true, initial, initial),
      if (mode != 'local') ...[
        ('recording', false, later, initial),
        ('paused', false, later, initial),
        ('paused', true, later, later),
      ],
      ('recording', true, later, later),
    ]) {
      final label = '$mode-$state-$connected-$samples-$transferred';
      model.live!.addAll({
        'samples': samples,
        'state': state,
        'connected': connected,
        'inputLevel': state == 'paused' ? 0.0 : .8,
      });
      model.live!['snapshot']['samples'] = transferred;
      model.notifyListeners();
      await tester.pump(const Duration(milliseconds: 240));
      expect(tester.takeException(), isNull, reason: label);
      expect(
        tester.getRect(find.byType(RecordingControls)),
        controls,
        reason: label,
      );
      expect(
        find.byTooltip(tr(state == 'paused' ? '继续' : '暂停')).hitTestable(),
        findsOneWidget,
        reason: label,
      );
      expect(
        find.byTooltip(tr('结束')).hitTestable(),
        findsOneWidget,
        reason: label,
      );
      expect(find.text(tr('已恢复连接')), findsNothing);
      expect(find.text(tr('音频已传输')), findsNothing);
      if (tabs != null) {
        expect(tester.getRect(find.text(tr('转写'))), tabs, reason: label);
        expect(
          find.byTooltip(tr(connected ? '已连接' : '正在重新连接')),
          findsOneWidget,
        );
        expect(find.byType(LinearProgressIndicator), findsNothing);
      } else {
        expect(
          tester.getTopLeft(clock).dy,
          closeTo(clockTop!, .01),
          reason: label,
        );
        void expectTime(String title, int count) {
          final column = find
              .ancestor(of: find.text(tr(title)), matching: find.byType(Column))
              .first;
          expect(
            find.descendant(
              of: column,
              matching: find.text(count == initial ? '12:36' : '12:37'),
            ),
            findsOneWidget,
            reason: '$label $title',
          );
        }

        expectTime('已存本机', samples);
        if (mode == 'desktop') {
          expect(find.text(tr(connected ? '已连接' : '离线')), findsOneWidget);
          expectTime('已传电脑', transferred);
        } else {
          expect(find.text(tr('已传电脑')), findsNothing);
        }
      }
      expect(
        tester.widget<Text>(clock).data,
        samples == initial ? '12:36' : '12:37',
      );
      final signal = find.byType(RecordingSignal);
      final paused = state == 'paused';
      final marker = find.descendant(
        of: signal,
        matching: find.byIcon(paused ? Icons.pause : Icons.circle),
      );
      expect(marker, findsOneWidget, reason: label);
      if (paused) {
        expect(
          tester.widget<Icon>(marker).color,
          Theme.of(tester.element(signal)).colorScheme.onSurfaceVariant,
          reason: label,
        );
      }
      if (capture != null) await capture(label);
    }
    await tester.pumpWidget(const SizedBox());
    model.dispose();
  }
  final model = AppModel()
    ..desktopOnline = true
    ..desktop = DesktopConnection(
      address: 'https://192.168.1.24:43187',
      fingerprint: 'stability-fixture',
      name: 'MacBook Pro',
    );
  await show(
    Scaffold(
      body: SafeArea(child: ConnectionPage(model: model)),
    ),
  );
  final row = find.text(tr('自动重连'));
  await tester.scrollUntilVisible(
    row,
    150,
    scrollable: find.byType(Scrollable).first,
    maxScrolls: 30,
  );
  await tester.pumpAndSettle();
  final position = tester.getTopLeft(row);
  for (final connected in [true, false, true]) {
    model.desktopOnline = connected;
    model.notifyListeners();
    await tester.pump(const Duration(milliseconds: 240));
    expect(tester.takeException(), isNull);
    expect(find.text(tr(connected ? '已连接' : '离线 · 已保留信任')), findsOneWidget);
    expect(tester.getTopLeft(row), position);
    if (capture != null) await capture('connection-$connected');
  }
  await tester.pumpWidget(const SizedBox());
  model.dispose();
}

void main() {
  for (final width in [320.0, 393.0]) {
    for (final brightness in Brightness.values) {
      for (final scale in [1.0, 2.0]) {
        for (final language in languageNames.keys) {
          testWidgets(
            '$width ${brightness.name} $scale $language',
            (tester) async {
              tester.view.physicalSize = Size(width, width == 320 ? 640 : 852);
              tester.view.devicePixelRatio = 1;
              tester.view.padding = const FakeViewPadding(top: 59, bottom: 34);
              addTearDown(tester.view.resetPhysicalSize);
              addTearDown(tester.view.resetDevicePixelRatio);
              addTearDown(tester.view.resetPadding);
              addTearDown(() => uiLanguage = 'system');
              await verifyMeetingStability(
                tester,
                brightness: brightness,
                scale: scale,
                language: language,
              );
            },
            variant: const TargetPlatformVariant({
              TargetPlatform.iOS,
              TargetPlatform.android,
            }),
          );
        }
      }
    }
  }
}
