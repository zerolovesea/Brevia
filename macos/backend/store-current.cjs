// 跨会议搜索与统计共用当前稿。和 latestSegments 一致，人工改稿只覆盖当前版本中仍存在的段落。
// 先按会议求版本，以免对每行重复扫描历史稿。只投影必要字段，不加载逐词时间戳。
function currentTranscriptSql({ includeDeleted = false, includeExamples = true } = {}) {
  return `chosen AS MATERIALIZED (
    SELECT m.id, m.workspace_id,
      (SELECT MAX(revision) FROM segments WHERE meeting_id=m.id
       AND version GLOB 'postprocess*' AND TRIM(text)<>'') AS rev
    FROM meetings m WHERE m.deleted_at IS ${includeDeleted ? 'NOT ' : ''}NULL
    ${includeExamples ? '' : 'AND m.is_example=0'}
  ), current_transcript AS (
    ${rows("m.rev IS NOT NULL AND s.revision=m.rev AND s.version GLOB 'postprocess*'")}
    UNION ALL
    ${rows(`m.rev IS NULL AND (s.version='live' OR
      (s.version='user' AND NOT EXISTS (
        SELECT 1 FROM segments old WHERE old.meeting_id=m.id AND old.version<>'user'
      )))`)}
  )`;
}
// 分开查询精修稿与实时稿，使精修稿直接使用版本索引，跳过旧版长文本。
function rows(condition) {
  return `SELECT s.meeting_id, m.workspace_id, s.id,
      COALESCE(u.start_ms,s.start_ms) start_ms, COALESCE(u.end_ms,s.end_ms) end_ms,
      COALESCE(u.speaker,s.speaker) speaker, COALESCE(u.track,s.track) track,
      COALESCE(u.version,s.version) version, COALESCE(u.text,s.text) text
    FROM chosen m CROSS JOIN segments s ON s.meeting_id=m.id
    LEFT JOIN segments u ON u.meeting_id=s.meeting_id AND u.id=s.id AND u.version='user'
    WHERE TRIM(s.text)<>'' AND ${condition}`;
}
module.exports = { currentTranscriptSql };
