const { call } = require('../../../utils/cloud');

Page({
  data: {
    id: '',
    name: '',
    cls: null,
    activities: []
  },

  async onLoad(query) {
    this.setData({ id: query.id || '' });
  },

  async onShow() {
    if (!this.data.id) return;
    await this.load();
  },

  onName(e) {
    this.setData({ name: e.detail.value });
  },

  async save() {
    const data = await call('createClass', { name: this.data.name });
    this.setData({ id: data.classId });
    wx.redirectTo({ url: `/pages/teacher/class-edit/index?id=${data.classId}` });
  },

  async load() {
    const data = await call('listActivities', { classId: this.data.id });
    this.setData({
      cls: data.class,
      activities: data.activities || []
    });
  },

  copyCode() {
    wx.setClipboardData({ data: this.data.cls.studentCode });
  },

  async newActivity() {
    const data = await call('createActivity', {
      classId: this.data.id,
      title: `${this.data.cls.name} · 词条图谱`
    });
    wx.navigateTo({
      url: `/pages/teacher/activity-edit/index?id=${data.activityId}`
    });
  },

  openActivity(e) {
    const { id, status } = e.currentTarget.dataset;
    if (status === 'draft') {
      wx.navigateTo({ url: `/pages/teacher/activity-edit/index?id=${id}` });
    } else {
      wx.navigateTo({ url: `/pages/teacher/progress/index?id=${id}` });
    }
  }
});
