// Lectura del CSV de actividades de Garmin Connect (exportado en español).

export function parseCsv(text) {
  const rows = [];
  let row = [], cur = '', q = false;
  const src = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (q) {
      if (ch === '"') { if (src[i + 1] === '"') { cur += '"'; i++; } else q = false; }
      else cur += ch;
    } else if (ch === '"' && cur === '') q = true;
    else if (ch === ',') { row.push(cur); cur = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cur); cur = '';
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
    } else cur += ch;
  }
  if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
  return rows;
}

export const num = (s) => {
  if (s == null) return null;
  const t = String(s).replace(/,/g, '').trim();
  if (t === '' || t === '--') return null;
  const v = Number(t);
  return Number.isFinite(v) ? v : null;
};

const secs = (s) => {
  const m = /^(\d+):(\d+):(\d+)/.exec(s || '');
  return m ? (+m[1]) * 3600 + (+m[2]) * 60 + (+m[3]) : null;
};

const COLS = {
  tipo: 'Tipo de actividad', fecha: 'Fecha', titulo: 'Título', dist: 'Distancia', tiempo: 'Tiempo',
  fc: 'Frecuencia cardiaca media', asc: 'Ascenso total', np: 'Normalized Power® (NP®)',
  p20: 'Potencia media máxima (20 minutos)', pmed: 'Potencia media'
};

export function garminRides(text) {
  const rows = parseCsv(text);
  if (!rows.length) throw new Error('El archivo está vacío.');
  const head = rows[0].map((h) => h.trim());
  const ix = {};
  for (const k in COLS) {
    ix[k] = head.indexOf(COLS[k]);
    if (ix[k] < 0 && ['tipo', 'fecha', 'tiempo'].includes(k)) {
      throw new Error('No reconozco las columnas. Exporta el CSV de Garmin Connect con la web en español.');
    }
  }
  const get = (r, k) => (ix[k] >= 0 ? r[ix[k]] : null);
  const out = [];
  for (const r of rows.slice(1)) {
    const tipo = get(r, 'tipo') || '';
    if (!/Ciclismo/i.test(tipo)) continue;
    const fecha = (get(r, 'fecha') || '').trim();
    if (!/^\d{4}-\d\d-\d\d/.test(fecha) || +fecha.slice(0, 4) < 2005) continue;
    const dur = secs(get(r, 'tiempo'));
    if (!dur) continue;
    const started = fecha.replace(' ', 'T').slice(0, 19);
    out.push({
      id: 'garmin:' + started, source: 'garmin_csv', started_at: started,
      title: get(r, 'titulo') || null, sport: tipo, duration_s: dur,
      distance_km: num(get(r, 'dist')), ascent_m: num(get(r, 'asc')),
      np: num(get(r, 'np')), avg_power: num(get(r, 'pmed')), best20: num(get(r, 'p20')), avg_hr: num(get(r, 'fc'))
    });
  }
  return out;
}
