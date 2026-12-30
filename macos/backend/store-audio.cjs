const fs = require('node:fs');
const path = require('node:path');

const { decodePCM } = require('./audio-mixer.cjs');
const { writeAll } = require('./file-io.cjs');
const { atomicWrite, resolveExisting } = require('./store-base.cjs');
function wavInfo(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const header = Buffer.alloc(12);
    if (
      fs.readSync(fd, header, 0, 12, 0) !== 12 ||
      header.toString('ascii', 0, 4) !== 'RIFF' ||
      header.toString('ascii', 8, 12) !== 'WAVE'
    )
      throw new Error('Invalid WAV');
    let offset = 12,
      format;
    const size = fs.fstatSync(fd).size;
    while (offset + 8 <= size) {
      const chunk = Buffer.alloc(8);
      fs.readSync(fd, chunk, 0, 8, offset);
      const length = chunk.readUInt32LE(4),
        kind = chunk.toString('ascii', 0, 4);
      if (kind === 'fmt ') {
        if (length < 16 || offset + 8 + length > size) throw new Error('Invalid WAV format chunk');
        const data = Buffer.alloc(Math.min(length, 40));
        if (fs.readSync(fd, data, 0, data.length, offset + 8) !== data.length)
          throw new Error('Truncated WAV format chunk');
        const tag = data.readUInt16LE(0);
        // afconvert 会把 PCM16 写成扩展 WAVE；只接受明确声明的整数 PCM 子类型。
        if (tag === 0xfffe) {
          if (
            length < 40 ||
            data.readUInt16LE(16) < 22 ||
            18 + data.readUInt16LE(16) > length ||
            data.readUInt16LE(18) !== 16 ||
            !data.subarray(24, 40).equals(Buffer.from('0100000000001000800000aa00389b71', 'hex'))
          )
            throw new Error('Expected extensible PCM16 WAV');
        } else if (tag !== 1) throw new Error('Expected PCM WAV');
        format = {
          channels: data.readUInt16LE(2),
          sampleRate: data.readUInt32LE(4),
          bits: data.readUInt16LE(14),
        };
        if (
          !format.channels ||
          !format.sampleRate ||
          format.bits !== 16 ||
          data.readUInt16LE(12) !== format.channels * 2 ||
          data.readUInt32LE(8) !== format.sampleRate * format.channels * 2
        )
          throw new Error('Expected PCM16 WAV');
      }
      if (kind === 'data') {
        if (!format || format.bits !== 16) throw new Error('Expected PCM16 WAV');
        return {
          ...format,
          offset: offset + 8,
          bytes: Math.min(length, size - offset - 8),
          frames: Math.floor(Math.min(length, size - offset - 8) / (format.channels * 2)),
        };
      }
      offset += 8 + length + (length % 2);
    }
    throw new Error('Missing WAV data');
  } finally {
    fs.closeSync(fd);
  }
}
function wavHeader(bytes, rate = 16000, channels = 1) {
  if (bytes > 0xffffffff - 36) throw new Error('WAV exceeds RIFF capacity');
  const b = Buffer.alloc(44);
  b.write('RIFF');
  b.writeUInt32LE(36 + bytes, 4);
  b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(channels, 22);
  b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(rate * channels * 2, 28);
  b.writeUInt16LE(channels * 2, 32);
  b.writeUInt16LE(16, 34);
  b.write('data', 36);
  b.writeUInt32LE(bytes, 40);
  return b;
}
function streamCopyWav(sources, destination, checkpoint = () => {}) {
  const first = wavInfo(sources[0]),
    temporary = destination + '.tmp';
  let bytes = 0;
  const out = fs.openSync(temporary, 'w', 0o600);
  try {
    writeAll(out, wavHeader(0, first.sampleRate, first.channels));
    const buffer = Buffer.alloc(1024 * 1024);
    for (const source of sources) {
      const info = wavInfo(source);
      if (info.sampleRate !== first.sampleRate || info.channels !== first.channels)
        throw new Error('Audio chunk format changed during recording');
      const input = fs.openSync(source, 'r');
      try {
        let at = 0;
        while (at < info.bytes) {
          checkpoint();
          const n = fs.readSync(
            input,
            buffer,
            0,
            Math.min(buffer.length, info.bytes - at),
            info.offset + at,
          );
          if (!n) throw new Error('Truncated audio');
          writeAll(out, buffer.subarray(0, n));
          bytes += n;
          at += n;
        }
      } finally {
        fs.closeSync(input);
      }
    }
    writeAll(out, wavHeader(bytes, first.sampleRate, first.channels), 0);
    fs.fsyncSync(out);
  } catch (e) {
    fs.rmSync(temporary, { force: true });
    throw e;
  } finally {
    fs.closeSync(out);
  }
  fs.renameSync(temporary, destination);
}
const methods = {
  appendAudio(
    mid,
    track,
    encoded,
    sampleRate = this.settings.audio.sample_rate,
    startMs = 0,
    replayable = false,
  ) {
    if (!['mic', 'system'].includes(track)) throw new Error('Invalid audio track');
    const pcm = Buffer.isBuffer(encoded) ? encoded : decodePCM(encoded);
    if (pcm.length % 2) throw new Error('PCM16 audio has an invalid byte length');
    const target = Math.round((Math.max(0, startMs) * sampleRate) / 1000);
    if (!Number.isSafeInteger(target)) throw new Error('Invalid audio timing');
    let session = this.audioSessions.get(mid);
    if (!session) {
      const manifest = this.readManifest(mid);
      manifest.tracks ||= {};
      // 进程可能在创建新分片后、更新清单前退出。恢复时以磁盘上的录音为准。
      const files = this.audioFiles(mid);
      const tails = {};
      const offsets = { mic: [], system: [] };
      for (const source of ['mic', 'system']) {
        const prior = manifest.tracks[source];
        if (!prior && !files[source].length) continue;
        const chunks = files[source].map((file) => path.basename(file));
        if (prior?.chunks?.some((name, index) => chunks[index] !== name))
          throw new Error('Missing recorded audio chunk');
        const parts = files[source].map(wavInfo);
        const state = (manifest.tracks[source] ||= { sample_rate: parts[0].sampleRate });
        state.chunks = chunks;
        state.samples = 0;
        for (const part of parts) {
          offsets[source].push(state.samples);
          state.samples += part.frames;
        }
        tails[source] = parts.at(-1)?.frames ?? 0;
      }
      session = {
        manifest,
        tails,
        offsets,
        chunkSeconds: this.settings.audio.chunk_seconds,
        writers: new Map(),
        checkpoint: -Infinity,
      };
      this.audioSessions.set(mid, session);
    }
    const state = (session.manifest.tracks[track] ||= {
      sample_rate: sampleRate,
      samples: 0,
      chunks: [],
    });
    if (state.sample_rate !== sampleRate) throw new Error('Sample rate changed during recording');
    const chunkSamples = sampleRate * session.chunkSeconds;
    if (!Number.isSafeInteger(chunkSamples) || chunkSamples <= 0)
      throw new Error('Invalid audio timing');
    const append = (data) => {
      let at = 0;
      while (at < data.length) {
        // 分片配置可以在重启前后改变，用末片实际长度续写，不用总时长反推文件名。
        const tail = session.tails[track] || 0;
        const fresh = !state.chunks.length || tail >= chunkSamples;
        const offset = fresh ? 0 : tail;
        const take = Math.min((chunkSamples - offset) * 2, data.length - at);
        const name = fresh
          ? track + '-' + String(state.chunks.length).padStart(5, '0') + '.wav'
          : state.chunks.at(-1);
        let fd = session.writers.get(name);
        if (fd === undefined) {
          const file = this.checkedAudioPath(mid, name);
          if (!fresh) {
            const info = wavInfo(file);
            if (
              info.offset !== 44 ||
              info.channels !== 1 ||
              info.sampleRate !== sampleRate ||
              info.frames !== offset
            )
              throw new Error('Inconsistent recorded audio chunk');
          }
          // 新片从独占创建到首批样本提交复用同一个描述符。
          fd = fs.openSync(file, fresh ? 'wx+' : 'r+', 0o600);
          session.writers.set(name, fd);
        }
        const size = 44 + offset * 2;
        if (!fresh) {
          const actual = fs.fstatSync(fd).size;
          if (actual !== size) {
            // 手机有可重放的原始分片，未写入 WAV 头的尾部必须从断点重传。其他录音保留现场。
            if (actual < size || !replayable) throw new Error('Incomplete recorded audio chunk');
            fs.ftruncateSync(fd, size);
          }
        }
        const full = offset + take / 2 === chunkSamples;
        try {
          if (fresh) writeAll(fd, wavHeader(0, sampleRate), 0);
          writeAll(fd, data.subarray(at, at + take), size);
          writeAll(fd, wavHeader(size + take - 44, sampleRate), 0);
          // 整片关闭后不会再出现在 flushAudio 的待同步集合中。
          if (full) fs.fsyncSync(fd);
        } catch (error) {
          if (fresh) {
            session.writers.delete(name);
            fs.closeSync(fd);
            fs.unlinkSync(this.checkedAudioPath(mid, name));
          } else {
            fs.ftruncateSync(fd, size);
            writeAll(fd, wavHeader(size - 44, sampleRate), 0);
          }
          throw error;
        }
        if (fresh) {
          session.offsets[track].push(state.samples);
          state.chunks.push(name);
          session.checkpoint = -Infinity;
        }
        session.tails[track] = offset + take / 2;
        state.samples += take / 2;
        at += take;
        if (full) {
          fs.closeSync(fd);
          session.writers.delete(name);
        }
      }
    };
    while (state.samples < target)
      append(Buffer.alloc(Math.min(target - state.samples, chunkSamples) * 2));
    append(pcm);
    this.flushAudio(mid);
    return state.samples;
  },
  checkedAudioPath(mid, name) {
    if (path.basename(name) !== name) throw new Error('Invalid audio path');
    const dir = path.join(this.meetingDir(mid), 'audio'),
      file = path.join(dir, name);
    if (
      path.dirname(resolveExisting(dir)) !== resolveExisting(this.meetingDir(mid)) ||
      path.dirname(resolveExisting(file)) !== resolveExisting(dir)
    )
      throw new Error('Invalid audio path');
    return file;
  },
  wavSamples(file) {
    try {
      return wavInfo(file).frames;
    } catch {
      return 0;
    }
  },
  flushAudio(mid, force = false, close = false) {
    const session = this.audioSessions.get(mid);
    if (!session) return;
    const now = performance.now();
    if (force || close) for (const fd of session.writers.values()) fs.fsyncSync(fd);
    if (force || now - session.checkpoint >= 1000) {
      this.writeManifest(mid, session.manifest);
      session.checkpoint = now;
    }
    if (close) this.releaseAudioSession(mid);
  },
  releaseAudioSession(mid) {
    const session = this.audioSessions.get(mid);
    if (!session) return;
    this.audioSessions.delete(mid);
    let failure;
    for (const fd of session.writers.values()) {
      try {
        fs.closeSync(fd);
      } catch (error) {
        failure ||= error;
      }
    }
    if (failure) throw failure;
  },
  closeAudioSessions() {
    let failure;
    for (const mid of this.audioSessions.keys()) {
      try {
        this.flushAudio(mid, true);
      } catch (error) {
        failure ||= error;
      }
      try {
        this.releaseAudioSession(mid);
      } catch (error) {
        failure ||= error;
      }
    }
    if (failure) throw failure;
  },
  audioFiles(mid) {
    const audio = path.join(this.meetingDir(mid), 'audio');
    const files = fs.existsSync(audio) ? fs.readdirSync(audio).sort() : [];
    return {
      mic: files.filter((s) => /^mic-.*\.wav$/.test(s)).map((s) => this.checkedAudioPath(mid, s)),
      system: files
        .filter((s) => /^system-.*\.wav$/.test(s))
        .map((s) => this.checkedAudioPath(mid, s)),
      playback: Object.fromEntries(
        ['mic', 'system', 'mix'].map((track) => [
          track,
          files.includes('playback-' + track + '.wav')
            ? this.checkedAudioPath(mid, 'playback-' + track + '.wav')
            : null,
        ]),
      ),
    };
  },
  // 分片时长可在续录前改变。正在录音时复用写入端的帧偏移，关闭后按 WAV 实际长度定位。
  *audioChunks(mid, track, first, last) {
    const session = this.audioSessions.get(mid);
    const state = session?.manifest.tracks[track];
    if (!state) {
      let start = 0;
      for (const file of this.audioFiles(mid)[track]) {
        if (start >= last) break;
        const end = start + wavInfo(file).frames;
        if (end > first) yield { file, start, end };
        start = end;
      }
      return;
    }
    const offsets = session.offsets[track];
    for (let i = offsets.length - 1; i >= 0; i--) {
      const start = offsets[i];
      const end = offsets[i + 1] ?? state.samples;
      if (end <= first) break;
      if (start < last) yield { file: this.checkedAudioPath(mid, state.chunks[i]), start, end };
    }
  },
  recordedDurationMs(mid) {
    const tracks = this.audioFiles(mid);
    return Math.max(
      ...['mic', 'system'].map((track) =>
        tracks[track].reduce((n, file) => {
          try {
            const info = wavInfo(file);
            return n + Math.round((info.frames * 1000) / info.sampleRate);
          } catch {
            return n;
          }
        }, 0),
      ),
    );
  },
  buildPlayback(mid, track, checkpoint) {
    const sources = this.audioFiles(mid)[track];
    if (sources.length)
      streamCopyWav(sources, this.checkedAudioPath(mid, 'playback-' + track + '.wav'), checkpoint);
  },
  readManifest(mid) {
    const session = this.audioSessions.get(mid);
    if (session) return structuredClone(session.manifest);
    const file = path.join(this.meetingDir(mid), 'manifest.json');
    return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  },
  writeManifest(mid, value) {
    atomicWrite(path.join(this.meetingDir(mid), 'manifest.json'), JSON.stringify(value, null, 2));
  },
  recoverableMeetings() {
    const result = [];
    for (const name of fs.readdirSync(this.meetingsDir)) {
      try {
        const value = this.readManifest(name);
        if (Object.keys(value).length && !value.closed) result.push(value);
      } catch {}
    }
    return result;
  },
};
module.exports = { ...methods, wavInfo, wavHeader, streamCopyWav };
function playbackSources(store, mid) {
  const playback = store.audioFiles(mid).playback;
  if (!playback.mic || !playback.system) return;
  const sources = ['mic', 'system'].map((track) => ({
    track,
    file: playback[track],
    info: wavInfo(playback[track]),
  }));
  if (
    sources.some((s) => s.info.channels !== 1 || s.info.sampleRate !== sources[0].info.sampleRate)
  )
    throw new Error('Expected matching mono PCM16 tracks');
  return sources;
}
module.exports.buildMixSync = function (mid, progress, checkpoint = () => {}, live) {
  const { AlignedAudioMixer, pcmFloats, floatPCM } = require('./audio-mixer.cjs');
  let sources = live ? [] : playbackSources(this, mid);
  if (!sources) return;
  const target = this.checkedAudioPath(mid, 'playback-mix.wav');
  const rate = live ? 16000 : sources[0].info.sampleRate;
  if (!live) {
    try {
      const info = wavInfo(target);
      if (
        fs.statSync(target).mtimeMs >=
          Math.max(...sources.map((s) => fs.statSync(s.file).mtimeMs)) &&
        info.frames === Math.max(...sources.map((s) => s.info.frames)) &&
        info.sampleRate === rate
      )
        return;
    } catch {}
  }
  const temp = target + '.tmp',
    output = fs.openSync(temp, 'w', 0o600);
  const mixer = new AlignedAudioMixer(rate, this.settings.live_asr.mix_max_delay_ms);
  let samplesWritten = 0;
  const write = (frames) => {
    for (const frame of frames) {
      const targetFrame = Math.round((frame.start_ms * rate) / 1000);
      if (targetFrame > samplesWritten) {
        writeAll(output, Buffer.alloc((targetFrame - samplesWritten) * 2));
        samplesWritten = targetFrame;
      }
      const bytes = floatPCM(frame.samples);
      writeAll(output, bytes);
      samplesWritten += frame.samples.length;
    }
  };
  try {
    writeAll(output, wavHeader(0, rate));
    const buffer = Buffer.alloc(rate * 2);
    let offset = 0;
    const feed = (track, fd, position, bytes) => {
      if (!bytes) return;
      if (fs.readSync(fd, buffer, 0, bytes, position) !== bytes)
        throw new Error('Incomplete audio while mixing');
      write(mixer.accept(track, pcmFloats(buffer.subarray(0, bytes)), (offset * 500) / rate));
    };
    if (live) {
      // 只在混音线程等待。沿用离线的一秒窗口及同一混音器，保留跨分片回声状态。
      const chunkBytes = this.settings.audio.chunk_seconds * buffer.length;
      for (;;) {
        checkpoint();
        const through = Atomics.load(live, 0);
        if (through === -2) throw new Error('Recording did not flush');
        if (through === -1) break;
        if (offset >= through * buffer.length) {
          Atomics.wait(live, 0, through);
          continue;
        }
        const suffix = String(Math.floor(offset / chunkBytes)).padStart(5, '0') + '.wav';
        for (const track of ['mic', 'system']) {
          const fd = fs.openSync(this.checkedAudioPath(mid, track + '-' + suffix), 'r');
          try {
            feed(track, fd, 44 + (offset % chunkBytes), buffer.length);
          } finally {
            fs.closeSync(fd);
          }
        }
        offset += buffer.length;
      }
      for (const track of ['mic', 'system']) this.buildPlayback(mid, track, checkpoint);
      sources = playbackSources(this, mid) || [];
      if (
        !sources.length ||
        sources.some((s) => s.info.sampleRate !== rate || s.info.bytes < offset)
      )
        throw new Error('Recording changed while mixing');
    }
    for (const source of sources) source.fd = fs.openSync(source.file, 'r');
    const max = Math.max(...sources.map((s) => s.info.bytes));
    for (; offset < max; offset += buffer.length) {
      checkpoint();
      for (const source of sources)
        feed(
          source.track,
          source.fd,
          source.info.offset + offset,
          Math.max(0, Math.min(buffer.length, source.info.bytes - offset)),
        );
      progress?.(Math.min(1, (offset + buffer.length) / max));
    }
    write(mixer.flush());
    writeAll(output, wavHeader(samplesWritten * 2, rate), 0);
    fs.fsyncSync(output);
  } catch (error) {
    fs.rmSync(temp, { force: true });
    throw error;
  } finally {
    fs.closeSync(output);
    for (const source of sources) if (source.fd !== undefined) fs.closeSync(source.fd);
  }
  fs.renameSync(temp, target);
};

module.exports.buildMix = function (mid, progress, options = {}) {
  return require('./audio-job.cjs').audioJob(this, mid, { ...options, progress });
};
module.exports.buildAudio = function (mid, options = {}) {
  return require('./audio-job.cjs').audioJob(this, mid, { ...options, playback: true });
};
