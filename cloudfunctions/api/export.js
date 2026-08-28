const { cloud, db, ok, fail, now, requireUser, isTeacherRole, getActivity, getClass } = require('./shared');

async function assertTeacherOwns(openid, user, activityId) {
  const activity = await getActivity(activityId);
  if (!activity) throw Object.assign(new Error('活动不存在'), { code: 'NO_ACTIVITY' });
  const cls = await getClass(activity.classId);
  if (user.role !== 'admin' && cls.teacherOpenId !== openid) {
    throw Object.assign(new Error('无权导出'), { code: 'FORBIDDEN' });
  }
  return { activity, cls };
}

async function exportSummary(event) {
  const { openid, user } = await requireUser();
  if (!isTeacherRole(user)) return fail('FORBIDDEN', '只有教师可以导出');
  const activityId = String(event.activityId || '');
  let activity;
  let cls;
  try {
    const owned = await assertTeacherOwns(openid, user, activityId);
    activity = owned.activity;
    cls = owned.cls;
  } catch (err) {
    return fail(err.code || 'ERR', err.message);
  }
  const terms = await db.collection('terms').where({ activityId }).orderBy('order', 'asc').limit(200).get();
  const ExcelJS = require('exceljs');
  const workbook = new ExcelJS.Workbook();
  workbook.creator = '词条图谱课';
  const sheet = workbook.addWorksheet('词条汇总');
  sheet.columns = [
    { header: '序号', key: 'order', width: 8 },
    { header: '词条', key: 'text', width: 24 },
    { header: '学生称呼', key: 'studentNickname', width: 16 },
    { header: '学生账号', key: 'account', width: 18 },
    { header: '词条解释', key: 'explanation', width: 60 },
    { header: '选择时间', key: 'selectedAt', width: 22 }
  ];
  sheet.getRow(1).font = { bold: true };
  terms.data.forEach((t, i) => {
    sheet.addRow({
      order: i + 1,
      text: t.text,
      studentNickname: t.studentNickname || '',
      account: t.selectedByOpenId ? `wx_${String(t.selectedByOpenId).slice(-6)}` : '',
      explanation: t.explanation || '',
      selectedAt: t.selectedAt ? new Date(t.selectedAt).toLocaleString('zh-CN', { hour12: false }) : ''
    });
  });
  const buffer = await workbook.xlsx.writeBuffer();
  const cloudPath = `exports/${activityId}/summary-${now()}.xlsx`;
  const upload = await cloud.uploadFile({
    cloudPath,
    fileContent: Buffer.from(buffer)
  });
  await db.collection('export_files').add({
    data: {
      activityId,
      type: 'summary',
      fileID: upload.fileID,
      createdBy: openid,
      createdAt: now()
    }
  });
  const temp = await cloud.getTempFileURL({ fileList: [upload.fileID] });
  const url = temp.fileList && temp.fileList[0] && temp.fileList[0].tempFileURL;
  return ok({
    fileID: upload.fileID,
    url,
    filename: `${cls.name || '班级'}-${activity.title || '活动'}-汇总.xlsx`
  });
}

async function exportBoardImage(event) {
  const { openid, user } = await requireUser();
  if (!isTeacherRole(user)) return fail('FORBIDDEN', '只有教师可以导出');
  const activityId = String(event.activityId || '');
  const fileID = String(event.fileID || '');
  if (!fileID) return fail('NO_IMG', '缺少图谱图片');
  try {
    await assertTeacherOwns(openid, user, activityId);
  } catch (err) {
    return fail(err.code || 'ERR', err.message);
  }
  const dl = await cloud.downloadFile({ fileID });
  const pngBuf = Buffer.from(dl.fileContent);
  const pngUpload = { fileID };

  const { PDFDocument, StandardFonts, rgb } = require('pdf-lib');
  const pdf = await PDFDocument.create();
  const png = await pdf.embedPng(pngBuf);
  const pageW = 1190;
  const pageH = 842;
  const page = pdf.addPage([pageW, pageH]);
  const scale = Math.min(pageW / png.width, pageH / png.height);
  const drawW = png.width * scale;
  const drawH = png.height * scale;
  page.drawImage(png, {
    x: (pageW - drawW) / 2,
    y: (pageH - drawH) / 2,
    width: drawW,
    height: drawH
  });
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  page.drawText('Term Graph', {
    x: 24,
    y: 16,
    size: 10,
    font,
    color: rgb(0.3, 0.28, 0.25)
  });
  const pdfBytes = await pdf.save();
  const pdfPath = `exports/${activityId}/board-${now()}.pdf`;
  const pdfUpload = await cloud.uploadFile({
    cloudPath: pdfPath,
    fileContent: Buffer.from(pdfBytes)
  });
  const temp = await cloud.getTempFileURL({
    fileList: [pngUpload.fileID, pdfUpload.fileID]
  });
  const files = temp.fileList || [];
  return ok({
    pngFileID: pngUpload.fileID,
    pdfFileID: pdfUpload.fileID,
    pngUrl: files[0] && files[0].tempFileURL,
    pdfUrl: files[1] && files[1].tempFileURL
  });
}

module.exports = {
  exportSummary,
  exportBoardImage
};
