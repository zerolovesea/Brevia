const { createHmac, randomBytes, randomUUID } = require('node:crypto');
const fs = require('node:fs');

const {
  isTermCandidate,
  containsTerm,
  termIdentity,
  distinctMentions,
} = require('./glossary-candidate.cjs');
const { wavInfo, wavHeader } = require('./store-audio.cjs');
const { utcNow } = require('./store-base.cjs');
const {
  glossaryTermPattern,
  replaceGlossaryMarkdown,
} = require('../../frontend/glossary-markdown.js');
// 预览包含只写 Agent 无权读取的旧释义。签名仅在当前进程有效，不保留用户的预览数据。
const previewKey = randomBytes(32);

function entryMeaning(store, scope, name) {
  return store.one('SELECT meaning FROM glossary_entries WHERE scope=? AND name=?', scope, name)
    ?.meaning;
}

function effectiveMeaning(store, workspace, name) {
  return store.one(
    "SELECT meaning FROM glossary_entries WHERE name=? AND scope IN ('',?) ORDER BY scope DESC LIMIT 1",
    name,
    workspace,
  )?.meaning;
}

function checkGlossaryBase(expected, actual) {
  // 旧调用方可省略基线。null 要求词条仍不存在，不能与空释义合并。
  if (expected !== undefined && expected !== (actual ?? null))
    throw Object.assign(new Error('内容已变化，请重新打开后再编辑。'), {
      code: 'error.glossary_conflict',
    });
}

function effectiveAlias(store, workspace, original) {
  return store.one(
    "SELECT name FROM glossary_aliases WHERE original=? AND scope IN ('',?) ORDER BY scope DESC LIMIT 1",
    original,
    workspace,
  )?.name;
}

function summaryTermNames(names) {
  // 生成时先收直接命中，再收别名。旧快照里的同名别名是第二次出现的字符串。
  const direct = new Set();
  return names.map((term) => {
    if (Array.isArray(term)) return term;
    if (direct.has(term)) return [term, term];
    direct.add(term);
    return term;
  });
}

function movedSummaryChanged(store, meeting, target) {
  const source = meeting.workspace_id || 'public';
  const changed = (original, name, alias = original !== name) => {
    if (alias) {
      const before = effectiveAlias(store, source, original);
      if (before !== effectiveAlias(store, target, original)) return true;
      name = before || name;
    }
    return effectiveMeaning(store, source, name) !== effectiveMeaning(store, target, name);
  };
  // 有生成快照的会议只按已采用的少量词条查索引，空数组表示没有引用。
  if (meeting.names)
    return summaryTermNames(JSON.parse(meeting.names)).some((term) =>
      Array.isArray(term) ? changed(term[0], term[1], true) : changed(term, term),
    );
  // 旧纪要只核对本场会议，先保留已确认但逐字稿后来被编辑的关联。
  const mentions = store.query(
    "SELECT original,name,dismissed FROM glossary_mentions WHERE meeting_id=? AND (dismissed=1 OR scope IN ('',?))",
    meeting.id,
    source,
  );
  if (mentions.some((m) => !m.dismissed && m.name && changed(m.original, m.name))) return true;
  // 只有两边自定义的词、别名，以及引用这些词的全局别名可能变化。
  const candidates = store.query(
    `WITH local_names AS (SELECT name FROM glossary_entries WHERE scope IN (?,?))
     SELECT name AS original,name FROM local_names
     UNION SELECT original,NULL FROM glossary_aliases
       WHERE scope IN (?,?) OR (scope='' AND name IN (SELECT name FROM local_names))`,
    source,
    target,
    source,
    target,
  );
  if (!candidates.length) return false;
  const transcript = store
    .currentSegments(meeting.id)
    .map((s) => s.text)
    .join('\n');
  return candidates.some(
    ({ original, name }) =>
      containsTerm(transcript, original) &&
      (name || !mentions.some((m) => m.dismissed && m.original === original)) &&
      changed(original, name),
  );
}

// 修改前按工作区解析受影响的原词。工作区可以单独覆盖全局释义或别名。
function changedTermInputs(store, workspace, scope, names, removed, remapped) {
  const direct = new Set(names);
  const aliases = new Map();
  if (
    remapped &&
    (scope ||
      !store.one(
        'SELECT 1 FROM glossary_aliases WHERE scope=? AND original=?',
        workspace,
        remapped.original,
      ))
  )
    aliases.set(remapped.original, remapped.name);
  if (!names.length) return { direct, aliases };
  const filter = JSON.stringify(names);
  if (!scope)
    for (const row of store.query(
      'SELECT name FROM glossary_entries WHERE scope=? AND name IN (SELECT value FROM json_each(?))',
      workspace,
      filter,
    ))
      direct.delete(row.name);
  // 全局词被删除或改名时，继承其别名的工作区即使自有同名释义也受影响。
  for (const alias of store.query(
    `SELECT scope,original,name FROM glossary_aliases a
     WHERE scope IN ('',?) AND name IN (SELECT value FROM json_each(?))
     AND (scope<>'' OR NOT EXISTS(
       SELECT 1 FROM glossary_aliases local WHERE local.scope=? AND local.original=a.original
     ))`,
    workspace,
    filter,
    workspace,
  ))
    if (direct.has(alias.name) || (!alias.scope && alias.name === removed))
      aliases.set(alias.original, alias.name);
  return { direct, aliases };
}
const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
module.exports = {
  glossaryDocument(meeting) {
    const summary = meeting.summary?.data;
    if (!summary) return meeting;
    const mentions = this.query(
      "SELECT original,name FROM glossary_mentions WHERE meeting_id=? AND dismissed=0 AND name IS NOT NULL AND (scope='' OR scope=?) ORDER BY length(original) DESC",
      meeting.id,
      meeting.workspace_id || 'public',
    );
    if (!mentions.length) return meeting;
    const names = new Map(mentions.map((m) => [m.original, m.name]));
    const re = new RegExp(mentions.map((m) => glossaryTermPattern(m.original)).join('|'), 'gu');
    const replace = (value) =>
      typeof value === 'string' ? value.replace(re, (m) => names.get(m)) : value;
    return {
      ...meeting,
      summary: {
        ...meeting.summary,
        data: {
          ...summary,
          markdown: replaceGlossaryMarkdown(summary.markdown, mentions),
          claims: (summary.claims || []).map((c) => ({
            ...c,
            text: replace(c.text),
            section: replace(c.section),
            line: replaceGlossaryMarkdown(c.line, mentions),
          })),
        },
      },
    };
  },
  sameWorkspace(meeting) {
    const current = this.one(
      'SELECT workspace_id FROM meetings WHERE id=? AND deleted_at IS NULL',
      meeting.id,
    );
    return !!current && (current.workspace_id || 'public') === (meeting.workspace_id || 'public');
  },
  glossaryContext(meeting, transcript, selection = 'both') {
    return this.glossaryVocabulary(meeting, selection).terms.filter((t) =>
      containsTerm(transcript, t.original),
    );
  },
  // 润色会在本机按发言检索近音候选，其他入口仍只接受精确命中。
  glossaryVocabulary(meeting, selection = 'both') {
    if (selection === 'none') return { terms: [], ignored: new Set() };
    const scope = meeting.workspace_id || 'public';
    const scopes = [selection === 'global' ? '' : scope, selection === 'workspace' ? scope : ''];
    const definitions = new Map();
    for (const term of this.query(
      'SELECT * FROM glossary_entries WHERE scope=? OR scope=? ORDER BY scope DESC',
      ...scopes,
    ))
      if (!definitions.has(term.name)) definitions.set(term.name, term);
    const terms = new Map();
    for (const alias of this.query(
      'SELECT * FROM glossary_aliases WHERE scope=? OR scope=? ORDER BY scope DESC',
      ...scopes,
    )) {
      if (terms.has(alias.original)) continue;
      terms.set(alias.original, alias);
    }
    const ignored = new Set(
      this.query(
        'SELECT original FROM glossary_mentions WHERE meeting_id=? AND dismissed=1',
        meeting.id,
      ).map((m) => m.original),
    );
    const excluded = new Set([...ignored].map(termIdentity));
    const vocabulary = [
      ...[...definitions.values()]
        .filter((t) => !excluded.has(termIdentity(t.name)))
        .map((t) => ({
          original: t.name,
          name: t.name,
          meaning: t.meaning,
        })),
      ...[...terms.values()]
        .filter((a) => !excluded.has(termIdentity(a.original)) && definitions.has(a.name))
        .map((a) => ({
          original: a.original,
          name: a.name,
          meaning: definitions.get(a.name).meaning,
        })),
    ];
    return { terms: vocabulary, ignored };
  },
  glossarySource({ meeting_id, original }) {
    const mention = this.one(
      'SELECT name,source_quote FROM glossary_mentions WHERE meeting_id=? AND original=?',
      meeting_id,
      original,
    );
    const quote = mention?.source_quote;
    if (mention && !mention.name && (!isTermCandidate(original) || !quote)) return null;
    const segments = this.currentSegments(meeting_id);
    const source = quote
      ? segments.find((s) => containsTerm(s.text, original) && s.text.includes(quote))
      : segments.find((s) => containsTerm(s.text, original));
    if (!source) return null;
    const playback = this.audioFiles(meeting_id).playback;
    return {
      text: source.text,
      start_ms: source.start_ms,
      end_ms: source.end_ms,
      audio_path: playback.mix || playback.mic || playback.system || null,
    };
  },
  glossaryAudio(payload) {
    const source = this.glossarySource(payload);
    if (!source?.audio_path) throw new Error('Source audio unavailable');
    const info = wavInfo(source.audio_path);
    const start = Math.max(0, Math.round((source.start_ms * info.sampleRate) / 1000));
    const end = Math.min(info.frames, Math.round((source.end_ms * info.sampleRate) / 1000));
    const bytes = (end - start) * info.channels * 2;
    // 只读原句，限制异常分段的内存占用，不把整场 WAV 传进 WebView。
    if (!Number.isSafeInteger(bytes) || bytes <= 0 || bytes > 8 * 1024 * 1024)
      throw new Error('Source audio segment exceeds playback limit');
    const data = Buffer.alloc(bytes),
      fd = fs.openSync(source.audio_path, 'r');
    try {
      let read = 0;
      while (read < bytes) {
        const n = fs.readSync(
          fd,
          data,
          read,
          bytes - read,
          info.offset + start * info.channels * 2 + read,
        );
        if (!n) throw new Error('Truncated source audio');
        read += n;
      }
    } finally {
      fs.closeSync(fd);
    }
    return (
      'data:audio/wav;base64,' +
      Buffer.concat([wavHeader(bytes, info.sampleRate, info.channels), data]).toString('base64')
    );
  },
  glossarySettings() {
    const saved = this.one("SELECT value FROM app_meta WHERE key='glossary_settings'");
    return saved ? JSON.parse(saved.value) : { enabled: true, sensitivity: 'balanced' };
  },
  recordSummaryTerms(mid, terms) {
    // 只记录实际送入模型的名称，别名还要保留原词。空数组表示没有采用任何词条。
    const names = summaryTermNames(
      terms.map(([original, name]) => (original === name ? name : [original, name])),
    );
    this.run(
      'INSERT OR REPLACE INTO summary_glossary_terms VALUES(?,?)',
      mid,
      JSON.stringify(names),
    );
    if (!terms.length) return;
    // 首次生成时还没有可标记的旧纪要，提交前复核请求在途期间发生的修改。
    const scope =
      this.one('SELECT workspace_id FROM meetings WHERE id=?', mid).workspace_id || 'public';
    for (const [index, [original, name, meaning]] of terms.entries()) {
      if (
        effectiveMeaning(this, scope, name) !== meaning ||
        (Array.isArray(names[index]) && effectiveAlias(this, scope, original) !== name)
      ) {
        this.bumpGlossaryRevision(mid);
        break;
      }
    }
  },
  bumpGlossaryRevision(mid) {
    this.run(
      'INSERT INTO glossary_revisions VALUES(?,1) ON CONFLICT(meeting_id) DO UPDATE SET revision=revision+1',
      mid,
    );
  },
  markTermsChanged(scope, names, { except, removed, remapped } = {}) {
    if (!names.length && !remapped) return;
    const inputs = new Map();
    // 批量导入只遍历一次会议。全局释义不会盖过本工作区同名词条。
    const meetings = this.query(
      `SELECT m.id,m.workspace_id,t.names,s.meeting_id AS summarized
       FROM meetings m LEFT JOIN summaries s ON s.meeting_id=m.id
       LEFT JOIN summary_glossary_terms t ON t.meeting_id=m.id
       WHERE (?='' OR COALESCE(m.workspace_id,'public')=?)
       AND (s.meeting_id IS NOT NULL OR EXISTS(
         SELECT 1 FROM glossary_mentions g WHERE g.meeting_id=m.id AND g.dismissed=0 AND g.name IS NOT NULL
       ))`,
      scope,
      scope,
    );
    for (const meeting of meetings) {
      if (meeting.id === except) continue;
      const workspace = meeting.workspace_id || 'public';
      if (!inputs.has(workspace))
        inputs.set(workspace, changedTermInputs(this, workspace, scope, names, removed, remapped));
      const { direct, aliases } = inputs.get(workspace);
      if (!direct.size && !aliases.size) continue;
      const matches = (original, name) => direct.has(name) || aliases.get(original) === name;
      if (meeting.names) {
        if (
          summaryTermNames(JSON.parse(meeting.names)).some((term) =>
            Array.isArray(term) ? matches(...term) : direct.has(term),
          )
        )
          this.bumpGlossaryRevision(meeting.id);
        continue;
      }
      // 旧纪要没有记录生成时采用的术语。仅检查受影响的词及其有效别名，保留忽略记录。
      const mentions = this.query(
        "SELECT original,name,dismissed FROM glossary_mentions WHERE meeting_id=? AND (dismissed=1 OR scope='' OR scope=?)",
        meeting.id,
        workspace,
      );
      if (mentions.some((m) => !m.dismissed && m.name && matches(m.original, m.name))) {
        this.bumpGlossaryRevision(meeting.id);
        continue;
      }
      if (!meeting.summarized) continue;
      const transcript = this.currentSegments(meeting.id)
        .map((s) => s.text)
        .join('\n');
      if (
        [...direct].some((name) => containsTerm(transcript, name)) ||
        [...aliases.keys()].some(
          (original) =>
            containsTerm(transcript, original) &&
            !mentions.some((m) => m.dismissed && m.original === original),
        )
      )
        this.bumpGlossaryRevision(meeting.id);
    }
  },
  transferGlossary({
    workspace_id: scope,
    entries,
    preview = true,
    overwrite = false,
    preview_token,
  }) {
    const transfer = () => {
      if (scope !== '' && scope !== 'public' && !this.getWorkspace(scope))
        throw new Error('Workspace unavailable');
      const rows = this.query(
        'SELECT name,meaning FROM glossary_entries WHERE scope=? ORDER BY name',
        scope,
      );
      if (!entries) return { entries: rows };
      const existing = new Map(rows.map((row) => [row.name, row]));
      const seen = new Set();
      const result = { success: 0, skipped: 0, failed: 0, conflicts: 0, rows: [] };
      for (const entry of entries) {
        const name = typeof entry?.name === 'string' ? entry.name.trim() : '';
        const meaning = typeof entry?.meaning === 'string' ? entry.meaning.trim() : '';
        const old = existing.get(name);
        let status;
        if (
          !name ||
          name.length > 80 ||
          typeof entry.meaning !== 'string' ||
          meaning.length > 1000 ||
          (name + meaning).includes('\0')
        ) {
          status = 'invalid';
          result.failed++;
        } else if (seen.has(name)) {
          status = 'duplicate';
          result.skipped++;
        } else {
          seen.add(name);
          if (old) result.conflicts++;
          if (old && (!overwrite || !meaning || old.meaning === meaning)) {
            status = 'skip';
            result.skipped++;
          } else {
            status = old ? 'replace' : 'add';
            result.success++;
          }
        }
        result.rows.push({
          name: name.slice(0, 80),
          meaning: meaning.slice(0, 1000),
          status,
          previous: old?.meaning,
        });
      }
      const token = createHmac('sha256', previewKey)
        .update(JSON.stringify([scope, overwrite, result.rows]))
        .digest('hex');
      if (preview) return { ...result, preview_token: token };
      if (preview_token !== undefined && preview_token !== token)
        return { stale: true, success: 0, rows: [] };
      const inherited = scope
        ? new Map(
            this.query("SELECT name,meaning FROM glossary_entries WHERE scope=''").map((row) => [
              row.name,
              row.meaning,
            ]),
          )
        : new Map();
      const changed = result.rows.filter(
        (row) =>
          row.status === 'replace' ||
          (row.status === 'add' &&
            inherited.has(row.name) &&
            inherited.get(row.name) !== row.meaning),
      );
      this.markTermsChanged(
        scope,
        changed.map((row) => row.name),
      );
      const save = this.db.prepare(
        'INSERT INTO glossary_entries(scope,name,meaning) VALUES(?,?,?) ON CONFLICT(scope,name) DO UPDATE SET meaning=excluded.meaning',
      );
      for (const { status, name, meaning } of result.rows)
        if (status === 'add' || status === 'replace') save.run(scope, name, meaning);
      return { ...result, rows: [] };
    };
    return this.transaction(transfer, { readOnly: preview || !entries });
  },
  glossary() {
    return {
      entries: this.query('SELECT * FROM glossary_entries ORDER BY name'),
      settings: this.glossarySettings(),
      mentions: distinctMentions(
        this.query(
          'SELECT g.*,m.title,m.workspace_id,e.meaning FROM glossary_mentions g JOIN meetings m ON m.id=g.meeting_id LEFT JOIN glossary_entries e ON e.scope=g.scope AND e.name=g.name WHERE m.deleted_at IS NULL AND dismissed=0 ORDER BY g.rowid DESC',
        ),
      ),
      regeneration: this.query(
        "SELECT m.id,m.title FROM meetings m JOIN summaries s ON s.meeting_id=m.id JOIN glossary_revisions g ON g.meeting_id=m.id WHERE m.deleted_at IS NULL AND g.revision>COALESCE(json_extract(s.data,'$.glossary_revision'),0) ORDER BY m.created_at DESC",
      ),
    };
  },
  updateGlossary(p) {
    return this.transaction(() => {
      if (p.action === 'settings')
        this.run(
          "INSERT INTO app_meta VALUES('glossary_settings',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
          JSON.stringify({ enabled: p.enabled, sensitivity: p.sensitivity }),
        );
      else if (p.action === 'clear')
        this.run('UPDATE glossary_mentions SET dismissed=1 WHERE name IS NULL');
      else if (p.action === 'dismiss') {
        for (const mention of this.query(
          'SELECT original FROM glossary_mentions WHERE meeting_id=?',
          p.meeting_id,
        ))
          if (termIdentity(mention.original) === termIdentity(p.original))
            this.run(
              'UPDATE glossary_mentions SET dismissed=1 WHERE meeting_id=? AND original=?',
              p.meeting_id,
              mention.original,
            );
      } else if (p.action === 'edit' || p.action === 'delete') {
        const name = p.action === 'edit' ? p.original_name : p.name;
        const previous = entryMeaning(this, p.workspace_id, name);
        checkGlossaryBase(p.expected_meaning, previous);
        if (previous === undefined) throw new Error('Term unavailable');
        if (name !== p.name) checkGlossaryBase(null, entryMeaning(this, p.workspace_id, p.name));
        if (p.action === 'delete' || name !== p.name || previous !== p.meaning) {
          const changed = [name];
          if (p.workspace_id && name !== p.name) {
            const inherited = entryMeaning(this, '', p.name);
            if (inherited !== undefined && inherited !== p.meaning) changed.push(p.name);
          }
          this.markTermsChanged(p.workspace_id, changed, {
            removed: p.action === 'delete' || name !== p.name ? name : undefined,
          });
        }
        if (p.action === 'edit') {
          this.run(
            'UPDATE glossary_entries SET name=?,meaning=? WHERE scope=? AND name=?',
            p.name,
            p.meaning,
            p.workspace_id,
            name,
          );
          this.run(
            'UPDATE glossary_aliases SET name=? WHERE scope=? AND name=?',
            p.name,
            p.workspace_id,
            name,
          );
          this.run(
            'UPDATE glossary_mentions SET name=? WHERE scope=? AND name=?',
            p.name,
            p.workspace_id,
            name,
          );
        } else {
          this.run('DELETE FROM glossary_entries WHERE scope=? AND name=?', p.workspace_id, name);
          this.run('DELETE FROM glossary_aliases WHERE scope=? AND name=?', p.workspace_id, name);
          this.run(
            'UPDATE glossary_mentions SET dismissed=1 WHERE scope=? AND name=?',
            p.workspace_id,
            name,
          );
        }
      } else {
        if (p.workspace_id && p.workspace_id !== 'public' && !this.getWorkspace(p.workspace_id))
          throw new Error('Workspace unavailable');
        const previous = effectiveMeaning(this, p.workspace_id, p.name);
        const meaning = p.meaning || previous || '';
        const resolving = p.action === 'resolve';
        if (p.expected_meaning !== undefined)
          checkGlossaryBase(
            p.expected_meaning,
            resolving ? previous : entryMeaning(this, p.workspace_id, p.name),
          );
        const alias = resolving ? effectiveAlias(this, p.workspace_id, p.original) : undefined;
        const changed = previous !== undefined && previous !== meaning ? [p.name] : [];
        // 其他会议保留各自确认的原意，只提示曾使用旧别名映射的纪要。
        this.markTermsChanged(p.workspace_id, changed, {
          except: resolving ? p.meeting_id : undefined,
          remapped: alias && alias !== p.name ? { original: p.original, name: alias } : undefined,
        });
        this.run(
          "INSERT INTO glossary_entries VALUES(?,?,?) ON CONFLICT(scope,name) DO UPDATE SET meaning=CASE WHEN excluded.meaning<>'' THEN excluded.meaning ELSE glossary_entries.meaning END",
          p.workspace_id,
          p.name,
          meaning,
        );
        if (resolving) {
          this.run(
            'INSERT INTO glossary_aliases VALUES(?,?,?) ON CONFLICT(scope,original) DO UPDATE SET name=excluded.name',
            p.workspace_id,
            p.original,
            p.name,
          );
          this.run(
            'UPDATE glossary_mentions SET name=?,scope=? WHERE meeting_id=? AND original=?',
            p.name,
            p.workspace_id,
            p.meeting_id,
            p.original,
          );
          this.bumpGlossaryRevision(p.meeting_id);
          for (const mention of this.query(
            'SELECT original FROM glossary_mentions WHERE meeting_id=? AND name IS NULL',
            p.meeting_id,
          ))
            if (termIdentity(mention.original) === termIdentity(p.original))
              this.run(
                'UPDATE glossary_mentions SET dismissed=1 WHERE meeting_id=? AND original=?',
                p.meeting_id,
                mention.original,
              );
        }
      }
      return this.glossary();
    });
  },
  listWorkspaces() {
    return this.query(
      'SELECT w.*,(SELECT COUNT(*) FROM meetings m WHERE m.workspace_id=w.id AND m.deleted_at IS NULL) AS meeting_count FROM workspaces w WHERE w.deleted_at IS NULL ORDER BY w.position,w.created_at',
    );
  },
  getWorkspace(id) {
    return this.one(
      'SELECT w.*,(SELECT COUNT(*) FROM meetings m WHERE m.workspace_id=w.id AND m.deleted_at IS NULL) AS meeting_count FROM workspaces w WHERE w.id=? AND w.deleted_at IS NULL',
      id,
    );
  },
  createWorkspace(payload) {
    return this.transaction(() => {
      const name = payload.name.trim(),
        now = utcNow(),
        existing = this.one(
          'SELECT id,deleted_at FROM workspaces WHERE name=? COLLATE NOCASE',
          name,
        );
      let id;
      if (existing) {
        if (existing.deleted_at === null) throw new Error(`Workspace '${name}' already exists`);
        id = existing.id;
        this.run('UPDATE workspaces SET deleted_at=NULL,updated_at=? WHERE id=?', now, id);
      } else {
        id = randomUUID();
        const position = this.one('SELECT COALESCE(MAX(position),-1)+1 AS n FROM workspaces').n;
        this.run(
          'INSERT INTO workspaces(id,name,description,position,created_at,updated_at) VALUES(?,?,?,?,?,?)',
          id,
          name,
          (payload.description || '').trim(),
          position,
          now,
          now,
        );
      }
      return this.getWorkspace(id);
    });
  },
  updateWorkspace(id, updates) {
    return this.transaction(() => {
      if (!this.one('SELECT id FROM workspaces WHERE id=?', id))
        throw new Error('Workspace not found');
      const fields = {};
      if ('name' in updates) {
        fields.name = updates.name.trim();
        if (
          this.one(
            'SELECT id FROM workspaces WHERE name=? COLLATE NOCASE AND id<>?',
            fields.name,
            id,
          )
        )
          throw new Error('Workspace name already exists');
      }
      if ('description' in updates) fields.description = updates.description.trim();
      if (Object.keys(fields).length) {
        fields.updated_at = utcNow();
        this.run(
          `UPDATE workspaces SET ${Object.keys(fields)
            .map((k) => k + '=?')
            .join(',')} WHERE id=?`,
          ...Object.values(fields),
          id,
        );
      }
      return this.getWorkspace(id);
    });
  },
  deleteWorkspace(id, checkMeeting) {
    return this.transaction(() => {
      if (!this.one('SELECT id FROM workspaces WHERE id=?', id))
        throw new Error('Workspace not found');
      // 等待任务退出期间，其他客户端可能移动会议。按事务内实际命中的行校验，冲突则整体回滚。
      const meetings = this.query(
        'UPDATE meetings SET deleted_at=?,previous_workspace_id=workspace_id WHERE workspace_id=? AND deleted_at IS NULL RETURNING id',
        utcNow(),
        id,
      );
      if (checkMeeting) for (const meeting of meetings) checkMeeting(meeting.id);
      this.run('UPDATE workspaces SET deleted_at=? WHERE id=?', utcNow(), id);
      return { meeting_ids: meetings.map((meeting) => meeting.id) };
    });
  },
  reorderWorkspaces(ids) {
    this.transaction(() =>
      ids.forEach((id, i) =>
        this.run('UPDATE workspaces SET position=?,updated_at=? WHERE id=?', i, utcNow(), id),
      ),
    );
  },
  assignMeetingToWorkspace(mid, wid) {
    this.transaction(() => {
      const meeting = this.one(
        `SELECT m.id,m.workspace_id,t.names,s.meeting_id AS summarized
         FROM meetings m LEFT JOIN summaries s ON s.meeting_id=m.id
         LEFT JOIN summary_glossary_terms t ON t.meeting_id=m.id WHERE m.id=?`,
        mid,
      );
      if (!meeting) throw new Error('Meeting not found');
      this.checkedWorkspace(wid);
      if (meeting.workspace_id === (wid || null)) return;
      if (meeting.summarized && movedSummaryChanged(this, meeting, wid || 'public'))
        this.bumpGlossaryRevision(mid);
      this.run('UPDATE meetings SET workspace_id=? WHERE id=?', wid || null, mid);
    });
  },
  checkedWorkspace(wid) {
    if (wid && !this.one('SELECT id FROM workspaces WHERE id=? AND deleted_at IS NULL', wid))
      throw new Error('Workspace not found');
    return wid || '';
  },
  workspaceTerms(wid) {
    return this.query(
      'SELECT wrong,correct,post_replace,hotword FROM workspace_terms WHERE workspace_id=? ORDER BY correct,wrong',
      this.checkedWorkspace(wid),
    );
  },
  saveTerm(wid, payload, remember = false) {
    wid = this.checkedWorkspace(wid);
    const wrong = payload.wrong.trim(),
      correct = payload.correct.trim();
    if (
      !wrong ||
      !correct ||
      wrong === correct ||
      Math.max([...wrong].length, [...correct].length) > 80 ||
      /[\x00-\x1F]/.test(wrong + correct)
    )
      throw new Error('请输入两个不同的术语，每项最多 80 字');
    const rows = this.workspaceTerms(wid),
      existing = rows.find((r) => r.wrong === wrong);
    let post = !!payload.post_replace,
      hot = !!payload.hotword;
    if (remember && existing) {
      if (existing.correct !== correct) throw new Error('工作区已有不同的正确术语，请先编辑词条');
      post ||= !!existing.post_replace;
      hot ||= !!existing.hotword;
    }
    if (!existing && rows.length >= 128) throw new Error('每个工作区最多保存 128 个词条');
    if (hot) {
      const words = new Set(
        rows.filter((r) => r.hotword && r.wrong !== wrong).map((r) => r.correct),
      );
      words.add(correct);
      if (
        correct.includes(',') ||
        [...words].reduce((n, s) => n + [...s].length, 0) + words.size > 256
      )
        throw new Error('识别热词合计限 256 字，单个热词不能含英文逗号');
    }
    this.run(
      'INSERT INTO workspace_terms(workspace_id,wrong,correct,post_replace,hotword) VALUES(?,?,?,?,?) ON CONFLICT(workspace_id,wrong) DO UPDATE SET correct=excluded.correct,post_replace=excluded.post_replace,hotword=excluded.hotword',
      wid,
      wrong,
      correct,
      Number(post),
      Number(hot),
    );
  },
  writeWorkspaceTerm(payload) {
    return this.transaction(() => {
      const wid = this.checkedWorkspace(payload.workspace_id);
      if (payload.remove)
        this.run(
          'DELETE FROM workspace_terms WHERE workspace_id=? AND wrong=?',
          wid,
          payload.wrong,
        );
      else this.saveTerm(wid, payload);
      return this.workspaceTerms(wid);
    });
  },
  asrTermOptions(meeting) {
    const hotwords = [
      ...new Set(
        this.workspaceTerms(meeting.workspace_id)
          .filter((r) => r.hotword)
          .map((r) => r.correct),
      ),
    ];
    return hotwords.length ? { hotwords } : {};
  },
  workspaceReplacements(mid) {
    return this.query(
      "SELECT wrong,correct FROM workspace_terms WHERE post_replace=1 AND workspace_id=(SELECT COALESCE(workspace_id,'') FROM meetings WHERE id=?) ORDER BY length(wrong) DESC",
      mid,
    );
  },
  workspaceTermReplacer(mid) {
    const rows = this.workspaceReplacements(mid);
    if (!rows.length) return;
    const byWrong = new Map(rows.map((r) => [r.wrong, r.correct])),
      pattern = new RegExp(rows.map((r) => escapeRegExp(r.wrong)).join('|'), 'g');
    return (payload) => {
      const text = payload.text.replace(pattern, (s) => byWrong.get(s));
      if (text !== payload.text && [...text].length <= 4000)
        Object.assign(payload, { text, asr_text: payload.text, word_timestamps: null });
    };
  },
};
