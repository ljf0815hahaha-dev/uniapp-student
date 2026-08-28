const { db, ok, fail, now, randomCode, getOpenid, getUser, requireUser, isTeacherRole, getMeta } = require('./shared');

async function login() {
  const openid = getOpenid();
  if (!openid) return fail('NO_OPENID', '无法获取微信身份');
  let user = await getUser(openid);
  if (!user) {
    user = {
      role: 'guest',
      classId: '',
      nickname: '',
      createdAt: now(),
      updatedAt: now()
    };
    await db.collection('users').doc(openid).set({ data: user });
    user._id = openid;
  }
  const meta = await getMeta();
  return ok({
    openid,
    role: user.role,
    classId: user.classId || '',
    nickname: user.nickname || '',
    hasAdmin: !!(meta && meta.adminOpenId)
  });
}

async function updateProfile(event) {
  const { openid } = await requireUser();
  const nickname = String(event.nickname || '').trim().slice(0, 20);
  if (!nickname) return fail('BAD_NICK', '请填写称呼，最多 20 字');
  await db.collection('users').doc(openid).update({
    data: { nickname, updatedAt: now() }
  });
  const user = await getUser(openid);
  return ok(user);
}

async function bootstrapAdmin(event) {
  const { openid, user } = await requireUser();
  const nickname = String(event.nickname || user.nickname || '').trim().slice(0, 20);
  const teacherCode = randomCode(6);
  try {
    await db.runTransaction(async (trx) => {
      const metaRef = trx.collection('meta').doc('sys');
      let exists = false;
      try {
        const meta = await metaRef.get();
        exists = !!(meta && meta.data && meta.data.adminOpenId);
      } catch (e) {
        exists = false;
      }
      if (exists) {
        throw Object.assign(new Error('管理员已存在'), { code: 'ADMIN_EXISTS' });
      }
      await metaRef.set({
        data: {
          adminOpenId: openid,
          teacherCode,
          updatedAt: now()
        }
      });
      await trx.collection('users').doc(openid).update({
        data: {
          role: 'admin',
          nickname: nickname || '管理员',
          updatedAt: now()
        }
      });
    });
  } catch (err) {
    if (err.code === 'ADMIN_EXISTS') return fail(err.code, err.message);
    throw err;
  }
  return ok({ role: 'admin', teacherCode });
}

async function rotateTeacherCode() {
  const { user } = await requireUser();
  if (user.role !== 'admin') return fail('FORBIDDEN', '只有管理员可以更换教师码');
  const teacherCode = randomCode(6);
  await db.collection('meta').doc('sys').update({
    data: { teacherCode, updatedAt: now() }
  });
  return ok({ teacherCode });
}

async function getTeacherCode() {
  const { user } = await requireUser();
  if (user.role !== 'admin') return fail('FORBIDDEN', '只有管理员可以查看教师码');
  const meta = await getMeta();
  return ok({ teacherCode: (meta && meta.teacherCode) || '' });
}

async function redeemTeacherCode(event) {
  const { openid, user } = await requireUser();
  const code = String(event.code || '').trim().toUpperCase();
  if (code.length !== 6) return fail('BAD_CODE', '教师码为 6 位');
  const meta = await getMeta();
  if (!meta || !meta.teacherCode) return fail('NO_CODE', '尚未设置教师码');
  if (meta.teacherCode !== code) return fail('BAD_CODE', '教师码不正确');
  if (isTeacherRole(user)) return ok({ role: user.role, already: true });
  await db.collection('users').doc(openid).update({
    data: {
      role: 'teacher',
      updatedAt: now()
    }
  });
  return ok({ role: 'teacher' });
}

module.exports = {
  login,
  updateProfile,
  bootstrapAdmin,
  rotateTeacherCode,
  getTeacherCode,
  redeemTeacherCode
};
