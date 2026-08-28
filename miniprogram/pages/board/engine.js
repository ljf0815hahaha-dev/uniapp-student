const COLORS = ['#1C1917', '#0F766E', '#B42318', '#B45309'];

function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function nodeCenter(el) {
  return { x: el.x + (el.w || 0) / 2, y: el.y + (el.h || 0) / 2 };
}

function lineEnds(el, map) {
  if (el.fromId && el.toId && map[el.fromId] && map[el.toId]) {
    const a = nodeCenter(map[el.fromId]);
    const b = nodeCenter(map[el.toId]);
    return { x1: a.x, y1: a.y, x2: b.x, y2: b.y };
  }
  return { x1: el.x, y1: el.y, x2: el.x2, y2: el.y2 };
}

function drawArrowHead(ctx, x1, y1, x2, y2, color, sw) {
  const ang = Math.atan2(y2 - y1, x2 - x1);
  const len = 12 + sw * 2;
  ctx.beginPath();
  ctx.moveTo(x2, y2);
  ctx.lineTo(x2 - len * Math.cos(ang - 0.4), y2 - len * Math.sin(ang - 0.4));
  ctx.lineTo(x2 - len * Math.cos(ang + 0.4), y2 - len * Math.sin(ang + 0.4));
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
}

function wrapText(ctx, text, maxW) {
  const chars = String(text || '').split('');
  const lines = [];
  let line = '';
  chars.forEach((ch) => {
    const test = line + ch;
    if (ctx.measureText(test).width > maxW && line) {
      lines.push(line);
      line = ch;
    } else {
      line = test;
    }
  });
  if (line) lines.push(line);
  return lines.slice(0, 3);
}

function drawElement(ctx, el, map, selected) {
  const color = el.color || '#1C1917';
  const sw = el.strokeWidth || 2;
  ctx.save();
  if (el.type === 'node' || el.type === 'rect') {
    if (el.type === 'node') {
      ctx.fillStyle = el.lockedKind === 'term' ? '#1C1917' : '#FFFcf6';
      roundRect(ctx, el.x, el.y, el.w, el.h, 10);
      ctx.fill();
      ctx.lineWidth = selected ? 3 : sw;
      ctx.strokeStyle = selected ? '#B42318' : color;
      ctx.stroke();
      ctx.fillStyle = el.lockedKind === 'term' ? '#F4F0E6' : '#1C1917';
      ctx.font = '13px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const lines = wrapText(ctx, el.text, el.w - 16);
      const startY = el.y + el.h / 2 - ((lines.length - 1) * 8);
      lines.forEach((ln, i) => ctx.fillText(ln, el.x + el.w / 2, startY + i * 16));
    } else {
      ctx.lineWidth = selected ? 3 : sw;
      ctx.strokeStyle = selected ? '#B42318' : color;
      ctx.strokeRect(el.x, el.y, el.w, el.h);
    }
  } else if (el.type === 'text') {
    ctx.fillStyle = selected ? '#B42318' : color;
    ctx.font = '16px sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(el.text || '文本', el.x, el.y);
  } else if (el.type === 'line' || el.type === 'arrow') {
    const p = lineEnds(el, map);
    ctx.strokeStyle = selected ? '#B42318' : color;
    ctx.lineWidth = selected ? 3 : sw;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(p.x1, p.y1);
    ctx.lineTo(p.x2, p.y2);
    ctx.stroke();
    if (el.type === 'arrow') drawArrowHead(ctx, p.x1, p.y1, p.x2, p.y2, ctx.strokeStyle, sw);
  }
  ctx.restore();
}

function hit(el, x, y, map) {
  if (el.type === 'node' || el.type === 'rect') {
    return x >= el.x && x <= el.x + el.w && y >= el.y && y <= el.y + el.h;
  }
  if (el.type === 'text') {
    const w = Math.max(80, (el.text || '').length * 14);
    return x >= el.x && x <= el.x + w && y >= el.y && y <= el.y + 28;
  }
  const p = lineEnds(el, map);
  const dx = p.x2 - p.x1;
  const dy = p.y2 - p.y1;
  const len2 = dx * dx + dy * dy || 1;
  let t = ((x - p.x1) * dx + (y - p.y1) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  const px = p.x1 + t * dx;
  const py = p.y1 + t * dy;
  const dist = Math.hypot(x - px, y - py);
  return dist < 10;
}

function hitTop(elements, x, y) {
  const map = {};
  elements.forEach((el) => {
    map[el._id] = el;
  });
  for (let i = elements.length - 1; i >= 0; i--) {
    if (hit(elements[i], x, y, map)) return elements[i];
  }
  return null;
}

function render(ctx, state) {
  const { width, height, camera, elements, selectedId, draft } = state;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = '#F4F0E6';
  ctx.fillRect(0, 0, width, height);

  ctx.save();
  ctx.translate(camera.tx, camera.ty);
  ctx.scale(camera.scale, camera.scale);

  const step = 32;
  ctx.strokeStyle = 'rgba(28,25,23,0.06)';
  ctx.lineWidth = 1 / camera.scale;
  const x0 = Math.floor((-camera.tx / camera.scale) / step) * step;
  const y0 = Math.floor((-camera.ty / camera.scale) / step) * step;
  const x1 = x0 + width / camera.scale + step * 2;
  const y1 = y0 + height / camera.scale + step * 2;
  ctx.beginPath();
  for (let x = x0; x < x1; x += step) {
    ctx.moveTo(x, y0);
    ctx.lineTo(x, y1);
  }
  for (let y = y0; y < y1; y += step) {
    ctx.moveTo(x0, y);
    ctx.lineTo(x1, y);
  }
  ctx.stroke();

  const map = {};
  elements.forEach((el) => {
    map[el._id] = el;
  });
  elements.forEach((el) => drawElement(ctx, el, map, el._id === selectedId));
  if (draft) drawElement(ctx, draft, map, true);
  ctx.restore();
}

module.exports = {
  COLORS,
  hitTop,
  nodeCenter,
  render
};
