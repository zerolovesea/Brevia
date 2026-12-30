const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { ModelNotInstalled, modelSupportsLanguage } = require('./models.cjs');
const { AlignedAudioMixer, decodePCM, pcmFloats, floatPCM } = require('./audio-mixer.cjs');
const { LiveSubtitles } = require('./subtitles.cjs');
const { convertToPCM, wavInfo } = require('./audio-io.cjs');
const { SentenceVAD, continuous } = require('./sentence-vad.cjs');
const { createRecognitionPlan, vadModelId } = require('./speech-recognition.cjs');
const { sampleRate } = require('./speech-audio.cjs');
const { LiveSpeakers } = require('./live-speakers.cjs');
const { livePlayback } = require('./audio-job.cjs');

function attachRecording(worker) {
  worker.recordingTail = Promise.resolve();
  worker.serialRecording = (fn) => {
    const result = worker.recordingTail.then(fn);
    worker.recordingTail = result.catch(() => {});
    return result;
  };
  worker.sentencePayload = (payload) => {
    const language = payload.language || 'auto';
    let id = payload.refined_model_id || worker.models.defaultModel(language);
    const prior = worker.models.isKnown(id) && worker.models.get(id);
    // 旧会议的退役或另一平台模型使用本机候选；未知 ID 仍交给目录校验拒绝。
    if (
      prior?.retired ||
      (!prior &&
        worker.models.all.some((model) => model.id === id && model.stages?.includes('refined')))
    )
      id = worker.models.defaultModel(language, id);
    const model = worker.models.get(id);
    if (!model.capabilities.transcription)
      throw new Error('Sentence transcription requires an offline ASR model');
    if (!modelSupportsLanguage(model, language))
      throw new Error('Model ' + id + ' does not support ' + language);
    return {
      ...payload,
      language,
      refined_model_id: id,
      vad_model_id: vadModelId(payload),
    };
  };
  worker.ensureRecordingModel = (meeting) => {
    const { refined_model_id: id, language } = meeting;
    const prior = worker.models.isKnown(id) && worker.models.get(id);
    if (prior && !prior.retired && modelSupportsLanguage(prior, language)) return meeting;
    return worker.store.updateMeeting(meeting.id, {
      refined_model_id: worker.models.defaultModel(language, id),
    });
  };
  worker.loadRecognition = async (meeting, loading) => {
    const missing = worker.models.missing([meeting.refined_model_id, vadModelId(meeting)]);
    if (missing.length) throw new ModelNotInstalled(missing);
    const plan = createRecognitionPlan(worker, meeting);
    const recognizer = worker.newEngine(plan.runtime);
    try {
      if (loading) loading.engine = recognizer;
      const { maximumSeconds, ...decoder } = await plan.load(recognizer);
      return { recognizer, ...decoder, live: plan.live(maximumSeconds), vads: new Map() };
    } catch (error) {
      recognizer.close();
      throw error;
    }
  };
  worker.prepareRecording = async (
    meeting,
    startMs = 0,
    tracks = [],
    { requireASR = false, desktop = false } = {},
  ) => {
    worker.active = meeting.id;
    const session = {
      meeting,
      startMs,
      sequence: 0,
      preprocess: Promise.resolve(),
      decode: Promise.resolve(),
      queued: 0,
      preprocessingQueued: 0,
      pendingSamples: 0,
      subtitleExpiryMs: 0,
      previewed: new Set(),
      previews: new Map(),
      overloaded: false,
      recognition: null,
      mixer:
        tracks.includes('mic') && tracks.includes('system')
          ? new AlignedAudioMixer(sampleRate, worker.settings.live_asr.mix_max_delay_ms)
          : null,
    };
    session.subtitles = new LiveSubtitles((event, voiceSpans) => {
      if (!worker.store.saveSegment(event)) return;
      worker.emit('transcript.final', event);
      worker.emit('transcript.settled', event);
      session.liveSpeakers.enqueue(event, voiceSpans);
      try {
        worker.aiNoteOnSegment?.(event);
      } catch (error) {
        worker.emit('worker.warning', { meeting_id: meeting.id, message: error.message });
      }
    });
    worker.session = session;
    session.liveSpeakers = new LiveSpeakers(worker, session);
    if (desktop && session.mixer && Number.isSafeInteger(worker.settings.audio.chunk_seconds))
      session.playback = livePlayback(worker.store, meeting.id);
    const loading = (session.loading = {});
    // 设备可以先开始写原轨。只有收到 PCM 后才让识别队列等待模型，空录音可直接取消加载。
    loading.ready = worker
      .loadRecognition(meeting, loading)
      .then((recognition) => {
        if (session.loading === loading) session.recognition = recognition;
        else recognition.recognizer.close();
      })
      .catch((error) => {
        if (session.loading !== loading) return;
        if (requireASR) {
          session.liveSpeakers.close();
          worker.session = null;
          worker.active = null;
          throw error;
        }
        worker.emit('worker.warning', {
          meeting_id: meeting.id,
          code: 'asr_unavailable',
          message: error.message,
        });
      })
      .finally(() => {
        if (session.loading === loading) session.loading = null;
      });
    if (!desktop) await loading.ready;
  };
  worker.startRecording = async (payload, desktop = false) => {
    if (worker.active) throw new Error('A meeting is already active');
    const value = worker.sentencePayload(payload),
      missing = worker.models.missing([
        value.refined_model_id,
        value.vad_model_id,
        ...(value.target_language ? ['hy-mt2-1.8b-q4km'] : []),
      ]);
    if (value.require_models && missing.length) throw new ModelNotInstalled(missing);
    const date = new Date(),
      meeting = worker.store.createMeeting({
        ...value,
        meeting_date: [
          date.getFullYear(),
          String(date.getMonth() + 1).padStart(2, '0'),
          String(date.getDate()).padStart(2, '0'),
        ].join('-'),
      });
    await worker.prepareRecording(meeting, 0, payload.audio_tracks || [], { desktop });
    worker.emit('meeting.started', { meeting_id: meeting.id, meeting });
    return meeting;
  };
  worker.requireActive = (id) => {
    if (worker.active !== id) throw new Error('Meeting is not active');
  };
  function draft(session, track, partial) {
    const settled = session.subtitles.draft(track);
    const value = partial?.text
      ? { ...partial, text: [settled.text, partial.text].filter(Boolean).join(' ') }
      : settled.text
        ? settled
        : session.previews.get(track) || settled;
    worker.emit('transcript.draft', {
      meeting_id: session.meeting.id,
      segment_id: 'draft-' + track,
      track,
      speaker: track === 'mic' ? 'local-user' : 'spk-1',
      ...value,
    });
  }
  function queuePreview(session, track, segment, recognition) {
    session.previewed.add(track);
    // 首段草稿不切断 VAD，也不写会议；正式整句识别仍保留完整上下文。
    session.decode = session.decode.then(async () => {
      if (session.stopping) return;
      session.decoding = true;
      const update = (text) => {
        session.previews.set(track, {
          start_ms: segment.start_ms,
          end_ms: segment.end_ms,
          text: recognition.cleanText(text),
        });
        draft(session, track);
      };
      try {
        const result = await recognition.preview(segment.pcm, update);
        update(result.text);
      } catch (error) {
        worker.emit('worker.warning', {
          meeting_id: session.meeting.id,
          code: 'sentence_transcription_failed',
          message: error.message,
        });
      } finally {
        session.decoding = false;
      }
    });
  }
  function queueSentence(session, track, segment, recognition) {
    if (session.overloaded) return;
    session.previewed.add(track);
    if (session.queued >= 64) {
      session.overloaded = true;
      worker.emit('worker.warning', {
        meeting_id: session.meeting.id,
        code: 'asr_unavailable',
        message: 'Live recognition cannot keep up; original audio is saved.',
      });
      return;
    }
    const file = path.join(
      worker.store.meetingDir(session.meeting.id),
      'audio',
      'sentence-' + randomUUID() + '.pcm',
    );
    fs.writeFileSync(file, Buffer.from(segment.pcm, 'base64'), { flag: 'wx', mode: 0o600 });
    const window = recognition.live.window(segment);
    const voiceSpans = segment.voiceSpans || [];
    const event = {
      meeting_id: session.meeting.id,
      segment_id: track + '-' + segment.start_ms + '-' + session.sequence++,
      revision: 1,
      start_ms: segment.start_ms,
      end_ms: segment.end_ms,
      boundary: segment.boundary || 'endpoint',
      speaker: track === 'mic' ? 'local-user' : 'spk-1',
      speaker_name: null,
      track,
    };
    session.queued++;
    session.decode = session.decode.then(async () => {
      session.decoding = true;
      try {
        const result = await recognition.decode(
          fs.readFileSync(file).toString('base64'),
          window,
          (text) =>
            draft(session, track, {
              start_ms: event.start_ms,
              end_ms: event.end_ms,
              text: recognition.cleanText(text),
            }),
        );
        const text = recognition.cleanText(result.text);
        session.previews.delete(track);
        if (!text) return;
        event.start_ms = result.audioWindow.startMs;
        if (result.words.length) event.word_timestamps = result.words;
        session.subtitles.push(event, text, voiceSpans);
        session.subtitles.flush(event.end_ms, recognition.live.tailHoldMs);
      } catch (error) {
        worker.emit('worker.warning', {
          meeting_id: session.meeting.id,
          code: 'sentence_transcription_failed',
          message: error.message,
          start_ms: event.start_ms,
          end_ms: event.end_ms,
        });
      } finally {
        session.decoding = false;
        session.queued--;
        fs.rmSync(file, { force: true });
        draft(session, track);
      }
    });
  }
  async function feed(session, track, samples, startMs) {
    const recognition = session.recognition;
    if (!recognition || session.overloaded || !samples.length) return;
    let vad = recognition.vads.get(track);
    if (vad && !continuous(vad, startMs)) {
      for (const part of await vad.flush()) queueSentence(session, track, part, recognition);
      vad.close();
      recognition.vads.delete(track);
      vad = null;
    }
    if (!vad) {
      vad = new SentenceVAD(worker, recognition.live, startMs);
      try {
        await vad.load();
      } catch (error) {
        vad.close();
        throw error;
      }
      recognition.vads.set(track, vad);
    }
    for (const part of await vad.accept(floatPCM(samples), startMs))
      queueSentence(session, track, part, recognition);
    if (!session.stopping && !session.previewed.has(track) && !session.queued) {
      const preview = vad.preview();
      if (preview) queuePreview(session, track, preview, recognition);
    }
  }
  worker.recordAudio = async (payload, replayPCM) => {
    worker.requireActive(payload.meeting_id);
    if (
      !['mic', 'system', 'mix'].includes(payload.track) ||
      payload.sample_rate !== sampleRate ||
      !Number.isFinite(payload.start_ms) ||
      payload.start_ms < 0
    )
      throw new Error('Invalid audio track, sample rate or timestamp');
    const session = worker.session,
      pcm = replayPCM ?? decodePCM(payload.pcm);
    const total =
      payload.track === 'mix' || !pcm.length
        ? 0
        : worker.store.appendAudio(
            worker.active,
            payload.track,
            pcm,
            sampleRate,
            payload.start_ms,
            replayPCM !== undefined,
          );
    if (total) session?.playback?.update(payload.track, total);
    if (session?.loading && !session.loading.hasSignal && pcm.some((byte) => byte !== 0))
      session.loading.hasSignal = true;
    const canRecognize = session?.recognition || session?.loading;
    // 冷启动时按样本数和帧数双重限流，避免小帧双轨在加载期间误触发过载。
    const startup = session?.loading || session?.catchingUp;
    if (
      canRecognize &&
      !session.overloaded &&
      (session.preprocessingQueued >= (startup ? 2048 : 64) ||
        session.pendingSamples + pcm.length / 2 > sampleRate * 120)
    ) {
      session.overloaded = true;
      worker.emit('worker.warning', {
        meeting_id: payload.meeting_id,
        code: 'asr_unavailable',
        message: 'Live recognition cannot keep up; original audio is saved.',
      });
    }
    if (canRecognize && !session.overloaded && pcm.length) {
      if (session.loading && !session.preprocessingQueued) {
        session.preprocess = session.loading.ready;
        session.catchingUp = true;
      }
      session.preprocessingQueued++;
      session.pendingSamples += pcm.length / 2;
      const samples = pcmFloats(pcm);
      if (payload.track === 'mic' && samples.length) {
        let power = 0,
          peak = 0;
        for (const value of samples) {
          power += value * value;
          peak = Math.max(peak, Math.abs(value));
        }
        const rms = Math.sqrt(power / samples.length),
          config = worker.settings.live_asr;
        if (rms >= config.microphone_minimum_rms) {
          const gain = Math.min(
            config.microphone_max_gain,
            config.microphone_target_rms / rms,
            peak ? config.microphone_peak / peak : Infinity,
          );
          if (gain > 1) for (let i = 0; i < samples.length; i++) samples[i] *= gain;
        }
      }
      session.preprocess = session.preprocess
        .then(async () => {
          if (!session.recognition || session.overloaded) return;
          const windows =
            session.mixer && payload.track !== 'mix'
              ? session.mixer.accept(payload.track, samples, payload.start_ms)
              : [{ samples, start_ms: payload.start_ms }];
          for (const window of windows)
            await feed(
              session,
              session.mixer ? 'mix' : payload.track,
              window.samples,
              window.start_ms,
            );
          if (payload.start_ms >= session.subtitleExpiryMs) {
            session.subtitleExpiryMs = payload.start_ms + 1000;
            session.decode = session.decode.then(() => {
              session.subtitles.flush(payload.start_ms, session.recognition?.live.tailHoldMs);
              for (const track of ['mic', 'system', 'mix']) draft(session, track);
            });
          }
        })
        .finally(() => {
          session.pendingSamples -= samples.length;
          session.preprocessingQueued--;
          if (session.preprocessingQueued < 32 && !session.loading) session.catchingUp = false;
        })
        .catch((error) => {
          session.overloaded = true;
          worker.emit('worker.warning', {
            meeting_id: payload.meeting_id,
            code: 'asr_unavailable',
            message: error.message,
          });
        });
    }
    if (payload.flush) await worker.flushRecognition();
    return { samples: total };
  };
  worker.drainRecognition = async () => {
    const session = worker.session;
    if (!session) return;
    await session.preprocess;
    await session.decode;
  };
  worker.flushRecognition = async () => {
    const session = worker.session;
    if (!session) return;
    await session.preprocess;
    if (session.recognition && !session.overloaded) {
      if (session.mixer)
        for (const window of session.mixer.flush())
          await feed(session, 'mix', window.samples, window.start_ms);
      for (const [track, vad] of session.recognition.vads) {
        for (const part of await vad.flush())
          queueSentence(session, track, part, session.recognition);
        vad.close();
      }
      session.recognition.vads.clear();
    }
    await session.decode;
    session.previews.clear();
    session.subtitles.flush();
    for (const track of ['mic', 'system', 'mix']) draft(session, track);
  };
  worker.closeRecognition = (session) => {
    if (session?.loading) {
      const { engine } = session.loading;
      session.loading = null;
      engine?.close();
    }
    session?.recognition?.recognizer.close();
    for (const vad of session?.recognition?.vads.values() || []) vad.close();
    if (session) session.recognition = null;
  };
  worker.stopRecording = async (payload) => {
    worker.requireActive(payload.meeting_id);
    const session = worker.session;
    session?.liveSpeakers.close();
    if (session) {
      session.stopping = true;
      session.switching?.engine?.close();
    }
    const finishRecognition = async () => {
      const loading = session?.loading;
      let timer;
      if (loading) {
        // 纯静音无需等待冷启动；有声时给已入队的开头留出加载时间。
        // 只中止仍未加载的同一引擎，已开始解码的末句照常排空。
        if (!loading.hasSignal) worker.closeRecognition(session);
        else
          timer = setTimeout(() => {
            if (session.loading === loading)
              loading.engine?.close(
                new Error('Live recognition did not start in time; original audio is retained.'),
              );
          }, 5000);
      }
      try {
        await worker.flushRecognition();
      } finally {
        clearTimeout(timer);
        worker.closeRecognition(session);
        await worker.shutdownAiNote?.();
      }
    };
    const finishAudio = async () => {
      const playback = session?.playback;
      if (playback) {
        session.playback = null;
        return playback.finish();
      }
      worker.store.flushAudio(payload.meeting_id, true, true);
      await worker.store.buildAudio(payload.meeting_id);
    };
    // 最后一个采集帧已经入队。并行收尾，但两个任务都退出后才允许重试或发布会议。
    const results = await Promise.allSettled([finishRecognition(), finishAudio()]);
    for (const result of results) if (result.status === 'rejected') throw result.reason;
    const duration =
      worker.store.recordedDurationMs(payload.meeting_id) || payload.duration_ms || 0;
    const meeting = worker.store.completeMeeting(payload.meeting_id, duration);
    worker.session = null;
    worker.active = null;
    worker.emit('meeting.stopped', { meeting_id: meeting.id, meeting });
    return meeting;
  };
  return {
    'meeting.start': (p) => worker.serialRecording(() => worker.startRecording(p, true)),
    'meeting.audio': (p) => worker.serialRecording(() => worker.recordAudio(p)),
    'meeting.stop': (p) => worker.serialRecording(() => worker.stopRecording(p)),
    'meeting.pause': (p) =>
      worker.serialRecording(async () => {
        worker.requireActive(p.meeting_id);
        worker.session?.liveSpeakers.setPaused(Boolean(p.paused));
        if (p.paused) await worker.flushRecognition();
        return { paused: Boolean(p.paused) };
      }),
    'meeting.resume': (p) =>
      worker.serialRecording(async () => {
        if (worker.active) throw new Error('A meeting is already active');
        let meeting = worker.store.getMeeting(p.meeting_id);
        if (meeting.status !== 'recording') throw new Error('Meeting is not recording');
        meeting = worker.ensureRecordingModel(meeting);
        await worker.prepareRecording(
          meeting,
          worker.store.recordedDurationMs(meeting.id),
          Object.keys(worker.store.readManifest(meeting.id).tracks),
          { requireASR: true },
        );
        worker.emit('meeting.started', { meeting_id: meeting.id, meeting });
        return meeting;
      }),
    'meeting.reconfigure': async (p) => {
      worker.requireActive(p.meeting_id);
      const session = worker.session;
      const check = () => {
        if (session !== worker.session || session.stopping)
          throw new Error('Meeting is not active');
      };
      // 模型加载按请求顺序执行，旧引擎继续转写。只在真正换引擎时排空旧字幕队列。
      const change = async () => {
        await session.loading?.ready;
        check();
        const previous = worker.store.getMeeting(p.meeting_id);
        const updated = worker.sentencePayload({ ...previous, ...p });
        if (updated.target_language && !worker.models.isReady('hy-mt2-1.8b-q4km'))
          throw new ModelNotInstalled(['hy-mt2-1.8b-q4km']);
        const pending = (session.switching = {});
        try {
          const recognition = await worker.loadRecognition(updated, pending);
          return await worker.serialRecording(async () => {
            check();
            await worker.flushRecognition();
            const meeting = worker.store.updateMeeting(p.meeting_id, {
              language: updated.language,
              refined_model_id: updated.refined_model_id,
              target_language: updated.target_language,
            });
            worker.closeRecognition(session);
            session.recognition = recognition;
            session.meeting = meeting;
            session.overloaded = false;
            worker.emit('meeting.reconfigured', { meeting_id: meeting.id, meeting });
            return meeting;
          });
        } catch (error) {
          pending.engine?.close();
          throw error;
        } finally {
          session.switching = null;
        }
      };
      const request = (session.configuration || Promise.resolve()).then(change);
      session.configuration = request.catch(() => {});
      return request;
    },
    'meeting.import': (p) => {
      const id = p.meeting_id || randomUUID();
      return worker.tasks.running('meeting.import', id, async (control) => {
        const value = worker.sentencePayload({ ...p, meeting_id: id });
        if (!fs.statSync(p.path).isFile()) throw new Error('Audio file not found');
        const meeting = worker.store.createMeeting(value),
          destination = path.join(worker.store.meetingDir(meeting.id), 'audio/playback-mic.wav'),
          engine = worker.newEngine('sherpa-onnx');
        try {
          await convertToPCM(p.path, destination, sampleRate, 1, engine, {
            signal: control.signal,
          });
          await control.wait();
          const wav = wavInfo(destination);
          const result = worker.store.finishImportedMeeting(
            meeting.id,
            Math.round((wav.samples * 1000) / wav.sampleRate),
          );
          worker.emit('meeting.imported', { meeting_id: meeting.id, meeting: result });
          return result;
        } catch (error) {
          worker.store.softDelete(meeting.id);
          worker.store.permanentDelete(meeting.id);
          throw error;
        } finally {
          engine.close();
        }
      });
    },
  };
}
module.exports = { attachRecording };
