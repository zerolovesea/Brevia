/** 将持久化的会议数据映射为会议列表所需的展示结构。 */
function backendMeeting(item) {
  const workspaceId = item.is_example ? '' : item.workspace_id || '';
  return {
    id: item.id,
    tone: 'violet',
    title: item.title,
    createdAt: item.created_at,
    durationMs: item.duration_ms,
    statusCode: item.status,
    meta: '',
    workspaceId: workspaceId,
    workspace:
      workspaceId && typeof getWorkspaceName === 'function'
        ? {
            name: getWorkspaceName(workspaceId),
          }
        : null,
    tags: item.tags,
    status: {},
    deleted: Boolean(item.deleted_at),
    isExample: Boolean(item.is_example),
    exampleLocale: item.example_locale,
    hasSummary: Boolean(item.has_summary ?? item.summary?.data),
    speakerCount: Number(item.speaker_count || 0),
  };
}

const meetingCacheKey = 'brevia-meetings-v1';
const meetingCacheMaxAgeMs = 5 * 60 * 1000;
try {
  const cached = JSON.parse(localStorage.getItem(meetingCacheKey) || 'null');
  if (cached?.savedAt > Date.now() - meetingCacheMaxAgeMs && Array.isArray(cached.meetings))
    uiData.meetings = cached.meetings;
  else localStorage.removeItem(meetingCacheKey);
} catch {
  localStorage.removeItem(meetingCacheKey);
}

function cacheMeetingList() {
  if (!window.brevia || activeLibraryNav !== 'all-meetings' || meetingListState !== 'ready') return;
  try {
    localStorage.setItem(
      meetingCacheKey,
      JSON.stringify({
        savedAt: Date.now(),
        meetings: uiData.meetings.filter(({ deleted }) => !deleted),
      }),
    );
  } catch {
    /* 当浏览器存储不可用或已满时，以后端数据为准。 */
  }
}

function markMeetingSummaryReady(id) {
  pendingMeetingList?.ready.add(id);
  const meeting = uiData.meetings.find((item) => item.id === id);
  if (!meeting || meeting.hasSummary) return;
  meeting.hasSummary = true;
  cacheMeetingList();
  appActions.renderHomeMeetings();
}

function syncBackendMeeting(item) {
  if (!item?.id) return;
  if (pendingMeetingList) pendingMeetingList.changed = true;
  const meeting = backendMeeting(item);
  const index = uiData.meetings.findIndex(({ id }) => id === meeting.id);
  const visible = activeLibraryNav === 'recently-deleted' ? meeting.deleted : !meeting.deleted;
  if (!visible) {
    if (index >= 0) uiData.meetings.splice(index, 1);
    appActions.renderMeetingList();
    return;
  }
  if (index < 0) uiData.meetings.unshift(meeting);
  else uiData.meetings[index] = meeting;
  appActions.renderMeetingList();
}

// 切换集合时区分尚未读到数据和真正的空列表。原集合刷新期间继续展示已有内容。
let meetingListState = 'ready';
let pendingMeetingList;
async function refreshBackendMeetings(
  includeDeleted = activeLibraryNav === 'recently-deleted',
  { skipUnchanged = false } = {},
) {
  const request = { ready: new Set(), changed: false };
  pendingMeetingList = request;
  const current = () =>
    pendingMeetingList === request && includeDeleted === (activeLibraryNav === 'recently-deleted');
  try {
    let meetings;
    // 录音、导入等事件已经更新了界面，不能再用事件前的快照覆盖它。
    do {
      request.changed = false;
      meetings = await window.brevia.meeting.list({ include_deleted: includeDeleted });
      if (!current()) return;
    } while (request.changed);
    const rows = meetings.map((item) => {
      const meeting = backendMeeting(item);
      if (request.ready.has(item.id)) meeting.hasSummary = true;
      return meeting;
    });
    const unchanged =
      skipUnchanged &&
      meetingListState === 'ready' &&
      JSON.stringify(rows) === JSON.stringify(uiData.meetings);
    meetingListState = 'ready';
    uiData.meetings = rows;
    if (!includeDeleted) {
      for (const detail of [currentMeetingDetail, desktopSavedMeeting]) {
        if (!detail) continue;
        const row = uiData.meetings.find((meeting) => meeting.id === detail.id);
        if (!row || (detail.workspace_id || '') === row.workspaceId) continue;
        detail.workspace_id = row.workspaceId || null;
        detail.workspace = row.workspace;
      }
    }
    if (!unchanged) appActions.renderMeetingList();
  } catch (error) {
    if (!current()) return;
    if (meetingListState === 'loading') {
      meetingListState = 'failed';
      appActions.renderHomeMeetings();
    }
    throw error;
  } finally {
    if (pendingMeetingList === request) pendingMeetingList = undefined;
  }
}

// 只从操作的来源列表移除成功项。切换了集合、旧请求未完成或工作区归属可能变化时，重新读取当前集合。
async function reconcileMeetingList(ids, source, refresh = false) {
  if (activeLibraryNav === 'recently-deleted') {
    try {
      localStorage.removeItem(meetingCacheKey);
    } catch {
      /* 浏览器存储不可用时，仍以后端列表为准。 */
    }
  }
  if (activeLibraryNav === source) {
    uiData.meetings = uiData.meetings.filter((meeting) => !ids.has(meeting.id));
    appActions.renderMeetingList();
  }
  if (window.brevia && (refresh || activeLibraryNav !== source || pendingMeetingList)) {
    try {
      await refreshBackendMeetings();
    } catch (error) {
      appActions.showToast(error.message, undefined, 'error');
    }
  }
}

let libraryMetrics;
let metricsRefreshTimer;

function renderLibraryMetrics() {
  if (!libraryMetrics) return;
  document.querySelector('[data-library-metrics]').innerHTML = renderLibraryMetricsItems(
    libraryMetrics,
    BreviaI18n.localeTag(locale),
  );
}

// 在内容落盘后合并刷新，实时字幕逐段到达时不扫描整个会议库。
function scheduleLibraryMetrics() {
  if (!window.brevia?.metrics?.record) return;
  clearTimeout(metricsRefreshTimer);
  const timer = setTimeout(async () => {
    try {
      const totals = await window.brevia.metrics.record({});
      if (!totals || timer !== metricsRefreshTimer) return;
      libraryMetrics = totals;
      renderLibraryMetrics();
    } catch (error) {
      console.warn('Unable to read library metrics', error);
    }
  }, 500);
  metricsRefreshTimer = timer;
}
