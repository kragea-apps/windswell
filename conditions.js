// Bloque de condiciones del punto: las mismas filas y nombres que la app (FIELD_NAMES de Main.java),
// rellenadas con el paquete de Open-Meteo. Lo que el paquete no trae (altura de ola) va como «—».
import { gridPoints } from './forecast-source.js';
import { cellWeights } from './point-live.mjs';

export const LABELS = [
  'Viento a 10 m', 'Altura significativa de ola', 'Temperatura del aire', 'Precipitación por hora',
  'Nubosidad', 'Nieve por hora', 'Inestabilidad (CAPE)', 'Presión al nivel del mar',
  'Giro horizontal del viento', 'Rachas a 10 m', 'Rocío', 'Humedad relativa',
  'Sensación térmica', 'Radiación solar', 'Nubes bajas'
];

const n0 = v => (Number.isFinite(v) ? Math.round(v).toString() : '—');
const n1 = v => (Number.isFinite(v) ? v.toFixed(1).replace('.', ',') : '—');

/** Índice del punto de la rejilla 5×5 más cercano a (lat, lon). */
export function nearestCell(lat, lon, grid = gridPoints()) {
  let best = 0, bestD = Infinity;
  for (let i = 0; i < grid.lat.length; i++) {
    const dLat = grid.lat[i] - lat;
    let dLon = Math.abs(grid.lon[i] - lon); if (dLon > 180) dLon = 360 - dLon;
    const d = dLat * dLat + dLon * dLon;
    if (d < bestD) { bestD = d; best = i; }
  }
  return best;
}

function blend(values, weights) {
  let sum = 0, support = 0;
  for (const { cell, w } of weights) {
    const v = values?.[cell];
    if (!Number.isFinite(v)) continue;
    sum += w * v; support += w;
  }
  return support > 0 ? sum / support : null;
}

/** Dirección del viento en grados (desde donde sopla) a partir de u/v en m/s. */
function direction(east, north) {
  if (!Number.isFinite(east) || !Number.isFinite(north)) return null;
  const deg = (Math.atan2(-east, -north) * 180) / Math.PI;
  return (deg + 360) % 360;
}

const COMPASS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSO', 'SO', 'OSO', 'O', 'ONO', 'NO', 'NNO'];
const compass = deg => (deg === null ? '—' : COMPASS[Math.round(deg / 22.5) % 16]);

/** Las 17 filas del bloque de condiciones para el punto y la hora dados. */
export function conditionRows(pack, index, lat, lon, grid = gridPoints()) {
  if (!pack || !Array.isArray(pack.frames) || !pack.frames.length) return [];
  const mesh = pack.grid ?? { lat: [...new Set(grid.lat)].sort((a, b) => a - b), lon: [...new Set(grid.lon)].sort((a, b) => a - b) };
  const weights = cellWeights(mesh, lat, lon);
  if (!weights) return [];
  const i = Math.max(0, Math.min(pack.frames.length - 1, index | 0));
  const f = pack.frames[i];
  const v = name => blend(f[name], weights);
  const east = v('east'), north = v('north');
  const dir = direction(east, north);
  const speed = v('wind');
  const rows = [
    ['Hora', new Date(f.valid * 1000).toISOString().slice(11, 16) + ' UTC'],
    ['Modelo', pack.model === 'ecmwf_ifs025' ? 'ECMWF IFS' : String(pack.model ?? '—')],
    [LABELS[0], speed == null ? '—' : n1(speed) + ' km/h ' + compass(dir)],
    [LABELS[1], Number.isFinite(v('waves')) ? n1(v('waves')) + ' m' : '—'],
    [LABELS[2], n1(v('temperature')) + ' °C'],
    [LABELS[3], n1(v('precipitation')) + ' mm'],
    [LABELS[4], n0(v('cloud')) + ' %'],
    [LABELS[5], n1(v('snowfall')) + ' cm'],
    [LABELS[6], n0(v('cape')) + ' J/kg'],
    [LABELS[7], n0(v('pressure')) + ' hPa'],
    [LABELS[8], dir === null ? '—' : n0(dir) + '°'],
    [LABELS[9], n1(v('gust')) + ' km/h'],
    [LABELS[10], n1(v('dew')) + ' °C'],
    [LABELS[11], n0(v('humidity')) + ' %'],
    [LABELS[12], n1(v('apparent')) + ' °C'],
    [LABELS[13], n0(v('radiation')) + ' W/m²'],
    [LABELS[14], n0(v('cloudLow')) + ' %']
  ];
  return rows.map(([label, value]) => ({ label, value }));
}
