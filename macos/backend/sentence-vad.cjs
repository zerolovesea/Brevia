const {
  sampleRate,
  samplesPerMs,
  bytesPerMs,
  quietGuardMs,
  rms,
  trimQuiet,
} = require('./speech-audio.cjs');

function continuous(vad, startMs) {
  return Math.abs(startMs - (vad.origin + vad.samples / samplesPerMs)) <= 2;
}

// 以32ms检测窗维护切点、回看与安静语音恢复；音频只保留模型窗口大小的环形历史。
class SentenceVAD {
  constructor(worker, live, startMs) {
    this.engine = worker.newEngine('sherpa-onnx');
    this.live = live;
    this.recovery = live.recovery;
    this.origin = startMs;
    this.samples = 0;
    this.delivered = Math.round(startMs * samplesPerMs);
    this.hist = [];
    this.histFrom = this.delivered;
    this.histTotal = 0;
    this.pending = null;
    this.speechStart = null;
    this.seen = false;
    this.level = 0;
    this.idle = [];
    this.idleTotal = 0;
    this.idleAfterSpeech = false;
  }
  async load() {
    await this.engine.request('vad.load', this.live.params);
    return this;
  }
  remember(pcm) {
    this.hist.push(pcm);
    this.histTotal += pcm.length / 2;
    while (this.histTotal > this.live.historySamples) {
      const overflow = this.histTotal - this.live.historySamples,
        head = this.hist[0];
      if (head.length / 2 > overflow) {
        this.hist[0] = head.subarray(overflow * 2);
        this.histFrom += overflow;
        this.histTotal -= overflow;
        break;
      }
      this.hist.shift();
      this.histFrom += head.length / 2;
      this.histTotal -= head.length / 2;
    }
  }
  history(start, end) {
    start = Math.max(start, this.histFrom);
    end = Math.min(end, this.histFrom + this.histTotal);
    if (end <= start) return Buffer.alloc(0);
    const parts = [];
    let at = this.histFrom;
    for (const block of this.hist) {
      const next = at + block.length / 2;
      if (next > start && at < end)
        parts.push(
          block.subarray(Math.max(0, start - at) * 2, Math.min(block.length / 2, end - at) * 2),
        );
      at = next;
      if (at >= end) break;
    }
    return Buffer.concat(parts);
  }
  drain(parts) {
    const segments = [];
    for (const part of parts) {
      const raw = Buffer.from(part.pcm, 'base64'),
        begin = Math.round(part.start_ms * samplesPerMs),
        start = Math.max(0, begin, this.delivered - Math.round(this.origin * samplesPerMs)),
        end = Math.min(Math.round(part.end_ms * samplesPerMs), this.samples),
        body = raw.subarray((start - begin) * 2, (end - begin) * 2);
      if (!body.length) continue;
      const absolute = Math.round(this.origin * samplesPerMs) + start,
        lo = Math.max(absolute - this.live.lookbackSamples, this.histFrom, this.delivered),
        prefix = this.history(lo, absolute);
      segments.push({
        start_ms: Math.round((absolute - prefix.length / 2) / samplesPerMs),
        end_ms: Math.round(this.origin + end / samplesPerMs),
        audio: Buffer.concat([prefix, body]),
        // 声纹只采原始有声区间，不把 ASR 的回看前缀或合并间隙当作说话。
        voiceSpans: [
          {
            start: Math.round(absolute / samplesPerMs),
            end: Math.round(this.origin + end / samplesPerMs),
          },
        ],
      });
      this.delivered = Math.round(this.origin * samplesPerMs) + end;
    }
    return segments;
  }
  collect(parts, boundary = 'cut') {
    const completed = [];
    for (let segment of parts) {
      if (this.pending) {
        const gap = segment.start_ms - this.pending.end_ms;
        if (
          gap < this.live.mergeGapMs &&
          segment.end_ms - this.pending.start_ms <= this.live.maximumMs
        ) {
          segment = {
            start_ms: this.pending.start_ms,
            end_ms: segment.end_ms,
            audio: Buffer.concat([
              this.pending.audio,
              Buffer.alloc(Math.max(0, Math.round(gap * samplesPerMs)) * 2),
              segment.audio,
            ]),
            voiceSpans: [...(this.pending.voiceSpans || []), ...(segment.voiceSpans || [])],
          };
        } else completed.push({ ...this.pending, boundary: 'endpoint' });
      }
      this.pending = segment;
      if (segment.end_ms - segment.start_ms >= this.live.longSpeechMs) {
        completed.push({ ...segment, boundary });
        this.pending = null;
      }
    }
    return completed;
  }
  atQuietBoundary() {
    // 最近两秒的能量分布中，检查最后四个 20 ms 帧是否都已转静。
    const historySamples = 2 * sampleRate;
    const frameBytes = 20 * bytesPerMs;
    if (this.histTotal < historySamples) return false;
    const end = this.histFrom + this.histTotal;
    const data = this.history(end - historySamples, end),
      energy = [];
    for (let at = 0; at < data.length; at += frameBytes)
      energy.push(rms(data.subarray(at, at + frameBytes)) ** 2);
    const sorted = energy.slice(0, -4).sort((a, b) => a - b),
      position = (sorted.length - 1) * 0.75,
      lo = Math.floor(position),
      level = sorted[lo] + (sorted[Math.ceil(position)] - sorted[lo]) * (position - lo);
    return level > 1e-7 && Math.max(...energy.slice(-4)) < level * 0.16;
  }
  trackQuiet(chunk, inSpeech, completed) {
    if (!this.recovery) return;
    if (inSpeech) {
      this.seen = true;
      this.level = 0.999 * this.level + 0.001 * rms(chunk);
      const idle = this.idle,
        total = this.idleTotal;
      this.idle = [];
      this.idleTotal = 0;
      if (!idle.length || !this.idleAfterSpeech) return;
      let audio = Buffer.concat(idle);
      const end = Math.round(this.origin + (this.samples - chunk.length / 2) / samplesPerMs),
        start = end - Math.round(total / samplesPerMs);
      let keep = end;
      if (this.speechStart !== null) {
        const onset = Math.round(this.origin + this.speechStart / samplesPerMs) - quietGuardMs;
        if (onset <= start) return;
        keep = onset;
        audio = audio.subarray(0, Math.round((keep - start) * samplesPerMs) * 2);
      }
      const trimmed = trimQuiet(audio, start, keep, this.level, this.recovery);
      if (trimmed) completed.push({ ...trimmed, boundary: 'cut' });
      return;
    }
    if (!this.idle.length) this.idleAfterSpeech = this.seen;
    this.idle.push(chunk);
    this.idleTotal += chunk.length / 2;
    const bound = Math.round(this.recovery.maximumMs * samplesPerMs);
    while (this.idleTotal > bound && this.idle.length) {
      const over = this.idleTotal - bound,
        head = this.idle[0];
      if (head.length / 2 > over) {
        this.idle[0] = head.subarray(over * 2);
        this.idleTotal -= over;
        break;
      }
      this.idle.shift();
      this.idleTotal -= head.length / 2;
    }
  }
  encoded(parts) {
    return parts.map(({ audio, ...part }) => ({ ...part, pcm: audio.toString('base64') }));
  }
  preview() {
    const start =
      this.pending?.start_ms ??
      (this.speechStart === null ? null : this.origin + this.speechStart / samplesPerMs);
    if (
      start === null ||
      this.origin + this.samples / samplesPerMs - start < this.live.previewMinMs
    )
      return null;
    const end = Math.min(this.origin + this.samples / samplesPerMs, start + this.live.previewMaxMs),
      audio = this.history(Math.round(start * samplesPerMs), Math.round(end * samplesPerMs));
    if (audio.length < this.live.previewMinMs * bytesPerMs) return null;
    return {
      start_ms: end - audio.length / bytesPerMs,
      end_ms: end,
      pcm: audio.toString('base64'),
    };
  }
  async accept(pcm, startMs) {
    const completed = [];
    if (!continuous(this, startMs)) {
      completed.push(...(await this.flush()));
      this.close();
      throw new Error('VAD input timeline is discontinuous');
    }
    for (let at = 0; at < pcm.length; at += this.live.frameBytes) {
      const chunk = Buffer.from(pcm.subarray(at, at + this.live.frameBytes));
      this.samples += chunk.length / 2;
      this.remember(chunk);
      const result = await this.engine.request('vad.feed', {
        pcm: chunk.toString('base64'),
        sample_rate: sampleRate,
        with_state: true,
      });
      const segments = this.drain(result.segments);
      completed.push(...this.encoded(this.collect(segments)));
      if (segments.length || !result.speech_detected) this.speechStart = null;
      if (result.speech_detected && this.speechStart === null)
        this.speechStart = Math.max(0, result.current_segment_start);
      if (this.speechStart !== null) {
        const start = this.pending?.start_ms ?? this.origin + this.speechStart / samplesPerMs,
          elapsed = (this.origin + this.samples / samplesPerMs - start) / 1000,
          hard = elapsed >= this.live.params.max_speech_duration,
          quiet = elapsed * 1000 >= this.live.longSpeechMs && this.atQuietBoundary();
        if (hard || quiet) {
          const boundary = hard ? 'cut' : 'pause',
            flushed = await this.engine.request('vad.flush', { with_state: true });
          completed.push(...this.encoded(this.collect(this.drain(flushed.segments), boundary)));
          if (this.pending) {
            completed.push(...this.encoded([{ ...this.pending, boundary }]));
            this.pending = null;
          }
          await this.engine.request('vad.reset', {});
          this.origin += this.samples / samplesPerMs;
          this.samples = 0;
          this.delivered = Math.round(this.origin * samplesPerMs) - this.live.lookbackSamples;
          this.idle = [];
          this.idleTotal = 0;
          this.speechStart = null;
        }
      }
      if (
        this.pending &&
        !result.speech_detected &&
        this.origin + this.samples / samplesPerMs - this.pending.end_ms >= this.live.mergeGapMs
      ) {
        completed.push(...this.encoded([{ ...this.pending, boundary: 'endpoint' }]));
        this.pending = null;
      }
      const recovered = [];
      this.trackQuiet(chunk, segments.length > 0 || result.speech_detected, recovered);
      completed.push(...this.encoded(recovered));
    }
    return completed;
  }
  async flush() {
    const result = await this.engine.request('vad.flush', { with_state: true }),
      completed = this.collect(this.drain(result.segments), 'endpoint');
    if (this.pending) {
      completed.push({ ...this.pending, boundary: 'endpoint' });
      this.pending = null;
    }
    return this.encoded(completed);
  }
  close() {
    this.engine.close();
  }
}
module.exports = { SentenceVAD, continuous };
