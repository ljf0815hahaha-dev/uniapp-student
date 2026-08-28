const { call } = require('../../../utils/cloud');

Page({
  data: {
    id: '',
    activity: {},
    counts: { total: 0, selected: 0, explained: 0 },
    rows: []
  },

  onLoad(query) {
    this.setData({ id: query.id || '' });
  },

  onShow() {
    this.refresh();
    this.timer = setInterval(() => this.refresh(), 5000);
  },

  onHide() {
    if (this.timer) clearInterval(this.timer);
  },

  onUnload() {
    if (this.timer) clearInterval(this.timer);
  },

  async refresh() {
    if (!this.data.id) return;
    try {
      const data = await call('getProgress', { activityId: this.data.id });
      this.setData({
        activity: data.activity,
        counts: data.counts,
        rows: data.rows
      });
    } catch (err) {
      wx.showToast({ title: err.message || '加载失败', icon: 'none' });
    }
  },

  openBoard() {
    wx.navigateTo({ url: `/pages/board/index?id=${this.data.id}` });
  },

  openExport() {
    wx.navigateTo({ url: `/pages/teacher/export/index?id=${this.data.id}` });
  }
});
