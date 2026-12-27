// Gráficos SVG sencillos (sin librerías).
const W = 330;
const pts = (arr, f) => arr.map((v, i) => ((i / Math.max(1, arr.length - 1)) * W).toFixed(1) + ',' + f(v).toFixed(1)).join(' ');

export function pmcChart(ctl, atl) {
  const yMax = Math.max(20, Math.ceil(Math.max(...ctl, ...atl) / 20) * 20);
  const y = (v) => 140 - (v / yMax) * 128;
  return `<svg class="chart" viewBox="0 0 330 150" role="img" aria-label="Evolución de forma y fatiga">
<line x1="0" y1="12" x2="330" y2="12" stroke="#232B36"/><line x1="0" y1="76" x2="330" y2="76" stroke="#232B36"/><line x1="0" y1="140" x2="330" y2="140" stroke="#232B36"/>
<text x="0" y="9" font-size="10" fill="#9AA6B5">${yMax}</text><text x="0" y="73" font-size="10" fill="#9AA6B5">${yMax / 2}</text>
<polyline points="${pts(atl, y)}" fill="none" stroke="#F472B6" stroke-width="2" stroke-dasharray="5 3" stroke-linejoin="round" stroke-linecap="round"/>
<polyline points="${pts(ctl, y)}" fill="none" stroke="#5AA9FF" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
}

export function tsbChart(tsb) {
  const m = Math.max(20, Math.ceil(Math.max(...tsb.map(Math.abs)) / 10) * 10);
  const y = (v) => 50 - (v / m) * 42;
  const line = pts(tsb, y);
  return `<svg class="chart" viewBox="0 0 330 100" role="img" aria-label="Evolución de la frescura" style="margin-top:6px">
<polygon points="${line} ${W},50 0,50" fill="#3DDC97" fill-opacity="0.18"/>
<line x1="0" y1="50" x2="330" y2="50" stroke="#3A4657"/><text x="0" y="47" font-size="10" fill="#9AA6B5">0</text>
<polyline points="${line}" fill="none" stroke="#3DDC97" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
}

export function spark(arr, color) {
  const mn = Math.min(...arr), mx = Math.max(...arr), sp = mx - mn || 1;
  const p = arr.map((v, i) => ((i / Math.max(1, arr.length - 1)) * 120).toFixed(1) + ',' + (40 - ((v - mn) / sp) * 36).toFixed(1)).join(' ');
  return `<svg viewBox="0 0 120 44" width="120" height="44" aria-hidden="true" style="flex-shrink:0"><polyline points="${p}" fill="none" stroke="${color}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
}

// items: [{ label, value (texto), h (px), color }]
export function bars(items, goalBottom) {
  const g = goalBottom != null ? `<div class="goal" style="bottom:${goalBottom}px"></div>` : '';
  return `<div class="bars">${g}${items.map((i) => `<div class="c"><span class="n">${i.value}</span><div style="height:${i.h}px;background:${i.color}"></div><span>${i.label}</span></div>`).join('')}</div>`;
}
