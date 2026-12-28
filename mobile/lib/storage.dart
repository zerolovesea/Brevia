import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:uuid/uuid.dart';

import 'i18n.dart';

final _jsonWrites = <String, Future<void>>{};
bool hasPendingJsonWrite(File file) => _jsonWrites.containsKey(file.path);

Future<void> writeJson(File file, Object value) async {
  final contents = jsonEncode(value);
  final previous = _jsonWrites[file.path] ?? Future<void>.value();
  // 前次错误由其调用者处理，后续保存仍按提交顺序执行。
  final current = previous
      .catchError((_) {})
      .then((_) => _replaceJson(file, contents));
  _jsonWrites[file.path] = current;
  try {
    await current;
  } finally {
    if (identical(_jsonWrites[file.path], current)) {
      _jsonWrites.remove(file.path);
    }
  }
}

Future<void> _replaceJson(File file, String contents) async {
  final tmp = File('${file.path}.${const Uuid().v4()}.tmp');
  try {
    await tmp.writeAsString(contents, flush: true);
    await tmp.rename(file.path);
  } catch (_) {
    if (await tmp.exists()) await tmp.delete();
    rethrow;
  }
}

// 快照可从原电脑重新获取。损坏的副本不应阻止读取分片、恢复录音或打开其他会议。
Future<Map<String, dynamic>> readCachedSnapshot(File file) async {
  if (!await file.exists()) return {};
  // readAsString 会把截断的 UTF-8 也报告为文件读取失败。只容忍缓存内容损坏。
  final bytes = await file.readAsBytes();
  try {
    final data = jsonDecode(utf8.decode(bytes));
    if (data is! Map<String, dynamic>) return {};
    final segments = data['segments'];
    if (segments != null) {
      if (segments is! List) return {};
      for (final segment in segments) {
        if (segment is! Map ||
            (segment['start_ms'] != null && segment['start_ms'] is! num)) {
          return {};
        }
        // 译文可独立重新同步，损坏时保留当前原话和其他有效段落。
        if (segment['translation'] != null &&
            segment['translation'] is! String) {
          segment.remove('translation');
        }
      }
    }
    if ((data['notes'] == null || data['notes'] is String) &&
        (data['task'] == null || data['task'] is Map)) {
      return data;
    }
  } on FormatException {
    // 只忽略缓存解析错误，文件本身保留至下次成功同步。
  }
  return {};
}

Future<Map<String, dynamic>?> readPhoneDraft(File file) async {
  if (!await file.exists()) return null;
  final value = jsonDecode(await file.readAsString());
  // 旧版用空字符串表示没有笔记。新版对象中的空文本则可能是待同步的删除。
  if (value is String) return value.isEmpty ? null : {'text': value};
  if (value is Map<String, dynamic> && value['text'] is String) return value;
  throw FormatException(tr('本机数据暂时无法读取，请重试。'));
}

class RecordingStore {
  final Directory directory;
  Map<String, dynamic> meta;
  final List<int> offsets = [];
  int samples = 0;
  RecordingStore(this.directory, this.meta);
  int get count => offsets.length;
  File chunk(int seq) => File('${directory.path}/$seq.pcm');
  Future<void> recover() async {
    final sequences = <int>[];
    await for (final entry in directory.list()) {
      final match = RegExp(
        r'^(0|[1-9][0-9]*)\.pcm$',
      ).firstMatch(entry.uri.pathSegments.last);
      if (match != null) sequences.add(int.parse(match[1]!));
    }
    sequences.sort();
    if (sequences.length < (meta['count'] as int? ?? 0) ||
        sequences.indexed.any((entry) => entry.$1 != entry.$2)) {
      throw FormatException(tr("本地录音分片损坏，请保留文件并联系支持"));
    }
    offsets.clear();
    samples = 0;
    for (final seq in sequences) {
      final length = await chunk(seq).length();
      if (length == 0 || length > 32000 || length.isOdd) {
        throw FormatException(tr("本地录音分片损坏，请保留文件并联系支持"));
      }
      offsets.add(samples);
      samples += length ~/ 2;
    }
    meta['samples'] = samples;
    meta['count'] = count;
  }

  Future<void> append(Uint8List bytes) async {
    if (bytes.isEmpty || bytes.length > 32000 || bytes.length.isOdd) {
      throw ArgumentError('Invalid PCM16 chunk');
    }
    if (await chunk(count).exists()) {
      throw FormatException(tr("本地录音分片损坏，请保留文件并联系支持"));
    }
    final tmp = File('${chunk(count).path}.tmp');
    await tmp.writeAsBytes(bytes, flush: true);
    await tmp.rename(chunk(count).path);
    offsets.add(samples);
    samples += bytes.length ~/ 2;
    // Recovery derives committed samples from PCM files even if metadata lags.
  }

  Future<void> save() async {
    meta['samples'] = samples;
    meta['count'] = count;
    await writeJson(File('${directory.path}/session.json'), meta);
  }

  static Future<Map<String, dynamic>> metadata(Directory dir) async {
    final data = jsonDecode(
      await File('${dir.path}/session.json').readAsString(),
    );
    if (data is Map<String, dynamic>) return data;
    throw FormatException(tr('本机数据暂时无法读取，请重试。'));
  }

  static Future<RecordingStore> load(Directory dir) async {
    final meta = await metadata(dir);
    final store = RecordingStore(dir, meta);
    await store.recover();
    return store;
  }

  Future<void> deleteLocal() async {
    if (meta['state'] != 'ended' ||
        (meta['finished'] != true &&
            meta['remoteDeleted'] != true &&
            meta['localOnly'] != true)) {
      throw StateError(tr("请先结束录音并完成同步，以免丢失尚未传到电脑的音频"));
    }
    await directory.delete(recursive: true);
  }

  Future<File> wav(Directory output) async {
    final file = File('${output.path}/${meta['id']}.wav');
    final tmp = File('${file.path}.${const Uuid().v4()}.tmp');
    final chunkCount = count;
    final h = ByteData(44);
    for (final pair in {0: 'RIFF', 8: 'WAVE', 12: 'fmt ', 36: 'data'}.entries) {
      for (var i = 0; i < pair.value.length; i++) {
        h.setUint8(pair.key + i, pair.value.codeUnitAt(i));
      }
    }
    h.setUint32(4, 36 + samples * 2, Endian.little);
    h.setUint32(16, 16, Endian.little);
    h.setUint16(20, 1, Endian.little);
    h.setUint16(22, 1, Endian.little);
    h.setUint32(24, 16000, Endian.little);
    h.setUint32(28, 32000, Endian.little);
    h.setUint16(32, 2, Endian.little);
    h.setUint16(34, 16, Endian.little);
    h.setUint32(40, samples * 2, Endian.little);
    try {
      final out = await tmp.open(mode: FileMode.write);
      try {
        await out.writeFrom(h.buffer.asUint8List());
        for (var i = 0; i < chunkCount; i++) {
          await out.writeFrom(await chunk(i).readAsBytes());
        }
        await out.flush();
      } finally {
        await out.close();
      }
      // 音频播放和分享共用目标文件，只替换已完整写好的 WAV。
      return await tmp.rename(file.path);
    } catch (_) {
      if (await tmp.exists()) await tmp.delete();
      rethrow;
    }
  }
}

String durationText(num samples) {
  final total = samples ~/ 16000;
  final h = total ~/ 3600;
  return '${h > 0 ? '${h.toString().padLeft(2, '0')}:' : ''}${(total ~/ 60 % 60).toString().padLeft(2, '0')}:${(total % 60).toString().padLeft(2, '0')}';
}
