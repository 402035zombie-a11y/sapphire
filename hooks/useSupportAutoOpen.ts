// hooks/useSupportAutoOpen.ts
// Розумний таймінг показу «Поддержать автора».
//
// ПРИНЦИПИ:
//  1. Reciprocity (Cialdini): юзер отримує цінність ДО прохання — показ лише після
//     реальної взаємодії (прочитана глава / daily goal / 90с читання).
//  2. Peak-End (Kahneman): пік (кінець глави) пришвидшує показ.
//  3. Interruption cost: не раніше 90с, не під час активного читання.
//  4. Frequency capping (не бомбардувати, але й не нулити монетизацію):
//       - після ПЕРЕГЛЯДУ реклами — 6 год без пропозиції (потім можна знову, не навіки/на день);
//       - мін 6 год між пропозиціями;
//       - після відмови («Not now») — зростаюче затискання 6→12→24 год (cap);
//       - максимум 2 пропозиції на день.
//  5. Один показ на сесію екрана.
//
//  ТАЙМІНГ ПО ЕКРАНАХ:
//   Reader (читалка): 90с читання АБО миттєво на піку (дочитана глава).
//   Training (тренування): daily goal (10 відповідей) АБО 3 хв (і >=5 відповідей).
//   Dictionary (словник): авто-показ вимкнено (лише ручна кнопка серця).
import { useEffect, useRef } from 'react';
import { useSupportStore } from '../store/supportStore';

export type SupportSurface = 'reader' | 'training' | 'dictionary';

const READER_MIN_TIME = 90 * 1000; // 90с читання до першого показу
const TRAINING_MIN_TIME = 3 * 60 * 1000; // 3 хв тренування

// Frequency / cooldown (тюнабельно).
const POST_WATCH_COOLDOWN_MS = 6 * 60 * 60 * 1000; // 6 год після перегляду реклами
const MIN_SHOW_INTERVAL_MS = 6 * 60 * 60 * 1000; // мін 6 год між пропозиціями
const MAX_PER_DAY = 2;
const DISMISS_BASE_H = 6;
const DISMISS_MAX_H = 24;

function todayKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}
function dismissGapMs(dismissCount: number): number {
  if (dismissCount <= 0) return MIN_SHOW_INTERVAL_MS;
  const h = Math.min(DISMISS_BASE_H * Math.pow(2, dismissCount - 1), DISMISS_MAX_H);
  return h * 60 * 60 * 1000;
}

export interface SupportTriggerOptions {
  surface: SupportSurface;
  /** Чи досягнуто позитивного піку: глава дочитана / daily goal виконано */
  peakMoment?: boolean;
  /** Кількість відповідей у поточній сесії (для training) */
  sessionAnswers?: number;
}

/**
 * Хук авто-показу. Викликається на екрані; сам вирішує чи/коли показати.
 */
export function useSupportAutoOpen(
  onShow: () => void,
  trigger: SupportTriggerOptions = { surface: 'reader' },
) {
  const adWatchedAt = useSupportStore((s) => s.adWatchedAt);
  const dontShowSupport = useSupportStore((s) => s.dontShowSupport);
  const lastShownTime = useSupportStore((s) => s.lastShownTime);
  const dismissCount = useSupportStore((s) => s.dismissCount ?? 0);
  const showsToday = useSupportStore((s) => s.showsToday ?? 0);
  const lastShowDay = useSupportStore((s) => s.lastShowDay ?? '');
  const markShown = useSupportStore((s) => s.markShown);

  const shownThisSession = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    // Глобальні вимикачі
    if (dontShowSupport) return;
    // Frequency cap: один показ на сесію екрана
    if (shownThisSession.current) return;

    const now = Date.now();
    const today = todayKey();
    const todayShows = lastShowDay === today ? showsToday : 0;

    // Коли можна показати (0 = готово зараз)
    let blockedUntil = 0;
    // 1) після перегляду реклами — 6 год без пропозиції
    if (adWatchedAt > 0 && now < adWatchedAt + POST_WATCH_COOLDOWN_MS) {
      blockedUntil = adWatchedAt + POST_WATCH_COOLDOWN_MS;
    }
    // 2) мін інтервал між пропозиціями (6 год; після відмови — довше)
    const gap = dismissGapMs(dismissCount);
    if (lastShownTime > 0 && now < lastShownTime + gap) {
      blockedUntil = Math.max(blockedUntil, lastShownTime + gap);
    }
    // 3) максимум 2 пропозиції на день
    if (todayShows >= MAX_PER_DAY) {
      const tomorrow = new Date();
      tomorrow.setDate(tomorrow.getDate() + 1);
      tomorrow.setHours(0, 0, 0, 0);
      blockedUntil = Math.max(blockedUntil, tomorrow.getTime());
    }

    const show = () => {
      shownThisSession.current = true;
      onShow();
      markShown();
    };

    if (blockedUntil > now) {
      // ще не можна — відкладаємо до вільної сприри
      timerRef.current = setTimeout(show, blockedUntil - now);
      return () => {
        if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null; }
      };
    }

    if (trigger.surface === 'dictionary') {
      // Утилітарний екран — авто-показ вимкнено (лише ручна кнопка серця)
      return;
    }

    let t: ReturnType<typeof setTimeout>;
    if (trigger.surface === 'training') {
      // Тренування: daily goal (10 відповідей) АБО 3 хв (і >=5 відповідей)
      const start = Date.now();
      t = setTimeout(() => {
        const elapsedOk = Date.now() - start >= TRAINING_MIN_TIME;
        const goalDone = (trigger.sessionAnswers ?? 0) >= 10;
        if ((elapsedOk && (trigger.sessionAnswers ?? 0) >= 5) || goalDone) show();
      }, TRAINING_MIN_TIME);
    } else {
      // Reader: 90с занурення, або миттєво на піку (глава завершена)
      t = setTimeout(show, trigger.peakMoment ? 1500 : READER_MIN_TIME);
    }
    return () => {
      clearTimeout(t);
      if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null; }
    };
  }, [adWatchedAt, dontShowSupport, lastShownTime, dismissCount, showsToday, lastShowDay, onShow, markShown, trigger.surface, trigger.peakMoment, trigger.sessionAnswers]);
}