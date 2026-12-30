// ASR 与 VAD 的引擎协议固定为单声道 16 kHz PCM16LE。
const sampleRate = 16000;
const samplesPerMs = sampleRate / 1000;
const bytesPerMs = samplesPerMs * 2;
const quietGuardMs = 300;

// 相邻解码仅在复用的原声范围内做接缝修复。若都提供了词时标，进一步缩至实际发声。
function sharedSpeech(left, right) {
  const startMs = Math.max(right.startMs, right.words?.[0]?.start_ms ?? right.startMs);
  const endMs = Math.min(left.endMs, left.words?.at(-1)?.end_ms ?? left.endMs);
  if (!(startMs < endMs)) return null;
  // 两段语音各自借用了停顿中的一部分静音，但没有借用对方的声音。
  if (left.speechEndMs <= startMs && right.speechStartMs >= endMs) return null;
  return { startMs, endMs };
}

function rms(pcm) {
  let energy = 0;
  for (let i = 0; i < pcm.length; i += 2) {
    const n = pcm.readInt16LE(i) / 32768;
    energy += n * n;
  }
  return pcm.length ? Math.sqrt(energy / (pcm.length / 2)) : 0;
}

// 两种来源各自估计相邻语音的电平，按相同的 10 ms 帧和两侧 100 ms 余量裁出低能量发言。
function trimQuiet(pcm, startMs, endMs, level, config) {
  const minimumBytes = config.minimumMs * bytesPerMs;
  if (pcm.length < minimumBytes) return null;
  const frameBytes = 10 * bytesPerMs,
    frames = Math.floor(pcm.length / frameBytes),
    floor = Math.max(level * config.levelRatio, 0.004);
  let first = -1,
    last = 0,
    loud = 0;
  for (let i = 0; i < frames; i++) {
    if (rms(pcm.subarray(i * frameBytes, (i + 1) * frameBytes)) < floor) continue;
    if (first < 0) first = i;
    last = i;
    loud++;
  }
  if (!loud || loud * 5 < frames) return null;
  const paddingBytes = 100 * bytesPerMs;
  const from = Math.max(0, first * frameBytes - paddingBytes),
    to = Math.min(pcm.length, (last + 1) * frameBytes + paddingBytes);
  if (to - from < minimumBytes) return null;
  return {
    start_ms: startMs + Math.round(((endMs - startMs) * from) / pcm.length),
    end_ms: startMs + Math.round(((endMs - startMs) * to) / pcm.length),
    audio: pcm.subarray(from, to),
  };
}

// 窗口和原声边界都是会议绝对时间。实时末端按实际样本数取，避免毫秒取整丢掉尾帧。
function isolatedSpeech(pcm, { startMs, speechStartMs, speechEndMs }, maximumMs) {
  const original = Buffer.from(pcm, 'base64');
  const speech = original.subarray(
    (speechStartMs - startMs) * bytesPerMs,
    speechEndMs === undefined ? undefined : (speechEndMs - startMs) * bytesPerMs,
  );
  const durationMs = speech.length / bytesPerMs;
  // 两侧留出静音供声学特征分帧，原声不足一帧或与首次输入相同时不重复解码。
  const paddingMs = Math.min(200, Math.floor((maximumMs - durationMs) / 2));
  if (paddingMs < 0 || durationMs < 25) return null;
  const padding = Buffer.alloc(paddingMs * bytesPerMs);
  const audio = Buffer.concat([padding, speech, padding]);
  if (audio.equals(original)) return null;
  return {
    pcm: audio.toString('base64'),
    durationMs,
    timestamp: (ms) => speechStartMs + Math.max(0, Math.min(ms - paddingMs, durationMs)),
  };
}

module.exports = {
  sharedSpeech,
  sampleRate,
  samplesPerMs,
  bytesPerMs,
  quietGuardMs,
  rms,
  trimQuiet,
  isolatedSpeech,
};
