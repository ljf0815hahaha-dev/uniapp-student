function call(name, data) {
  return wx.cloud
    .callFunction({
      name: 'api',
      data: { action: name, ...data }
    })
    .then((res) => {
      const result = res.result || {};
      if (result.ok === false) {
        const err = new Error(result.message || '请求失败');
        err.code = result.code;
        throw err;
      }
      return result.data;
    });
}

function collection(name) {
  return wx.cloud.database().collection(name);
}

module.exports = {
  call,
  collection
};
