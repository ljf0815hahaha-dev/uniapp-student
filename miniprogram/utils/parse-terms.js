function splitTerms(raw) {
  if (!raw) return [];
  const text = String(raw).replace(/\r\n/g, '\n');
  const parts = text
    .split(/[\n,，;；\t]+/)
    .map((s) => s.replace(/^\d+[\.、\)]\s*/, '').trim())
    .filter(Boolean);
  const seen = new Set();
  const unique = [];
  parts.forEach((p) => {
    if (seen.has(p)) return;
    seen.add(p);
    unique.push(p);
  });
  return unique;
}

function validateCount(terms) {
  if (terms.length < 1) return '请至少录入 1 个词条';
  if (terms.length > 150) return `最多 150 个词条，当前 ${terms.length} 个`;
  return '';
}

module.exports = {
  splitTerms,
  validateCount
};
