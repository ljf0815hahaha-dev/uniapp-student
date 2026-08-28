const {
  db,
  ok,
  fail,
  now,
  requireUser,
  isTeacherRole,
  getActivity,
  getClass,
  assertClassMember
} = require('./shared');

const ALLOWED_TYPES = ['node', 'line', 'arrow', 'rect', 'text'];
const MAX_ELEMENTS = 400;

function clamp(n, min, max) {
  n = Number(n);
  if (Number.isNaN(n)) return min;
  return Math.max(min, Math.min(max, n));
}

function sanitizeElement(raw, existing) {
  const type = ALLOWED_TYPES.includes(raw.type) ? raw.type : existing && existing.type;
  if (!type) throw Object.assign(new Error('未知图形'), { code: 'BAD_TYPE' });
  const next = Object.assign({}, existing || {}, {
    type,
    x: clamp(raw.x != null ? raw.x : existing && existing.x, -4000, 8000),
    y: clamp(raw.y != null ? raw.y : existing && existing.y, -4000, 8000),
    w: clamp(raw.w != null ? raw.w : (existing && existing.w) || 160, 24, 1200),
    h: clamp(raw.h != null ? raw.h : (existing && existing.h) || 56, 24, 1200),
    x2: clamp(raw.x2 != null ? raw.x2 : (existing && existing.x2) || 0, -4000, 8000),
    y2: clamp(raw.y2 != null ? raw.y2 : (existing && existing.y2) || 0, -4000, 8000),
    fromId: String(raw.fromId != null ? raw.fromId : (existing && existing.fromId) || ''),
    toId: String(raw.toId != null ? raw.toId : (existing && existing.toId) || ''),
    text: String(raw.text != null ? raw.text : (existing && existing.text) || '').slice(0, 80),
    color: String(raw.color != null ? raw.color : (existing && existing.color) || '#1C1917').slice(0, 16),
    strokeWidth: clamp(raw.strokeWidth != null ? raw.strokeWidth : (existing && existing.strokeWidth) || 2, 1, 12),
    updatedAt: now()
  });
  if (existing && existing.lockedKind === 'term') {
    next.lockedKind = 'term';
    next.termId = existing.termId;
    next.type = 'node';
    next.text = existing.text;
    next.w = existing.w;
    next.h = existing.h;
  }
  return next;
}

async function assertBoardAccess(openid, user, activityId) {
  const activity = await getActivity(activityId);
  if (!activity) throw Object.assign(new Error('活动不存在'), { code: 'NO_ACTIVITY' });
  if (activity.status === 'draft') throw Object.assign(new Error('活动尚未发布'), { code: 'DRAFT' });
  const cls = await getClass(activity.classId);
  await assertClassMember(openid, user, cls);
  return activity;
}

async function listBoard(event) {
  const { openid, user } = await requireUser();
  const activityId = String(event.activityId || '');
  try {
    await assertBoardAccess(openid, user, activityId);
  } catch (err) {
    return fail(err.code || 'ERR', err.message);
  }
  const res = await db.collection('board_elements').where({ activityId }).limit(500).get();
  return ok({
    elements: res.data,
    canEdit: true,
    isTeacher: isTeacherRole(user)
  });
}

async function upsertBoardElement(event) {
  const { openid, user } = await requireUser();
  const activityId = String(event.activityId || '');
  try {
    const activity = await assertBoardAccess(openid, user, activityId);
    if (activity.status === 'closed' && !isTeacherRole(user)) {
      return fail('CLOSED', '活动已结束，仅教师可继续编辑');
    }
  } catch (err) {
    return fail(err.code || 'ERR', err.message);
  }

  const payload = event.element || {};
  if (payload._id) {
    const existed = await db.collection('board_elements').doc(payload._id).get();
    const doc = existed.data;
    if (!doc || doc.activityId !== activityId) return fail('NO_EL', '图形不存在');
    const next = sanitizeElement(payload, doc);
    delete next._id;
    delete next.activityId;
    await db.collection('board_elements').doc(payload._id).update({ data: next });
    return ok(Object.assign({ _id: payload._id, activityId }, next));
  }

  const count = await db.collection('board_elements').where({ activityId }).count();
  if (count.total >= MAX_ELEMENTS) return fail('TOO_MANY', '画布元素已达上限');
  if (payload.type === 'node' && payload.lockedKind === 'term') {
    return fail('FORBIDDEN', '词条节点由系统生成');
  }
  const next = sanitizeElement(payload, { type: payload.type || 'rect' });
  next.activityId = activityId;
  next.lockedKind = '';
  next.termId = '';
  const add = await db.collection('board_elements').add({ data: next });
  return ok(Object.assign({ _id: add._id }, next));
}

async function removeBoardElement(event) {
  const { openid, user } = await requireUser();
  const activityId = String(event.activityId || '');
  const elementId = String(event.elementId || '');
  try {
    await assertBoardAccess(openid, user, activityId);
  } catch (err) {
    return fail(err.code || 'ERR', err.message);
  }
  const existed = await db.collection('board_elements').doc(elementId).get();
  const doc = existed.data;
  if (!doc || doc.activityId !== activityId) return fail('NO_EL', '图形不存在');
  if (doc.lockedKind === 'term') return fail('LOCKED', '词条节点不能删除');
  await db.collection('board_elements').doc(elementId).remove();
  return ok({ elementId });
}

module.exports = {
  listBoard,
  upsertBoardElement,
  removeBoardElement
};
