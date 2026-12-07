import { describe, expect, it } from 'vitest';
import { clampTime, clock, DEFAULT_FRAME, frameDuration, frameIndex, stepTarget } from '../../src/lib/frames';

describe('frame rate', () => {
  it('defaults to 30 fps with too few samples', () => {
    expect(frameDuration([0, 1 / 30])).toBe(DEFAULT_FRAME);
  });

  it('measures 60 fps, even with a dropped frame', () => {
    const times = [0, 1, 2, 3, 5, 6, 7, 8, 9].map((i) => i / 60);
    expect(frameDuration(times)).toBeCloseTo(1 / 60, 6);
  });

  it('snaps a slightly jittery 30 fps', () => {
    const times = [0, 0.0334, 0.0666, 0.1001, 0.1333, 0.1667, 0.2];
    expect(frameDuration(times)).toBeCloseTo(1 / 30, 6);
  });
});

describe('stepping', () => {
  const f = 1 / 30;
  it('moves to the middle of the next or previous frame', () => {
    expect(frameIndex(stepTarget(0, f, 1, 8), f)).toBe(1);
    expect(frameIndex(stepTarget(3.5 * f, f, 1, 8), f)).toBe(4);
    expect(frameIndex(stepTarget(3.5 * f, f, -1, 8), f)).toBe(2);
  });

  it('stays inside the video', () => {
    expect(stepTarget(0, f, -1, 8)).toBeCloseTo(f / 2, 6);
    expect(stepTarget(8, f, 1, 8)).toBeLessThan(8);
    expect(clampTime(-3, 8)).toBe(0);
    expect(clampTime(10, 8)).toBe(8);
    expect(clampTime(10, NaN)).toBe(10);
  });
});

describe('clock', () => {
  it('shows minutes, seconds and the frame', () => {
    expect(clock(3.5)).toBe('0:03');
    expect(clock(63.5, 1 / 30)).toBe('1:03.15');
    expect(clock(-1)).toBe('0:00');
  });
});
