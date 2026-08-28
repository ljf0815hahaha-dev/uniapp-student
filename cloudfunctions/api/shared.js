const cloud = require('wx-server-sdk');

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

const db = cloud.database();
const _ = db.command;
const $ = db.command.aggregate;

function ok(data) {
  return { ok: true, data: data || null };
}

function fail(code, message) {
  return { ok: false, code, message };
}

function now() {
  return Date.now();
}

function randomCode(len) {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < (len || 6); i++) {
    out += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return out;
}

function getOpenid() {
  return cloud.getWXContext().OPENID;
}

async function getUser(openid) {
  const res = await db.collection('users').doc(openid).get().catch(() => null);
  return res && res.data ? res.data : null;
}

async function requireUser() {
  const openid = getOpenid();
  if (!openid) throw Object.assign(new Error('未登录'), { code: 'NO_OPENID' });
  const user = await getUser(openid);
  if (!user) throw Object.assign(new Error('请先进入小程序'), { code: 'NO_USER' });
  return { openid, user };
}

function isTeacherRole(user) {
  return user && (user.role === 'teacher' || user.role === 'admin');
}

async function getActivity(activityId) {
  const res = await db.collection('activities').doc(activityId).get();
  return res.data;
}

async function getClass(classId) {
  const res = await db.collection('classes').doc(classId).get();
  return res.data;
}

async function assertClassMember(openid, user, cls) {
  if (!cls) throw Object.assign(new Error('班级不存在'), { code: 'NO_CLASS' });
  if (isTeacherRole(user) && (cls.teacherOpenId === openid || user.role === 'admin')) return;
  if (user.classId === cls._id) return;
  throw Object.assign(new Error('你不在这个班级'), { code: 'FORBIDDEN' });
}

async function getMeta() {
  const res = await db.collection('meta').doc('sys').get().catch(() => null);
  return res && res.data ? res.data : null;
}

module.exports = {
  cloud,
  db,
  _,
  $,
  ok,
  fail,
  now,
  randomCode,
  getOpenid,
  getUser,
  requireUser,
  isTeacherRole,
  getActivity,
  getClass,
  assertClassMember,
  getMeta
};
