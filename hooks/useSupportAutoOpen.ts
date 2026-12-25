// hooks/useSupportAutoOpen.ts
// Розумний таймінг показу «Поддержать автора».
//
// ПРИНЦИПИ:
//  1. Reciprocity: показ лише після цінності (глава / daily goal / 90с читання).
//  2. Peak-End: пік (кінець глави) пришвидшує показ.
//  3. Interruption cost: не раніше 90с, не під час активного читання.
//  4. Frequency capping (не бомбардувати, але й не нулити монетизацію):
//       - після ПЕРЕГЛЯДУ реклами — 6 год ad-free (нагорода; після — можна знову);
//       - після ВІДМОВИ («Not now») — backoff 3→15→30→45→60 хв (росте, cap 60);
//       - максимум 2 покази на день; один показ на сесію.
//  5. Назавгда вимикаємо лише після донату (dontShowSupport).
//
//  ТАЙМІНГ ПО ЕКРАНАХ:
//   Reader: 90с читання АБО миттєво на піку (дочитана глава).
//   Training: daily goal (10) АБО 3 хв (і >=5 відповідей).
//   Dictionary: авто-показ вимкнено (лише ручна кнопка серця).
import { useEffect, useRef } from 'react';
import { useSupportStore } from '../store/supportStore';

export type SupportSurface = 'reader' | 'training' | 'dictionary';

const READER_MIN_TIME = 90 * 1000;
const TRAINING_MIN_TIME = 3 * 60 * 1000;

// Backoff після відмови в МИНУТАХ (росте, cap 60).
const DISMISS_MINUTES = [3, 15, 30, 45, 60];
const MAX_PER_DAY = 2;

function todayKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}
function dismissGapMs(dismissCount: number): number {
  if (dismissCount <= 0) return 0;
  const m = DISMISS_MINUTES[Math.min(dismissCount - 1, DISMISS_MINUTES.length - 1)];
  return m * 60 * 1000;
}

export interface SupportTriggerOptions {
  surface: SupportSurface;
  peakMoment?: boolean;
  sessionAnswers?: number;
}

export function useSupportAutoOpen(
  onShow: () => void,
  trigger: SupportTriggerOptions = { surface: 'reader' },
) {
  const adFreeUntil = useSupportStore((s) => s.adFreeUntil);
  const dontShowSupport = useSupportStore((s) => s.dontShowSupport);
  const dismissCount = useSupportStore((s) => s.dismissCount ?? 0);
  const lastDismissedAt = useSupportStore((s) => s.lastDismissedAt ?? 0);
  const showsToday = useSupportStore((s) => s.showsToday ?? 0);
  const lastShowDay = useSupportStore((s) => s.lastShowDay ?? '');
  const markShown = useSupportStore((s) => s.markShown);

  const shownThisSession = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (dontShowSupport) return;
    if (shownThisSession.current) return;

    const now = Date.now();
    const today = todayKey();
    const todayShows = lastShowDay === today ? showsToday : 0;

    let blockedUntil = 0;
    // 1) 6h ad-free після перегляду реклами (нагорода)
    if (adFreeUntil > now) blockedUntil = adFreeUntil;
    // 2) backoff після відмови: 3,15,30,45,60 хв
    if (lastDismissedAt > 0) {
      const gap = dismissGapMs(dismissCount);
      if (gap > 0 && now < lastDismissedAt + gap) blockedUntil = Math.max(blockedUntil, lastDismissedAt + gap);
    }
    // 3) максимум 2 покази на день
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
      timerRef.current = setTimeout(show, blockedUntil - now);
      return () => {
        if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null; }
      };
    }

    if (trigger.surface === 'dictionary') return;

    let t: ReturnType<typeof setTimeout>;
    if (trigger.surface === 'training') {
      const start = Date.now();
      t = setTimeout(() => {
        const elapsedOk = Date.now() - start >= TRAINING_MIN_TIME;
        const goalDone = (trigger.sessionAnswers ?? 0) >= 10;
        if ((elapsedOk && (trigger.sessionAnswers ?? 0) >= 5) || goalDone) show();
      }, TRAINING_MIN_TIME);
    } else {
      t = setTimeout(show, trigger.peakMoment ? 1500 : READER_MIN_TIME);
    }
    return () => {
      clearTimeout(t);
      if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null; }
    };
  }, [adFreeUntil, dontShowSupport, dismissCount, lastDismissedAt, showsToday, lastShowDay, onShow, markShown, trigger.surface, trigger.peakMoment, trigger.sessionAnswers]);
}
