// Adapta Open-Meteo (pedido desde el navegador) a la forma de paquete que ya usa la web:
// {model, latestDatasetRun, frames:[{valid, wind[25], gust[25], east[25], north[25], ...}]}
// Rejilla 5x5 como la app: 25 puntos centrados en lo que se está viendo, 16 días de horas.
export const GRID = 5;
export const CELLS = GRID * GRID; // 25 puntos, la misma rejilla que la app

/** Rejilla 5x5 centrada en (lat0, lon0) y del ancho de lo que se ve (span en grados). */
export function gridPoints(lat0 = 28.4, lon0 = -15.6, span = 6) {
  const step = Math.max(0.05, span) / (GRID - 1);
  const lat = [], lon = [];
  for (let i = 0; i < GRID; i++) for (let j = 0; j < GRID; j++) {
    const a = Math.max(-89, Math.min(89, lat0 + (i - 2) * step));
    const b = ((((lon0 + (j - 2) * step) + 540) % 360) + 360) % 360 - 180;
    lat.push(+a.toFixed(3)); lon.push(+b.toFixed(3));
  }
  return { lat, lon };
}

export const VARIABLES = [
  'wind_speed_10m', 'wind_gusts_10m', 'wind_direction_10m', 'temperature_2m',
  'precipitation', 'cloud_cover', 'snowfall', 'cape', 'pressure_msl', 'dew_point_2m',
  'relative_humidity_2m', 'apparent_temperature', 'shortwave_radiation', 'cloud_cover_low'
];

export function requestUrl(model, days = 16, grid = gridPoints()) {
  const lat = grid.lat, lon = grid.lon;
  const q = new URLSearchParams({
    latitude: lat.join(','), longitude: lon.join(','),
    hourly: VARIABLES.join(','), models: model,
    forecast_days: String(days), timeformat: 'unixtime', cell_selection: 'nearest'
  });
  return `https://api.open-meteo.com/v1/forecast?${q}`;
}

const num = v => (Number.isFinite(v) ? v : null);
const ms = kmh => (Number.isFinite(kmh) ? kmh / 3.6 : null);

/** Convierte la respuesta de Open-Meteo en el paquete que consume la web. */
export function toPack(data, model, grid = null) {
  const points = Array.isArray(data) ? data : [data];
  if (points.length !== CELLS) throw new Error('rejilla incompleta: ' + points.length);
  const times = points[0]?.hourly?.time;
  if (!Array.isArray(times) || times.length === 0) throw new Error('sin horas');
  const frames = times.map((valid, h) => {
    const frame = { valid, interpolated: false, wind: [], gust: [], east: [], north: [],
      cloud: [], pressure: [], precipitation: [], snowfall: [], cape: [],
      humidity: [], radiation: [], cloudLow: [], dew: [], apparent: [], temperature: [] };
    for (const p of points) {
      const y = p.hourly;
      const speed = num(y.wind_speed_10m?.[h]);
      const dir = num(y.wind_direction_10m?.[h]);
      frame.wind.push(speed === null ? null : Math.round(speed));
      frame.gust.push(num(y.wind_gusts_10m?.[h]));
      // u/v en m/s, como el paquete de la app (dirección desde donde sopla)
      const rad = dir === null ? null : (dir * Math.PI) / 180;
      frame.east.push(rad === null || speed === null ? null : ms(-speed * Math.sin(rad)));
      frame.north.push(rad === null || speed === null ? null : ms(-speed * Math.cos(rad)));
      frame.temperature.push(num(y.temperature_2m?.[h]));
      frame.cloud.push(num(y.cloud_cover?.[h]));
      frame.pressure.push(num(y.pressure_msl?.[h]));
      frame.precipitation.push(num(y.precipitation?.[h]));
      frame.snowfall.push(num(y.snowfall?.[h]));
      frame.cape.push(num(y.cape?.[h]));
      frame.humidity.push(num(y.relative_humidity_2m?.[h]));
      frame.radiation.push(num(y.shortwave_radiation?.[h]));
      frame.cloudLow.push(num(y.cloud_cover_low?.[h]));
      frame.dew.push(num(y.dew_point_2m?.[h]));
      frame.apparent.push(num(y.apparent_temperature?.[h]));
    }
    return frame;
  });
  // Malla para el muestreo: latitudes y longitudes únicas (5×5), no la lista de 25 celdas.
  const mesh = grid ? { lat: [...new Set(grid.lat)].sort((a, b) => a - b), lon: [...new Set(grid.lon)].sort((a, b) => a - b) } : null;
  return { format: 'windswell-open-meteo-1', model, latestDatasetRun: times[0], grid: mesh, frames };
}

/** Ola: mismo modelo marino que la app (ECMWF WAM), misma rejilla y mismos días. */
export function waveUrl(model = 'ecmwf_wam025', days = 16, grid = gridPoints()) {
  const q = new URLSearchParams({
    latitude: grid.lat.join(','), longitude: grid.lon.join(','),
    hourly: 'wave_height,wave_direction', models: model,
    forecast_days: String(days), timeformat: 'unixtime', cell_selection: 'nearest'
  });
  return `https://api.open-meteo.com/v1/forecast?${q}`;
}

/** Paquete de ola con la misma forma que el atmosférico: frames con waves[] y direction[]. */
export function toWavePack(data, model = 'ecmwf_wam025', grid = null) {
  const points = Array.isArray(data) ? data : [data];
  if (points.length !== CELLS) throw new Error('rejilla de ola incompleta: ' + points.length);
  const times = points[0]?.hourly?.time;
  if (!Array.isArray(times) || times.length === 0) throw new Error('sin horas de ola');
  const frames = times.map((valid, h) => {
    const waves = [], direction = [];
    for (const p of points) {
      const w = p.hourly.wave_height?.[h], d = p.hourly.wave_direction?.[h];
      waves.push(Number.isFinite(w) ? w : null);
      direction.push(Number.isFinite(d) ? d : null);
    }
    return { valid, waves, direction };
  });
  const mesh = grid ? { lat: [...new Set(grid.lat)].sort((a, b) => a - b), lon: [...new Set(grid.lon)].sort((a, b) => a - b) } : null;
  return { format: 'windswell-open-meteo-waves-1', model, latestDatasetRun: times[0], grid: mesh, frames };
}
