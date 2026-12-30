const fs = require('node:fs'),
  path = require('node:path');
const { randomUUID } = require('node:crypto');
const { safeChild, resolveExisting, utcNow } = require('./store-base.cjs');
function normalized(embedding) {
  const values = Array.from(embedding, Number);
  const norm = Math.sqrt(values.reduce((n, x) => n + x * x, 0));
  if (!norm || !Number.isFinite(norm)) throw new Error('Speaker embedding is empty');
  return values.map((x) => x / norm);
}
module.exports = {
  listSpeakerProfiles() {
    return this.query(
      'SELECT id,name,sample_count,created_at,updated_at,COALESCE((SELECT SUM(duration_ms) FROM speaker_profile_samples sample WHERE sample.profile_id=speaker_profiles.id),0) duration_ms FROM speaker_profiles ORDER BY name COLLATE NOCASE',
    );
  },
  speakerProfile(id) {
    const row = this.one('SELECT * FROM speaker_profiles WHERE id=?', id);
    if (!row) throw new Error('Speaker profile not found');
    return row;
  },
  sampleAudioPath(id, audio) {
    if (!audio) return null;
    if (path.isAbsolute(audio)) {
      if (
        path.basename(path.dirname(audio)) !== id ||
        path.basename(path.dirname(path.dirname(audio))) !== 'speaker-profiles'
      )
        return null;
    } else if (path.basename(audio) !== audio || ['', '.', '..'].includes(audio)) return null;
    const directory = safeChild(this.speakerProfilesDir, id),
      result = path.join(directory, path.basename(audio));
    return path.dirname(resolveExisting(result)) === resolveExisting(directory) ? result : null;
  },
  listSpeakerProfileSamples(id) {
    this.speakerProfile(id);
    return this.query(
      'SELECT id,profile_id,source_key,created_at,audio_path,duration_ms FROM speaker_profile_samples WHERE profile_id=? ORDER BY created_at DESC',
      id,
    ).map((r) => ({ ...r, audio_path: this.sampleAudioPath(id, r.audio_path) }));
  },
  ensureSpeakerProfile(name) {
    name = name.trim();
    if (!name) throw new Error('Speaker name cannot be empty');
    return this.transaction(() => {
      let row = this.one('SELECT id FROM speaker_profiles WHERE name=? COLLATE NOCASE', name);
      if (!row) {
        row = { id: randomUUID() };
        this.run(
          'INSERT INTO speaker_profiles(id,name,embedding,sample_count,created_at,updated_at) VALUES(?,?,?,?,?,?)',
          row.id,
          name,
          '[]',
          0,
          utcNow(),
          utcNow(),
        );
      }
      return this.speakerProfile(row.id);
    });
  },
  refreshSpeakerCenter(id) {
    const samples = this.query(
      'SELECT embedding FROM speaker_profile_samples WHERE profile_id=?',
      id,
    ).map((r) => JSON.parse(r.embedding));
    const center = samples.length
      ? normalized(
          samples[0].map((_, i) => samples.reduce((n, row) => n + row[i], 0) / samples.length),
        )
      : [];
    this.run(
      'UPDATE speaker_profiles SET embedding=?,sample_count=?,updated_at=? WHERE id=?',
      JSON.stringify(center),
      samples.length,
      utcNow(),
      id,
    );
  },
  saveSpeakerProfileSample(
    name,
    embedding,
    sourceKey,
    profileId = null,
    audioPath = null,
    durationMs = 0,
  ) {
    const vector = normalized(embedding);
    let existing, saved;
    this.transaction(() => {
      let profile = profileId
        ? this.one('SELECT * FROM speaker_profiles WHERE id=?', profileId)
        : this.one('SELECT * FROM speaker_profiles WHERE name=? COLLATE NOCASE', name.trim());
      if (!profile) {
        profileId = randomUUID();
        this.run(
          'INSERT INTO speaker_profiles(id,name,embedding,sample_count,created_at,updated_at) VALUES(?,?,?,?,?,?)',
          profileId,
          name.trim(),
          JSON.stringify(vector),
          0,
          utcNow(),
          utcNow(),
        );
        profile = this.speakerProfile(profileId);
      }
      const dimensions = JSON.parse(profile.embedding).length;
      if (dimensions && dimensions !== vector.length)
        throw new Error("Voiceprint model does not match this person's registered samples");
      profileId = profile.id;
      if (audioPath) {
        const file = this.sampleAudioPath(profileId, audioPath);
        if (!file) throw new Error('Voiceprint audio must be inside its profile directory');
        audioPath = path.basename(file);
      }
      existing = this.one(
        'SELECT id,profile_id,audio_path FROM speaker_profile_samples WHERE source_key=?',
        sourceKey,
      );
      if (existing) {
        if (existing.profile_id !== profileId)
          throw Object.assign(new Error('Recording already belongs to another voiceprint'), {
            code: 'error.voice_sample_owned',
          });
        saved = false;
        if (audioPath)
          this.run(
            'UPDATE speaker_profile_samples SET audio_path=?,duration_ms=? WHERE id=?',
            audioPath,
            Math.trunc(durationMs),
            existing.id,
          );
      } else {
        const usage = this.one(
            'SELECT COUNT(*) samples,COALESCE(SUM(duration_ms),0) duration_ms FROM speaker_profile_samples WHERE profile_id=?',
            profileId,
          ),
          limits = this.settings.voice_profiles;
        if (usage.samples >= limits.max_samples)
          throw Object.assign(new Error('Voiceprint recording count limit reached'), {
            code: 'error.voice_sample_limit',
          });
        if (usage.duration_ms + durationMs > limits.max_total_seconds * 1000)
          throw Object.assign(new Error('Voiceprint recording duration limit reached'), {
            code: 'error.voice_duration_limit',
          });
        this.run(
          'INSERT INTO speaker_profile_samples(id,profile_id,source_key,embedding,created_at,audio_path,duration_ms) VALUES(?,?,?,?,?,?,?)',
          randomUUID(),
          profileId,
          sourceKey,
          JSON.stringify(vector),
          utcNow(),
          audioPath,
          Math.trunc(durationMs),
        );
        this.refreshSpeakerCenter(profileId);
        saved = true;
      }
    });
    if (
      existing &&
      audioPath &&
      this.sampleAudioPath(profileId, existing.audio_path) !==
        this.sampleAudioPath(profileId, audioPath)
    )
      this.deleteSampleAudio(profileId, existing.audio_path);
    return { ...this.speakerProfile(profileId), added: saved };
  },
  deleteSampleAudio(id, audioPath) {
    const file = this.sampleAudioPath(id, audioPath);
    if (
      file &&
      !this.query('SELECT audio_path FROM speaker_profile_samples WHERE profile_id=?', id).some(
        (r) => this.sampleAudioPath(id, r.audio_path) === file,
      )
    ) {
      try {
        fs.rmSync(file, { force: true });
      } catch (error) {
        console.error(error);
      }
    }
  },
  deleteSpeakerProfileSample(id, sampleId) {
    let sample;
    this.transaction(() => {
      sample = this.one(
        'SELECT audio_path FROM speaker_profile_samples WHERE id=? AND profile_id=?',
        sampleId,
        id,
      );
      if (!sample) return;
      this.run('DELETE FROM speaker_profile_samples WHERE id=?', sampleId);
      this.refreshSpeakerCenter(id);
    });
    if (sample) this.deleteSampleAudio(id, sample.audio_path);
    return this.speakerProfile(id);
  },
  // 每次聚类复用同一批注册声纹，避免为每个说话人重新扫描并解析整张表。
  speakerProfileMatcher() {
    const profiles = this.query('SELECT id,embedding FROM speaker_profiles').map(
      ({ id, embedding }) => ({ id, vector: JSON.parse(embedding) }),
    );
    return (embedding, threshold) => {
      const vector = normalized(embedding);
      let best,
        score = -Infinity,
        runnerUp = -Infinity;
      for (const profile of profiles) {
        if (profile.vector.length !== vector.length) continue;
        const similarity = vector.reduce((sum, value, i) => sum + value * profile.vector[i], 0);
        if (similarity > score) {
          runnerUp = score;
          score = similarity;
          best = profile.id;
        } else runnerUp = Math.max(runnerUp, similarity);
      }
      return score >= threshold && score - Math.max(-1, runnerUp) >= 0.08 ? best : null;
    };
  },
  applyRefinementProfiles(mid, profiles) {
    for (const id of profiles) {
      // 推理期间用户可能改名、删除声纹或锁定会议身份。只采用提交时仍存在的资料。
      if (!this.one("SELECT 1 FROM speaker_profiles WHERE id=? AND embedding<>'[]'", id))
        throw Object.assign(new Error('Speaker profile changed during refinement'), {
          code: 'error.transcript_conflict',
        });
      this.run(
        `INSERT INTO speakers(meeting_id,id,name,profile_id,locked)
         SELECT ?,?,name,id,0 FROM speaker_profiles WHERE id=?
         ON CONFLICT(meeting_id,id) DO UPDATE SET name=excluded.name,profile_id=excluded.profile_id
         WHERE speakers.locked=0`,
        mid,
        'profile-' + id,
        id,
      );
    }
  },
  deleteSpeakerProfile(id) {
    fs.rmSync(safeChild(this.speakerProfilesDir, id, 'speaker profile id'), {
      recursive: true,
      force: true,
    });
    this.run('DELETE FROM speaker_profiles WHERE id=?', id);
  },
  deleteLegacyBuiltinProfiles() {
    const rows = this.query(
      "SELECT id,profile_id FROM speaker_profile_samples WHERE source_key LIKE 'builtin:%'",
    );
    for (const row of rows) {
      const profile = this.deleteSpeakerProfileSample(row.profile_id, row.id);
      if (!profile.sample_count) this.deleteSpeakerProfile(profile.id);
    }
    return new Set(rows.map((r) => r.profile_id)).size;
  },
  mergeMeetingSpeaker(mid, source, target, name) {
    this.transaction(() => {
      this.renameSpeaker(mid, target, name, true);
      this.run(
        'UPDATE segments SET speaker=?,user_edited=1 WHERE meeting_id=? AND speaker=?',
        target,
        mid,
        source,
      );
      this.run(
        'INSERT OR IGNORE INTO speaker_turns(meeting_id,version,start_ms,end_ms,speaker) SELECT meeting_id,version,start_ms,end_ms,? FROM speaker_turns WHERE meeting_id=? AND speaker=?',
        target,
        mid,
        source,
      );
      this.run('DELETE FROM speaker_turns WHERE meeting_id=? AND speaker=?', mid, source);
      for (const row of this.query(
        'SELECT rowid,word_timestamps FROM segments WHERE meeting_id=? AND word_timestamps IS NOT NULL',
        mid,
      )) {
        const words = JSON.parse(row.word_timestamps);
        let changed = false;
        for (const word of words) {
          if (word.speaker === source) {
            word.speaker = target;
            changed = true;
          }
          if (word.overlap_speakers?.includes(source)) {
            word.overlap_speakers = [
              ...new Set(word.overlap_speakers.map((id) => (id === source ? target : id))),
            ];
            word.overlap = word.overlap_speakers.length > 1;
            changed = true;
          }
        }
        if (changed)
          this.run(
            'UPDATE segments SET word_timestamps=? WHERE rowid=?',
            JSON.stringify(words),
            row.rowid,
          );
      }
      this.run('DELETE FROM speakers WHERE meeting_id=? AND id=?', mid, source);
    });
  },
  setSegmentSpeaker(mid, id, speaker, profileId = null, name = null) {
    this.transaction(() => {
      this.editableMeeting(mid);
      const [base] = this.currentSegments(mid, id);
      if (!base) throw new Error('Segment not found');
      // 只改当前稿。即使选回旧稿的说话人，也不能让已失效的校对重新生效。
      if (base.version === 'user') this.writeCorrection(mid, base, base.text);
      else this.archivePriorCorrection(mid, base);
      this.run(
        `UPDATE segments SET speaker=$speaker,user_edited=1
         WHERE meeting_id=$mid AND id=$id AND revision=$revision
         AND (version=$version OR ($version='user' AND version GLOB 'postprocess*'))`,
        { speaker, mid, id, revision: base.revision, version: base.version },
      );
      // 选用本场已有身份只锁定这句；保留其余发言的自动识别状态。
      if (name === null) return;
      this.run(
        'INSERT INTO speakers(meeting_id,id,name,profile_id,locked) VALUES(?,?,?,?,1) ON CONFLICT(meeting_id,id) DO UPDATE SET name=excluded.name,profile_id=excluded.profile_id,locked=1',
        mid,
        speaker,
        name,
        profileId,
      );
    });
  },
  renameSpeakerProfile(id, name) {
    name = name.trim();
    if (!name) throw new Error('Speaker profile name cannot be empty');
    this.run('UPDATE speaker_profiles SET name=?,updated_at=? WHERE id=?', name, utcNow(), id);
    return this.speakerProfile(id);
  },
};
