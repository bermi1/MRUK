'use client';
import { MAX_ADVANCE_TERM } from '@bt/core';
import { Fragment, useState } from 'react';
import Link from 'next/link';
import { fmt } from '@/lib/format';
import { AddButton } from '../../CartButtons';
import { HeroImage } from '../HeroImage';
import { HeroSound, HeroVideo } from '../HeroMedia';
import { fill, type HeroLabels, type HeroSlideView } from '../shared';
import { ArrowRightIcon } from '@/components/icons';

/**
 * Mr UK kinetic hero: full-bleed navy stage, product on a lit plinth with depth layers,
 * copy that rises in per slide, and segmented progress bars that double as slide tabs.
 * The progress bar's CSS animation drives auto-advance (animationend → next), so pausing
 * (hover, focus, the pause button) freezes both together; with reduced motion there is no
 * animation and therefore no auto-advance.
 */
export function MrukHero({ slides, dealsHref, labels, level = 1 }: { slides: HeroSlideView[]; dealsHref: string; labels: HeroLabels; level?: 1 | 2 }) {
  const Heading = level === 2 ? 'h2' : 'h1';
  const [i, setI] = useState(0);
  const [moved, setMoved] = useState(false);
  const [paused, setPaused] = useState(false);
  const [hover, setHover] = useState(false);
  const n = slides.length;
  const s = slides[i % Math.max(n, 1)];
  if (!s) return null;
  const go = (k: number) => {
    setMoved(true);
    setI(((k % n) + n) % n);
  };
  const words = s.title.split(/\s+/);
  // A slide with a background video behaves like a full-bleed photo slide (the image is its fallback).
  const photo = s.layout === 'photo' || !!s.video;
  return (
    <section
      className={`mu-hero ${moved ? '' : 'is-first'} ${paused || hover ? 'is-paused' : ''} ${photo ? `is-photo theme-${s.theme}` : ''} align-${s.align}`}
      aria-roledescription="carousel"
      aria-label={s.eyebrow || 'Featured'}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      onFocus={() => setHover(true)}
      onBlur={() => setHover(false)}
    >
      <div className="mu-hero-bg" aria-hidden="true">
        <span className="mu-hero-grid" />
        <span className="mu-hero-glow" />
        <span className="mu-hero-arc" />
      </div>
      {photo && (
        <div className="mu-hero-photo" key={`p${i}`}>
          <HeroImage src={s.video ? s.videoPoster || s.img : s.img} mobileSrc={s.imgMobile} alt={s.name} kind={`${s.kind} ${s.name}`} first={i === 0 && !moved} sizes="100vw" w1={1080} w2={1920} focal={s.focal} className="mu-hero-photo-img" />
          {s.video && <HeroVideo src={s.video} poster={s.videoPoster || undefined} className="mu-hero-photo-img hero-video" />}
        </div>
      )}
      <div className="wrap mu-hero-in">
        <div className="mu-hero-copy" key={`c${i}`} aria-live={paused ? 'polite' : 'off'}>
          <p className="mu-hero-eyebrow">
            <span>{String(i + 1).padStart(2, '0')}</span>
            {s.eyebrow}
          </p>
          <Heading>
            {words.map((w, k) => (
              <Fragment key={k}>
                <span className="mu-w" style={{ ['--k' as string]: k }}>
                  {w}
                </span>
                {k < words.length - 1 ? ' ' : ''}
              </Fragment>
            ))}
          </Heading>
          <p className="mu-hero-sub">{s.sub}</p>
          {s.showPrice && (
            <div className="mu-hero-price">
              <span className="mu-hero-amt">{fmt(s.price)}</span>
              {labels.perMonth && (
                <span className="mu-hero-chip">
                  {fill(labels.perMonth, { amount: fmt(s.price / MAX_ADVANCE_TERM) })} <em>{labels.withAdvance}</em>
                </span>
              )}
            </div>
          )}
          <div className="mu-hero-cta">
            <Link href={s.href} className="mu-btn mu-btn-sky">
              {s.cta || labels.shopNow} <ArrowRightIcon size={16} className="i-arrow" />
            </Link>
            {s.pid ? (
              <AddButton brand="mruk" id={s.pid} name={s.name} className="mu-btn mu-btn-ghost" label={labels.addToCart} />
            ) : (
              <Link href={dealsHref} className="mu-btn mu-btn-ghost">
                {labels.seeDeals}
              </Link>
            )}
          </div>
        </div>
        {!photo && (
        <div className="mu-hero-stage" key={`s${i}`}>
          <span className="mu-ring r1" aria-hidden="true" />
          <span className="mu-ring r2" aria-hidden="true" />
          <span className="mu-plinth" aria-hidden="true" />
          <HeroImage src={s.img} alt={s.name} kind={`${s.kind} ${s.name}`} first={i === 0 && !moved} sizes="(max-width: 767px) 70vw, 560px" w1={640} w2={1080} className="mu-hero-img" />
          <ul className="mu-specs" aria-label={s.name}>
            {s.features.slice(0, 3).map((f, k) => (
              <li key={f} style={{ ['--k' as string]: k }}>
                {f}
              </li>
            ))}
          </ul>
        </div>
        )}
      </div>
      {(n > 1 || s.audio) && (
        <div className="wrap mu-hero-ctrl">
          {n > 1 && (
          <div className="mu-tabs" role="tablist" aria-label={labels.slideN.replace('{n}', '').trim()}>
            {slides.map((x, k) => (
              <button key={k} type="button" role="tab" aria-selected={k === i} aria-label={fill(labels.slideN, { n: k + 1 })} className={k === i ? 'on' : ''} onClick={() => go(k)}>
                <span className="mu-tab-label">{x.eyebrow}</span>
                <span className="mu-tab-bar">{k === i && <span className="mu-tab-fill" key={`f${i}`} onAnimationEnd={() => go(i + 1)} />}</span>
              </button>
            ))}
          </div>
          )}
          {s.audio && <HeroSound key={`a${i}`} src={s.audio} labels={{ on: labels.musicOn, off: labels.musicOff }} className="mu-pause mu-sound" />}
          {n > 1 && (
          <button type="button" className="mu-pause" onClick={() => setPaused((p) => !p)} aria-label={paused ? labels.play : labels.pause} aria-pressed={paused}>
            {paused ? (
              <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
                <path d="M3 1.5v11l9-5.5z" fill="currentColor" />
              </svg>
            ) : (
              <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
                <path d="M3 1.5h3v11H3zM8 1.5h3v11H8z" fill="currentColor" />
              </svg>
            )}
          </button>
          )}
        </div>
      )}
    </section>
  );
}
