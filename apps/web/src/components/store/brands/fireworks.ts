/** Fireworks for the New Year hero, drawn as light on a canvas: every spark is a function of time, so nothing is simulated or stored per frame. */
type RGB = [number, number, number];
export interface Burst {
  t: number;
  x: number;
  y: number;
  r: number;
  c: RGB;
  /** vx, vy, twinkle phase, life. */
  p: [number, number, number, number][];
}

const WHITE: RGB = [255, 255, 255];
const LOOK = {
  mruk: { c: [[190, 222, 255], [70, 130, 255], [255, 255, 255], [96, 190, 255]] as RGB[], ember: [24, 60, 190] as RGB, drag: 2.7, fall: 0.03, trail: 0.2, life: 1.5, gap: 0.45 },
  skywood: { c: [[255, 196, 110], [255, 150, 70], [255, 226, 170], [255, 120, 54]] as RGB[], ember: [190, 64, 16] as RGB, drag: 1.9, fall: 0.05, trail: 0.75, life: 2.7, gap: 0.7 },
};
// Where they open (share of width and height): never over the greeting or the buttons.
const SPOTS = {
  mruk: { wide: [[0.13, 0.27], [0.87, 0.25], [0.2, 0.24], [0.8, 0.26], [0.115, 0.36], [0.885, 0.35]], tall: [[0.2, 0.52], [0.8, 0.55], [0.5, 0.53], [0.18, 0.57], [0.82, 0.51]] },
  skywood: { wide: [[0.56, 0.27], [0.78, 0.25], [0.67, 0.23], [0.88, 0.33], [0.5, 0.36]], tall: [[0.24, 0.36], [0.76, 0.38], [0.5, 0.34], [0.22, 0.45], [0.78, 0.47]] },
};
const clamp = (x: number) => Math.min(1, Math.max(0, x));
const mix = (a: RGB, b: RGB, k: number) => a.map((v, i) => Math.round(v + (b[i]! - v) * k)) as RGB;
const random = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

/** About 28 seconds of fireworks. */
export function bursts(brand: 'mruk' | 'skywood', W: number, H: number, wide: boolean): Burst[] {
  const L = LOOK[brand];
  const spots = SPOTS[brand][wide ? 'wide' : 'tall'];
  const rnd = random(brand === 'mruk' ? 77 : 41);
  const max = wide ? Math.min(H * 0.2, W * 0.1) : H * 0.095;
  const n = wide ? 200 : 100;
  return Array.from({ length: Math.round(27 / L.gap) }, (_, i) => {
    const [sx, sy] = spots[i % spots.length]!;
    const r = max * (i < 2 ? 1 : 0.72 + rnd() * 0.24);
    const m = wide ? 24 : 6;
    const x = Math.min(W - r - m, Math.max(r + m, (sx! + (rnd() - 0.5) * 0.03) * W));
    const y = Math.max(r + m, (sy! + (rnd() - 0.5) * 0.04) * H);
    const p = Array.from({ length: n }, (_, j): [number, number, number, number] => {
      const z = 1 - (2 * (j + 0.5)) / n;
      const a = j * 2.39996 + rnd() * 0.5;
      const v = Math.sqrt(1 - z * z) * ((r * L.drag) / 1.1) * (0.6 + rnd() * 0.5);
      return [Math.cos(a) * v, Math.sin(a) * v, rnd(), L.life * (0.7 + rnd() * 0.4)];
    });
    return { t: (brand === 'mruk' ? 0.45 : 0.75) + (i < 2 ? i * 0.22 : 0.75 + (i - 2) * L.gap), x, y, r, c: L.c[i % L.c.length]!, p };
  });
}

/** Draw every live burst at time u (seconds since the show began). */
export function fireworks(f: CanvasRenderingContext2D, list: Burst[], u0: number, brand: 'mruk' | 'skywood', W: number, H: number, wide: boolean) {
  const L = LOOK[brand];
  f.globalCompositeOperation = 'source-over';
  f.clearRect(0, 0, W, H);
  f.globalCompositeOperation = 'lighter';
  f.lineCap = 'round';
  for (const b of list) {
    const u = u0 - b.t;
    if (u < -0.45 || u > L.life * 1.1) continue;
    if (u < 0) {
      // The rocket going up.
      const k = 1 - (1 - clamp(1 + u / 0.45)) ** 2;
      const y = H * 0.6 + (b.y - H * 0.6) * k;
      const l = H * 0.07;
      const s = f.createLinearGradient(0, y, 0, y + l);
      s.addColorStop(0, `rgba(${b.c},.8)`);
      s.addColorStop(1, `rgba(${b.c},0)`);
      f.strokeStyle = s;
      f.lineWidth = wide ? 2 : 1.4;
      f.beginPath();
      f.moveTo(b.x, y);
      f.lineTo(b.x + 1, y + l);
      f.stroke();
      continue;
    }
    const young = 0.1 + 0.9 * clamp(u / 0.42);
    const at = (p: Burst['p'][number], t: number): [number, number] => {
      const d = (1 - Math.exp(-L.drag * t)) / L.drag;
      return [b.x + p[0] * d, b.y + p[1] * d + L.fall * H * t * t * (wide ? 1 : 0.55)];
    };
    for (const p of b.p) {
      const life = p[3];
      if (u > life) continue;
      const fade = young * (1 - u / life) ** 0.75 * (u > life * 0.55 ? 0.6 + 0.4 * Math.sin(u * 50 + p[2] * 60) : 1);
      const c = u < 0.12 ? mix(WHITE, b.c, u / 0.12) : mix(b.c, L.ember, clamp((u - life * 0.45) / (life * 0.55)));
      let a = at(p, Math.max(0, u - L.trail));
      for (let j = 1; j <= 5; j++) {
        const z = at(p, Math.max(0, u - L.trail * (1 - j / 5)));
        f.strokeStyle = `rgba(${c},${(fade * (j / 5) ** 1.7 * 0.9).toFixed(3)})`;
        f.lineWidth = (j > 3 ? 1.9 : 1.1) * (wide ? 1 : 0.65);
        f.beginPath();
        f.moveTo(a[0], a[1]);
        f.lineTo(z[0], z[1]);
        f.stroke();
        a = z;
      }
      f.fillStyle = `rgba(${mix(c, WHITE, 0.6)},${fade.toFixed(3)})`;
      f.fillRect(a[0] - 1, a[1] - 1, wide ? 2.4 : 1.5, wide ? 2.4 : 1.5);
    }
  }
}
