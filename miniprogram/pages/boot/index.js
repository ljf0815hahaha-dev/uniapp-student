const { call } = require('../../utils/cloud');
const { ensureUser, goHome, isTeacher } = require('../../utils/auth');
const config = require('../../config');

Page({
  data: {
    loading: true,
    needEnv: false,
    user: null,
    nickname: '',
    teacherCode: ''
  },

  async onLoad() {
    const needEnv =
      !config.envId ||
      String(config.envId).startsWith('YOUR_') ||
      !config.appId ||
      String(config.appId).startsWith('YOUR_');
    if (needEnv) {
      this.setData({ loading: false, needEnv: true });
      return;
    }
    try {
      const user = await ensureUser(true);
      if (isTeacher(user) || user.role === 'student') {
        goHome(user);
        return;
      }
      this.setData({ loading: false, user, nickname: user.nickname || '' });
    } catch (err) {
      this.setData({ loading: false });
      wx.showToast({ title: err.message || '进入失败', icon: 'none' });
    }
  },

  onNick(e) {
    this.setData({ nickname: e.detail.value });
  },

  onTeacherCode(e) {
    this.setData({ teacherCode: (e.detail.value || '').toUpperCase() });
  },

  async becomeAdmin() {
    try {
      await call('bootstrapAdmin', { nickname: this.data.nickname });
      const user = await ensureUser(true);
      goHome(user);
    } catch (err) {
      wx.showToast({ title: err.message || '失败', icon: 'none' });
    }
  },

  async redeemTeacher() {
    try {
      await call('redeemTeacherCode', { code: this.data.teacherCode });
      const user = await ensureUser(true);
      goHome(user);
    } catch (err) {
      wx.showToast({ title: err.message || '失败', icon: 'none' });
    }
  },

  goStudent() {
    wx.reLaunch({ url: '/pages/student/home/index' });
  }
});
