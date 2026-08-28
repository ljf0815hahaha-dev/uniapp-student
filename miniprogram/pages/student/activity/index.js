const { call } = require('../../../utils/cloud');

Page({
  data: {
    id: '',
    activity: {},
    terms: [],
    mine: null
  },

  onLoad(query) {
    this.setData({ id: query.id || '' });
  },

  onShow() {
    this.refresh();
    this.timer = setInterval(() => this.refresh(), 4000);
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
      const data = await call('listTerms', { activityId: this.data.id });
      this.setData({
        activity: data.activity,
        terms: data.terms,
        mine: data.mine
      });
    } catch (err) {
      wx.showToast({ title: err.message || '加载失败', icon: 'none' });
    }
  },

  async pick(e) {
    const { id, taken, mine } = e.currentTarget.dataset;
    if (mine) {
      this.goExplain();
      return;
    }
    if (taken) {
      wx.showToast({ title: '已被选择', icon: 'none' });
      return;
    }
    if (this.data.mine) {
      wx.showToast({ title: '每人只能选一个', icon: 'none' });
      return;
    }
    try {
      await call('selectTerm', { termId: id });
      await this.refresh();
      wx.navigateTo({ url: `/pages/student/explain/index?termId=${id}&activityId=${this.data.id}` });
    } catch (err) {
      wx.showToast({ title: err.message || '选择失败', icon: 'none' });
      this.refresh();
    }
  },

  goExplain() {
    if (!this.data.mine) return;
    wx.navigateTo({
      url: `/pages/student/explain/index?termId=${this.data.mine._id}&activityId=${this.data.id}`
    });
  },

  goBoard() {
    wx.navigateTo({ url: `/pages/board/index?id=${this.data.id}` });
  }
});
