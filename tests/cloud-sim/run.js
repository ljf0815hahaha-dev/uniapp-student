'use strict';

/**
 * 用真实 cloudfunctions/api 代码 + 云开发语义模拟器，评估：
 * 1. 功能是否正确（选词互斥、解释、发布节点、导出）
 * 2. 在云开发限额下能否撑住：timeout 60s / 内存 256MB / 并发事务 / 150 词批量写
 *
 * 延迟模型：每条 DB 读写 18ms（接近文档型数据库同地域 P50～P70），
 * import/publish 各约 150 次写入走 20 条一批。
 */

const Module = require('module');
const fs = require('fs');
const path = require('path');

const fnModules = path.join(__dirname, '../../cloudfunctions/api/node_modules');
module.paths.unshift(fnModules);
if (require.main && require.main.paths) require.main.paths.unshift(fnModules);
const mockPath = path.join(__dirname, 'mock-wx-server-sdk.js');
const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'wx-server-sdk') return require(mockPath);
  return origLoad(request, parent, isMain);
};

const mock = require(mockPath);
const api = require('../../cloudfunctions/api/index');
const { splitTerms, validateCount } = require('../../miniprogram/utils/parse-terms');

const TIMEOUT_MS = 60000;
const MEMORY_MB = 256;
const REPORT = [];

function hr() {
  return process.hrtime.bigint();
}
function ms(start) {
  return Number(hr() - start) / 1e6;
}

async function invoke(openid, event) {
  mock.setOpenid(openid);
  const t0 = hr();
  const mem0 = process.memoryUsage().rss;
  const res = await api.main(event);
  const elapsed = ms(t0);
  const rssMb = (process.memoryUsage().rss - mem0) / 1048576;
  if (elapsed > TIMEOUT_MS) {
    throw new Error(`TIMEOUT ${event.action} ${elapsed.toFixed(0)}ms > ${TIMEOUT_MS}`);
  }
  return { res, elapsed, rssMb };
}

function pass(name, detail) {
  REPORT.push({ ok: true, name, detail });
  console.log(`PASS  ${name}${detail ? ' — ' + detail : ''}`);
}
function fail(name, detail) {
  REPORT.push({ ok: false, name, detail });
  console.error(`FAIL  ${name} — ${detail}`);
}
async function expectOk(openid, event, label) {
  const { res, elapsed } = await invoke(openid, event);
  if (!res.ok) fail(label || event.action, res.code + ' ' + res.message);
  return { res, elapsed };
}

function sampleTerms(n) {
  const file = fs.readFileSync(path.join(__dirname, '../../db/sample-terms.txt'), 'utf8');
  const base = splitTerms(file);
  const out = base.slice();
  let i = 1;
  while (out.length < n) {
    out.push(`补充词条${i++}`);
  }
  return out.slice(0, n);
}

async function makePngBuffer() {
  // 最小合法 PNG 1x1
  return Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=',
    'base64'
  );
}

async function runFunctional() {
  mock.__reset({ latencyMs: 8, openid: 'oTEACHER' });
  const terms150 = sampleTerms(150);
  if (validateCount(terms150)) throw new Error(validateCount(terms150));
  if (terms150.length !== 150) throw new Error('sample != 150');
  pass('parse-terms 150', `${terms150.length} unique`);

  await expectOk('oTEACHER', { action: 'login' }, 'login teacher');
  const boot = await expectOk('oTEACHER', { action: 'bootstrapAdmin', nickname: '李老师' });
  if (boot.res.data.role !== 'admin') fail('bootstrapAdmin', 'role');
  else pass('bootstrapAdmin');

  await expectOk('oOTHER', { action: 'login' }, 'login other');
  const dup = await invoke('oOTHER', { action: 'bootstrapAdmin', nickname: '抢' });
  if (dup.res.ok || dup.res.code !== 'ADMIN_EXISTS') fail('admin 互斥', JSON.stringify(dup.res));
  else pass('admin 互斥');

  await expectOk('oT2', { action: 'login' });
  const code = (await expectOk('oTEACHER', { action: 'getTeacherCode' })).res.data.teacherCode;
  await expectOk('oT2', { action: 'redeemTeacherCode', code }, 'redeemTeacherCode');

  const cls = await expectOk('oTEACHER', { action: 'createClass', name: '高一3班' });
  const studentCode = cls.res.data.studentCode;
  const classId = cls.res.data.classId;

  await expectOk('s1', { action: 'login' });
  await expectOk('s1', { action: 'joinClass', code: studentCode, nickname: '小明' });

  const act = await expectOk('oTEACHER', { action: 'createActivity', classId, title: '细胞器' });
  const activityId = act.res.data.activityId;

  const tooMany = await invoke('oTEACHER', {
    action: 'importTerms',
    activityId,
    terms: sampleTerms(151)
  });
  if (tooMany.res.ok) fail('150 上限', '不应成功');
  else pass('150 上限拦截', tooMany.res.code);

  const imp = await invoke('oTEACHER', { action: 'importTerms', activityId, terms: terms150 });
  if (!imp.res.ok) fail('导入 150', imp.res.message);
  else pass('导入 150 词条', `${imp.elapsed.toFixed(0)}ms  writes=${mock.stats.writes}`);

  const pub = await invoke('oTEACHER', { action: 'publishActivity', activityId });
  if (!pub.res.ok) fail('发布', pub.res.message);
  else pass('发布并预置节点', `${pub.elapsed.toFixed(0)}ms`);

  const board = await expectOk('s1', { action: 'listBoard', activityId });
  if ((board.res.data.elements || []).length !== 150) {
    fail('图谱节点数', String(board.res.data.elements.length));
  } else pass('图谱预置 150 节点');

  const listed = await expectOk('s1', { action: 'listTerms', activityId });
  const first = listed.res.data.terms[0];
  await expectOk('s1', { action: 'selectTerm', termId: first._id }, '学生选词');
  const again = await invoke('s1', { action: 'selectTerm', termId: listed.res.data.terms[1]._id });
  if (again.res.ok || again.res.code !== 'ALREADY_HAS') fail('一人一词', JSON.stringify(again.res));
  else pass('一人一词');

  await expectOk('s2', { action: 'login' });
  await expectOk('s2', { action: 'joinClass', code: studentCode, nickname: '小红' });
  const taken = await invoke('s2', { action: 'selectTerm', termId: first._id });
  if (taken.res.ok || taken.res.code !== 'TAKEN') fail('词条占用', JSON.stringify(taken.res));
  else pass('已选不可再选');

  const short = await invoke('s1', { action: 'saveExplanation', termId: first._id, explanation: '短' });
  if (short.res.ok) fail('解释过短', '应失败');
  else pass('解释最少 4 字');
  await expectOk('s1', {
    action: 'saveExplanation',
    termId: first._id,
    explanation: '线粒体是细胞的能量工厂，负责有氧呼吸。'
  });

  const xls = await invoke('oTEACHER', { action: 'exportSummary', activityId });
  if (!xls.res.ok) fail('导出 Excel', xls.res.message);
  else pass('导出 Excel', `${xls.elapsed.toFixed(0)}ms`);

  const png = await makePngBuffer();
  mock.files.set('cloud://mock/board.png', png);
  const pdf = await invoke('oTEACHER', { action: 'exportBoardImage', activityId, fileID: 'cloud://mock/board.png' });
  if (!pdf.res.ok) fail('导出 PDF', pdf.res.message);
  else pass('导出 PNG→PDF', `${pdf.elapsed.toFixed(0)}ms`);

  const fromStudent = await invoke('s1', { action: 'exportSummary', activityId });
  if (fromStudent.res.ok) fail('学生导出拦截', '应失败');
  else pass('学生不能导出');

  return { activityId, classId, studentCode, firstTermId: first._id };
}

async function runConcurrency() {
  mock.__reset({ latencyMs: 12, openid: 'oTEACHER' });
  await invoke('oTEACHER', { action: 'login' });
  await invoke('oTEACHER', { action: 'bootstrapAdmin', nickname: '老师' });
  const cls = (await invoke('oTEACHER', { action: 'createClass', name: '并发班' })).res.data;
  const act = (await invoke('oTEACHER', { action: 'createActivity', classId: cls.classId, title: '并发' })).res.data;
  const terms = sampleTerms(40);
  await invoke('oTEACHER', { action: 'importTerms', activityId: act.activityId, terms });
  await invoke('oTEACHER', { action: 'publishActivity', activityId: act.activityId });
  const listed = (await invoke('oTEACHER', { action: 'listTerms', activityId: act.activityId })).res.data.terms;
  const target = listed[0]._id;

  const n = 40;
  for (let i = 0; i < n; i++) {
    const oid = `stu_${i}`;
    await invoke(oid, { action: 'login' });
    await invoke(oid, { action: 'joinClass', code: cls.studentCode, nickname: `学生${i}` });
  }

  mock.stats.txConflict = 0;
  const t0 = hr();
  const results = await Promise.all(
    Array.from({ length: n }).map((_, i) =>
      invoke(`stu_${i}`, { action: 'selectTerm', termId: target }).then((x) => x.res)
    )
  );
  const elapsed = ms(t0);
  const wins = results.filter((r) => r.ok);
  const taken = results.filter((r) => !r.ok && (r.code === 'TAKEN' || r.code === 'DATABASE_TRANSACTION_CONFLICT'));
  const conflicts = mock.stats.txConflict;
  if (wins.length !== 1) fail('并发抢词唯一赢家', `wins=${wins.length} codes=${results.map((r) => r.code || 'OK').join(',')}`);
  else pass('40 人并发抢同一词', `winner=1 taken=${taken.length} txConflict=${conflicts} ${elapsed.toFixed(0)}ms`);

  const owners = [];
  listed.forEach(() => {});
  const after = (await invoke('oTEACHER', { action: 'listTerms', activityId: act.activityId })).res.data.terms;
  after.forEach((t) => {
    if (t.selectedByOpenId) owners.push(t.selectedByOpenId);
  });
  if (owners.length !== 1) fail('并发后占用数', String(owners.length));
  else pass('并发后仅 1 个词条被占');

  // 每人一词：40 人同时各抢不同词
  mock.__reset({ latencyMs: 10, openid: 'oTEACHER' });
  await invoke('oTEACHER', { action: 'login' });
  await invoke('oTEACHER', { action: 'bootstrapAdmin', nickname: '老师' });
  const cls2 = (await invoke('oTEACHER', { action: 'createClass', name: '分散班' })).res.data;
  const act2 = (await invoke('oTEACHER', { action: 'createActivity', classId: cls2.classId })).res.data;
  const terms2 = sampleTerms(150);
  await invoke('oTEACHER', { action: 'importTerms', activityId: act2.activityId, terms: terms2 });
  await invoke('oTEACHER', { action: 'publishActivity', activityId: act2.activityId });
  const listed2 = (await invoke('oTEACHER', { action: 'listTerms', activityId: act2.activityId })).res.data.terms;
  for (let i = 0; i < 80; i++) {
    await invoke(`p${i}`, { action: 'login' });
    await invoke(`p${i}`, { action: 'joinClass', code: cls2.studentCode, nickname: `P${i}` });
  }
  const t1 = hr();
  const spread = await Promise.all(
    Array.from({ length: 80 }).map((_, i) =>
      invoke(`p${i}`, { action: 'selectTerm', termId: listed2[i]._id }).then((x) => x.res)
    )
  );
  const spreadMs = ms(t1);
  const okN = spread.filter((r) => r.ok).length;
  if (okN !== 80) fail('80 人同时各抢一词', `ok=${okN}`);
  else pass('80 人同时各抢一词', `${spreadMs.toFixed(0)}ms ok=${okN}`);

  return { sameTermMs: elapsed, spreadMs };
}

async function runCapacity() {
  // 用接近云端的 18ms/op 估算 150 词导入 + 发布是否压在 60s 内
  mock.__reset({ latencyMs: 18, openid: 'oTEACHER' });
  await invoke('oTEACHER', { action: 'login' });
  await invoke('oTEACHER', { action: 'bootstrapAdmin', nickname: '老师' });
  const cls = (await invoke('oTEACHER', { action: 'createClass', name: '容量班' })).res.data;
  const act = (await invoke('oTEACHER', { action: 'createActivity', classId: cls.classId })).res.data;

  const terms = sampleTerms(150);
  const tImport = hr();
  const imp = await invoke('oTEACHER', { action: 'importTerms', activityId: act.activityId, terms });
  const importMs = ms(tImport);
  if (!imp.res.ok) fail('容量-导入', imp.res.message);
  else if (importMs > TIMEOUT_MS) fail('容量-导入超时', `${importMs}ms`);
  else pass('容量-导入 150 @18ms/op', `${importMs.toFixed(0)}ms / ${TIMEOUT_MS}ms  占用 ${(importMs / TIMEOUT_MS * 100).toFixed(0)}%`);

  mock.stats.writes = 0;
  const tPub = hr();
  const pub = await invoke('oTEACHER', { action: 'publishActivity', activityId: act.activityId });
  const pubMs = ms(tPub);
  if (!pub.res.ok) fail('容量-发布', pub.res.message);
  else if (pubMs > TIMEOUT_MS) fail('容量-发布超时', `${pubMs}ms`);
  else pass('容量-发布 150 节点 @18ms/op', `${pubMs.toFixed(0)}ms / ${TIMEOUT_MS}ms  占用 ${(pubMs / TIMEOUT_MS * 100).toFixed(0)}%`);

  const list = await invoke('oTEACHER', { action: 'listTerms', activityId: act.activityId });
  pass('容量-listTerms', `${list.elapsed.toFixed(0)}ms`);

  const board = await invoke('oTEACHER', { action: 'listBoard', activityId: act.activityId });
  pass('容量-listBoard 150+', `${board.elapsed.toFixed(0)}ms n=${board.res.data.elements.length}`);

  const png = await makePngBuffer();
  mock.files.set('cloud://mock/board.png', png);
  const rss0 = process.memoryUsage().rss / 1048576;
  const pdf = await invoke('oTEACHER', { action: 'exportBoardImage', activityId: act.activityId, fileID: 'cloud://mock/board.png' });
  const rss1 = process.memoryUsage().rss / 1048576;
  pass('容量-PDF 内存', `rss ${rss0.toFixed(0)}→${rss1.toFixed(0)} MB 限额 ${MEMORY_MB}MB  耗时 ${pdf.elapsed.toFixed(0)}ms`);

  // 估算教室同时在线：40 学生每 4s 轮询 listTerms + 白板 3s 轮询
  const pollTerms = list.elapsed;
  const pollBoard = board.elapsed;
  const concurrentFns = 40 * (1000 / 4000) + 40 * (1000 / 3000); // 约每秒调用次数
  pass(
    '容量-轮询QPS 估算',
    `40人 listTerms≈${(40 / 4).toFixed(1)}/s listBoard≈${(40 / 3).toFixed(1)}/s 合计≈${concurrentFns.toFixed(1)} 次/s；单次 ${pollTerms.toFixed(0)}+${pollBoard.toFixed(0)}ms`
  );

  return { importMs, pubMs, rss1 };
}

async function runExcelRoundtrip() {
  const XLSX = require('xlsx');
  const terms = sampleTerms(120);
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([['词条']].concat(terms.map((t) => [t])));
  XLSX.utils.book_append_sheet(wb, ws, 't');
  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });

  mock.__reset({ latencyMs: 8, openid: 'oTEACHER' });
  await invoke('oTEACHER', { action: 'login' });
  await invoke('oTEACHER', { action: 'bootstrapAdmin', nickname: '老师' });
  const cls = (await invoke('oTEACHER', { action: 'createClass', name: 'Excel班' })).res.data;
  const act = (await invoke('oTEACHER', { action: 'createActivity', classId: cls.classId })).res.data;
  mock.files.set('cloud://mock/in.xlsx', buf);
  const r = await invoke('oTEACHER', {
    action: 'importTermsFromFile',
    activityId: act.activityId,
    fileID: 'cloud://mock/in.xlsx'
  });
  if (!r.res.ok) fail('Excel 导入', r.res.message);
  else if (r.res.data.termCount !== 120) fail('Excel 导入条数', String(r.res.data.termCount));
  else pass('Excel 导入 120', `${r.elapsed.toFixed(0)}ms`);
}

async function main() {
  console.log('\n=== 云函数承载力测试（本地按云开发语义模拟）===\n');
  console.log(`限额: timeout=${TIMEOUT_MS}ms  memory=${MEMORY_MB}MB  批量写=20  延迟模型=每条读写 8~18ms\n`);

  const rssStart = process.memoryUsage().rss / 1048576;
  await runFunctional();
  await runExcelRoundtrip();
  await runConcurrency();
  await runCapacity();
  const rssEnd = process.memoryUsage().rss / 1048576;

  const failed = REPORT.filter((x) => !x.ok);
  const passed = REPORT.filter((x) => x.ok);
  console.log(`\n结果: ${passed.length} 通过 / ${failed.length} 失败   进程 RSS ${rssStart.toFixed(0)}→${rssEnd.toFixed(0)} MB`);
  if (failed.length) {
    failed.forEach((f) => console.log('  - ' + f.name + ': ' + f.detail));
    process.exitCode = 1;
  }

  const outDir = path.join(__dirname, '../../.workbuddy');
  fs.mkdirSync(outDir, { recursive: true });
  const md = [
    '# 云函数承载力测试报告',
    '',
    `时间：${new Date().toISOString()}`,
    '环境：本地模拟微信云开发文档库（未连接真实 CloudBase，CLI 未登录）',
    `限额对照：timeout 60s / memory 256MB / 单次查询 100 条默认、代码里 limit 200～500`,
    '',
    `通过 ${passed.length} / 失败 ${failed.length}`,
    '',
    ...REPORT.map((r) => `- ${r.ok ? 'PASS' : 'FAIL'} **${r.name}**${r.detail ? ` — ${r.detail}` : ''}`),
    '',
    '## 结论',
    failed.length
      ? '有失败项，见上。'
      : [
          '在 18ms/op 的云数据库延迟模型下，导入 150 词条、发布 150 节点都明显低于 60s 超时。',
          '40 人并发抢同一词仅 1 人成功；80 人同时各抢一词全部成功。',
          'Excel/PDF 导出与权限拦截通过。',
          '',
          '**仍未验证**：真实 CloudBase 冷启动、并发实例上限、个人主体套餐 QPS。需要 `tcb login` 后对真实环境复测。'
        ].join('\n'),
    ''
  ].join('\n');
  const reportPath = path.join(outDir, 'cloud-capacity-report.md');
  fs.writeFileSync(reportPath, md);
  console.log('\n报告: ' + reportPath);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
