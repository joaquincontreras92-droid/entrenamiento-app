import { SUPABASE_URL, SUPABASE_ANON_KEY, GOAL_W } from './config.js';
import { garminRides } from './csv.js';
import { computeMetrics, verdict, suggestion, localToday } from './metrics.js';
import { pmcChart, tsbChart, spark, bars } from './charts.js';

const C = { blue: '#5AA9FF', pink: '#F472B6', green: '#3DDC97', amber: '#F5B942', red: '#FF6B6B' };
const S = {
  configured: !SUPABASE_URL.includes('TU-PROYECTO'),
  tab: 'hoy', range: 42, ride: -1, info: null, settings: false,
  session: null, loading: true, rides: [], rec: [], m: null, msg: '', busy: false, resetScroll: false, loadedFor: null
};
const $app = document.getElementById('app');
let sb = null;
if (S.configured) {
  const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm');
  sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
}

// ---------- utilidades ----------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sg = (v) => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(Math.round(v));
const nf = (v, d) => Number(v).toFixed(d).replace('.', ',');
const fmtH = (h) => { const m = Math.round(h * 60); return Math.floor(m / 60) + ' h ' + String(m % 60).padStart(2, '0'); };
const fdur = (s) => { const m = Math.round(s / 60); return Math.floor(m / 60) + ' h ' + String(m % 60).padStart(2, '0'); };
const DN = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
const MN = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const parts = (s) => s.slice(0, 10).split('-').map(Number);
const fd = (s) => { const [y, m, d] = parts(s); return DN[new Date(y, m - 1, d).getDay()] + ' ' + d + ' ' + MN[m - 1]; };
const monY = (s) => { const [y, m] = parts(s); return MN[m - 1] + ' ' + y; };
const axis = (s, long) => { const [y, m, d] = parts(s); return long ? MN[m - 1] + ' ' + y : d + ' ' + MN[m - 1]; };
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;

// ---------- datos ----------
async function fetchAll(table, cols) {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const q = sb.from(table).select(cols).order('started_at', { ascending: true }).order('id', { ascending: true }).range(from, from + 999);
    const { data, error } = await q;
    if (error) throw error;
    out.push(...data);
    if (data.length < 1000) break;
  }
  return out;
}

async function load() {
  S.loading = true; render();
  try {
    S.rides = await fetchAll('rides', 'id,source,started_at,title,sport,duration_s,distance_km,ascent_m,np,avg_power,best20,avg_hr');
    const { data, error } = await sb.from('recovery').select('day,hrv,sleep_h,rhr').order('day', { ascending: false }).limit(60);
    if (error) throw error;
    S.rec = data.reverse();
    S.m = computeMetrics(S.rides, localToday());
    S.msg = '';
  } catch (e) { S.msg = 'No se pudieron cargar los datos: ' + e.message; }
  S.loading = false; render();
}

async function importCsv(file) {
  S.busy = true; S.msg = 'Leyendo el archivo…'; render();
  try {
    const rows = garminRides(await file.text());
    if (!rows.length) throw new Error('No he encontrado salidas en bici en el archivo.');
    for (let i = 0; i < rows.length; i += 400) {
      S.msg = 'Importando ' + Math.min(i + 400, rows.length) + ' de ' + rows.length + '…'; render();
      const { error } = await sb.from('rides').upsert(rows.slice(i, i + 400), { onConflict: 'id' });
      if (error) throw error;
    }
    S.busy = false; S.settings = false;
    await load();
    S.msg = 'Importadas ' + rows.length + ' salidas.';
  } catch (e) { S.msg = 'Error: ' + e.message; }
  S.busy = false; render();
}

// ---------- recuperación (Helio Strap) ----------
function recInfo() {
  const rec = S.rec.slice(-30);
  const col = (k) => rec.map((r) => r[k]).filter((v) => v != null).map(Number);
  const lvl = (bad, worse) => (bad >= worse ? 2 : bad >= worse / 2 ? 1 : 0);
  const cols = [C.green, C.amber, C.red];
  const defs = [
    ['hrv', 'HRV nocturna', 'ms', (b, n) => Math.max(0, (b - n) / b), 0.15, (n) => String(Math.round(n)), (n, b) => sg(n - b) + ' ms vs tu media', 'hrv'],
    ['sleep_h', 'Sueño', 'min', (b, n) => Math.max(0, b - n), 1.5, (n) => fmtH(n), (n, b) => sg((n - b) * 60) + ' min vs tu media', 'sleep'],
    ['rhr', 'Pulso en reposo', 'lpm', (b, n) => Math.max(0, n - b), 6, (n) => String(Math.round(n)), (n, b) => sg(n - b) + ' lpm vs tu media', 'rhr']
  ];
  const rows = [];
  for (const [k, label, unit, bad, worse, f, df, info] of defs) {
    const a = col(k);
    if (a.length < 8) continue;
    const n = a[a.length - 1], b = mean(a.slice(0, -5)), l = lvl(bad(b, n), worse);
    rows.push({ info, label, unit, value: f(n), delta: df(n, b), lvl: l, color: cols[l], spark: spark(a, cols[l]), n, b });
  }
  if (!rows.length) return null;
  const score = rows.reduce((s, r) => s + r.lvl, 0);
  const t = score === 0 ? ['Recuperado', C.green, 'Tus indicadores están en su rango habitual.']
    : score <= 2 ? ['Recuperación parcial', C.amber, 'Algún indicador se aleja de tu media. Vigila los próximos días.']
    : ['Recuperación baja', C.red, 'Varios indicadores apuntan a fatiga acumulada. Prioriza dormir y rodar suave.'];
  return { rows, score, title: t[0], color: t[1], text: t[2] };
}

// ---------- explicaciones ----------
function infoData(key) {
  const m = S.m, R = m && S.ride >= 0 ? m.rides[S.ride] : null, rr = recInfo();
  const rec = (k) => (rr ? rr.rows.find((r) => r.info === k) : null);
  const d = {
    ctl: ['Forma (CTL)', 'Es la media ponderada de tu carga diaria (TSS) de los últimos 42 días aproximadamente. Sube despacio si entrenas con constancia y baja si paras. Más alto significa más base de forma.', () => 'Tu forma es ' + Math.round(m.ctlNow) + ': equivale a rodar con unos ' + Math.round(m.ctlNow) + ' TSS diarios de media sostenida.'],
    atl: ['Fatiga (ATL)', 'Es la misma idea que la forma, pero con una ventana de unos 7 días. Reacciona rápido a tus últimas salidas, por eso sube con una semana dura y baja pronto con descanso.', () => 'Tu fatiga es ' + Math.round(m.atlNow) + ' y tu forma ' + Math.round(m.ctlNow) + '. ' + (m.atlNow > m.ctlNow ? 'Lo reciente pesa más que tu media.' : 'Llevas menos carga reciente que tu media.')],
    tsb: ['Frescura (TSB)', 'Es forma menos fatiga. Negativo significa cargado, positivo significa descansado. Entre −10 y −30 suele ser carga productiva; por debajo de −30 hay riesgo de sobrecarga; entre +5 y +25 llegas fresco para competir.', () => 'Tu frescura es ' + sg(m.tsbNow) + ' (' + Math.round(m.ctlNow) + ' − ' + Math.round(m.atlNow) + '). Estás en: ' + verdict(m.tsbNow).t.toLowerCase() + '.'],
    ftp: ['FTP rodante', 'Es la potencia que podrías sostener una hora. Aquí se estima como el 95 % de tu mejor potencia de 20 minutos de los últimos 120 días, y se actualiza sola con cada mejora.', () => 'Tu FTP estimado es ' + Math.round(m.ftpNow) + ' W. Con un 20 min de ' + GOAL_W + ' W tu FTP sería de unos ' + Math.round(GOAL_W * 0.95) + ' W.'],
    goal: ['Objetivo de potencia', 'Mide tu mejor potencia media de 20 minutos en los últimos 120 días frente al objetivo marcado. Se actualiza cada vez que haces un esfuerzo mejor.', () => m.cur20 ? 'Tu mejor 20 min reciente es ' + m.cur20.v + ' W (' + fd(m.cur20.day) + '). Te faltan ' + Math.max(0, GOAL_W - m.cur20.v) + ' W.' : 'No hay datos de potencia de 20 minutos en los últimos 120 días.'],
    hrv: ['HRV nocturna', 'Mide la variación entre latidos mientras duermes. Si baja varios días por debajo de tu media habitual, tu cuerpo acumula estrés (entreno, sueño, enfermedad).', () => rec('hrv') ? 'Anoche ' + Math.round(rec('hrv').n) + ' ms frente a tu media de ' + Math.round(rec('hrv').b) + ' ms.' : ''],
    sleep: ['Sueño', 'Las horas dormidas condicionan cuánto asimilas el entrenamiento. Dormir menos de lo habitual durante varios días frena la recuperación.', () => rec('sleep') ? 'Anoche ' + fmtH(rec('sleep').n) + ' min frente a tu media de ' + fmtH(rec('sleep').b) + ' min.' : ''],
    rhr: ['Pulso en reposo', 'Tu pulso mínimo en reposo. Si sube varios latidos sobre lo normal, suele indicar fatiga acumulada, poco descanso o que algo se avecina.', () => rec('rhr') ? 'Hoy ' + Math.round(rec('rhr').n) + ' lpm frente a tu media de ' + Math.round(rec('rhr').b) + ' lpm.' : ''],
    tss: ['TSS', 'Training Stress Score: puntúa una sesión según su duración e intensidad. Cien puntos equivalen a una hora a tu umbral (FTP).', () => R ? 'Esta salida suma ' + (R.est ? '~' : '') + Math.round(R.tss) + ' puntos' + (R.est ? ' (estimado: no hay potencia)' : '') + '.' : ''],
    if: ['IF', 'Intensity Factor: potencia normalizada dividida por tu FTP. Un 1,00 es ir a umbral; alrededor de 0,75 es una salida de resistencia.', () => R && R.np ? 'IF de ' + nf(R.np / R.ftp, 2) + ' con un FTP de ' + Math.round(R.ftp) + ' W en esa fecha.' : 'Esta salida no tiene potencia.'],
    np: ['Potencia normalizada (NP)', 'Estima el coste fisiológico real de una salida con cambios de ritmo. Es mayor que la potencia media cuando hay muchos picos.', () => R && R.np ? 'Tu NP en esta salida fue de ' + Math.round(R.np) + ' W.' : 'Esta salida no tiene potencia.']
  };
  const x = d[key];
  return x ? { t: x[0], b: x[1], e: x[2]() } : null;
}

// ---------- vistas ----------
const tile = (k, label, value, sub, color) => `<button class="tile" data-act="info" data-v="${k}" aria-label="Explicar: ${label}"><span class="h"><span>${label}</span><span class="q" aria-hidden="true">?</span></span><span class="v" style="color:${color}">${value}</span><span class="muted xs">${sub}</span></button>`;

function goalCard(m) {
  if (!m.cur20) return `<section class="card"><div class="muted sm">Objetivo</div><div class="title" style="margin-top:4px">Volver a ${GOAL_W} W en 20 min</div><p>Aún no hay un esfuerzo de 20 minutos con potencia en los últimos 120 días.</p></section>`;
  const pct = Math.min(100, Math.round((m.cur20.v / GOAL_W) * 100));
  const gap = Math.max(0, GOAL_W - m.cur20.v);
  return `<section class="card"><div class="muted sm">Objetivo</div><div class="title" style="margin-top:4px;font-size:16px">Volver a ${GOAL_W} W en 20 min</div>
<div style="display:flex;align-items:baseline;gap:6px;margin-top:10px"><span style="font-size:32px;font-weight:700;color:${C.blue}">${m.cur20.v}</span><span class="muted sm">W · mejor 20 min de los últimos 120 días</span></div>
<div class="bar" style="margin-top:10px"><i style="width:${pct}%"></i></div>
<div class="sub sm" style="display:flex;justify-content:space-between;margin-top:8px"><span>${gap ? 'Faltan ' + gap + ' W (+' + Math.round((GOAL_W / m.cur20.v - 1) * 100) + ' %)' : '¡Objetivo conseguido!'}</span><span>${pct} %</span></div>
<p class="muted sm" style="margin-top:10px">Mejor marca histórica: ${m.best20.v} W (${monY(m.best20.day)}). FTP estimado hoy: <button data-act="info" data-v="ftp" style="background:none;border:0;padding:0;color:${C.blue};font-size:12px;text-decoration:underline">${Math.round(m.ftpNow)} W</button>.</p></section>`;
}

function recoveryCard(rr) {
  if (!rr) return `<section class="card"><div class="title">Recuperación · Helio Strap</div><p class="muted">Aún no hay datos de sueño, HRV ni pulso en reposo. Se conectarán en la siguiente fase.</p></section>`;
  return `<section class="card" style="padding-bottom:6px"><div class="title" style="margin-bottom:6px">Recuperación · Helio Strap</div>${rr.rows.map((r) => `<button class="row" data-act="info" data-v="${r.info}" aria-label="Explicar: ${r.label}"><span class="l"><span style="font-size:14px">${r.label}</span><span class="xs" style="color:${r.color}">${r.delta}</span></span><span class="val">${r.value}<small>${r.unit}</small></span></button>`).join('')}</section>`;
}

function hoyView() {
  const m = S.m, v = verdict(m.tsbNow), rr = recInfo();
  const pos = Math.max(2, Math.min(98, ((m.tsbNow + 40) / 70) * 100));
  const sug = suggestion(m.tsbNow, rr ? rr.score : 0);
  const peak = m.yearMax ? `Tu forma máxima este año fue ${m.yearMax.v} y tu pico histórico, ${m.peak.v} (${monY(m.peak.day)}).` : `Tu pico histórico de forma fue ${m.peak.v} (${monY(m.peak.day)}).`;
  return `<div class="stack">
<section class="card"><div class="muted sm">Tu estado hoy</div><div class="big" style="color:${v.c}">${v.t}</div><p>${v.x}</p>
<div class="gauge"><i style="left:${pos.toFixed(1)}%"></i></div><div class="gl"><span>Riesgo</span><span>Productivo</span><span>Neutral</span><span>Fresco</span></div>
<p class="muted xs" style="margin-top:10px">${peak}</p></section>
<div class="tiles">${tile('ctl', 'Forma', Math.round(m.ctlNow), 'CTL · 42 días', C.blue)}${tile('atl', 'Fatiga', Math.round(m.atlNow), 'ATL · 7 días', C.pink)}${tile('tsb', 'Frescura', sg(m.tsbNow), 'TSB = CTL − ATL', v.c)}</div>
${goalCard(m)}${recoveryCard(rr)}
<section class="card"><div class="muted sm">Sugerencia para hoy</div><div class="title" style="margin-top:6px;font-size:18px">${sug[0]}</div><p>${sug[1]}</p></section></div>`;
}

function formaView() {
  const m = S.m, n = m.wk.ctl.length;
  let c, a, d, long = false;
  if (S.range === 42 || S.range === 90) { const k = Math.min(S.range, m.n); c = m.ctl.slice(-k); a = m.atl.slice(-k); d = m.days.slice(-k); }
  else { const k = S.range === 365 ? Math.min(52, n) : n; c = m.wk.ctl.slice(n - k); a = m.wk.atl.slice(n - k); d = m.wk.days.slice(n - k); long = true; }
  const t = c.map((x, i) => x - a[i]);
  const pills = [[42, '6 sem'], [90, '3 meses'], [365, '1 año'], [0, 'Todo']].map((p) => `<button class="pill ${S.range === p[0] ? 'on' : ''}" data-act="range" data-v="${p[0]}">${p[1]}</button>`).join('');
  const wk = [];
  for (let k = 7; k >= 0; k--) wk.push(m.tss.slice(Math.max(0, m.n - 7 * (k + 1)), Math.max(0, m.n - 7 * k)).reduce((x, y) => x + y, 0));
  const wmax = Math.max(...wk, 1);
  const wItems = wk.map((v, i) => ({ value: Math.round(v), h: Math.max(6, Math.round((v / wmax) * 72)), label: i === 7 ? 'Últ.' : 'S-' + (7 - i), color: i === 7 ? C.blue : '#6B7F99' }));
  const yItems = m.years.map((y, i) => ({ value: y[1], h: Math.max(4, Math.round((y[1] / 420) * 88)), label: "'" + y[0].slice(2), color: y[1] >= GOAL_W ? C.green : i === m.years.length - 1 ? C.blue : '#6B7F99' }));
  const ramp = m.ramp;
  const rampTxt = (ramp >= 0 ? 'Tu forma ha subido ' : 'Tu forma ha bajado ') + nf(Math.abs(ramp), 1) + ' puntos en los últimos 7 días. ' + (ramp > 5 ? 'Es un ritmo alto: cuidado con pasarte.' : ramp >= 0 ? 'Es una subida sostenible.' : 'Si no es una semana de descarga, conviene recuperar la regularidad.');
  return `<div class="stack">
<section class="card"><div class="title">Forma y fatiga</div><div class="pills">${pills}</div>
<div class="legend"><span><i class="dot" style="background:${C.blue}"></i>Forma ${Math.round(m.ctlNow)}</span><span><i class="dot" style="background:${C.pink}"></i>Fatiga ${Math.round(m.atlNow)}</span><span><i class="dot" style="background:${C.green}"></i>Frescura ${sg(m.tsbNow)}</span></div>
${pmcChart(c, a)}<div class="axis"><span>${axis(d[0], long)}</span><span>${axis(d[d.length - 1], long)}</span></div>
<div class="muted sm" style="margin-top:14px">Frescura (TSB)</div>${tsbChart(t)}
<div style="display:flex;gap:8px;margin-top:12px"><button class="ghost" data-act="info" data-v="ctl">¿Qué es la forma?</button><button class="ghost" data-act="info" data-v="tsb">¿Y la frescura?</button></div></section>
<section class="card"><div style="display:flex;justify-content:space-between;align-items:baseline"><div class="title">Carga semanal</div><div class="muted sm">TSS · 8 semanas</div></div>${bars(wItems)}<p>${rampTxt}</p></section>
<section class="card"><div style="display:flex;justify-content:space-between;align-items:baseline"><div class="title">Mejor 20 min por año</div><div class="muted sm">Vatios</div></div>${bars(yItems, 16 + (GOAL_W / 420) * 88)}<p>La línea discontinua marca tu objetivo de ${GOAL_W} W. Las barras verdes son los años en que lo superaste.</p></section></div>`;
}

function salidasView() {
  const m = S.m;
  if (S.ride < 0) {
    const list = m.rides.slice(0, 30).map((r, i) => `<button class="ride" data-act="ride" data-v="${i}"><span style="min-width:0"><b>${esc(r.title || 'Salida en bici')}</b><span class="muted sm">${fd(r.started_at)} · ${fdur(r.duration_s)} · ${r.distance_km != null ? nf(r.distance_km, 1) : '—'} km</span></span><span class="t"><b>${r.est ? '~' : ''}${Math.round(r.tss)}</b><span class="muted xs">TSS</span></span></button>`).join('');
    return `<div class="stack">${list}<div class="muted sm" style="padding:0 4px">Últimas 30 de ${m.total.toLocaleString('es-ES')} salidas.</div></div>`;
  }
  const r = m.rides[S.ride];
  const key = (k, label, val) => `<button class="tile" data-act="info" data-v="${k}" aria-label="Explicar: ${label}"><span class="h"><span>${label}</span><span class="q" aria-hidden="true">?</span></span><span class="v" style="color:${C.blue};font-size:24px">${val}</span></button>`;
  return `<div class="stack"><button class="back" data-act="back">← Todas las salidas</button>
<section class="card"><div class="muted sm">${fd(r.started_at)}${r.est ? ' · TSS estimado, sin potencia' : ''}</div><div style="margin-top:4px;font-size:20px;font-weight:700">${esc(r.title || 'Salida en bici')}</div>
<div class="grid3" style="margin-top:16px"><div><div class="k">Duración</div><div class="x">${fdur(r.duration_s)}</div></div><div><div class="k">Distancia</div><div class="x">${r.distance_km != null ? nf(r.distance_km, 1) : '—'} km</div></div><div><div class="k">Desnivel</div><div class="x">${r.ascent_m != null ? Math.round(r.ascent_m) : '—'} m</div></div></div></section>
<div class="tiles">${key('tss', 'TSS', (r.est ? '~' : '') + Math.round(r.tss))}${key('if', 'IF', r.np ? nf(r.np / r.ftp, 2) : '—')}${key('np', 'NP', r.np ? Math.round(r.np) + ' W' : '—')}</div>
<section class="card"><div class="title">Tiempo por zona</div><p>Aún no disponible: el CSV de Garmin no incluye el tiempo en cada zona.</p></section></div>`;
}

function recupView() {
  const rr = recInfo();
  if (!rr) return `<div class="stack"><section class="card"><div class="title">Recuperación</div><p>Aún no hay datos del Helio Strap. Cuando se conecte, aquí verás tu HRV, el sueño y el pulso en reposo con su tendencia de 30 días.</p></section></div>`;
  return `<div class="stack"><section class="card"><div class="muted sm">Estado de recuperación</div><div class="big" style="color:${rr.color}">${rr.title}</div><p>${rr.text}</p></section>
${rr.rows.map((r) => `<button class="ride" data-act="info" data-v="${r.info}" aria-label="Explicar: ${r.label}"><span style="display:flex;flex-direction:column;gap:2px"><span class="muted sm">${r.label}</span><span style="font-size:26px;font-weight:700">${r.value}<small class="muted" style="font-size:13px;font-weight:500;margin-left:4px">${r.unit}</small></span><span class="xs" style="color:${r.color}">${r.delta}</span></span>${r.spark}</button>`).join('')}
<div class="muted sm" style="padding:0 4px">Tendencia de los últimos 30 días.</div></div>`;
}

function emptyView() {
  return `<div class="stack"><section class="card"><div class="title">Empieza importando tu histórico</div><p>Aún no hay salidas guardadas. Importa el CSV de actividades que exportaste de Garmin Connect y la app calculará tu forma, fatiga y frescura.</p>
<label class="btn">Importar CSV de Garmin<input type="file" id="csvfile" accept=".csv,text/csv" hidden></label>${S.msg ? `<p>${esc(S.msg)}</p>` : ''}</section></div>`;
}

function infoSheet() {
  const i = S.info && S.m ? infoData(S.info) : null;
  if (!i) return '';
  return `<div class="scrim"><button class="close" data-act="closeinfo" aria-label="Cerrar explicación"></button><div class="sheet" role="dialog" aria-label="${esc(i.t)}"><h2>${esc(i.t)}</h2><p>${i.b}</p>${i.e ? `<div class="ex"><div class="k">En tu caso</div>${esc(i.e)}</div>` : ''}<button class="btn" data-act="closeinfo">Entendido</button></div></div>`;
}

function settingsSheet() {
  if (!S.settings) return '';
  const m = S.m, last = m ? m.rides[0] : null;
  const src = last ? (last.source === 'strava' ? 'Strava' : 'Garmin (CSV)') : '';
  return `<div class="scrim"><button class="close" data-act="closesettings" aria-label="Cerrar ajustes"></button><div class="sheet"><h2>Ajustes</h2>
<p>${m ? m.total.toLocaleString('es-ES') + ' salidas guardadas. La última: ' + fd(last.started_at) + ' (' + src + ').' : 'Aún no hay salidas guardadas.'}</p>
<p class="muted sm">Sesión: ${esc(S.session?.user?.email || '')}</p>
<label class="btn alt">${S.busy ? 'Importando…' : 'Importar CSV de Garmin'}<input type="file" id="csvfile" accept=".csv,text/csv" hidden ${S.busy ? 'disabled' : ''}></label>
${S.msg ? `<p>${esc(S.msg)}</p>` : ''}
<button class="btn alt" data-act="logout">Cerrar sesión</button><button class="btn" data-act="closesettings">Cerrar</button></div></div>`;
}

const ICONS = {
  hoy: '<path d="M4 17a8 8 0 1 1 16 0"/><path d="M12 17l4-5"/>',
  forma: '<polyline points="3 17 9 11 13 14 21 5"/>',
  salidas: '<circle cx="6" cy="16" r="3.5"/><circle cx="18" cy="16" r="3.5"/><path d="M6 16l4-7h5l3 7"/><path d="M10 9l3 7"/>',
  recup: '<polyline points="3 12 7 12 10 5 14 19 17 12 21 12"/>'
};
const svgi = (p) => `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;

function mainView() {
  const titles = { hoy: 'Hoy', forma: 'Forma física', salidas: S.ride >= 0 ? 'Detalle de salida' : 'Salidas', recup: 'Recuperación' };
  const t = new Date();
  const body = !S.m ? emptyView() : S.tab === 'hoy' ? hoyView() : S.tab === 'forma' ? formaView() : S.tab === 'salidas' ? salidasView() : recupView();
  const nav = [['hoy', 'Hoy'], ['forma', 'Forma'], ['salidas', 'Salidas'], ['recup', 'Recuperación']].map(([k, l]) => `<button class="${S.tab === k ? 'on' : ''}" data-act="tab" data-v="${k}">${svgi(ICONS[k])}${l}</button>`).join('');
  return `<div class="hdr"><div><div class="date">${DN[t.getDay()]} ${t.getDate()} ${MN[t.getMonth()]}</div><h1>${titles[S.tab]}</h1></div>
<button class="gear" data-act="settings" aria-label="Ajustes">${svgi('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>')}</button></div>
<div class="main">${body}</div><nav>${nav}</nav>${infoSheet()}${settingsSheet()}`;
}

const setupView = () => `<div class="center"><h1>Falta configurar</h1><p>Abre el archivo <b>js/config.js</b> de este repositorio y escribe la dirección y la clave pública de tu proyecto de Supabase.</p></div>`;
const loadingView = () => `<div class="center"><p class="muted" style="text-align:center">Cargando…</p></div>`;
const loginView = () => `<div class="center"><h1>Entrenamiento</h1><p class="muted">Inicia sesión para ver tus datos.</p>
<form id="login" style="display:flex;flex-direction:column;gap:12px"><input class="in" type="email" name="email" placeholder="Correo" autocomplete="username" required><input class="in" type="password" name="password" placeholder="Contraseña" autocomplete="current-password" required><button class="btn" type="submit" style="margin-top:0">Entrar</button><div class="err">${esc(S.msg)}</div></form></div>`;

function render() {
  const sc = $app.querySelector('.main');
  const top = sc ? sc.scrollTop : 0;
  if (!S.configured) $app.innerHTML = setupView();
  else if (S.loading) $app.innerHTML = loadingView();
  else if (!S.session) $app.innerHTML = loginView();
  else {
    try { $app.innerHTML = mainView(); }
    catch (e) { $app.innerHTML = `<div class="center"><p>Error al dibujar la pantalla: ${esc(e.message)}</p></div>`; }
    const n = $app.querySelector('.main');
    if (n) n.scrollTop = S.resetScroll ? 0 : top;
  }
  S.resetScroll = false;
}

// ---------- eventos ----------
$app.addEventListener('click', async (e) => {
  const t = e.target.closest('[data-act]');
  if (!t) return;
  const a = t.dataset.act, v = t.dataset.v;
  if (a === 'tab') { S.tab = v; S.ride = -1; S.resetScroll = true; }
  else if (a === 'range') S.range = +v;
  else if (a === 'info') S.info = v;
  else if (a === 'closeinfo') S.info = null;
  else if (a === 'ride') { S.ride = +v; S.resetScroll = true; }
  else if (a === 'back') { S.ride = -1; S.resetScroll = true; }
  else if (a === 'settings') { S.settings = true; S.msg = ''; }
  else if (a === 'closesettings') S.settings = false;
  else if (a === 'logout') { await sb.auth.signOut(); S.settings = false; S.m = null; S.rides = []; S.loadedFor = null; }
  render();
});
$app.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (e.target.id !== 'login') return;
  const f = new FormData(e.target);
  S.msg = 'Entrando…'; render();
  const { error } = await sb.auth.signInWithPassword({ email: f.get('email'), password: f.get('password') });
  if (error) { S.msg = 'No se pudo entrar: ' + error.message; render(); }
});
$app.addEventListener('change', (e) => {
  if (e.target.id === 'csvfile' && e.target.files[0]) importCsv(e.target.files[0]);
});

if (S.configured) {
  sb.auth.onAuthStateChange((ev, session) => {
    S.session = session;
    if (session) {
      if (S.loadedFor !== session.user.id) { S.loadedFor = session.user.id; load(); }
    } else { S.loading = false; render(); }
  });
} else { S.loading = false; render(); }

if (globalThis.__TEST__) globalThis.__app = { S, render, mainView };
