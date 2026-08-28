const { call } = require('../../../utils/cloud');
const { splitTerms, validateCount } = require('../../../utils/parse-terms');

Page({
  data: {
    id: '',
    raw: '',
    count: 0
  },

  onLoad(query) {
    this.setData({ id: query.id || '' });
    this.preload();
  },

  async preload() {
    if (!this.data.id) return;
    try {
      const data = await call('listTerms', { activityId: this.data.id });
      const texts = (data.terms || []).map((t) => t.text);
      this.setData({ raw: texts.join('\n'), count: texts.length });
    } catch (err) {
      // draft 还没有词条时 listTerms 仍可用
    }
  },

  onRaw(e) {
    const raw = e.detail.value;
    this.setData({ raw, count: splitTerms(raw).length });
  },

  async saveDraft() {
    const terms = splitTerms(this.data.raw);
    const msg = validateCount(terms);
    if (msg) {
      wx.showToast({ title: msg, icon: 'none' });
      return false;
    }
    wx.showLoading({ title: '保存中', mask: true });
    try {
      await call('importTerms', { activityId: this.data.id, terms });
      wx.hideLoading();
      wx.showToast({ title: `已保存 ${terms.length} 条`, icon: 'none' });
      return true;
    } catch (err) {
      wx.hideLoading();
      wx.showToast({ title: err.message || '失败', icon: 'none' });
      return false;
    }
  },

  async publish() {
    const ok = await this.saveDraft();
    if (!ok) return;
    wx.showLoading({ title: '发布中', mask: true });
    try {
      await call('publishActivity', { activityId: this.data.id });
      wx.redirectTo({ url: `/pages/teacher/progress/index?id=${this.data.id}` });
    } catch (err) {
      wx.showToast({ title: err.message || '发布失败', icon: 'none' });
    } finally {
      wx.hideLoading();
    }
  },

  async pickExcel() {
    try {
      const file = await wx.chooseMessageFile({
        count: 1,
        type: 'file',
        extension: ['xlsx', 'xls', 'csv']
      });
      const f = file.tempFiles[0];
      wx.showLoading({ title: '上传解析', mask: true });
      const up = await wx.cloud.uploadFile({
        cloudPath: `imports/${Date.now()}-${f.name}`,
        filePath: f.path
      });
      const data = await call('importTermsFromFile', {
        activityId: this.data.id,
        fileID: up.fileID
      });
      await this.preload();
      wx.showToast({ title: `导入 ${data.termCount} 条`, icon: 'none' });
    } catch (err) {
      if (err && err.errMsg && err.errMsg.indexOf('cancel') >= 0) return;
      wx.showToast({ title: err.message || '导入失败', icon: 'none' });
    } finally {
      wx.hideLoading();
    }
  }
});
