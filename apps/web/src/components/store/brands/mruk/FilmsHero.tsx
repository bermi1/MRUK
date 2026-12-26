'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowRightIcon, MuteIcon, PauseIcon, PlayIcon, SoundIcon } from '@/components/icons';
import { primeAutoplay, videoAllowed } from '../HeroMedia';
import { PImg } from '../../PImg';

export interface Film {
  src: string;
  /** Full HD file for large screens; phones and tablets get `src`. */
  hd?: string;
  poster: string;
  label: string;
}

/**
 * Mr UK video-only hero. The lifestyle films play one after the other (each to its end, then the next,
 * then back to the first), under one calm headline. The first poster is the first paint (LCP); videos load
 * only after mount and only where motion and data allow, so slow or data-saving phones keep the photo.
 * If the browser refuses autoplay, the poster simply stays. The pause button stops the film in place.
 * Browsers only start films silently, so a film with a soundtrack (`sound`) gets a button that restarts it with
 * sound; the sound goes off again when the film leaves the screen, the tab is hidden or the season music starts.
 */
export function FilmsHero({ films, eyebrow, title, sub, primary, secondary, labels, sound, feature }: {
  films: Film[];
  eyebrow: string;
  title: string;
  sub: string;
  primary: { href: string; label: string };
  secondary: { href: string; label: string };
  labels: { pause: string; play: string };
  sound?: { on: string; off: string };
  /** Key product shown on the hero (bottom-left glass card). */
  feature?: { href: string; name: string; model: string; sub: string; img: string; price: string; kicker: string };
}) {
  const [ok, setOk] = useState(false);
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);
  const [progress, setProgress] = useState(0);
  const [loud, setLoud] = useState(false);
  const box = useRef<HTMLElement>(null);
  const refs = useRef<(HTMLVideoElement | null)[]>([]);
  const n = films.length;
  // Read only after mount (`ok`), so the server and the first client render agree.
  const large = ok && window.matchMedia('(min-width: 1024px)').matches;

  // Films load only after the page has painted (window load + idle), so the poster stays the LCP and the
  // first view is not slowed by video on mobile data.
  useEffect(() => {
    if (!videoAllowed()) return;
    let idle = 0;
    const start = () => {
      const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
      idle = w.requestIdleCallback ? w.requestIdleCallback(() => setOk(true), { timeout: 2500 }) : window.setTimeout(() => setOk(true), 1200);
    };
    if (document.readyState === 'complete') start();
    else window.addEventListener('load', start, { once: true });
    return () => {
      window.removeEventListener('load', start);
      const w = window as Window & { cancelIdleCallback?: (h: number) => void };
      if (w.cancelIdleCallback) w.cancelIdleCallback(idle);
      else window.clearTimeout(idle);
    };
  }, []);
  // The next film starts downloading only once the current one is 70% through.
  const preloadNext = progress > 0.7;

  // Start the active film from the beginning; keep the others paused and rewound.
  useEffect(() => {
    if (!ok) return;
    refs.current.forEach((v, k) => {
      if (!v) return;
      if (k === i) {
        v.currentTime = 0;
        if (!paused) v.play().catch(() => undefined);
      } else {
        v.pause();
      }
    });
    setProgress(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [i, ok]);

  useEffect(() => {
    refs.current.forEach((v) => {
      if (v) v.muted = !loud;
    });
    if (!loud) return;
    const off = () => setLoud(false);
    const hide = () => document.hidden && off();
    const music = (e: Event) => (e as CustomEvent<string>).detail === 'music' && off();
    const seen = new IntersectionObserver(([e]) => e && !e.isIntersecting && off());
    if (box.current) seen.observe(box.current);
    document.addEventListener('visibilitychange', hide);
    window.addEventListener('bt:sound', music);
    return () => {
      seen.disconnect();
      document.removeEventListener('visibilitychange', hide);
      window.removeEventListener('bt:sound', music);
    };
  }, [loud]);

  const toggleSound = () => {
    const v = refs.current[i];
    if (!v) return;
    if (loud) return setLoud(false);
    window.dispatchEvent(new CustomEvent('bt:sound', { detail: 'film' }));
    // Unmute inside the tap itself, or the browser refuses the sound; the film starts again with its song.
    v.muted = false;
    v.volume = 0.8;
    v.currentTime = 0;
    v.play().catch(() => setLoud(false));
    setPaused(false);
    setLoud(true);
  };

  const toggle = () => {
    const v = refs.current[i];
    if (!v) return setPaused((p) => !p);
    if (paused) {
      v.play().catch(() => undefined);
      setPaused(false);
    } else {
      v.pause();
      setPaused(true);
    }
  };

  const first = films[0];
  if (!first) return null;

  return (
    <section ref={box} className="mu-film mv-films" aria-label={eyebrow} data-testid="mruk-film">
      <div className="mu-film-media" aria-hidden="true">
        <img src={first.poster} alt="" className="mu-film-img" fetchPriority="high" decoding="async" width={1600} height={900} />
        {ok &&
          films.map((f, k) => (
            <video
              key={f.src}
              ref={(el) => {
                refs.current[k] = el;
                if (el && !loud) {
                  el.muted = true;
                  el.defaultMuted = true;
                  el.setAttribute('muted', '');
                }
              }}
              className={`mu-film-img mv-film-v ${k === i ? 'on' : ''}`}
              muted={!loud}
              playsInline
              loop={n === 1}
              preload={k === i ? 'auto' : k === (i + 1) % n && preloadNext ? 'auto' : 'none'}
              tabIndex={-1}
              onEnded={() => n > 1 && setI((x) => (x + 1) % n)}
              onCanPlay={(e) => k === i && !paused && !loud && primeAutoplay(e.currentTarget)}
              onTimeUpdate={(e) => k === i && setProgress(e.currentTarget.duration ? e.currentTarget.currentTime / e.currentTarget.duration : 0)}
            >
              <source src={large && f.hd ? f.hd : f.src} type="video/mp4" />
            </video>
          ))}
        <span className="mu-film-shade" />
      </div>
      <div className="wrap mu-film-in">
        <div className="mu-film-copy">
          <p className="mu-film-eyebrow">{eyebrow}</p>
          <h1>{title}</h1>
          <p className="mu-film-sub">{sub}</p>
          <div className="mu-film-cta">
            <Link href={primary.href} className="mu-btn mu-btn-sky">
              {primary.label} <ArrowRightIcon size={16} className="i-arrow" />
            </Link>
            <Link href={secondary.href} className="mu-btn mu-btn-ghost">
              {secondary.label}
            </Link>
          </div>
        </div>
        {feature && (
          <Link href={feature.href} className="mv7-hero-prod">
            <span className="mv7-hero-prod-img">
              <PImg src={feature.img} alt="" model={feature.model} sub={feature.sub} size="sm" />
            </span>
            <span className="mv7-hero-prod-t">
              <small>{feature.kicker}</small>
              {feature.name}
              <b>{feature.price}</b>
            </span>
            <ArrowRightIcon size={16} className="i-arrow" />
          </Link>
        )}
        {ok && (
          <div className="mv-film-ctrl">
            {n > 1 && (
              <div className="mv-film-tabs" role="group" aria-label={eyebrow}>
                {films.map((f, k) => (
                  <button key={f.src} type="button" aria-pressed={k === i} className={k === i ? 'on' : ''} onClick={() => setI(k)}>
                    <span className="mv-film-l">{f.label}</span>
                    <span className="mv-film-bar">
                      <span style={{ transform: `scaleX(${k === i ? progress : k < i ? 1 : 0})` }} />
                    </span>
                  </button>
                ))}
              </div>
            )}
            {sound && (
              <button type="button" className="mv-film-pause mv-film-sound" data-testid="film-sound" onClick={toggleSound}>
                {loud ? <MuteIcon size={18} strokeWidth={1.6} /> : <SoundIcon size={18} strokeWidth={1.6} />}
                {loud ? sound.off : sound.on}
              </button>
            )}
            <button type="button" className="mv-film-pause" onClick={toggle} aria-pressed={paused} aria-label={paused ? labels.play : labels.pause}>
              {paused ? <PlayIcon size={16} strokeWidth={1.6} /> : <PauseIcon size={16} strokeWidth={1.6} />}
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
