// SQLite 字段与现行桌面、手机协议兼容。
const schema =
  "\nPRAGMA journal_mode=WAL;\nPRAGMA foreign_keys=ON;\nCREATE TABLE IF NOT EXISTS meetings (\n  id TEXT PRIMARY KEY,\n  title TEXT NOT NULL,\n  language TEXT NOT NULL,\n  target_language TEXT,\n  refined_model_id TEXT NOT NULL,\n  transcript_model_id TEXT,\n  speaker_segmentation_model_id TEXT,\n  vad_model_id TEXT,\n  num_speakers INTEGER NOT NULL DEFAULT -1,\n  workspace_id TEXT REFERENCES workspaces(id) ON DELETE SET NULL,\n  previous_workspace_id TEXT,\n  category TEXT NOT NULL DEFAULT '',\n  tags TEXT NOT NULL DEFAULT '[]',\n  status TEXT NOT NULL,\n  created_at TEXT NOT NULL,\n  started_at TEXT,\n  meeting_date TEXT,\n  summary_template TEXT,\n  ended_at TEXT,\n  duration_ms INTEGER NOT NULL DEFAULT 0,\n  archived_at TEXT,\n  deleted_at TEXT,\n  is_example INTEGER NOT NULL DEFAULT 0,\n  example_locale TEXT,\n  notes TEXT NOT NULL DEFAULT ''\n);\nCREATE TABLE IF NOT EXISTS mobile_note_proposals (\n  meeting_id TEXT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,\n  device_id TEXT NOT NULL,\n  id TEXT NOT NULL UNIQUE,\n  base_revision TEXT NOT NULL,\n  notes TEXT NOT NULL,\n  state TEXT NOT NULL,\n  PRIMARY KEY(meeting_id, device_id)\n);\nCREATE TABLE IF NOT EXISTS ai_note_claims (\n  meeting_id TEXT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,\n  id TEXT NOT NULL,\n  data TEXT NOT NULL,\n  accepted INTEGER NOT NULL DEFAULT 0,\n  PRIMARY KEY(meeting_id,id)\n);\nCREATE TABLE IF NOT EXISTS segments (\n  id TEXT NOT NULL,\n  meeting_id TEXT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,\n  revision INTEGER NOT NULL DEFAULT 0,\n  version TEXT NOT NULL,\n  track TEXT NOT NULL,\n  start_ms INTEGER NOT NULL,\n  end_ms INTEGER NOT NULL,\n  speaker TEXT NOT NULL,\n  text TEXT NOT NULL,\n  word_timestamps TEXT,\n  translation TEXT,\n  user_edited INTEGER NOT NULL DEFAULT 0,\n  PRIMARY KEY (meeting_id, id, version)\n);\nCREATE INDEX IF NOT EXISTS segments_meeting_time ON segments(meeting_id, start_ms);\nCREATE INDEX IF NOT EXISTS meetings_deleted_created ON meetings(deleted_at, created_at DESC);\nCREATE TABLE IF NOT EXISTS speakers (\n  meeting_id TEXT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,\n  id TEXT NOT NULL,\n  name TEXT NOT NULL,\n  profile_id TEXT,\n  locked INTEGER NOT NULL DEFAULT 0,\n  PRIMARY KEY (meeting_id, id)\n);\nCREATE TABLE IF NOT EXISTS speaker_profiles (\n  id TEXT PRIMARY KEY,\n  name TEXT NOT NULL COLLATE NOCASE UNIQUE,\n  embedding TEXT NOT NULL,\n  sample_count INTEGER NOT NULL DEFAULT 0,\n  created_at TEXT NOT NULL,\n  updated_at TEXT NOT NULL\n);\nCREATE TABLE IF NOT EXISTS speaker_profile_samples (\n  id TEXT PRIMARY KEY,\n  profile_id TEXT NOT NULL REFERENCES speaker_profiles(id) ON DELETE CASCADE,\n  source_key TEXT NOT NULL UNIQUE,\n  embedding TEXT NOT NULL,\n  created_at TEXT NOT NULL,\n  audio_path TEXT,\n  duration_ms INTEGER NOT NULL DEFAULT 0\n);\nCREATE TABLE IF NOT EXISTS speaker_turns (\n  meeting_id TEXT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,\n  version TEXT NOT NULL,\n  start_ms INTEGER NOT NULL,\n  end_ms INTEGER NOT NULL,\n  speaker TEXT NOT NULL,\n  PRIMARY KEY (meeting_id, version, start_ms, end_ms, speaker)\n);\nCREATE TABLE IF NOT EXISTS summaries (\n  meeting_id TEXT PRIMARY KEY REFERENCES meetings(id) ON DELETE CASCADE,\n  data TEXT,\n  raw_response TEXT,\n  created_at TEXT NOT NULL\n);\nCREATE TABLE IF NOT EXISTS transcript_corrections (\n  meeting_id TEXT PRIMARY KEY REFERENCES meetings(id) ON DELETE CASCADE,\n  data TEXT NOT NULL\n);\nCREATE TABLE IF NOT EXISTS workspace_terms (\n  workspace_id TEXT NOT NULL,\n  wrong TEXT NOT NULL,\n  correct TEXT NOT NULL,\n  post_replace INTEGER NOT NULL DEFAULT 0,\n  hotword INTEGER NOT NULL DEFAULT 0,\n  PRIMARY KEY (workspace_id,wrong)\n);\nCREATE TABLE IF NOT EXISTS correction_undo_entries (\n  meeting_id TEXT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,\n  scope TEXT NOT NULL,\n  segment_id TEXT NOT NULL,\n  data TEXT NOT NULL,\n  PRIMARY KEY (meeting_id, scope, segment_id)\n);\nCREATE TABLE IF NOT EXISTS app_meta (\n  key TEXT PRIMARY KEY,\n  value TEXT NOT NULL\n);\nCREATE TABLE IF NOT EXISTS workspaces (\n  id TEXT PRIMARY KEY,\n  name TEXT NOT NULL UNIQUE COLLATE NOCASE,\n  description TEXT NOT NULL DEFAULT '',\n  color TEXT NOT NULL DEFAULT 'violet',\n  position INTEGER NOT NULL DEFAULT 0,\n  deleted_at TEXT,\n  created_at TEXT NOT NULL,\n  updated_at TEXT NOT NULL\n);\n";
module.exports = {
  schema:
    schema +
    `
CREATE TABLE IF NOT EXISTS transcript_version_times(
  meeting_id TEXT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
  version TEXT NOT NULL, created_at TEXT NOT NULL,
  PRIMARY KEY(meeting_id,version)
);
CREATE TABLE IF NOT EXISTS transcript_polish(
  meeting_id TEXT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
  segment_id TEXT NOT NULL, version TEXT NOT NULL, revision INTEGER NOT NULL,
  source TEXT NOT NULL, text TEXT NOT NULL,
  PRIMARY KEY(meeting_id, segment_id)
);
CREATE TABLE IF NOT EXISTS meeting_contexts(
  meeting_id TEXT PRIMARY KEY REFERENCES meetings(id) ON DELETE CASCADE,
  text TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS summary_templates(
  meeting_id TEXT PRIMARY KEY REFERENCES meetings(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  text TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS glossary_entries(scope TEXT NOT NULL, name TEXT NOT NULL, meaning TEXT NOT NULL, PRIMARY KEY(scope,name));
CREATE TABLE IF NOT EXISTS glossary_aliases(scope TEXT NOT NULL, original TEXT NOT NULL,name TEXT NOT NULL,PRIMARY KEY(scope,original));
CREATE TABLE IF NOT EXISTS glossary_mentions(meeting_id TEXT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE, original TEXT NOT NULL, name TEXT, scope TEXT, dismissed INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(meeting_id,original));
CREATE TABLE IF NOT EXISTS glossary_scans(meeting_id TEXT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE, fingerprint TEXT NOT NULL, PRIMARY KEY(meeting_id,fingerprint));
CREATE TABLE IF NOT EXISTS glossary_revisions(meeting_id TEXT PRIMARY KEY REFERENCES meetings(id) ON DELETE CASCADE, revision INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS summary_glossary_terms(
  meeting_id TEXT PRIMARY KEY REFERENCES summaries(meeting_id) ON DELETE CASCADE,
  names TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS summary_versions (
  version INTEGER PRIMARY KEY AUTOINCREMENT,
  meeting_id TEXT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
  data TEXT NOT NULL, created_at TEXT NOT NULL, template TEXT, snapshot TEXT,
  glossary TEXT, revision INTEGER NOT NULL, stale INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS summary_versions_by_meeting ON summary_versions(meeting_id,version);
CREATE TABLE IF NOT EXISTS summary_chunks (
  meeting_id TEXT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
  position INTEGER NOT NULL, fingerprint TEXT NOT NULL, facts TEXT NOT NULL,
  PRIMARY KEY (meeting_id, position)
);`,
};
