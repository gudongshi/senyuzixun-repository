/**
 * v20.31.9：钉钉视频会议信息归一化
 *
 * GET /v1.0/conference/videoConferences/{conferenceId} 实际响应（官方文档）：
 * {
 *   confInfo: {
 *     conferenceId, status, // 0 初始化 / 1 会议结束 / 2 会议开始
 *     activeNum, attendNum, invitedNum,
 *     externalLinkUrl, roomCode, startTime(ms), endTime(ms), title, ...
 *   }
 * }
 * 旧代码按扁平字段（status/participantCount/joinUrl/meetingCode）读取，
 * 导致刷新时 status 永远取到 undefined → 回退 'active'，会议结束状态无法同步。
 */

function normalizeDingTalkMeetingStatus(rawStatus) {
  if (rawStatus === undefined || rawStatus === null || rawStatus === '') return null;

  const text = String(rawStatus).trim();
  if (/^\d+$/.test(text)) {
    const num = Number(text);
    if (num === 1) return 'closed'; // 会议结束
    if (num === 2) return 'active'; // 会议开始
    if (num === 0) return 'active'; // 初始化：尚未开始，仍允许加入/关闭
    return null;
  }

  const lower = text.toLowerCase();
  if (['closed', 'close', 'ended', 'end', 'finished', 'finish', 'cancelled', 'canceled', 'terminated'].includes(lower)) {
    return 'closed';
  }
  if (['active', 'started', 'start', 'ongoing', 'running', 'in_progress', 'inprogress'].includes(lower)) {
    return 'active';
  }
  if (['init', 'initializing', 'initialized', 'created', 'pending'].includes(lower)) {
    return 'active';
  }
  return null;
}

function formatDingTalkTimestamp(value) {
  if (value === undefined || value === null || value === '') return '';
  const text = String(value).trim();
  if (/^\d+$/.test(text)) {
    const num = Number(text);
    if (!Number.isFinite(num) || num <= 0) return '';
    const ms = num < 1e12 ? num * 1000 : num; // 秒/毫秒兼容
    const date = new Date(ms);
    return Number.isNaN(date.getTime()) ? '' : date.toISOString();
  }
  return text;
}

function firstDefined(...values) {
  for (const v of values) {
    if (v !== undefined && v !== null && v !== '') return v;
  }
  return undefined;
}

/**
 * 同时兼容钉钉官方响应（confInfo 嵌套 + 整型 status + activeNum/externalLinkUrl/roomCode）
 * 与历史/扁平字段（status/participantCount/joinUrl/meetingCode），输出统一内部结构。
 */
function normalizeDingTalkMeetingInfo(rawData) {
  const raw = rawData && typeof rawData === 'object' ? rawData : {};
  const conf = raw.confInfo && typeof raw.confInfo === 'object' ? raw.confInfo : raw;

  const rawStatus = firstDefined(conf.status, raw.status);
  const status = normalizeDingTalkMeetingStatus(rawStatus);

  const countRaw = firstDefined(conf.activeNum, conf.attendNum, conf.participantCount, raw.participantCount);
  const participantCount = countRaw === undefined ? null : (Number(countRaw) || 0);

  const startTime = formatDingTalkTimestamp(firstDefined(conf.startTime, raw.startTime));
  const endTime = formatDingTalkTimestamp(firstDefined(conf.endTime, raw.endTime));

  return {
    meetingId: String(firstDefined(conf.conferenceId, raw.conferenceId, '') || ''),
    status,
    rawStatus: rawStatus === undefined ? null : rawStatus,
    participantCount,
    activeNum: conf.activeNum,
    attendNum: conf.attendNum,
    joinUrl: String(firstDefined(conf.externalLinkUrl, conf.joinUrl, raw.externalLinkUrl, raw.joinUrl, '') || ''),
    meetingCode: String(firstDefined(conf.roomCode, conf.meetingCode, raw.roomCode, raw.meetingCode, '') || ''),
    startTime,
    endTime,
    title: String(firstDefined(conf.title, raw.title, '') || ''),
    hasConfInfo: Boolean(raw.confInfo && typeof raw.confInfo === 'object'),
  };
}

module.exports = {
  normalizeDingTalkMeetingStatus,
  normalizeDingTalkMeetingInfo,
};
