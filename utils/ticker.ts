// utils/ticker.ts
// Чистая логика бегущей строки (ticker-режим скорочтения).
// Вынесена из компонента, чтобы считать дистанцию/длительность без React
// и покрывать юнит-тестами: формула движения не должна «плавать» при правках.
export type TickerDirection = 'rtl' | 'ltr';

export interface TickerStartOptions {
  dir: TickerDirection;
  width: number; // ширина вьюпора (тикер-бокса), px
  textWidth: number; // ширина полного текста, px
  startPos: number; // индекс текущего слова (0-based)
  wordCount: number; // всего слов
}

/** Длительность полного проезда текста, мс. Не короче 2 с: иначе на медленных
 *  скоростях/коротких текстах проезд происходит «телепортом» за один кадр. */
export function tickerDurationMs(wordCount: number, wpm: number): number {
  const safeWords = Math.max(1, Math.round(wordCount) || 1);
  const safeWpm = Math.max(1, wpm || 1);
  return Math.max(2000, Math.round((safeWords / safeWpm) * 60000));
}

/** Начальная translateX. Текст выравнивается по позиции слова так, чтобы
 *  текущее слово стояло на своей оси при прокрутке в нужную сторону. */
export function tickerStartX({ dir, width, textWidth, startPos, wordCount }: TickerStartOptions): number {
  const span = width + textWidth;
  const clampedPos = Math.min(Math.max(0, startPos), Math.max(0, wordCount - 1));
  const fromT = clampedPos / Math.max(1, wordCount - 1);
  return dir === 'rtl' ? width - fromT * span : -fromT * span;
}

/** Конечная translateX: текст целиком уходит за край в направлении движения. */
export function tickerEndX(dir: TickerDirection, textWidth: number, width: number): number {
  return dir === 'rtl' ? -textWidth : width;
}

/** Прогресс 0..1 на момент now. Для некорректных входов возвращает 0:
 *  анимация не «прыгает в конец»/не получает NaN-позицию. */
export function tickerProgress(now: number, start: number, duration: number): number {
  if (!(duration > 0)) return 0;
  const t = (now - start) / duration;
  if (!Number.isFinite(t)) return 0;
  return Math.min(1, Math.max(0, t));
}