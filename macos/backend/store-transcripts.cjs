const { restoreAttribution } = require('./meeting-attribution.cjs');
const { currentTranscriptSql } = require('./store-current.cjs');
const { utcNow, speakerNameSql } = require('./store-base.cjs');
const {
  claimLineIndex,
  normalizeSummaryMarkdown,
  syncDocumentEdits,
} = require('./meeting-evidence.cjs');
const conflict = () =>
  Object.assign(new Error('部分内容已变化，请更新预览'), { code: 'error.transcript_conflict' });
const segmentValues = (p) => [
  p.segment_id,
  p.meeting_id,
  Math.trunc(p.revision || 0),
  p.version || 'live',
  p.track || 'mic',
  Math.trunc(p.start_ms),
  Math.trunc(p.end_ms),
  p.speaker || 'spk-1',
  p.text.trim(),
  p.word_timestamps?.length ? JSON.stringify(p.word_timestamps) : null,
  p.translation ?? null,
  Number(!!p.user_edited),
  p.asr_text ?? null,
];
const insert =
  'INSERT INTO segments(id,meeting_id,revision,version,track,start_ms,end_ms,speaker,text,word_timestamps,translation,user_edited,asr_text) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)';
module.exports = {
  currentSegments(mid, id) {
    const singleSegment = id != null;
    return this.query(
      `WITH ${currentTranscriptSql({ singleMeeting: true, singleSegment })}
       SELECT s.*, ${speakerNameSql} speaker_name
       FROM current_transcript s
       LEFT JOIN speakers p ON p.meeting_id=s.meeting_id AND p.id=s.speaker
       ORDER BY s.start_ms`,
      singleSegment ? { mid, id } : { mid },
    );
  },
  // 在生成正文的同一事务中记时。精修按轮次存储，整理稿只有一份，时间随它更新。
  recordTranscriptTime(mid, version) {
    this.run(
      'INSERT OR REPLACE INTO transcript_version_times(meeting_id,version,created_at) VALUES(?,?,?)',
      mid,
      String(version),
      utcNow(),
    );
  },
  // 历史仅按需读取。相同段落 ID 在不同精修轮次可能有不同的时间和人工校对。
  transcriptHistory(mid, revision) {
    if (!this.meetingExists(mid)) throw new Error('Meeting not found');
    if (revision === undefined) {
      const revisions = this.query(
        `SELECT DISTINCT revision FROM segments
         WHERE meeting_id=? AND version GLOB 'postprocess*' AND TRIM(text)<>''
         ORDER BY revision DESC`,
        mid,
      ).map((row) => row.revision);
      const dates = Object.fromEntries(
        this.query(
          'SELECT version,created_at FROM transcript_version_times WHERE meeting_id=?',
          mid,
        ).map((row) => [row.version, row.created_at]),
      );
      return { revisions, dates };
    }
    return this.query(
      `SELECT s.id, s.start_ms, s.end_ms, s.speaker, s.track, s.version, s.revision,
              COALESCE(u.text,s.text) text, COALESCE(u.user_edited,s.user_edited) user_edited,
              ${speakerNameSql} speaker_name
       FROM segments s LEFT JOIN speakers p ON p.meeting_id=s.meeting_id AND p.id=s.speaker
       LEFT JOIN segments u ON u.meeting_id=s.meeting_id AND u.id=s.id
        AND u.revision=s.revision AND u.version IN ('user','user-'||s.revision)
        AND u.start_ms=s.start_ms AND u.end_ms=s.end_ms AND u.track=s.track AND u.speaker=s.speaker
       WHERE s.meeting_id=? AND s.version GLOB 'postprocess*' AND s.revision=? AND TRIM(s.text)<>''
       ORDER BY s.start_ms`,
      mid,
      revision,
    );
  },
  deleteTranscriptVersion(mid, revision) {
    return this.transaction(() => {
      this.editableMeeting(mid);
      const { revisions } = this.transcriptHistory(mid);
      const latest = revisions[0];
      if (revision === latest || !revisions.includes(revision)) throw conflict();
      // 精修后文字和时段没变时，当前稿可能沿用旧版人工校对。先将这些校对归入当前轮，
      // 保留它们的译文和修改状态，不能因删除历史而改变当前稿。
      this.run(
        `WITH ${currentTranscriptSql({ singleMeeting: true })}
         UPDATE segments SET revision=$latest
         WHERE meeting_id=$mid AND version='user' AND revision=$revision
         AND id IN (SELECT id FROM current_transcript WHERE version='user')`,
        { mid, latest, revision },
      );
      this.run(
        `DELETE FROM segments WHERE meeting_id=? AND revision=?
         AND (version GLOB 'postprocess*' OR version='user' OR version='user-'||revision)`,
        mid,
        revision,
      );
      this.run(
        `DELETE FROM transcript_polish WHERE meeting_id=? AND revision=? AND version<>'live'`,
        mid,
        revision,
      );
      this.run(
        'DELETE FROM transcript_version_times WHERE meeting_id=? AND version=?',
        mid,
        String(revision),
      );
      return true;
    });
  },
  correctionState(mid) {
    const row = this.one('SELECT data FROM transcript_corrections WHERE meeting_id=?', mid);
    return row
      ? JSON.parse(row.data)
      : { rules: [], undo: null, summary_stale: false, stale_translations: [], revision: 0 };
  },
  saveCorrectionState(mid, state) {
    this.run(
      'INSERT INTO transcript_corrections(meeting_id,data) VALUES(?,?) ON CONFLICT(meeting_id) DO UPDATE SET data=excluded.data',
      mid,
      JSON.stringify(state),
    );
  },
  editableMeeting(mid, scope = 'transcript') {
    const row = this.one(
      'SELECT status,deleted_at,workspace_id,language FROM meetings WHERE id=?',
      mid,
    );
    if (!row || row.deleted_at) throw new Error('Meeting not found');
    if (scope === 'transcript' && row.status === 'refining') throw conflict();
    return row;
  },
  markCorrectionStale(mid, state, segments) {
    state.revision = (state.revision || 0) + 1;
    state.stale_translations = [
      ...new Set([
        ...state.stale_translations,
        ...segments.filter((s) => s.translation).map((s) => s.id),
      ]),
    ].sort();
    if (this.one('SELECT 1 FROM summaries WHERE meeting_id=?', mid)) state.summary_stale = true;
  },
  checkCorrectionBase(base, expected) {
    if (!base || ['text', 'version', 'revision'].some((k) => base[k] !== expected[k]))
      throw conflict();
  },
  archivePriorCorrection(mid, base) {
    // 同一开始时间的段落可能沿用 ID。编辑新稿时，先保留旧段的校对及其时段。
    if (base.version.startsWith('postprocess') || base.version === 'user')
      this.run(
        "UPDATE segments SET version='user-'||revision WHERE meeting_id=? AND id=? AND version='user' AND (revision<? OR ?<>'user')",
        mid,
        base.id,
        base.revision,
        base.version,
      );
  },
  writeCorrection(mid, base, text) {
    if (!text.trim() || [...text].length > 4000)
      throw Object.assign(new Error('字幕内容不能为空，且每段不能超过 4000 字'), {
        code: 'error.transcript_limit',
      });
    const version = base.version === 'live' ? 'live' : 'user';
    this.archivePriorCorrection(mid, base);
    this.run(
      'INSERT INTO segments(id,meeting_id,revision,version,track,start_ms,end_ms,speaker,text,word_timestamps,translation,user_edited) VALUES(?,?,?,?,?,?,?,?,?,?,?,1) ON CONFLICT(meeting_id,id,version) DO UPDATE SET text=excluded.text,revision=excluded.revision,word_timestamps=excluded.word_timestamps,user_edited=1',
      base.id,
      mid,
      base.revision,
      version,
      base.track,
      base.start_ms,
      base.end_ms,
      base.speaker,
      text,
      base.word_timestamps ?? null,
      base.translation ?? null,
    );
    return { ...base, version, text, user_edited: 1 };
  },
  translationContext(mid, id) {
    const meeting = this.one(
      'SELECT id,workspace_id,target_language FROM meetings WHERE id=? AND deleted_at IS NULL',
      mid,
    );
    if (!meeting) throw new Error('Meeting not found');
    return [meeting, this.currentSegments(mid, id)[0] || null];
  },
  saveSegmentTexts(mid, edits) {
    if (!edits?.length || edits.length > 500) throw new Error('每批最多保存 500 段');
    this.transaction(() => {
      this.editableMeeting(mid);
      const current = new Map(this.currentSegments(mid).map((s) => [s.id, s])),
        state = this.correctionState(mid),
        changed = [];
      let total = 0;
      for (const edit of edits) {
        const text = String(edit.text || '')
          .trim()
          .replace(/\s+/g, ' ');
        if (!text) throw new Error('Subtitle text cannot be empty');
        total += [...text].length;
        if (total > 60000) throw new Error('每批最多保存 60000 字');
        const base = current.get(edit.segment_id);
        if (!base) throw new Error('Segment not found');
        if ('expected' in edit) this.checkCorrectionBase(base, edit.expected);
        this.writeCorrection(mid, base, text);
        changed.push(base);
      }
      this.markCorrectionStale(mid, state, changed);
      this.saveCorrectionState(mid, state);
    });
  },
  saveSegment(payload) {
    return this.transaction(() => {
      this.applyTranscriptRules(payload);
      return (
        this.run(
          insert +
            ' ON CONFLICT(meeting_id,id,version) DO UPDATE SET revision=excluded.revision,end_ms=excluded.end_ms,speaker=excluded.speaker,text=excluded.text,asr_text=excluded.asr_text,word_timestamps=excluded.word_timestamps,translation=excluded.translation WHERE segments.user_edited=0',
          ...segmentValues(payload),
        ).changes > 0
      );
    });
  },
  beginRefinement(mid, status) {
    return this.transaction(() => {
      if (
        !this.run(
          "UPDATE meetings SET status='refining' WHERE id=? AND status=? AND status NOT IN ('recording','refining') AND deleted_at IS NULL",
          mid,
          status,
        ).changes
      )
        return false;
      return true;
    });
  },
  nextRefinementVersion(mid) {
    const value = this.one(
      "SELECT MAX(revision) AS n FROM segments WHERE meeting_id=? AND(version='postprocess' OR version GLOB 'postprocess-*')",
      mid,
    ).n;
    const revision = (value ?? -1) + 1;
    return [revision ? 'postprocess-' + revision : 'postprocess', revision];
  },
  replaceSegments(
    mid,
    segments,
    version = 'postprocess',
    revision = 0,
    { model_id = null, language = null, target_language } = {},
  ) {
    return this.transaction(() => {
      // 语言选择与新稿同一事务提交，失败或取消时旧译文仍可用。
      if (target_language !== undefined) {
        this.invalidateOtherTranslations(mid, target_language);
        this.run('UPDATE meetings SET target_language=? WHERE id=?', target_language, mid);
      }
      const state = this.correctionState(mid);
      state.undo = null;
      this.run(
        "DELETE FROM correction_undo_entries WHERE meeting_id=? AND scope='transcript'",
        mid,
      );
      const previous = this.currentSegments(mid);
      this.markCorrectionStale(mid, state, previous);
      // 沿用旧轮校对的稿件退出当前版本时，冻结这一轮实际看到的文字。
      // 仍在生效的 user 行保留原来源，供新稿按时间、说话人和原文判断是否继承。
      if (
        version.startsWith('postprocess') &&
        segments.length &&
        previous.some((s) => s.version === 'user')
      ) {
        this.run(
          `WITH ${currentTranscriptSql({ singleMeeting: true })}
           INSERT INTO segments(id,meeting_id,revision,version,track,start_ms,end_ms,speaker,
             text,word_timestamps,translation,user_edited,asr_text)
           SELECT c.id,c.meeting_id,c.revision,'user-'||c.revision,c.track,c.start_ms,c.end_ms,c.speaker,
             c.text,c.word_timestamps,c.translation,c.user_edited,c.asr_text
           FROM current_transcript c JOIN segments u ON u.meeting_id=c.meeting_id AND u.id=c.id
           WHERE c.version='user' AND u.version='user' AND u.revision<c.revision AND c.revision<$revision`,
          { mid, revision },
        );
      }
      const replaceTerms = this.workspaceTermReplacer(mid);
      const ids = new Set(),
        normalized = segments.map((item) => {
          let id = item.segment_id,
            suffix = 1;
          while (ids.has(id)) id = item.segment_id + '-' + suffix++;
          ids.add(id);
          const value = {
            ...item,
            segment_id: id,
            meeting_id: mid,
            version,
            revision,
            user_edited: 0,
          };
          replaceTerms?.(value);
          return value;
        });
      this.run('DELETE FROM segments WHERE meeting_id=? AND version=?', mid, version);
      const statement = this.db.prepare(insert);
      for (const item of normalized) statement.run(...segmentValues(item));
      if (version.startsWith('postprocess') && normalized.length)
        this.recordTranscriptTime(mid, revision);
      if (model_id !== null)
        this.run(
          "UPDATE meetings SET transcript_model_id=?,refined_model_id=?,language=?,status='refined' WHERE id=?",
          model_id,
          model_id,
          language,
          mid,
        );
      const current = new Set(this.currentSegments(mid).map((s) => s.id));
      state.stale_translations = [...new Set(state.stale_translations)]
        .filter((id) => current.has(id))
        .sort();
      this.saveCorrectionState(mid, state);
      return normalized;
    });
  },
  // 每场会议只有一个目标语言。切换时保留译文，和修改原文一样将其标记为过期。
  invalidateOtherTranslations(mid, target) {
    if (!this.one('SELECT 1 FROM meetings WHERE id=? AND target_language IS NOT ?', mid, target))
      return;
    const translated = this.currentSegments(mid).filter((row) => row.translation);
    if (!translated.length) return;
    const state = this.correctionState(mid);
    state.stale_translations = [
      ...new Set([...state.stale_translations, ...translated.map((row) => row.id)]),
    ].sort();
    this.saveCorrectionState(mid, state);
  },
  saveTranslation(
    mid,
    id,
    translation,
    { expected_text = null, expected_version = null, expected_target, target_language = null } = {},
  ) {
    return this.transaction(() => {
      // 同批翻译可以并发写入同一目标，但不能恢复推理期间已切换或关闭的语言。
      if (expected_target !== undefined) {
        const meeting = this.one(
          'SELECT target_language FROM meetings WHERE id=? AND deleted_at IS NULL',
          mid,
        );
        if (
          !meeting ||
          (meeting.target_language !== expected_target &&
            meeting.target_language !== target_language)
        )
          return false;
      }
      const base = this.currentSegments(mid, id)[0];
      if (
        !base ||
        (expected_text !== null && base.text !== expected_text) ||
        (expected_version !== null &&
          (base.version !== expected_version[0] || base.revision !== expected_version[1]))
      )
        return false;
      if (target_language !== null) this.invalidateOtherTranslations(mid, target_language);
      const state = this.correctionState(mid);
      if (state.stale_translations.includes(id)) {
        state.stale_translations = state.stale_translations.filter((s) => s !== id);
        this.saveCorrectionState(mid, state);
      }
      this.run(
        'UPDATE segments SET translation=? WHERE meeting_id=? AND id=? AND text=?',
        translation,
        mid,
        id,
        base.text,
      );
      if (target_language !== null)
        this.run(
          'UPDATE meetings SET target_language=? WHERE id=? AND target_language IS NOT ?',
          target_language,
          mid,
          target_language,
        );
      return true;
    });
  },
  renameSpeaker(mid, id, name, locked = false, profileId = null) {
    name = name.trim();
    if (!name) throw new Error('Speaker name cannot be empty');
    this.run(
      'INSERT INTO speakers(meeting_id,id,name,profile_id,locked) VALUES(?,?,?,?,?) ON CONFLICT(meeting_id,id) DO UPDATE SET name=excluded.name,profile_id=COALESCE(excluded.profile_id,speakers.profile_id),locked=excluded.locked',
      mid,
      id,
      name,
      profileId,
      Number(locked),
    );
  },
  replaceSpeakerTurns(mid, turns, version = 'postprocess') {
    this.transaction(() => {
      this.run('DELETE FROM speaker_turns WHERE meeting_id=? AND version=?', mid, version);
      for (const turn of turns)
        this.run(
          'INSERT INTO speaker_turns(meeting_id,version,start_ms,end_ms,speaker) VALUES(?,?,?,?,?)',
          mid,
          version,
          Math.trunc(turn.start_ms),
          Math.trunc(turn.end_ms),
          turn.speaker,
        );
    });
  },
  recordAiClaim(mid, claim) {
    this.run(
      'INSERT INTO ai_note_claims(meeting_id,id,data) SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM meetings WHERE id=? AND deleted_at IS NULL) ON CONFLICT(meeting_id,id) DO UPDATE SET data=excluded.data WHERE accepted=0',
      mid,
      claim.id,
      JSON.stringify(claim),
      mid,
    );
  },
  // 只在生成成功或恢复时归档。历史列表不附送全文、逐字稿或模型请求。
  archiveSummary(mid) {
    const state = this.correctionState(mid);
    this.run(
      `INSERT INTO summary_versions(meeting_id,data,created_at,template,snapshot,glossary,revision,stale)
      SELECT s.meeting_id,s.data,s.created_at,m.summary_template,?,g.names,?,?
      FROM summaries s JOIN meetings m ON s.meeting_id=m.id
      LEFT JOIN summary_glossary_terms g ON s.meeting_id=g.meeting_id
      WHERE m.id=? AND length(json_extract(s.data,'$.markdown'))>0`,
      JSON.stringify(this.summarySnapshot(mid) || null),
      state.revision || 0,
      state.summary_stale ? 1 : 0,
      mid,
    );
  },
  summaryHistory(mid, version) {
    this.editableMeeting(mid, 'summary');
    if (version == null)
      return this.query(
        `SELECT version,created_at,substr(json_extract(data,'$.markdown'),1,180) preview
        FROM summary_versions WHERE meeting_id=? ORDER BY version DESC`,
        mid,
      );
    const row = this.one(
      'SELECT * FROM summary_versions WHERE meeting_id=? AND version=?',
      mid,
      version,
    );
    if (!row) throw conflict();
    return { version, created_at: row.created_at, markdown: JSON.parse(row.data).markdown };
  },
  restoreSummary(mid, version, expected, revision) {
    this.transaction(() => {
      this.editableMeeting(mid, 'summary');
      const saved = this.one(
        'SELECT * FROM summary_versions WHERE meeting_id=? AND version=?',
        mid,
        version,
      );
      const current = this.one('SELECT data FROM summaries WHERE meeting_id=?', mid);
      const data = JSON.parse(current?.data || '{}');
      if (
        !saved ||
        !current ||
        (revision && data.document?.revision !== revision) ||
        normalizeSummaryMarkdown(data.markdown) !== expected
      )
        throw conflict();
      this.archiveSummary(mid);
      this.run(
        'UPDATE summaries SET data=?,created_at=?,raw_response=? WHERE meeting_id=?',
        saved.data,
        saved.created_at,
        '',
        mid,
      );
      this.setSummaryTemplate(
        mid,
        saved.template || 'general',
        JSON.parse(saved.snapshot || 'null'),
      );
      this.run('DELETE FROM summary_glossary_terms WHERE meeting_id=?', mid);
      if (saved.glossary)
        this.run('INSERT INTO summary_glossary_terms VALUES(?,?)', mid, saved.glossary);
      const state = this.correctionState(mid);
      state.summary_stale = Boolean(saved.stale || saved.revision !== (state.revision || 0));
      this.saveCorrectionState(mid, state);
      this.run('DELETE FROM summary_versions WHERE meeting_id=? AND version=?', mid, version);
    });
    return this.getMeeting(mid, true);
  },
  editSummary(mid, payload) {
    this.transaction(() => {
      const meeting = this.editableMeeting(mid, 'summary');
      const row = this.one('SELECT data FROM summaries WHERE meeting_id=?', mid),
        data = JSON.parse(row?.data || '{}');
      if (
        'expected_markdown' in payload &&
        normalizeSummaryMarkdown(data.markdown || '') !== payload.expected_markdown
      )
        throw conflict();
      if ('claim_id' in payload) {
        restoreAttribution(data, this.currentSegments(mid), meeting.language);
        const claim = data.claims?.find((c) => c.id === payload.claim_id),
          lines = (data.markdown || '').split(/\r?\n/);
        const index = claim ? claimLineIndex(lines, claim, data.claims) : -1;
        if ((!claim?.relation_id && index < 0) || claim.text !== payload.expected_text)
          throw new Error('Conclusion changed; reopen it to edit');
        const text = String(payload.text || '').trim();
        if (!text || [...text].length > 10000 || /[\r\n]/.test(text))
          throw new Error('Expected a single conclusion');
        if (!claim.relation_id) {
          lines[index] = claim.prefix + text + claim.suffix;
          claim.line = lines[index];
          data.markdown = lines.join('\n');
        }
        Object.assign(claim, { text, edited: text !== claim.original_text });
      } else {
        const next = String(payload.markdown);
        data.markdown = next;
        if (data.document) data.document.format = 'edited';
      }
      syncDocumentEdits(data);
      this.run(
        'INSERT INTO summaries(meeting_id,data,raw_response,created_at) VALUES(?,?,?,?) ON CONFLICT(meeting_id) DO UPDATE SET data=excluded.data',
        mid,
        JSON.stringify(data),
        data.markdown,
        utcNow(),
      );
    });
    return this.getMeeting(mid, true).summary.data;
  },
  trimSummaryChunks(mid, count) {
    this.run('DELETE FROM summary_chunks WHERE meeting_id=? AND position>=?', mid, count);
  },
  saveSummary(
    mid,
    data,
    raw,
    {
      expected_revision = null,
      expected_document = null,
      document_revision,
      archive = false,
      selection,
      glossaryTerms,
    } = {},
  ) {
    return this.transaction(() => {
      if (expected_document !== null) {
        const base = this.one(
          "SELECT m.meeting_date,json_extract(s.data,'$.markdown') markdown,json_extract(s.data,'$.document.revision') revision FROM meetings m LEFT JOIN summaries s ON s.meeting_id=m.id WHERE m.id=? AND m.deleted_at IS NULL",
          mid,
        );
        if (!base) return false;
        if (
          (document_revision && base.revision !== document_revision) ||
          base.meeting_date !== expected_document[0] ||
          normalizeSummaryMarkdown(base.markdown) !== expected_document[1]
        )
          throw conflict();
      } else if (!this.meetingExists(mid)) return false;
      // 逐字稿与纪要是同一笔提交的前提。输入已变时，旧稿、历史和模板均保持不动。
      const state = this.correctionState(mid);
      if (expected_revision !== null && (state.revision || 0) !== expected_revision)
        throw conflict();
      if (archive) this.archiveSummary(mid);
      syncDocumentEdits(data);
      state.summary_stale = false;
      this.saveCorrectionState(mid, state);
      if (selection) this.setSummaryTemplate(mid, selection.template, selection.snapshot);
      this.run(
        'INSERT INTO summaries(meeting_id,data,raw_response,created_at) VALUES(?,?,?,?) ON CONFLICT(meeting_id) DO UPDATE SET data=excluded.data,raw_response=excluded.raw_response,created_at=excluded.created_at',
        mid,
        data ? JSON.stringify(data) : null,
        raw,
        utcNow(),
      );
      if (glossaryTerms) this.recordSummaryTerms(mid, glossaryTerms);
      return true;
    });
  },
};
