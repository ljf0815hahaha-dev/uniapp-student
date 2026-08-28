const { fail } = require('./shared');
const auth = require('./auth');
const klass = require('./class');
const activity = require('./activity');
const board = require('./board');
const exp = require('./export');

const handlers = {
  login: auth.login,
  updateProfile: auth.updateProfile,
  bootstrapAdmin: auth.bootstrapAdmin,
  rotateTeacherCode: auth.rotateTeacherCode,
  getTeacherCode: auth.getTeacherCode,
  redeemTeacherCode: auth.redeemTeacherCode,
  createClass: klass.createClass,
  listMyClasses: klass.listMyClasses,
  joinClass: klass.joinClass,
  getMyClass: klass.getMyClass,
  listActivities: klass.listActivities,
  createActivity: klass.createActivity,
  importTerms: activity.importTerms,
  importTermsFromFile: activity.importTermsFromFile,
  publishActivity: activity.publishActivity,
  closeActivity: activity.closeActivity,
  listTerms: activity.listTerms,
  selectTerm: activity.selectTerm,
  saveExplanation: activity.saveExplanation,
  getProgress: activity.getProgress,
  listBoard: board.listBoard,
  upsertBoardElement: board.upsertBoardElement,
  removeBoardElement: board.removeBoardElement,
  exportSummary: exp.exportSummary,
  exportBoardImage: exp.exportBoardImage
};

exports.main = async (event) => {
  const action = event && event.action;
  const handler = handlers[action];
  if (!handler) return fail('NO_ACTION', `未知操作: ${action || ''}`);
  try {
    return await handler(event || {});
  } catch (err) {
    console.error(action, err);
    return fail(err.code || 'ERR', err.message || '服务器异常');
  }
};
