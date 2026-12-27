// 临时 SQLite 库。预热后记录耗时，断言返回内容，不把本机速度变成 CI 门槛。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { Store } = require('../macos/backend/store.cjs');

function seed(store) {
  const insert = store.db.prepare(
    "INSERT INTO segments(id,meeting_id,revision,version,track,start_ms,end_ms,speaker,text,word_timestamps) VALUES(?,?,?,?,'mic',?,?,?,?,?)",
  );
  const words = JSON.stringify(
    Array.from({ length: 10 }, (_, i) => ({ word: '测试', start_ms: 20 * i, end_ms: 20 * i + 10 })),
  );
  const versions = ['live', 'postprocess', 'postprocess-1', 'postprocess-2'];
  for (let index = 0; index < 100; index++) {
    const id = 'm' + index;
    store.run(
      "INSERT INTO meetings(id,title,language,refined_model_id,status,created_at) VALUES(?,?,'zh','test','refined',?)",
      id,
      '会议' + index,
      new Date(1e12 + 10000 * index).toISOString(),
    );
    for (let line = 0; line < 300; line++)
      for (const [version, name] of versions.entries())
        insert.run(
          's' + line,
          id,
          Math.max(0, version - 1),
          name,
          line * 4000,
          line * 4000 + 4000,
          'p' + (line % 6),
          `This is sentence ${line} in revision ${version} 今天讨论新项目。${line === 199 ? 'unique' : ''}`,
          words,
        );
  }
}

function measure(query, check) {
  check(query());
  const times = [];
  for (let i = 0; i < 11; i++) {
    const start = performance.now();
    const result = query();
    times.push(performance.now() - start);
    check(result);
  }
  times.sort((a, b) => a - b);
  return { median_ms: +times[5].toFixed(2), max_ms: +times.at(-1).toFixed(2) };
}

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'brevia-benchmark-'));
let store;
try {
  store = new Store(root, {
    meetingsDir: path.join(root, 'meetings'),
    modelsDir: path.join(root, 'models'),
  });
  const start = performance.now();
  store.transaction(() => seed(store));
  const seed_ms = +(performance.now() - start).toFixed(2);
  const pageBytes = store.one('PRAGMA page_size').page_size;
  const stats = {
    node: process.version,
    seed_ms,
    db_bytes: pageBytes * store.one('PRAGMA page_count').page_count,
    list: measure(
      () => store.listMeetings({}, true),
      (rows) => {
        assert.equal(rows.length, 100);
        assert.ok(rows.every((m) => m.speaker_count === 6));
      },
    ),
    search: measure(
      () => store.searchMeetings('unique', true),
      (rows) => {
        assert.equal(rows.length, 100);
        assert.ok(
          rows.every((m) => m.snippets.length === 1 && m.snippets[0].text.includes('revision 3')),
        );
      },
    ),
    frequent: measure(
      () => store.searchMeetings('sentence', true),
      (rows) => {
        assert.equal(rows.length, 100);
        assert.ok(rows.every((m) => m.snippets.length === 3 && m.snippets[2].start_ms === 8000));
      },
    ),
    metrics: measure(
      () => store.metrics(),
      (value) => assert.equal(value.subtitle_count, 30000),
    ),
    compact: measure(
      () => store.getMeeting('m0', true),
      (value) => {
        assert.equal(value.segments.length, 300);
        assert.equal(value.original_segments.length, 300);
      },
    ),
    translationContext300: measure(
      () => {
        let count = 0;
        for (let i = 0; i < 300; i++)
          if (store.translationContext('m0', 's' + i)[1]?.version === 'postprocess-2') count++;
        return count;
      },
      (count) => assert.equal(count, 300),
    ),
  };
  assert.deepEqual(store.query('PRAGMA foreign_key_check'), []);
  assert.equal(store.one('PRAGMA integrity_check').integrity_check, 'ok');
  console.log(JSON.stringify(stats));
} finally {
  store?.close();
  fs.rmSync(root, { recursive: true, force: true });
}
