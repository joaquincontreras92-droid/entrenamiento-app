// Cálculo de FTP rodante, TSS y gestión de carga (CTL / ATL / TSB).
// El TSS de Garmin usa un FTP fijo, así que aquí se recalcula con un FTP que
// sigue tu forma: 95 % de tu mejor potencia de 20 min de los últimos 120 días.

const DAY = 86400000;
export const dayNum = (s) => { const [y, m, d] = s.slice(0, 10).split('-').map(Number); return Math.round(Date.UTC(y, m - 1, d) / DAY); };
export const dayStr = (n) => new Date(n * DAY).toISOString().slice(0, 10);
export const localToday = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const median = (a) => { const s = [...a].sort((x, y) => x - y), n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : 0; };

export function computeMetrics(rides, todayStr) {
  if (!rides.length) return null;
  const list = rides.map((r) => ({ ...r, dn: dayNum(r.started_at) })).sort((a, b) => (a.started_at < b.started_at ? -1 : 1));
  const p20 = list.filter((r) => r.best20 > 0).map((r) => [r.dn, Number(r.best20)]);
  const ftpAt = (dn) => {
    const w = p20.filter((p) => p[0] >= dn - 120 && p[0] <= dn).map((p) => p[1]);
    return w.length ? Math.max(150, 0.95 * Math.max(...w)) : null;
  };

  // Antes de tu primer esfuerzo de 20 min se usa ese primer valor; un NP imposible (IF > 1,5) se descarta.
  const first = p20.length ? Math.max(150, 0.95 * p20[0][1]) : 250;
  let last = null;
  for (const r of list) {
    r.ftp = ftpAt(r.dn) || last || first; last = r.ftp;
    r.tss = r.np > 0 && r.np / r.ftp <= 1.5 ? (r.duration_s / 3600) * Math.pow(r.np / r.ftp, 2) * 100 : null;
  }
  const real = list.filter((r) => r.tss != null && r.duration_s > 1800);
  for (const r of list) {
    if (r.tss != null) continue;
    const v = real.filter((x) => x.dn >= r.dn - 365 && x.dn < r.dn).map((x) => x.tss / (x.duration_s / 3600));
    r.tss = Math.min(70, Math.max(25, v.length ? median(v) : 40)) * (r.duration_s / 3600); // TSS/h típico de una salida sin potencia
    r.est = true;
  }

  const byDay = new Map();
  for (const r of list) byDay.set(r.dn, (byDay.get(r.dn) || 0) + r.tss);
  const d0 = Math.min(...byDay.keys());
  const d1 = Math.max(dayNum(todayStr), ...byDay.keys());
  const days = [], tss = [], ctl = [], atl = [];
  let c = 0, a = 0;
  for (let d = d0; d <= d1; d++) {
    const t = byDay.get(d) || 0;
    c += (t - c) / 42; a += (t - a) / 7;
    days.push(dayStr(d)); tss.push(t); ctl.push(c); atl.push(a);
  }
  const n = days.length;

  const wk = { days: [], ctl: [], atl: [] };
  const from = dayNum('2015-01-01');
  for (let i = n - 1; i >= 0 && dayNum(days[i]) >= from; i -= 7) { wk.days.unshift(days[i]); wk.ctl.unshift(ctl[i]); wk.atl.unshift(atl[i]); }

  const todayN = dayNum(todayStr);
  const recent = p20.filter((p) => p[0] >= todayN - 120 && p[0] <= todayN);
  const cur20 = recent.length ? recent.reduce((b, p) => (p[1] > b[1] ? p : b)) : null;
  const best20 = p20.length ? p20.reduce((b, p) => (p[1] > b[1] ? p : b)) : null;
  const yearMap = new Map();
  for (const p of p20) { const y = dayStr(p[0]).slice(0, 4); yearMap.set(y, Math.max(yearMap.get(y) || 0, p[1])); }
  const years = [...yearMap.entries()].filter((e) => +e[0] >= 2015).sort().map((e) => [e[0], Math.round(e[1])]);

  let pi = 0; for (let i = 0; i < n; i++) if (ctl[i] > ctl[pi]) pi = i;
  const yr = todayStr.slice(0, 4);
  let yi = -1; for (let i = 0; i < n; i++) if (days[i].startsWith(yr) && (yi < 0 || ctl[i] > ctl[yi])) yi = i;

  // Estado de la mañana: si hoy aún no hay salida, se toma el cierre de ayer (como TrainingPeaks).
  const k = days[n - 1] === todayStr && tss[n - 1] === 0 && n > 1 ? n - 2 : n - 1;
  return {
    days, tss, ctl, atl, n, wk,
    ctlNow: ctl[k], atlNow: atl[k], tsbNow: ctl[k] - atl[k],
    ramp: ctl[k] - ctl[Math.max(0, k - 7)],
    ftpNow: ftpAt(todayN) || last || first,
    cur20: cur20 && { v: Math.round(cur20[1]), day: dayStr(cur20[0]) },
    best20: best20 && { v: Math.round(best20[1]), day: dayStr(best20[0]) },
    years,
    peak: { v: Math.round(ctl[pi]), day: days[pi] },
    yearMax: yi >= 0 ? { v: Math.round(ctl[yi]), day: days[yi] } : null,
    rides: list.slice().reverse(),
    total: list.length
  };
}

export function verdict(tsb) {
  if (tsb > 25) return { t: 'Transición', c: '#5AA9FF', x: 'Llevas mucho descanso: estás muy fresco, pero la forma empieza a bajar.' };
  if (tsb > 5) return { t: 'Fresco', c: '#3DDC97', x: 'Buen punto para competir o hacer una sesión muy exigente.' };
  if (tsb > -10) return { t: 'Neutral', c: '#C3CCD8', x: 'Carga y fatiga equilibradas. Puedes seguir sumando volumen.' };
  if (tsb > -30) return { t: 'Cargado, productivo', c: '#F5B942', x: 'Arrastras fatiga, pero es la zona donde la forma sube si recuperas bien.' };
  return { t: 'Riesgo de sobrecarga', c: '#FF6B6B', x: 'La fatiga supera con mucho a tu forma. Toca descargar.' };
}

export function suggestion(tsb, recScore) {
  if (tsb < -30 || recScore >= 4) return ['Descanso o rodaje muy suave', 'Descarga hoy: 30 a 45 min en Z1 o día libre.'];
  if (tsb < -10 && recScore >= 1) return ['Rodaje suave en Z1-Z2', '45 a 60 min cómodos. Tu carga es alta y la recuperación va justa.'];
  if (tsb < -10) return ['Sesión de calidad posible', 'Calienta bien y haz 4 × 8 min en Z4 con 4 min suaves. El resto del día, tranquilo.'];
  if (tsb < 5) return ['Resistencia en Z2', 'Salida de 90 a 120 min en Z2 para seguir sumando base.'];
  return ['Día para apretar', 'Estás fresco: buen momento para un test o una sesión dura.'];
}
