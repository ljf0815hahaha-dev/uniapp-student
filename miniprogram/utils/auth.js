const { call } = require('./cloud');

function getAppSafe() {
  return getApp();
}

async function ensureUser(force) {
  const app = getAppSafe();
  if (!force && app.globalData.user) return app.globalData.user;
  const user = await call('login', {});
  app.setUser(user);
  return user;
}

function isTeacher(user) {
  return user && (user.role === 'teacher' || user.role === 'admin');
}

function goHome(user) {
  if (isTeacher(user)) {
    wx.reLaunch({ url: '/pages/teacher/home/index' });
  } else {
    wx.reLaunch({ url: '/pages/student/home/index' });
  }
}

module.exports = {
  ensureUser,
  isTeacher,
  goHome
};
