'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { MIDNIGHT } from '@/lib/new-year';
import { bursts, fireworks, type Burst } from './fireworks';

export interface NewYearLabels {
  title: string;
  until: string;
  units: [string, string, string, string];
  greeting: string;
  thanks: string;
  shop: string;
  deals: string;
}

const IMG = '/img/season/ny-';
const FINAL = 10;
const pad = (n: number) => String(n).padStart(2, '0');
const parts = (s: number) => [Math.floor(s / 86400), Math.floor(s / 3600) % 24, Math.floor(s / 60) % 60, s % 60];
const secondsLeft = (now: number) => Math.max(0, Math.ceil((MIDNIGHT - now) / 1000));
const clamp = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (a: number, b: number, x: number) => {
  const k = clamp((x - a) / (b - a));
  return k * k * (3 - 2 * k);
};

/** One digit that rolls when it changes. */
function Digit({ v }: { v: string }) {
  const [pair, setPair] = useState({ v, old: '' });
  if (pair.v !== v) setPair({ v, old: pair.v });
  return (
    <i>
      <b key={pair.v} className={pair.old ? 'in' : ''}>
        {pair.v}
      </b>
      {pair.old && (
        <b key={`${pair.old}-${pair.v}`} className="out">
          {pair.old}
        </b>
      )}
    </i>
  );
}

/**
 * Closing-year hero (New Year theme, Admin › Settings). Counts down to midnight on 31 December, Tanzania time; the last
 * ten seconds fill the screen, then the greeting takes over by itself, also on pages that were already open.
 * Mr UK: the zero is a gas burner that lights as 2026 becomes 2027. Skywood: 2026 sets into the sea and 2027 rises.
 * Fireworks play once, after midnight only. Nothing moves under prefers-reduced-motion or while off screen.
 */
export function NewYearHero({ brand, now, base, labels: L }: { brand: 'mruk' | 'skywood'; now: number; base: string; labels: NewYearLabels }) {
  const uk = brand === 'mruk';
  // The server's clock gives the first render; the visitor's clock takes over after mount.
  const [left, setLeft] = useState(() => secondsLeft(now));
  const [live, setLive] = useState(false);
  const [openedAfter] = useState(() => now >= MIDNIGHT);
  const box = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const router = useRouter();

  useEffect(() => {
    let id = 0;
    const tick = () => {
      const l = secondsLeft(Date.now());
      setLeft(l);
      if (l > 0) id = window.setTimeout(tick, ((MIDNIGHT - Date.now()) % 1000) + 15);
    };
    const back = () => {
      if (document.hidden) return;
      window.clearTimeout(id);
      tick();
    };
    tick();
    setLive(true);
    document.addEventListener('visibilitychange', back);
    return () => {
      window.clearTimeout(id);
      document.removeEventListener('visibilitychange', back);
    };
  }, []);

  // The header line comes from the server: fetch it again after midnight, spread out so open pages do not all ask at once.
  const over = live && !openedAfter && left === 0;
  useEffect(() => {
    if (!over) return;
    const id = window.setTimeout(() => router.refresh(), 4000 + Math.random() * 20000);
    return () => window.clearTimeout(id);
  }, [over, router]);

  useEffect(() => {
    const stage = box.current;
    const cv = canvas.current;
    const g = cv?.getContext('2d');
    if (!stage || !cv || !g) return;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const opened = Date.now();
    const start = Math.max(MIDNIGHT, opened >= MIDNIGHT ? opened + 400 : MIDNIGHT);
    const layer = (n: string) => stage.querySelector<HTMLElement>(`[data-ny="${n}"]`);
    const load = (n: string) => {
      const i = new Image();
      i.src = `${IMG}skywood-${n}.webp`;
      return i;
    };
    const art = uk ? null : { old: load('2026'), next: load('2027'), speaker: load('speaker') };
    const fw = document.createElement('canvas');
    const soft = document.createElement('canvas');
    const f = fw.getContext('2d')!;
    const s = soft.getContext('2d')!;
    let W = 0, H = 0, wide = true, x0 = 0, y0 = 0, pw = 0, ph = 0, boxX = 0, boxW = 0;
    let show: Burst[] = [];
    let raf = 0, last = 0, seen = true, timer = 0;

    const size = () => {
      W = stage.clientWidth;
      H = stage.clientHeight;
      wide = window.matchMedia('(min-width: 768px)').matches;
      const dpr = Math.min(window.devicePixelRatio || 1, wide ? 1.5 : 2);
      for (const c of [cv, fw]) {
        c.width = Math.round(W * dpr);
        c.height = Math.round(H * dpr);
      }
      soft.width = Math.ceil(W / 7);
      soft.height = Math.ceil(H / 7);
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      f.setTransform(dpr, 0, 0, dpr, 0, 0);
      // Where the picture sits: it covers its box and is anchored to the bottom (same as the CSS).
      const [iw, ih] = wide ? [2000, 1000] : [1080, 2100];
      boxW = uk && wide ? Math.min(W, 2.1 * H) : W;
      boxX = (W - boxW) / 2;
      const k = Math.max(boxW / iw, H / ih);
      pw = iw * k;
      ph = ih * k;
      x0 = boxX + (boxW - pw) / 2;
      y0 = H - ph;
      show = bursts(brand, W, H, wide);
    };

    /** Mr UK: dim, light the ring clockwise, turn the 6 into a 7, then the full 2027 picture. e = seconds since midnight. */
    const burner = (e: number) => {
      const [cx, cy, r, last7] = wide ? [0.416, 0.692, 0.09, 0.673] : [0.4, 0.743, 0.115, 0.745];
      const bx = x0 + pw * cx - boxX;
      const by = y0 + ph * cy;
      const at = `${bx}px ${by}px`;
      const ang = clamp(e / 0.45) * 360;
      const ring = layer('ring'), digit = layer('digit'), all = layer('all'), dim = layer('dim'), flash = layer('flash');
      if (!ring || !digit || !all || !dim || !flash) return;
      const mask = `conic-gradient(from 0deg at ${at}, #000 ${Math.max(0, ang - 14)}deg, transparent ${ang}deg)`;
      ring.style.opacity = e < 0 ? '0.001' : '1';
      ring.style.clipPath = `circle(${pw * r}px at ${at})`;
      ring.style.webkitMaskImage = mask;
      ring.style.maskImage = mask;
      digit.style.opacity = String(Math.max(0.001, smooth(0.25, 0.36, e)));
      digit.style.clipPath = `inset(0 0 0 ${x0 + pw * last7 - boxX}px)`;
      all.style.opacity = String(Math.max(0.001, smooth(0.4, 0.95, e)));
      dim.style.opacity = String(0.62 * smooth(-0.45, -0.1, e) * (1 - smooth(0.02, 0.35, e)));
      flash.style.opacity = e < 0 ? '0' : String(Math.exp(-e * 2.4) * clamp(e / 0.05));
      flash.style.background = `radial-gradient(circle ${pw * 0.45}px at ${bx + boxX}px ${by}px, rgba(110,175,255,.6), rgba(20,80,255,.5) 35%, transparent)`;
    };

    const sparks = (top: number, bottom: number, mirror: number) => {
      s.clearRect(0, 0, soft.width, soft.height);
      s.drawImage(fw, 0, 0, soft.width, soft.height);
      g.save();
      g.beginPath();
      g.rect(0, 0, W, top);
      g.clip();
      g.globalCompositeOperation = 'lighter';
      g.drawImage(fw, 0, 0, W, H);
      g.globalAlpha = 0.9;
      g.drawImage(soft, 0, 0, W, H);
      g.restore();
      g.save();
      g.beginPath();
      g.rect(0, top, W, bottom - top);
      g.clip();
      g.globalCompositeOperation = 'lighter';
      g.globalAlpha = 0.45;
      g.translate(0, top);
      g.scale(1, -mirror);
      g.translate(0, -top);
      g.drawImage(soft, 0, 0, W, H);
      g.restore();
    };

    /** Skywood: the sea, the year on the horizon (0 = up, 1 = under water) and the speaker on the sand. */
    const beach = (e: number, t: number) => {
      if (!art) return;
      const cx = W * (wide ? 0.655 : 0.5);
      const hz = y0 + ph * (wide ? 0.62 : 0.69);
      const sand = y0 + ph * 0.8;
      const night = 0.4 * smooth(-6, 0, e) * (1 - smooth(0.3, 1.3, e));
      if (night > 0) {
        g.fillStyle = `rgba(10,4,2,${night})`;
        g.fillRect(0, 0, W, H);
      }
      if (e > 0.25) {
        const k = Math.exp(-(e - 0.25) * 2.2) * clamp((e - 0.25) / 0.12);
        const glow = g.createRadialGradient(cx, hz, 0, cx, hz, H * (wide ? 0.62 : 0.4));
        glow.addColorStop(0, `rgba(255,170,80,${0.5 * k + 0.16})`);
        glow.addColorStop(1, 'rgba(255,120,40,0)');
        g.fillStyle = glow;
        g.fillRect(0, 0, W, hz);
      }
      if (e > 0 && !still) sparks(hz, sand, 0.33);
      const dayLeft = clamp(-e / 86400);
      const off = e < 0 ? 0.1 + 0.18 * (1 - dayLeft) + (0.9 - 0.18 * (1 - dayLeft)) * clamp((e + 5) / 4.9) : (1 - clamp((e - 0.25) / 1.6)) ** 3;
      const year = e < 0 ? art.old : art.next;
      const S = (wide ? Math.min(H * 0.42, W * 0.21) : W * 0.41) / 500;
      if (year.complete && year.naturalWidth && off < 1) {
        const y = hz + (0.035 + off * 0.77) * 500 * S - 560 * S;
        const x = cx - 700 * S;
        g.save();
        g.beginPath();
        g.rect(0, 0, W, hz);
        g.clip();
        g.drawImage(year, x, y, 1400 * S, 700 * S);
        g.restore();
        // Reflection, broken by the water: thin strips read upwards from the horizon.
        const n = Math.floor((sand - hz) / 2);
        const inv = 700 / (700 * S);
        for (let i = 0; i < n; i++) {
          const k = i / n;
          const sy = (hz - (i * 2) / 0.42 - y) * inv;
          if (sy < 8 || sy > 700) continue;
          g.globalAlpha = 0.42 * (1 - k) ** 1.3;
          g.drawImage(year, 0, sy - 7, 1400, 7, x + Math.sin(i * 0.5 + t * 2.4) * (1 + k * 9), hz + i * 2, 1400 * S, 2);
        }
        g.globalAlpha = 1;
      }
      const sp = art.speaker;
      if (sp.complete && sp.naturalWidth) {
        const w = (wide ? H * 0.36 : W * 0.46) * 1.25;
        const h = (w * sp.naturalHeight) / 1000;
        g.drawImage(sp, cx - w / 2, (wide ? H * 0.955 : Math.min(H * 0.885, H * 0.966 - 56)) - h + (w * 70) / 1000, w, h);
      }
    };

    const paint = () => {
      const t = Date.now();
      const e = (t - MIDNIGHT) / 1000;
      const u = (t - start) / 1000;
      g.clearRect(0, 0, W, H);
      const lit = !still && u > 0 && u < 32;
      if (lit) fireworks(f, show, u, brand, W, H, wide);
      else f.clearRect(0, 0, W, H);
      if (uk) {
        burner(still && e > 0 ? 9 : e);
        if (lit) sparks(y0 + ph * (wide ? 0.866 : 0.8), H, 0.5);
      } else beach(still && e > 0 ? 9 : e, still ? 0 : (t % 1e6) / 1000);
      return uk ? e > -1.2 && (e < 2 || lit) : true;
    };

    const loop = (ts: number) => {
      raf = 0;
      // Water alone needs 24 frames a second; the last seconds and the fireworks get every frame.
      const e = (Date.now() - MIDNIGHT) / 1000;
      const calm = e < -6 || Date.now() - start > 32000;
      if (!calm || ts - last > 40) {
        last = ts;
        if (!paint()) return wait();
      }
      raf = requestAnimationFrame(loop);
    };
    /** Mr UK's picture is still until just before midnight, so nothing runs until then. */
    const wait = () => {
      const ms = MIDNIGHT - 1100 - Date.now();
      if (ms > 0 && ms < 2 ** 31) timer = window.setTimeout(go, ms);
    };
    const go = () => {
      window.clearTimeout(timer);
      if (!seen || document.hidden) return;
      if (still) {
        paint();
        timer = window.setTimeout(go, 1000);
      } else if (!raf) raf = requestAnimationFrame(loop);
    };
    const stop = () => {
      cancelAnimationFrame(raf);
      raf = 0;
      window.clearTimeout(timer);
    };
    const io = new IntersectionObserver(([x]) => {
      seen = !!x?.isIntersecting;
      if (seen) go();
      else stop();
    });
    const ro = new ResizeObserver(() => {
      size();
      paint();
      go();
    });
    const vis = () => (document.hidden ? stop() : go());
    size();
    io.observe(stage);
    ro.observe(stage);
    document.addEventListener('visibilitychange', vis);
    return () => {
      stop();
      io.disconnect();
      ro.disconnect();
      document.removeEventListener('visibilitychange', vis);
    };
  }, [brand, uk]);

  const phase = left > FINAL ? 'count' : left > 0 ? 'final' : 'after';
  const picture = (name: string, extra?: { ny?: string; first?: boolean }) => (
    <picture className="ny-pic" data-ny={extra?.ny}>
      <source media="(max-width: 767px)" srcSet={`${IMG}${name}-tall.webp`} width={1080} height={2100} />
      <img src={`${IMG}${name}-wide.webp`} alt="" width={2000} height={1000} decoding={extra?.ny ? 'sync' : 'async'} fetchPriority={extra?.first ? 'high' : 'auto'} />
    </picture>
  );
  const [d, h, m] = parts(left);
  return (
    <section ref={box} className={`ny ny-${brand} ${live ? 'is-live' : ''}`} data-phase={phase} data-testid="new-year-hero" aria-labelledby="ny-title">
      <div className="ny-art" aria-hidden="true">
        {picture(uk ? `mruk-${openedAfter ? 2027 : 2026}` : 'skywood', { first: true })}
        {/* 2027 with the burner lit: fetched in the last ten minutes, or at once when the visitor's clock is already past midnight. */}
        {uk && live && left < 600 && ['ring', 'digit', 'all'].map((n) => <span key={n}>{picture('mruk-2027', { ny: n })}</span>)}
      </div>
      {uk && <span className="ny-dim" data-ny="dim" aria-hidden="true" />}
      {uk && <span className="ny-flash" data-ny="flash" aria-hidden="true" />}
      <canvas ref={canvas} className="ny-canvas" aria-hidden="true" />
      <div className="ny-copy">
        {phase === 'after' ? (
          <div key="after" className="ny-greet">
            <h1 id="ny-title">{L.greeting}</h1>
            <p className="ny-sub">{L.thanks}</p>
          </div>
        ) : (
          <>
            <h1 id="ny-title" className={phase === 'final' ? 'sr-only' : ''}>
              {L.title}
            </h1>
            {phase === 'final' ? (
              <p key={left} className="ny-big" role="timer" suppressHydrationWarning>
                {left}
              </p>
            ) : (
              <>
                <p className="ny-sub">{L.until}</p>
                <div className="ny-cd" role="timer" aria-label={`${d} ${L.units[0]}, ${h} ${L.units[1]}, ${m} ${L.units[2]}`}>
                  {parts(left).map((n, i) => (
                    <div key={L.units[i]} aria-hidden="true">
                      <span className="ny-n">
                        <Digit v={pad(n)[0]!} />
                        <Digit v={pad(n)[1]!} />
                      </span>
                      <span className="ny-l">{L.units[i]}</span>
                    </div>
                  ))}
                </div>
              </>
            )}
          </>
        )}
      </div>
      <div className="ny-cta">
        <Link href={`${base}/shop`}>{L.shop}</Link>
        <Link href={`${base}/deals`}>{L.deals}</Link>
      </div>
    </section>
  );
}
