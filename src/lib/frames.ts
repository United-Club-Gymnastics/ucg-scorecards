// Pure: the judge's video player — speeds, stepping one frame, and the clock it shows.

/** Playback speeds offered (browsers play down to 1/16 speed). */
export const RATES = [0.1, 0.25, 0.5, 1] as const;
/** Assumed until the video's own frame rate is measured: phone video is 30 fps (or 60, which steps the same, just slower). */
export const DEFAULT_FRAME = 1 / 30;
export const JUMP_SECONDS = 2;

/**
 * The video's frame duration, from the media times of frames the browser showed while it played (requestVideoFrameCallback).
 * The median gap between consecutive frames, snapped to a common rate (24, 25, 30, 50, 60, 120, 240 fps); the default when there
 * are too few samples.
 */
export function frameDuration(mediaTimes: number[]): number {
  const gaps: number[] = [];
  for (let i = 1; i < mediaTimes.length; i++) {
    const g = mediaTimes[i] - mediaTimes[i - 1];
    if (g > 0.002 && g < 0.2) gaps.push(g);
  }
  if (gaps.length < 5) return DEFAULT_FRAME;
  gaps.sort((a, b) => a - b);
  const median = gaps[Math.floor(gaps.length / 2)];
  const fps = 1 / median;
  const common = [24, 25, 30, 50, 60, 120, 240];
  const near = common.reduce((best, f) => (Math.abs(f - fps) < Math.abs(best - fps) ? f : best), common[0]);
  // Skipped frames make gaps whole multiples of the real one: the smallest steady gap is the frame.
  return Math.abs(near - fps) / near < 0.08 ? 1 / near : median;
}

/**
 * Where to seek for one frame forward (+1) or back (−1). Seeking to a frame's start can land on the frame before it in some
 * browsers, so the target is the middle of the next frame, kept inside the video.
 */
export function stepTarget(current: number, frame: number, dir: 1 | -1, duration: number): number {
  const index = Math.floor(current / frame + 1e-6);
  const next = Math.max(0, index + dir);
  const t = (next + 0.5) * frame;
  const end = Number.isFinite(duration) && duration > 0 ? Math.max(0, duration - frame / 2) : t;
  return Math.min(Math.max(0, t), end);
}

export const clampTime = (t: number, duration: number): number =>
  Math.min(Math.max(0, t), Number.isFinite(duration) && duration > 0 ? duration : Math.max(0, t));

/** `0:03.12` with the frame within the second (long form), or `0:03`. */
export function clock(seconds: number, frame?: number): string {
  const t = Math.max(0, seconds);
  const m = Math.floor(t / 60);
  const sec = Math.floor(t % 60);
  const base = `${m}:${String(sec).padStart(2, '0')}`;
  if (!frame) return base;
  const f = Math.floor((t - Math.floor(t)) / frame + 1e-6);
  return `${base}.${String(f).padStart(2, '0')}`;
}

export const frameIndex = (t: number, frame: number): number => Math.floor(Math.max(0, t) / frame + 1e-6);

export const rateLabel = (r: number): string => `${r}×`;
