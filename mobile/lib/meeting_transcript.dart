import 'package:flutter/material.dart';

import 'i18n.dart';
import 'meeting_artifacts.dart';
import 'storage.dart';

String mobileSpeakerName(dynamic name) {
  final value = name?.toString() ?? '';
  if ([
    'local-user',
    'local user',
    'local_user',
  ].contains(value.toLowerCase())) {
    return tr('说话人');
  }
  return value.isEmpty ? tr('说话人') : value;
}

/// 只构建可见段落。说话人颜色以完整逐字稿为准，搜索时不重新分配。
class MeetingTranscript extends StatelessWidget {
  const MeetingTranscript({
    super.key,
    required this.segments,
    required this.readingLimit,
    required this.ended,
    required this.query,
    required this.controller,
    required this.onSeek,
    required this.activity,
  });

  final List<dynamic> segments;
  final int? readingLimit;
  final bool ended;
  final String query;
  final ScrollController controller;
  final ValueChanged<int> onSeek;
  final Widget? activity;

  @override
  Widget build(BuildContext context) {
    final rows = query.isEmpty
        ? segments
        : segments
              .where((s) => (s['text'] ?? '').toString().contains(query))
              .toList();
    final speakers = mobileSpeakerPalette(segments);
    final length = rows.length.clamp(0, readingLimit ?? rows.length);
    final count = length == 0 ? 1 : length + (query.isEmpty ? 1 : 0);
    // 实时转写从最新段开始布局，避免为了定位末尾测量所有变高段落。
    final list = ListView.builder(
      reverse: !ended,
      shrinkWrap: !ended,
      controller: controller,
      primary: false,
      padding: EdgeInsets.fromLTRB(
        20,
        MediaQuery.viewInsetsOf(context).bottom > 0 ? 0 : 20,
        20,
        20,
      ),
      itemCount: count,
      itemBuilder: (context, offset) {
        final index = ended ? offset : count - 1 - offset;
        if (length == 0) {
          return Padding(
            padding: const EdgeInsets.only(top: 48),
            child: query.isNotEmpty
                ? Text(tr('没有匹配的转写'))
                : activity ?? Text(tr('暂无转写。电脑处理后的文字会显示在这里。')),
          );
        }
        if (index == length) return SizedBox(height: 34, child: activity);
        final s = rows[index] as Map;
        final name = mobileSpeakerName(s['speaker_name'] ?? s['speaker']);
        final body = Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                MobileSpeakerAvatar(color: speakers[mobileSpeakerIdentity(s)]),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    name,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: Theme.of(context).textTheme.labelMedium,
                  ),
                ),
                TextButton(
                  style: TextButton.styleFrom(
                    minimumSize: Size(48, ended ? 44 : 28),
                    tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                    padding: EdgeInsets.zero,
                    disabledForegroundColor: Theme.of(
                      context,
                    ).colorScheme.onSurfaceVariant,
                  ),
                  onPressed: ended
                      ? () => onSeek((s['start_ms'] as num? ?? 0).toInt())
                      : null,
                  child: Text(
                    durationText((s['start_ms'] as num? ?? 0) * 16),
                    style: Theme.of(context).textTheme.bodySmall?.copyWith(
                      fontFeatures: const [FontFeature.tabularFigures()],
                    ),
                  ),
                ),
              ],
            ),
            SelectableText(
              (s['text'] ?? '').toString(),
              style: Theme.of(
                context,
              ).textTheme.bodyLarge?.copyWith(fontSize: 15, height: 1.6),
            ),
            if ((s['translation'] ?? '').toString().isNotEmpty)
              Padding(
                padding: EdgeInsets.only(top: 6),
                child: SelectableText(
                  s['translation'],
                  style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                    color: Theme.of(context).colorScheme.onSurfaceVariant,
                  ),
                ),
              ),
          ],
        );
        return Padding(padding: const EdgeInsets.only(bottom: 20), child: body);
      },
    );
    return ended ? list : Align(alignment: Alignment.topCenter, child: list);
  }
}
