// 详情、翻译、搜索与统计共用当前稿。单场查询也允许查看最近删除中的内容。
function currentTranscriptSql({
  includeDeleted = false,
  includeExamples = true,
  singleMeeting = false,
  singleSegment = false,
} = {}) {
  const scope = singleMeeting ? 'm.id=$mid' : `m.deleted_at IS ${includeDeleted ? 'NOT ' : ''}NULL`;
  // 当前段始终提供版本和时间。人工稿只提供校对文字及其译文。
  const extra = singleMeeting
    ? `s.revision, s.word_timestamps, s.asr_text,
       CASE WHEN u.id IS NULL THEN s.translation ELSE u.translation END translation,
       COALESCE(u.user_edited,s.user_edited) user_edited`
    : 'm.workspace_id';
  const refined = "m.rev IS NOT NULL AND s.revision=m.rev AND s.version GLOB 'postprocess*'";
  const live = `m.rev IS NULL AND (s.version='live' OR
      (s.version='user' AND NOT EXISTS (
        SELECT 1 FROM segments old WHERE old.meeting_id=m.id AND old.version<>'user'
      )))`;
  const rows = (condition) => `SELECT s.meeting_id, s.id, ${extra},
      s.start_ms, s.end_ms, s.speaker, s.track,
      COALESCE(u.version,s.version) version, COALESCE(u.text,s.text) text
    FROM chosen m CROSS JOIN segments s ON s.meeting_id=m.id
    LEFT JOIN segments u ON u.meeting_id=s.meeting_id AND u.id=s.id AND u.version='user'
      AND s.version GLOB 'postprocess*'
      AND u.start_ms=s.start_ms AND u.end_ms=s.end_ms AND u.track=s.track AND u.speaker=s.speaker
      AND (u.revision=s.revision OR (u.revision<s.revision AND EXISTS (
        SELECT 1 FROM segments original
        WHERE original.meeting_id=u.meeting_id AND original.id=u.id AND original.revision=u.revision
          AND original.version GLOB 'postprocess*' AND original.text=s.text
      )))
    WHERE TRIM(s.text)<>'' AND ${condition}`;
  // 单段翻译按主键定位一次。批量读取则分开查询，精修稿可以走版本索引。
  const current = singleSegment
    ? rows(`s.id=$id AND ((${refined}) OR (${live}))`)
    : `${rows(refined)} UNION ALL ${rows(live)}`;
  return `chosen AS MATERIALIZED (
    SELECT m.id, m.workspace_id,
      (SELECT MAX(revision) FROM segments WHERE meeting_id=m.id
       AND version GLOB 'postprocess*' AND TRIM(text)<>'') AS rev
    FROM meetings m WHERE ${scope}
    ${includeExamples ? '' : 'AND m.is_example=0'}
  ), current_transcript AS (${current})`;
}
module.exports = { currentTranscriptSql };
