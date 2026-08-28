const { call } = require('../../../utils/cloud');

Page({
  data: {
    termId: '',
    activityId: '',
    term: {},
    explanation: ''
  },

  async onLoad(query) {
    this.setData({
      termId: query.termId || '',
      activityId: query.activityId || ''
    });
    const data = await call('listTerms', { activityId: query.activityId });
    const mine = data.mine || {};
    this.setData({
      term: mine,
      explanation: mine.explanation || ''
    });
  },

  onInput(e) {
    this.setData({ explanation: e.detail.value });
  },

  async save() {
    try {
      await call('saveExplanation', {
        termId: this.data.termId,
        explanation: this.data.explanation
      });
      wx.showToast({ title: '已保存', icon: 'none' });
    } catch (err) {
      wx.showToast({ title: err.message || '保存失败', icon: 'none' });
    }
  },

  goBoard() {
    wx.navigateTo({ url: `/pages/board/index?id=${this.data.activityId}` });
  }
});
