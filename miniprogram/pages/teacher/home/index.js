const { call } = require('../../../utils/cloud');
const { ensureUser, isTeacher } = require('../../../utils/auth');

Page({
  data: {
    user: {},
    classes: [],
    teacherCode: ''
  },

  async onShow() {
    const user = await ensureUser(true);
    if (!isTeacher(user)) {
      wx.reLaunch({ url: '/pages/boot/index' });
      return;
    }
    this.setData({ user });
    const classes = await call('listMyClasses', {});
    const extra = {};
    if (user.role === 'admin') {
      const code = await call('getTeacherCode', {});
      extra.teacherCode = code.teacherCode;
    }
    this.setData(Object.assign({ classes: classes || [] }, extra));
  },

  async rotateCode() {
    const data = await call('rotateTeacherCode', {});
    this.setData({ teacherCode: data.teacherCode });
    wx.setClipboardData({ data: data.teacherCode });
  },

  createClass() {
    wx.navigateTo({ url: '/pages/teacher/class-edit/index' });
  },

  openClass(e) {
    const id = e.currentTarget.dataset.id;
    wx.navigateTo({ url: `/pages/teacher/class-edit/index?id=${id}` });
  }
});
