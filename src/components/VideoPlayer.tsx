// The judge's video player: play/pause, one frame back or forward, ±2 s, speeds down to 0.1×, a scrubber and loop. Big touch
// targets for a tablet; on a laptop Space plays/pauses, ← → step a frame, Shift+← → jump 2 s (while the player has focus).
// The frame length is measured from the frames the browser shows while it plays (requestVideoFrameCallback), else 1/30 s.
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { clampTime, clock, DEFAULT_FRAME, frameDuration, frameIndex, JUMP_SECONDS, RATES, rateLabel, stepTarget } from '../lib/frames';
import './video-player.css';

type FrameVideo = HTMLVideoElement & {
  requestVideoFrameCallback?: (cb: (now: number, meta: { mediaTime: number }) => void) => number;
  cancelVideoFrameCallback?: (id: number) => void;
};

export default function VideoPlayer({ src, title, onPlay }: { src: string; title: string; onPlay?: () => void }) {
  const video = useRef<FrameVideo>(null);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(NaN);
  const [playing, setPlaying] = useState(false);
  const [rate, setRate] = useState(1);
  const [loop, setLoop] = useState(false);
  const [frame, setFrame] = useState(DEFAULT_FRAME);
  const [failed, setFailed] = useState(false);
  const samples = useRef<number[]>([]);
  const played = useRef(false);
  const speedId = useId();

  // Follow every frame shown (smooth clock while playing and after each seek), measuring the frame length on the way.
  useEffect(() => {
    const v = video.current;
    if (!v?.requestVideoFrameCallback) return;
    let id = 0;
    const tick = (_: number, meta: { mediaTime: number }) => {
      setTime(meta.mediaTime);
      if (!v.paused) {
        const s = samples.current;
        s.push(meta.mediaTime);
        if (s.length > 40) s.shift();
        if (s.length % 10 === 0) setFrame(frameDuration(s));
      }
      id = v.requestVideoFrameCallback!(tick);
    };
    id = v.requestVideoFrameCallback(tick);
    return () => v.cancelVideoFrameCallback?.(id);
  }, [src]);

  const v = () => video.current;
  const pause = () => { const el = v(); if (el && !el.paused) el.pause(); };
  const toggle = () => {
    const el = v();
    if (!el) return;
    if (el.paused) {
      if (el.ended || el.currentTime >= el.duration - 0.01) el.currentTime = 0;
      void el.play().catch(() => setFailed(true));
    } else el.pause();
  };
  const seek = (t: number) => { const el = v(); if (el) { el.currentTime = clampTime(t, el.duration); setTime(el.currentTime); } };
  const step = (dir: 1 | -1) => { pause(); const el = v(); if (el) seek(stepTarget(el.currentTime, frame, dir, el.duration)); };
  const jump = (dir: 1 | -1) => { const el = v(); if (el) seek(el.currentTime + dir * JUMP_SECONDS); };
  const pickRate = (r: number) => { setRate(r); const el = v(); if (el) { el.playbackRate = r; el.defaultPlaybackRate = r; } };

  function onKey(e: KeyboardEvent) {
    if (e.target instanceof HTMLInputElement) return; // the scrubber has its own keys
    if (e.key === ' ' || e.key === 'k') { e.preventDefault(); toggle(); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); if (e.shiftKey) jump(-1); else step(-1); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); if (e.shiftKey) jump(1); else step(1); }
  }

  if (failed) {
    return (
      <div className="vp vp-failed" role="alert">
        <p><b>This browser can’t play {title}.</b> iPhone videos (HEVC) play in Safari and on Macs; try another device, or download it.</p>
        <a className="btn ghost" href={src} target="_blank" rel="noreferrer">Download the video</a>
      </div>
    );
  }

  return (
    <div className="vp" tabIndex={0} onKeyDown={onKey} aria-label={`Video player: ${title}`} role="group">
      <div className="vp-stage">
        <video
          ref={video}
          // `#t=0.001` makes iPhones and iPads show the first frame before Play.
          src={`${src}#t=0.001`}
          className="vp-video"
          playsInline
          preload="auto"
          loop={loop}
          onClick={toggle}
          onPlay={() => { setPlaying(true); if (!played.current) { played.current = true; onPlay?.(); } }}
          onPause={() => setPlaying(false)}
          onEnded={() => setPlaying(false)}
          onTimeUpdate={(e) => { if (!(e.currentTarget as FrameVideo).requestVideoFrameCallback) setTime(e.currentTarget.currentTime); }}
          onSeeked={(e) => setTime(e.currentTarget.currentTime)}
          onLoadedMetadata={(e) => { setDuration(e.currentTarget.duration); e.currentTarget.playbackRate = rate; }}
          onDurationChange={(e) => setDuration(e.currentTarget.duration)}
          onError={() => setFailed(true)}
        />
        <div className="vp-clock" aria-live="off">{clock(time)} · frame {frameIndex(time, frame)} · {rateLabel(rate)}</div>
      </div>

      <div className="vp-scrub">
        <span>{clock(time)}</span>
        <input
          type="range" min={0} max={Number.isFinite(duration) ? duration : 0} step={frame} value={Math.min(time, Number.isFinite(duration) ? duration : time)}
          onChange={(e) => { pause(); seek(Number(e.target.value)); }} aria-label="Position in the video" disabled={!Number.isFinite(duration)}
        />
        <span>{Number.isFinite(duration) ? clock(duration) : '–:––'}</span>
      </div>

      <div className="vp-controls">
        <button type="button" className="vp-btn" onClick={() => jump(-1)} aria-label="Back 2 seconds">−2s</button>
        <button type="button" className="vp-btn vp-frame" onClick={() => step(-1)} aria-label="Back one frame">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m15 5-7 7 7 7" /></svg>
          <span>1 frame</span>
        </button>
        <button type="button" className="vp-btn vp-play" onClick={toggle} aria-label={playing ? 'Pause' : 'Play'}>
          {playing
            ? <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true"><path d="M8 5v14" /><path d="M16 5v14" /></svg>
            : <svg width="30" height="30" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true"><path d="M7 4v16l13-8z" /></svg>}
        </button>
        <button type="button" className="vp-btn vp-frame" onClick={() => step(1)} aria-label="Forward one frame">
          <span>1 frame</span>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 5 7 7-7 7" /></svg>
        </button>
        <button type="button" className="vp-btn" onClick={() => jump(1)} aria-label="Forward 2 seconds">+2s</button>
        <div className="vp-speed" role="group" aria-labelledby={speedId}>
          <span id={speedId} className="vp-speed-l">Video speed</span>
          <div className="vp-rates">
            {RATES.map((r) => (
              <button key={r} type="button" className="vp-rate" aria-pressed={rate === r} onClick={() => pickRate(r)}>{rateLabel(r)}</button>
            ))}
          </div>
        </div>
        <button type="button" className="vp-rate vp-loop" aria-pressed={loop} onClick={() => setLoop((l) => !l)}>Loop</button>
      </div>
      <p className="vp-hint">Tap the video to play or pause. The “1 frame” buttons pause the video and move one frame back or forward. On a laptop: Space, ← and →.</p>
    </div>
  );
}
