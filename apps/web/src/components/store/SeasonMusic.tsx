'use client';
import { useEffect, useRef, useState } from 'react';

/** Public-domain recordings; sources in public/audio/CREDITS.md. */
const TRACKS = ['/audio/jingle-bells.mp3', '/audio/we-wish-you.mp3'];

/**
 * Christmas music, theme on only. Never starts by itself and downloads nothing until tapped; the two songs take
 * turns, keep playing between pages, and stop when the visitor leaves the tab.
 */
export function SeasonMusic({ play, stop }: { play: string; stop: string }) {
  const audio = useRef<HTMLAudioElement>(null);
  const track = useRef(0);
  const [on, setOn] = useState(false);

  useEffect(() => {
    const hide = () => document.hidden && audio.current?.pause();
    // One sound at a time: the hero film's sound stops the songs (and the other way round, below).
    const film = (e: Event) => (e as CustomEvent<string>).detail !== 'music' && audio.current?.pause();
    document.addEventListener('visibilitychange', hide);
    window.addEventListener('bt:sound', film);
    return () => {
      document.removeEventListener('visibilitychange', hide);
      window.removeEventListener('bt:sound', film);
    };
  }, []);

  const start = (i: number) => {
    const a = audio.current;
    if (!a) return;
    if (track.current !== i || !a.getAttribute('src')) {
      track.current = i;
      a.src = TRACKS[i]!;
    }
    a.volume = 0.5;
    window.dispatchEvent(new CustomEvent('bt:sound', { detail: 'music' }));
    a.play().catch(() => setOn(false));
  };

  return (
    <>
      <audio ref={audio} preload="none" onPlay={() => setOn(true)} onPause={() => setOn(false)} onEnded={() => start((track.current + 1) % TRACKS.length)} />
      <button type="button" className={`xm-music ${on ? 'is-on' : ''}`} data-testid="season-music" onClick={() => (on ? audio.current?.pause() : start(track.current))}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          {on ? <path d="M8 5v14M16 5v14" /> : <path d="M9 18V5l11-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0ZM20 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z" />}
        </svg>
        <span>{on ? stop : play}</span>
      </button>
    </>
  );
}
