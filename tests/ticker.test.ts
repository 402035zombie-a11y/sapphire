// tests/ticker.test.ts
// Юнит-тесты чистой модели бегущей строки (ticker-режим скорочтения).
import { tickerDurationMs, tickerEndX, tickerProgress, tickerStartX } from '../utils/ticker';

describe('tickerDurationMs', () => {
  it('scales inversely with wpm', () => {
    expect(tickerDurationMs(100, 100)).toBe(60000);
    expect(tickerDurationMs(100, 200)).toBe(30000);
    expect(tickerDurationMs(100, 400)).toBe(15000);
  });

  it('scales with word count at fixed speed', () => {
    expect(tickerDurationMs(200, 200)).toBe(60000);
    expect(tickerDurationMs(50, 200)).toBe(15000);
  });

  it('never goes below 2000ms (no frame teleport)', () => {
    expect(tickerDurationMs(5, 1000)).toBe(2000);
    expect(tickerDurationMs(0, 1000)).toBe(2000);
  });

  it('guards against zero/negative wpm and word counts', () => {
    expect(tickerDurationMs(100, 0)).toBe(tickerDurationMs(100, 1));
    expect(tickerDurationMs(100, -100)).toBe(tickerDurationMs(100, 1));
    expect(Number.isFinite(tickerDurationMs(100, Number.NaN))).toBe(true);
  });
});

describe('tickerStartX', () => {
  const base = { width: 300, textWidth: 900, wordCount: 10 };

  it('starts aligned with the first word in both directions', () => {
    expect(tickerStartX({ ...base, dir: 'rtl', startPos: 0 })).toBe(300);
    expect(tickerStartX({ ...base, dir: 'ltr', startPos: 0 })).toBeCloseTo(0);
  });

  it('places the last word at the far edge in both directions', () => {
    // rtl: последнее слово совпадает с конечной точкой проезда
    expect(tickerStartX({ ...base, dir: 'rtl', startPos: 9 })).toBe(tickerEndX('rtl', 900, 300));
    // ltr: текст полностью уехал за левый край (start = -(width + textWidth))
    expect(tickerStartX({ ...base, dir: 'ltr', startPos: 9 })).toBe(-(300 + 900));
  });

  it('interpolates linearly by word index', () => {
    // span = 1200; fromT = 5 / (10 - 1) = 5/9
    expect(tickerStartX({ ...base, dir: 'rtl', startPos: 5 })).toBeCloseTo(300 - (5 / 9) * 1200, 10);
    expect(tickerStartX({ ...base, dir: 'ltr', startPos: 5 })).toBeCloseTo(-(5 / 9) * 1200, 10);
  });

  it('clamps a startPos beyond the last word instead of flipping sign', () => {
    expect(tickerStartX({ ...base, dir: 'ltr', startPos: 42 })).toBe(-1200);
    expect(tickerStartX({ ...base, dir: 'rtl', startPos: 42 })).toBe(-900);
  });

  it('handles a single word without dividing by zero', () => {
    expect(tickerStartX({ ...base, wordCount: 1, startPos: 0, dir: 'rtl' })).toBe(300);
    expect(tickerStartX({ ...base, wordCount: 1, startPos: 0, dir: 'ltr' })).toBeCloseTo(0);
  });

  it('handles zero-size measurements (layout not measured yet) without NaN', () => {
    expect(Number.isFinite(tickerStartX({ ...base, width: 0, textWidth: 0, startPos: 3, dir: 'rtl' }))).toBe(true);
  });
});

describe('tickerEndX', () => {
  it('pushes the whole text past the far edge', () => {
    expect(tickerEndX('rtl', 900, 300)).toBe(-900);
    expect(tickerEndX('ltr', 900, 300)).toBe(300);
  });
});

describe('tickerProgress', () => {
  it('is linear between start and end', () => {
    expect(tickerProgress(1500, 1000, 1000)).toBeCloseTo(0.5, 10);
    expect(tickerProgress(1000, 1000, 1000)).toBe(0);
    expect(tickerProgress(2000, 1000, 1000)).toBe(1);
  });

  it('clamps before start and after the end', () => {
    expect(tickerProgress(999, 1000, 1000)).toBe(0);
    expect(tickerProgress(100000, 1000, 1000)).toBe(1);
  });

  it('returns 0 for a non-positive duration or non-finite time', () => {
    expect(tickerProgress(5000, 1000, 0)).toBe(0);
    expect(tickerProgress(Number.NaN, 1000, 1000)).toBe(0);
    expect(tickerProgress(5000, Number.POSITIVE_INFINITY, 1000)).toBe(0);
  });
});