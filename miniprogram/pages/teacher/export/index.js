const { call } = require('../../../utils/cloud');

Page({
  data: { id: '' },

  onLoad(query) {
    this.setData({ id: query.id || '' });
  },

  async exportExcel() {
    wx.showLoading({ title: '生成中', mask: true });
    try {
      const data = await call('exportSummary', { activityId: this.data.id });
      wx.hideLoading();
      wx.showModal({
        title: '汇总已生成',
        content: '复制链接后用浏览器下载。也可在开发者工具云存储里找到文件。',
        confirmText: '复制链接',
        success: (res) => {
          if (res.confirm && data.url) wx.setClipboardData({ data: data.url });
        }
      });
    } catch (err) {
      wx.hideLoading();
      wx.showToast({ title: err.message || '导出失败', icon: 'none' });
    }
  },

  openBoard() {
    wx.navigateTo({ url: `/pages/board/index?id=${this.data.id}&export=1` });
  }
});
