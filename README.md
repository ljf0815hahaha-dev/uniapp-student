# 词条图谱课

微信小程序。教师录入 100～150 个词条，学生每人只能选 1 个并写解释，全班进入同一张知识图谱（节点 / 箭头 / 连线 / 方框 / 文本），最后分别导出 Excel 汇总和图谱 PNG/PDF。

**个人主体可用**：没有 `web-view`，图谱是原生 Canvas 2D，不依赖业务域名。

## 课堂流程

1. 第一位老师点「成为管理员」，创建班级，把 6 位学生码发给学生。
2. 管理员把教师码发给其他老师。
3. 教师新建活动，粘贴或导入 Excel（一列词条），发布。发布时词条自动变成图谱节点。
4. 学生入班 → 选 1 个未占用词条 → 写解释。已选词条灰掉，不可再选，也不能换。
5. 师生进入同一张图谱：拖节点、画箭头/连线/方框/文本，双指缩放。
6. 教师导出：
   - Excel：学生称呼 + 账号后 6 位 + 词条 + 解释
   - 图谱页点「导出」→ PNG + PDF

## 目录

```
miniprogram/            小程序页面
cloudfunctions/api/     全部后端（单云函数按 action 分发）
db/                     数据模型、样例词条、安全规则
tests/cloud-sim/        云函数容量与并发模拟测试
```

## 配置

真机必填：

1. 微信小程序 AppID（个人主体即可）
2. 云开发环境 ID

改这两处占位符：

- `project.config.json` → `appid`
- `miniprogram/config.js` → `appId`、`envId`
- `cloudbaserc.json` → `envId`（CLI 部署用，可选）

不要把真实 AppID / 环境 ID 提交进仓库。

## 部署

1. 用[微信开发者工具](https://developers.weixin.qq.com/miniprogram/dev/devtools/download.html)打开本仓库根目录。
2. 开通云开发，新建集合（写操作都走云函数，权限可先全关客户端直写）：
   - `meta` `users` `classes` `activities` `terms` `board_elements` `export_files`
3. 索引见 `db/collections.md`。
4. 右键 `cloudfunctions/api` → 上传并部署（云端安装依赖）。
5. 两个微信号预览：一个当老师，一个当学生。

样例词条：`db/sample-terms.txt`，可直接粘贴。

## 本地测试

云函数依赖安装一次后：

```bash
cd cloudfunctions/api && npm install
cd ../..
NODE_PATH=cloudfunctions/api/node_modules node tests/cloud-sim/run.js
```

覆盖：150 词条导入与发布、一人一词、已选不可再选、40 人抢同一词、80 人同时各抢一词、Excel / PNG→PDF 导出。

## 不支持

地理地图、web-view 网页白板、学生弃选换词、个人主体的业务域名 H5。
