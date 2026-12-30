// Punto del mapa alimentado con la misma rejilla 5×5 que pinta la capa: sin peticiones extra.
// Filas en el mismo orden que usa el panel: viento, rachas, rumbo, temperatura, presión, nubosidad, precipitación.
const FIELDS = ['wind', 'gust', 'bearing', 'temperatureUncorrected', 'pressure', 'cloud', 'precipitation'];

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** Pesos bilineales de las cuatro celdas que rodean (lat, lon) en la malla. null fuera. */
export function cellWeights(mesh, lat, lon) {
  if (!mesh || !Array.isArray(mesh.lat) || !Array.isArray(mesh.lon)) return null;
  const n = mesh.lat.length, m = mesh.lon.length;
  if (n < 2 || m < 2 || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const eps = 1e-9;
  if (lat < mesh.lat[0] - eps || lat > mesh.lat[n - 1] + eps) return null;
  let lo = lon;
  if (lo < mesh.lon[0] - eps || lo > mesh.lon[m - 1] + eps) {
    const w = ((lo + 540) % 360) - 180;
    if (w < mesh.lon[0] - eps || w > mesh.lon[m - 1] + eps) return null;
    lo = w;
  }
  const stepA = (mesh.lat[n - 1] - mesh.lat[0]) / (n - 1);
  const stepB = (mesh.lon[m - 1] - mesh.lon[0]) / (m - 1);
  const fa = clamp((clamp(lat, mesh.lat[0], mesh.lat[n - 1]) - mesh.lat[0]) / stepA, 0, n - 1 - 1e-9);
  const fb = clamp((clamp(lo, mesh.lon[0], mesh.lon[m - 1]) - mesh.lon[0]) / stepB, 0, m - 1 - 1e-9);
  const ja = Math.floor(fa), jb = Math.floor(fb), va = fa - ja, vb = fb - jb;
  const out = [];
  for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) {
    const w = (x ? vb : 1 - vb) * (y ? va : 1 - va);
    if (w > 1e-7) out.push({ cell: (ja + y) * m + (jb + x), w });
  }
  return out;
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

function bearing(east, north) {
  if (!Number.isFinite(east) || !Number.isFinite(north)) return null;
  return Math.round(((Math.atan2(-east, -north) * 180) / Math.PI + 360) % 360) % 360;
}

/** Filas horarias del punto, interpoladas de la rejilla. null si el punto cae fuera de la malla. */
export function livePoint(pack, lat, lon, hours = 96) {
  if (!pack || !Array.isArray(pack.frames) || !pack.frames.length) return null;
  const weights = cellWeights(pack.grid, lat, lon);
  if (!weights) return null;
  const rows = [];
  for (const f of pack.frames.slice(0, hours)) {
    const east = blend(f.east, weights), north = blend(f.north, weights);
    rows.push({
      valid: f.valid,
      wind: blend(f.wind, weights),
      gust: blend(f.gust, weights),
      bearing: bearing(east, north),
      temperatureUncorrected: blend(f.temperature, weights),
      pressure: blend(f.pressure, weights),
      cloud: blend(f.cloud, weights),
      precipitation: blend(f.precipitation, weights)
    });
  }
  return { a: lat, b: lon, fields: FIELDS, rows };
}
