const config = require('./config');

App({
  onLaunch() {
    if (!wx.cloud) {
      wx.showModal({
        title: '基础库过低',
        content: '请使用 2.2.3 及以上基础库以使用云开发。',
        showCancel: false
      });
      return;
    }
    const init = { traceUser: true };
    if (config.envId && !String(config.envId).startsWith('YOUR_')) {
      init.env = config.envId;
    }
    wx.cloud.init(init);
    this.globalData = {
      user: null,
      config
    };
  },

  setUser(user) {
    this.globalData.user = user || null;
  }
});
