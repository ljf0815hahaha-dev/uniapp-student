const { db, ok, fail, now, randomCode, requireUser, isTeacherRole, getClass } = require('./shared');

async function uniqueStudentCode() {
  for (let i = 0; i < 8; i++) {
    const code = randomCode(6);
    const hit = await db.collection('classes').where({ studentCode: code }).count();
    if (hit.total === 0) return code;
  }
  throw new Error('生成班级码失败，请重试');
}

async function createClass(event) {
  const { openid, user } = await requireUser();
  if (!isTeacherRole(user)) return fail('FORBIDDEN', '只有教师可以建班');
  const name = String(event.name || '').trim().slice(0, 30) || '默认班级';
  const studentCode = await uniqueStudentCode();
  const add = await db.collection('classes').add({
    data: {
      name,
      teacherOpenId: openid,
      studentCode,
      status: 'active',
      createdAt: now()
    }
  });
  await db.collection('users').doc(openid).update({
    data: { classId: add._id, updatedAt: now() }
  });
  return ok({ classId: add._id, name, studentCode });
}

async function listMyClasses() {
  const { openid, user } = await requireUser();
  if (!isTeacherRole(user)) return fail('FORBIDDEN', '无权查看');
  const where = user.role === 'admin' ? {} : { teacherOpenId: openid };
  const res = await db.collection('classes').where(where).orderBy('createdAt', 'desc').limit(50).get();
  return ok(res.data);
}

async function joinClass(event) {
  const { openid, user } = await requireUser();
  if (isTeacherRole(user)) return fail('FORBIDDEN', '教师无需加入班级');
  const code = String(event.code || '').trim().toUpperCase();
  if (code.length !== 6) return fail('BAD_CODE', '班级码为 6 位');
  const nickname = String(event.nickname || user.nickname || '').trim().slice(0, 20);
  if (!nickname) return fail('BAD_NICK', '请先填写姓名或昵称');
  const found = await db.collection('classes').where({ studentCode: code, status: 'active' }).limit(1).get();
  if (!found.data.length) return fail('NO_CLASS', '班级码无效');
  const cls = found.data[0];
  await db.collection('users').doc(openid).update({
    data: {
      role: 'student',
      classId: cls._id,
      nickname,
      updatedAt: now()
    }
  });
  return ok({ classId: cls._id, className: cls.name, nickname });
}

async function getMyClass() {
  const { user } = await requireUser();
  if (!user.classId) return ok(null);
  const cls = await getClass(user.classId);
  const activities = await db
    .collection('activities')
    .where({ classId: cls._id })
    .orderBy('createdAt', 'desc')
    .limit(20)
    .get();
  return ok({ class: cls, activities: activities.data });
}

async function listActivities(event) {
  const { openid, user } = await requireUser();
  if (!isTeacherRole(user)) return fail('FORBIDDEN', '无权查看');
  const classId = String(event.classId || '');
  if (!classId) return fail('NO_CLASS', '缺少班级');
  const cls = await getClass(classId);
  if (user.role !== 'admin' && cls.teacherOpenId !== openid) {
    return fail('FORBIDDEN', '只能看自己的班级');
  }
  const res = await db
    .collection('activities')
    .where({ classId })
    .orderBy('createdAt', 'desc')
    .limit(30)
    .get();
  return ok({ class: cls, activities: res.data });
}

async function createActivity(event) {
  const { openid, user } = await requireUser();
  if (!isTeacherRole(user)) return fail('FORBIDDEN', '只有教师可以创建活动');
  const classId = String(event.classId || user.classId || '');
  if (!classId) return fail('NO_CLASS', '请先创建班级');
  const cls = await getClass(classId);
  if (user.role !== 'admin' && cls.teacherOpenId !== openid) {
    return fail('FORBIDDEN', '只能给自己的班级创建活动');
  }
  const title = String(event.title || '').trim().slice(0, 40) || '词条图谱活动';
  const add = await db.collection('activities').add({
    data: {
      classId,
      title,
      status: 'draft',
      termCount: 0,
      selectedCount: 0,
      createdAt: now(),
      publishedAt: 0
    }
  });
  return ok({ activityId: add._id, title, classId });
}

module.exports = {
  createClass,
  listMyClasses,
  joinClass,
  getMyClass,
  listActivities,
  createActivity
};
