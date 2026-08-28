const { call } = require('../../../utils/cloud');
const { ensureUser } = require('../../../utils/auth');

Page({
  data: {
    user: {},
    joined: false,
    nickname: '',
    code: '',
    className: '',
    activities: []
  },

  async onShow() {
    const user = await ensureUser(true);
    this.setData({ user, nickname: user.nickname || '' });
    if (user.role === 'student' && user.classId) {
      await this.loadClass();
    } else {
      this.setData({ joined: false });
    }
  },

  onNick(e) {
    this.setData({ nickname: e.detail.value });
  },

  onCode(e) {
    this.setData({ code: (e.detail.value || '').toUpperCase() });
  },

  async join() {
    try {
      await call('joinClass', { code: this.data.code, nickname: this.data.nickname });
      await this.loadClass();
    } catch (err) {
      wx.showToast({ title: err.message || '加入失败', icon: 'none' });
    }
  },

  async loadClass() {
    const data = await call('getMyClass', {});
    const acts = (data.activities || []).filter((a) => a.status !== 'draft');
    this.setData({
      joined: true,
      className: data.class && data.class.name,
      activities: acts,
      user: await ensureUser(true)
    });
  },

  openActivity(e) {
    const { id, status } = e.currentTarget.dataset;
    if (status === 'draft') {
      wx.showToast({ title: '活动尚未发布', icon: 'none' });
      return;
    }
    wx.navigateTo({ url: `/pages/student/activity/index?id=${id}` });
  }
});
