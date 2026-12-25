// TDD: pure FSRS helpers (services/fsrs.ts) — deterministic with explicit `now`
import { review, fromBox, retrievability, nextIntervalDays, type FsrsState } from '../services/fsrs';

const T0 = 1_700_000_000_000; // fixed epoch, ms
const DAY = 86_400_000;

describe('review (first learning step)', () => {
  it('creates a state and gives a short interval for "again"', () => {
    const { state, intervalDays } = review({ difficulty: 0, stability: 0, lastReview: 0 } as FsrsState, 1, T0);
    expect(state.lastReview).toBe(T0);
    expect(state.difficulty).toBe(6.5); // default 6 + 0.5
    expect(state.stability).toBe(0.4872);
    expect(intervalDays).toBe(0.5); // <1 day -> 2-hour steps
  });

  it('gives a ~4 day interval for "good" on first review', () => {
    const { intervalDays } = review({ difficulty: 0, stability: 0, lastReview: 0 } as FsrsState, 3, T0);
    expect(intervalDays).toBe(4);
  });
});

describe('review (repeated reviews)', () => {
  const seed: FsrsState = { difficulty: 7, stability: 10, lastReview: T0 - 10 * DAY };

  it('increases stability and intervals with repeated "good" grades', () => {
    const r1 = review(seed, 3, T0);
    const r2 = review(r1.state, 3, T0 + r1.intervalDays * DAY);
    const r3 = review(r2.state, 3, T0 + r1.intervalDays * DAY + r2.intervalDays * DAY);

    expect(r1.state.stability).toBeGreaterThan(seed.stability);
    expect(r2.state.stability).toBeGreaterThan(r1.state.stability);
    expect(r3.intervalDays).toBeGreaterThanOrEqual(r2.intervalDays); // округлення до 5/15 дн. може згорнути
    expect(r2.state.difficulty).toBeGreaterThan(1);
    expect(r2.state.difficulty).toBeLessThanOrEqual(10);
  });

  it('clamps difficulty to 1..10 and stability to >= 0.1 on "again"', () => {
    const hard: FsrsState = { difficulty: 9.9, stability: 20, lastReview: T0 - 30 * DAY };
    const again = review(hard, 1, T0);
    expect(again.state.difficulty).toBeGreaterThan(9.9); // harder after forgetting
    expect(again.state.stability).toBeLessThan(20); // S does not grow on failure
    expect(again.state.stability).toBeGreaterThanOrEqual(0.1);

    const easy = review({ difficulty: 1, stability: 0.1, lastReview: 0 }, 4, T0);
    expect(easy.state.difficulty).toBeGreaterThanOrEqual(1);
    expect(easy.state.stability).toBeGreaterThan(0.1);
  });

  it('intervals are positive and grow with grade on an identical state', () => {
    const base: FsrsState = { difficulty: 6, stability: 12, lastReview: T0 - 12 * DAY };
    const again = review(base, 1, T0).intervalDays;
    const good = review(base, 3, T0).intervalDays;
    const easy = review(base, 4, T0).intervalDays;
    expect(easy).toBeGreaterThan(good);
    expect(good).toBeGreaterThanOrEqual(again);
  });
});

describe('retrievability / nextIntervalDays', () => {
  it('R is 1 at last review and decays with elapsed days', () => {
    const st: FsrsState = { difficulty: 6, stability: 10, lastReview: T0 };
    expect(retrievability(st, T0)).toBeCloseTo(1, 10);
    expect(retrievability(st, T0 + 30 * DAY)).toBeLessThan(retrievability(st, T0 + 10 * DAY));
    expect(retrievability(st, T0 + 20000 * DAY)).toBeLessThan(0.05);
  });

  it('nextIntervalDays scales with stability and stays human-readable', () => {
    const low: FsrsState = { difficulty: 6, stability: 1, lastReview: T0 };
    const high: FsrsState = { difficulty: 6, stability: 100, lastReview: T0 };
    expect(nextIntervalDays(low, 3)).toBeLessThan(nextIntervalDays(high, 3));
    expect(nextIntervalDays(high, 3)).toBeGreaterThanOrEqual(30);
    // інтервал залежить лише від стабільності (grade уже застосовано в review)
    expect(nextIntervalDays(high, 3)).toBe(nextIntervalDays(high, 4));
  });
});

describe('fromBox (Leitner -> FSRS migration)', () => {
  it('maps boxes to known stabilities', () => {
    expect(fromBox(1).stability).toBe(0.5);
    expect(fromBox(3).stability).toBe(6);
    expect(fromBox(5).stability).toBe(30);
    expect(fromBox(99).stability).toBe(30); // clamps to box 5
  });

  it('makes accuracy drive difficulty and defaults to 0.8 when no history', () => {
    expect(fromBox(3, 10, 0).difficulty).toBeCloseTo(4, 5);
    expect(fromBox(3, 0, 10).difficulty).toBe(10);
    expect(fromBox(3).difficulty).toBeCloseTo(5.2, 5);
    expect(fromBox(1).lastReview).toBeGreaterThan(0);
  });
});