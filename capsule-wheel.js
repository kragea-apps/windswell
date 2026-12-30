// Rueda de cápsula de la app, en canvas: día y hora en el centro, marcas por hora,
// números cada 3 h, arrastre con inercia y enganche a la hora entera.
const HOUR = 3600, DAY = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];

export function createWheel(canvas, { start, count, value = 0, onChange = () => {} }) {
  const ctx = canvas.getContext('2d');
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const spacing = 27;           // px por hora, como la app
  let position = value, held = false, originX = 0, originPos = 0, raf = 0, velocity = 0, lastX = 0, lastT = 0;

  const label = i => {
    const t = new Date((start + i * HOUR) * 1000);
    return { day: DAY[t.getUTCDay()] + ' ' + t.getUTCDate(), hour: String(t.getUTCHours()).padStart(2, '0') + ':00', hourNum: t.getUTCHours() };
  };

  function resize() {
    const r = canvas.getBoundingClientRect();
    canvas.width = Math.max(1, Math.round(r.width * dpr));
    canvas.height = Math.max(1, Math.round(r.height * dpr));
    draw();
  }

  function draw() {
    const w = canvas.width / dpr, h = canvas.height / dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const center = w / 2, baseY = h - 7;
    ctx.textAlign = 'center';
    ctx.font = '500 10px system-ui,sans-serif';
    let lastLabel = -1e9;
    for (let i = 0; i < count; i++) {
      const x = center + (i - position) * spacing;
      if (x < 12 || x > w - 12) continue;
      const { day, hourNum } = label(i);
      const midnight = new Date((start + i * HOUR) * 1000).getUTCHours() === 0;
      if (midnight) {
        ctx.strokeStyle = '#8fb3c4'; ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.moveTo(x, 9); ctx.lineTo(x, baseY + 2); ctx.stroke();
        const text = day;
        if (Math.abs(x - center) > 50 && x - lastLabel >= ctx.measureText(text).width + 30) {
          ctx.fillStyle = '#cfe3ec'; ctx.textAlign = 'left';
          ctx.fillText(text, Math.max(2, x), 8); ctx.textAlign = 'center';
          lastLabel = x;
        }
      } else if (hourNum % 6 === 0) {
        ctx.strokeStyle = '#5c7889'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(x, 12); ctx.lineTo(x, baseY + 2); ctx.stroke();
      }
      if (hourNum % 3 === 0 && Math.abs(x - center) > 50) {
        ctx.fillStyle = '#9fc3d0'; ctx.fillText(String(hourNum).padStart(2, '0'), x, baseY - 10);
      }
    }
    // barra y cápsula central
    ctx.fillStyle = '#456073';
    ctx.beginPath(); ctx.roundRect(12, baseY - 1.5, w - 24, 3, 1.5); ctx.fill();
    ctx.fillStyle = '#66c2d5';
    ctx.beginPath(); ctx.roundRect(12, baseY - 1.5, Math.max(1, center - 12), 3, 1.5); ctx.fill();
    const cur = label(Math.max(0, Math.min(count - 1, Math.round(position))));
    ctx.fillStyle = '#122c3a';
    ctx.beginPath(); ctx.roundRect(center - 40, 5, 80, h - 12, 12); ctx.fill();
    ctx.strokeStyle = '#3d5866'; ctx.lineWidth = 1; ctx.stroke();
    ctx.fillStyle = '#cfe3ec'; ctx.font = '500 10px system-ui,sans-serif';
    ctx.fillText(cur.day, center, 20);
    ctx.fillStyle = '#ffffff'; ctx.font = '700 14px system-ui,sans-serif';
    ctx.fillText(cur.hour, center, 39);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(center, baseY, 5, 0, Math.PI * 2); ctx.fill();
  }

  function commit(index) {
    const i = Math.max(0, Math.min(count - 1, index));
    if (i !== value) { value = i; onChange(i); }
  }

  function snap() {
    cancelAnimationFrame(raf);
    const target = Math.max(0, Math.min(count - 1, Math.round(position)));
    const step = () => {
      const delta = target - position;
      if (Math.abs(delta) < 0.02) { position = target; draw(); commit(target); return; }
      position += delta * 0.25; draw(); raf = requestAnimationFrame(step);
    };
    step();
  }

  canvas.addEventListener('pointerdown', e => {
    held = true; canvas.setPointerCapture(e.pointerId);
    originX = e.clientX; originPos = position; velocity = 0; lastX = e.clientX; lastT = performance.now();
    cancelAnimationFrame(raf);
  });
  canvas.addEventListener('pointermove', e => {
    if (!held) return;
    const now = performance.now();
    velocity = (e.clientX - lastX) / Math.max(1, now - lastT);
    lastX = e.clientX; lastT = now;
    position = Math.max(0, Math.min(count - 1, originPos - (e.clientX - originX) / spacing));
    draw(); commit(Math.round(position));
  });
  const end = () => {
    if (!held) return;
    held = false;
    position = Math.max(0, Math.min(count - 1, position - velocity * 6));
    snap();
  };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  new ResizeObserver(resize).observe(canvas);
  resize();
  return { draw, set(i) { position = i; draw(); }, get value() { return value; } };
}
