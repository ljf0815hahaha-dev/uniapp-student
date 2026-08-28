const { call, collection } = require('../../utils/cloud');
const { ensureUser, isTeacher } = require('../../utils/auth');
const { COLORS, hitTop, nodeCenter, render } = require('./engine');

const TOOLS = [
  { id: 'select', label: '选择' },
  { id: 'pan', label: '拖布' },
  { id: 'arrow', label: '箭头' },
  { id: 'line', label: '连线' },
  { id: 'rect', label: '方框' },
  { id: 'text', label: '文本' }
];

function dist(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

Page({
  data: {
    id: '',
    tools: TOOLS,
    tool: 'select',
    colors: COLORS,
    color: COLORS[0],
    hint: '双指缩放移动画布 · 词条节点可拖不可删',
    isTeacher: false
  },

  onLoad(query) {
    this.activityId = query.id || '';
    this.wantExport = query.export === '1';
    this.elements = [];
    this.camera = { scale: 0.7, tx: 20, ty: 80 };
    this.selectedId = '';
    this.draft = null;
    this.dragging = null;
    this.pinching = null;
    this.linkFrom = null;
    this.setData({ id: this.activityId });
  },

  async onReady() {
    await this.initCanvas();
    const user = await ensureUser();
    this.setData({ isTeacher: isTeacher(user) });
    await this.load();
    this.watch();
    this.startPoll();
    if (this.canvas && this.canvas.requestAnimationFrame) {
      this.loop();
    } else {
      this.pollPaint = setInterval(() => this.paint(), 33);
    }
    if (this.wantExport && isTeacher(user)) {
      setTimeout(() => this.exportImage(), 600);
    }
  },

  onUnload() {
    this.dead = true;
    if (this.watcher && this.watcher.close) this.watcher.close();
    if (this.pollTimer) clearInterval(this.pollTimer);
    if (this.pollPaint) clearInterval(this.pollPaint);
  },

  async initCanvas() {
    const sys = wx.getSystemInfoSync();
    this.cssW = sys.windowWidth;
    this.cssH = sys.windowHeight;
    await new Promise((resolve) => {
      this.createSelectorQuery()
        .select('#board')
        .fields({ node: true, size: true })
        .exec((res) => {
          const canvas = res[0].node;
          const ctx = canvas.getContext('2d');
          const dpr = sys.pixelRatio || 2;
          canvas.width = res[0].width * dpr;
          canvas.height = res[0].height * dpr;
          ctx.scale(dpr, dpr);
          this.canvas = canvas;
          this.ctx = ctx;
          this.dpr = dpr;
          resolve();
        });
    });
  },

  loop() {
    if (this.dead) return;
    this.paint();
    this.canvas.requestAnimationFrame(() => this.loop());
  },

  paint() {
    if (!this.ctx) return;
    render(this.ctx, {
      width: this.cssW,
      height: this.cssH,
      camera: this.camera,
      elements: this.elements,
      selectedId: this.selectedId,
      draft: this.draft
    });
  },

  worldPoint(touch) {
    return {
      x: (touch.x - this.camera.tx) / this.camera.scale,
      y: (touch.y - this.camera.ty) / this.camera.scale
    };
  },

  setTool(e) {
    this.linkFrom = null;
    this.setData({
      tool: e.currentTarget.dataset.id,
      hint: this.hintOf(e.currentTarget.dataset.id)
    });
  },

  hintOf(tool) {
    const map = {
      select: '拖动节点 · 长按删除（词条节点除外）',
      pan: '单指拖动画布，双指缩放',
      arrow: '先点起点节点，再点终点节点',
      line: '先点起点节点，再点终点节点',
      rect: '按下拖出方框',
      text: '点空白处输入文字'
    };
    return map[tool] || '';
  },

  setColor(e) {
    this.setData({ color: e.currentTarget.dataset.color });
  },

  async load() {
    const data = await call('listBoard', { activityId: this.activityId });
    this.elements = data.elements || [];
    this.fitView();
  },

  startPoll() {
    this.pollTimer = setInterval(() => {
      if (this.dragging || this.dead) return;
      call('listBoard', { activityId: this.activityId })
        .then((data) => {
          this.elements = data.elements || [];
        })
        .catch(() => {});
    }, 3000);
  },

  fitView() {
    const nodes = this.elements.filter((el) => el.type === 'node');
    if (!nodes.length) return;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    nodes.forEach((n) => {
      minX = Math.min(minX, n.x);
      minY = Math.min(minY, n.y);
      maxX = Math.max(maxX, n.x + n.w);
      maxY = Math.max(maxY, n.y + n.h);
    });
    const w = maxX - minX || 1;
    const h = maxY - minY || 1;
    const scale = Math.min(this.cssW / (w + 80), this.cssH / (h + 180), 1);
    this.camera.scale = scale;
    this.camera.tx = (this.cssW - w * scale) / 2 - minX * scale;
    this.camera.ty = 90 - minY * scale;
  },

  watch() {
    this.watcher = collection('board_elements')
      .where({ activityId: this.activityId })
      .watch({
        onChange: (snap) => {
          if (this.dragging) return;
          this.elements = (snap.docs || []).slice();
        },
        onError: () => {}
      });
  },

  onTouchStart(e) {
    const touches = e.touches;
    if (touches.length === 2) {
      this.pinching = {
        dist: dist(touches[0], touches[1]),
        cx: (touches[0].x + touches[1].x) / 2,
        cy: (touches[0].y + touches[1].y) / 2,
        camera: Object.assign({}, this.camera)
      };
      this.dragging = null;
      return;
    }
    const p = this.worldPoint(touches[0]);
    const tool = this.data.tool;
    if (tool === 'pan') {
      this.dragging = { kind: 'pan', sx: touches[0].x, sy: touches[0].y, camera: Object.assign({}, this.camera) };
      return;
    }
    if (tool === 'rect') {
      this.draft = { type: 'rect', x: p.x, y: p.y, w: 1, h: 1, color: this.data.color, strokeWidth: 2 };
      this.dragging = { kind: 'draft', ox: p.x, oy: p.y };
      return;
    }
    if (tool === 'text') {
      this.placeText(p);
      return;
    }
    const hit = hitTop(this.elements, p.x, p.y);
    if (tool === 'line' || tool === 'arrow') {
      if (hit && hit.type === 'node') this.connectNode(hit);
      return;
    }
    if (hit) {
      this.selectedId = hit._id;
      this.dragging = {
        kind: 'move',
        id: hit._id,
        dx: p.x - hit.x,
        dy: p.y - hit.y,
        startAt: Date.now()
      };
    } else {
      this.selectedId = '';
      this.dragging = { kind: 'pan', sx: touches[0].x, sy: touches[0].y, camera: Object.assign({}, this.camera) };
    }
  },

  onTouchMove(e) {
    const touches = e.touches;
    if (touches.length === 2 && this.pinching) {
      const d = dist(touches[0], touches[1]);
      const ratio = d / (this.pinching.dist || 1);
      const scale = Math.max(0.25, Math.min(2.4, this.pinching.camera.scale * ratio));
      const cx = (touches[0].x + touches[1].x) / 2;
      const cy = (touches[0].y + touches[1].y) / 2;
      const wx = (this.pinching.cx - this.pinching.camera.tx) / this.pinching.camera.scale;
      const wy = (this.pinching.cy - this.pinching.camera.ty) / this.pinching.camera.scale;
      this.camera.scale = scale;
      this.camera.tx = cx - wx * scale;
      this.camera.ty = cy - wy * scale;
      return;
    }
    if (!this.dragging) return;
    const t = touches[0];
    const p = this.worldPoint(t);
    if (this.dragging.kind === 'pan') {
      this.camera.tx = this.dragging.camera.tx + (t.x - this.dragging.sx);
      this.camera.ty = this.dragging.camera.ty + (t.y - this.dragging.sy);
    } else if (this.dragging.kind === 'draft' && this.draft) {
      this.draft.w = p.x - this.dragging.ox;
      this.draft.h = p.y - this.dragging.oy;
      if (this.draft.w < 0) {
        this.draft.x = p.x;
        this.draft.w = -this.draft.w;
      }
      if (this.draft.h < 0) {
        this.draft.y = p.y;
        this.draft.h = -this.draft.h;
      }
    } else if (this.dragging.kind === 'move') {
      const el = this.elements.find((x) => x._id === this.dragging.id);
      if (!el) return;
      el.x = p.x - this.dragging.dx;
      el.y = p.y - this.dragging.dy;
    }
  },

  async onTouchEnd(e) {
    if (e.touches.length === 0) this.pinching = null;
    const drag = this.dragging;
    this.dragging = null;
    if (!drag) return;
    if (drag.kind === 'draft' && this.draft) {
      const el = this.draft;
      this.draft = null;
      if (el.w < 18 || el.h < 18) return;
      const saved = await call('upsertBoardElement', { activityId: this.activityId, element: el });
      this.elements.push(saved);
      this.selectedId = saved._id;
      return;
    }
    if (drag.kind === 'move') {
      const el = this.elements.find((x) => x._id === drag.id);
      if (!el) return;
      if (Date.now() - drag.startAt > 650 && el.lockedKind !== 'term' && Math.abs(el.x) >= 0) {
        // long-press handled on unchanged small move
      }
      await call('upsertBoardElement', { activityId: this.activityId, element: el });
    }
  },

  connectNode(node) {
    if (!this.linkFrom) {
      this.linkFrom = node;
      this.selectedId = node._id;
      this.setData({ hint: `再点另一个节点，连到「${node.text}」` });
      return;
    }
    if (this.linkFrom._id === node._id) return;
    const a = nodeCenter(this.linkFrom);
    const b = nodeCenter(node);
    const payload = {
      type: this.data.tool,
      fromId: this.linkFrom._id,
      toId: node._id,
      x: a.x,
      y: a.y,
      x2: b.x,
      y2: b.y,
      color: this.data.color,
      strokeWidth: 2
    };
    this.linkFrom = null;
    this.setData({ hint: this.hintOf(this.data.tool) });
    call('upsertBoardElement', { activityId: this.activityId, element: payload }).then((saved) => {
      this.elements.push(saved);
    });
  },

  placeText(p) {
    wx.showModal({
      title: '添加文本',
      editable: true,
      placeholderText: '写在图上的字',
      success: async (res) => {
        if (!res.confirm) return;
        const text = (res.content || '').trim();
        if (!text) return;
        const saved = await call('upsertBoardElement', {
          activityId: this.activityId,
          element: {
            type: 'text',
            x: p.x,
            y: p.y,
            w: 120,
            h: 32,
            text,
            color: this.data.color
          }
        });
        this.elements.push(saved);
      }
    });
  },

  async removeSelected() {
    if (!this.selectedId) {
      wx.showToast({ title: '先选中再删', icon: 'none' });
      return;
    }
    try {
      await call('removeBoardElement', {
        activityId: this.activityId,
        elementId: this.selectedId
      });
      this.elements = this.elements.filter((el) => el._id !== this.selectedId);
      this.selectedId = '';
    } catch (err) {
      wx.showToast({ title: err.message || '不能删除', icon: 'none' });
    }
  },

  async exportImage() {
    if (!this.data.isTeacher) {
      wx.showToast({ title: '仅教师可导出', icon: 'none' });
      return;
    }
    wx.showLoading({ title: '导出图谱', mask: true });
    try {
      this.paint();
      const tmp = await new Promise((resolve, reject) => {
        wx.canvasToTempFilePath(
          {
            canvas: this.canvas,
            destWidth: this.canvas.width,
            destHeight: this.canvas.height,
            fileType: 'png',
            success: resolve,
            fail: reject
          },
          this
        );
      });
      const up = await wx.cloud.uploadFile({
        cloudPath: `exports/${this.activityId}/board-${Date.now()}.png`,
        filePath: tmp.tempFilePath
      });
      const data = await call('exportBoardImage', {
        activityId: this.activityId,
        fileID: up.fileID
      });
      wx.hideLoading();
      wx.showModal({
        title: '图谱已导出',
        content: 'PNG 与 PDF 已生成。复制链接后用浏览器下载。',
        confirmText: '复制 PNG 链接',
        success: (res) => {
          if (res.confirm && data.pngUrl) wx.setClipboardData({ data: data.pngUrl });
        }
      });
    } catch (err) {
      wx.hideLoading();
      wx.showToast({ title: err.message || '导出失败', icon: 'none' });
    }
  }
});
