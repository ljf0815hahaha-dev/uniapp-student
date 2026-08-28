const {
  cloud,
  db,
  _,
  ok,
  fail,
  now,
  requireUser,
  isTeacherRole,
  getActivity,
  getClass,
  assertClassMember
} = require('./shared');

const MAX_TERMS = 150;
const NODE_W = 168;
const NODE_H = 64;
const GRID_COLS = 10;
const GRID_GAP_X = 28;
const GRID_GAP_Y = 36;
const GRID_ORIGIN_X = 40;
const GRID_ORIGIN_Y = 40;

function parseTerms(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const out = [];
  list.forEach((raw) => {
    const text = String(raw || '')
      .replace(/^\d+[\.、\)]\s*/, '')
      .trim()
      .slice(0, 40);
    if (!text || seen.has(text)) return;
    seen.add(text);
    out.push(text);
  });
  return out;
}

async function assertTeacherOwnsActivity(openid, user, activity) {
  if (!activity) throw Object.assign(new Error('活动不存在'), { code: 'NO_ACTIVITY' });
  const cls = await getClass(activity.classId);
  if (user.role === 'admin') return { activity, cls };
  if (cls.teacherOpenId !== openid) {
    throw Object.assign(new Error('无权操作该活动'), { code: 'FORBIDDEN' });
  }
  return { activity, cls };
}

async function parseExcelBuffer(buffer) {
  const XLSX = require('xlsx');
  const wb = XLSX.read(buffer, { type: 'buffer' });
  const sheet = wb.Sheets[wb.SheetNames[0]];
  if (!sheet) return [];
  const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });
  const texts = [];
  rows.forEach((row) => {
    const cell = (row && (row[0] != null ? row[0] : row[1])) || '';
    const text = String(cell).trim();
    if (text && !/^(词条|术语|title|term)$/i.test(text)) texts.push(text);
  });
  return texts;
}

async function importTermsFromFile(event) {
  const { openid, user } = await requireUser();
  if (!isTeacherRole(user)) return fail('FORBIDDEN', '只有教师可以导入');
  const fileID = String(event.fileID || '');
  if (!fileID) return fail('NO_FILE', '未选择文件');
  const dl = await cloud.downloadFile({ fileID });
  const texts = await parseExcelBuffer(dl.fileContent);
  event.terms = texts;
  return importTerms(event);
}

async function importTerms(event) {
  const { openid, user } = await requireUser();
  if (!isTeacherRole(user)) return fail('FORBIDDEN', '只有教师可以录入词条');
  const activityId = String(event.activityId || '');
  const activity = await getActivity(activityId);
  try {
    await assertTeacherOwnsActivity(openid, user, activity);
  } catch (err) {
    return fail(err.code || 'ERR', err.message);
  }
  if (activity.status !== 'draft') return fail('LOCKED', '活动已发布，不能覆盖词条');
  const terms = parseTerms(event.terms);
  if (!terms.length) return fail('EMPTY', '没有有效词条');
  if (terms.length > MAX_TERMS) return fail('TOO_MANY', `最多 ${MAX_TERMS} 个词条`);

  const existed = await db.collection('terms').where({ activityId }).limit(200).get();
  const batchSize = 20;
  for (let i = 0; i < existed.data.length; i += batchSize) {
    await Promise.all(
      existed.data.slice(i, i + batchSize).map((doc) => db.collection('terms').doc(doc._id).remove())
    );
  }
  for (let i = 0; i < terms.length; i += batchSize) {
    const slice = terms.slice(i, i + batchSize);
    await Promise.all(
      slice.map((text, idx) =>
        db.collection('terms').add({
          data: {
            activityId,
            text,
            order: i + idx,
            selectedByOpenId: null,
            selectedAt: 0,
            explanation: '',
            explainedAt: 0,
            studentNickname: ''
          }
        })
      )
    );
  }
  await db.collection('activities').doc(activityId).update({
    data: { termCount: terms.length, selectedCount: 0 }
  });
  return ok({ termCount: terms.length });
}

function termNodeDoc(activityId, term) {
  const col = term.order % GRID_COLS;
  const row = Math.floor(term.order / GRID_COLS);
  return {
    activityId,
    type: 'node',
    termId: term._id,
    lockedKind: 'term',
    x: GRID_ORIGIN_X + col * (NODE_W + GRID_GAP_X),
    y: GRID_ORIGIN_Y + row * (NODE_H + GRID_GAP_Y),
    w: NODE_W,
    h: NODE_H,
    text: term.text,
    color: '#1C1917',
    strokeWidth: 2,
    updatedAt: now()
  };
}

async function publishActivity(event) {
  const { openid, user } = await requireUser();
  if (!isTeacherRole(user)) return fail('FORBIDDEN', '只有教师可以发布');
  const activityId = String(event.activityId || '');
  const activity = await getActivity(activityId);
  try {
    await assertTeacherOwnsActivity(openid, user, activity);
  } catch (err) {
    return fail(err.code || 'ERR', err.message);
  }
  if (activity.status === 'published') return ok({ already: true });
  const terms = await db.collection('terms').where({ activityId }).orderBy('order', 'asc').limit(200).get();
  if (!terms.data.length) return fail('NO_TERMS', '请先录入词条再发布');

  const existed = await db.collection('board_elements').where({ activityId }).limit(500).get();
  for (let i = 0; i < existed.data.length; i += 20) {
    await Promise.all(
      existed.data.slice(i, i + 20).map((doc) => db.collection('board_elements').doc(doc._id).remove())
    );
  }
  for (let i = 0; i < terms.data.length; i += 20) {
    const slice = terms.data.slice(i, i + 20);
    await Promise.all(
      slice.map((term) => db.collection('board_elements').add({ data: termNodeDoc(activityId, term) }))
    );
  }
  await db.collection('activities').doc(activityId).update({
    data: {
      status: 'published',
      publishedAt: now(),
      termCount: terms.data.length
    }
  });
  return ok({ termCount: terms.data.length });
}

async function closeActivity(event) {
  const { openid, user } = await requireUser();
  if (!isTeacherRole(user)) return fail('FORBIDDEN', '只有教师可以结束活动');
  const activityId = String(event.activityId || '');
  const activity = await getActivity(activityId);
  try {
    await assertTeacherOwnsActivity(openid, user, activity);
  } catch (err) {
    return fail(err.code || 'ERR', err.message);
  }
  await db.collection('activities').doc(activityId).update({
    data: { status: 'closed' }
  });
  return ok({ status: 'closed' });
}

async function listTerms(event) {
  const { openid, user } = await requireUser();
  const activityId = String(event.activityId || '');
  const activity = await getActivity(activityId);
  const cls = await getClass(activity.classId);
  try {
    await assertClassMember(openid, user, cls);
  } catch (err) {
    return fail(err.code || 'ERR', err.message);
  }
  if (activity.status === 'draft' && !isTeacherRole(user)) {
    return fail('DRAFT', '活动尚未发布');
  }
  const terms = await db.collection('terms').where({ activityId }).orderBy('order', 'asc').limit(200).get();
  const mine = terms.data.find((t) => t.selectedByOpenId === openid) || null;
  return ok({
    activity,
    terms: terms.data.map((t) => ({
      _id: t._id,
      text: t.text,
      order: t.order,
      taken: !!t.selectedByOpenId,
      mine: t.selectedByOpenId === openid,
      hasExplanation: !!t.explanation,
      selectedByOpenId: isTeacherRole(user) ? t.selectedByOpenId : undefined,
      studentNickname: isTeacherRole(user) ? t.studentNickname : undefined,
      explanation: isTeacherRole(user) || t.selectedByOpenId === openid ? t.explanation : ''
    })),
    mine: mine
      ? {
          _id: mine._id,
          text: mine.text,
          explanation: mine.explanation || ''
        }
      : null
  });
}

async function selectTerm(event) {
  const { openid, user } = await requireUser();
  if (isTeacherRole(user)) return fail('FORBIDDEN', '教师不能抢词条');
  const termId = String(event.termId || '');
  const nickname = String(user.nickname || '').trim();
  if (!nickname) return fail('BAD_NICK', '请先填写姓名');
  if (!user.classId) return fail('NO_CLASS', '请先加入班级');

  const pre = await db.collection('terms').doc(termId).get().catch(() => null);
  const preTerm = pre && pre.data;
  if (!preTerm) return fail('NO_TERM', '词条不存在');
  const activity = await getActivity(preTerm.activityId);
  if (!activity || activity.status !== 'published') return fail('CLOSED', '活动未开放选词');
  if (activity.classId !== user.classId) return fail('FORBIDDEN', '你不在这个班级');

  // 词条互斥只锁 terms。不把 activities 放进事务，否则全班同时选词会打到同一文档。
  let lastErr = null;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const result = await db.runTransaction(async (trx) => {
        const termSnap = await trx.collection('terms').doc(termId).get();
        const term = termSnap.data;
        if (!term) throw Object.assign(new Error('词条不存在'), { code: 'NO_TERM' });
        if (term.selectedByOpenId && term.selectedByOpenId !== openid) {
          throw Object.assign(new Error('该词条已被其他同学选择'), { code: 'TAKEN' });
        }
        const owned = await trx
          .collection('terms')
          .where({ activityId: term.activityId, selectedByOpenId: openid })
          .limit(1)
          .get();
        if (owned.data.length && owned.data[0]._id !== termId) {
          throw Object.assign(new Error('你已经选择过一个词条'), { code: 'ALREADY_HAS' });
        }
        if (term.selectedByOpenId === openid) {
          return { already: true, term };
        }
        await trx.collection('terms').doc(termId).update({
          data: {
            selectedByOpenId: openid,
            selectedAt: now(),
            studentNickname: nickname
          }
        });
        return { already: false, term };
      });

      if (!result.already) {
        await db.collection('activities').doc(result.term.activityId).update({
          data: { selectedCount: _.inc(1) }
        });
      }
      return ok({
        termId,
        text: result.term.text,
        already: result.already
      });
    } catch (err) {
      lastErr = err;
      if (err.code === 'DATABASE_TRANSACTION_CONFLICT' && attempt < 3) continue;
      return fail(err.code || 'ERR', err.message);
    }
  }
  return fail(lastErr.code || 'ERR', lastErr.message);
}

async function saveExplanation(event) {
  const { openid, user } = await requireUser();
  const termId = String(event.termId || '');
  const explanation = String(event.explanation || '').trim().slice(0, 800);
  if (explanation.length < 4) return fail('TOO_SHORT', '解释至少 4 个字');
  const termRes = await db.collection('terms').doc(termId).get();
  const term = termRes.data;
  if (!term) return fail('NO_TERM', '词条不存在');
  if (term.selectedByOpenId !== openid) return fail('FORBIDDEN', '只能给自己选中的词条写解释');
  const activity = await getActivity(term.activityId);
  if (activity.status === 'closed') return fail('CLOSED', '活动已结束');
  await db.collection('terms').doc(termId).update({
    data: {
      explanation,
      explainedAt: now(),
      studentNickname: user.nickname || term.studentNickname || ''
    }
  });
  return ok({ termId, explanation });
}

async function getProgress(event) {
  const { openid, user } = await requireUser();
  if (!isTeacherRole(user)) return fail('FORBIDDEN', '只有教师可以看进度');
  const activityId = String(event.activityId || '');
  const activity = await getActivity(activityId);
  try {
    await assertTeacherOwnsActivity(openid, user, activity);
  } catch (err) {
    return fail(err.code || 'ERR', err.message);
  }
  const terms = await db.collection('terms').where({ activityId }).orderBy('order', 'asc').limit(200).get();
  const selected = terms.data.filter((t) => t.selectedByOpenId);
  const explained = selected.filter((t) => t.explanation);
  return ok({
    activity,
    counts: {
      total: terms.data.length,
      selected: selected.length,
      explained: explained.length
    },
    rows: terms.data.map((t) => ({
      _id: t._id,
      text: t.text,
      studentNickname: t.studentNickname || '',
      selectedByOpenId: t.selectedByOpenId || '',
      explanation: t.explanation || '',
      selectedAt: t.selectedAt || 0
    }))
  });
}

module.exports = {
  importTerms,
  importTermsFromFile,
  publishActivity,
  closeActivity,
  listTerms,
  selectTerm,
  saveExplanation,
  getProgress
};
