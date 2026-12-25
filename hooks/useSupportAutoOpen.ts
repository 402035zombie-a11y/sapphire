// hooks/useSupportAutoOpen.ts
// Розумний таймінг показу «Поддержать автора».
//
// ПРИНЦИПИ:
//  1. Reciprocity: показ лише після цінності (глава / daily goal / 90с читання).
//  2. Peak-End: пік (кінець глави) пришвидшує показ.
//  3. Interruption cost: не раніше 90с, не під час активного читання.
//  4. Frequency capping (не бомбардувати, але й не нулити монетизацію):
//       - після ПЕРЕГЛЯДУ реклами — 6 год ad-free (нагорода; після — можна знову);
//       - після ВІДМОВИ («Not now») — backoff 3→15→30→45→60 хв (росте, cap 60; скидається після показу/нового дня);
//       - мінімум 60с після будь-якого показу (не повертаємо одразу, якщо реклама не завантажилась);
//       - максимум 2 покази на день; один показ на сесію.
//  5. Назавгда вимикаємо лише після донату (dontShowSupport).
//
//  ТАЙМІНГ ПО ЕКРАНАХ:
//   Reader: 90с читання АБО миттєво на піку (дочитана глава).
//   Training: daily goal (10 відповідей) АБО 3 хв активної роботи (і >=5 відповідей).
//   Dictionary: авто-показ вимкнено (лише ручна кнопка серця).
//
// ВАЖЛИВО: onShow тримається в ref (не в deps), щоб інлайн-колбек з вызываючого
// не перезапускав таймер на кожен рендер. Логіка мети (>=10) перевіряється в тілі
// ефекту при зміні кількості відповідей, а 3-хв таймер перезапускається на відповіді
// (активність) — так тригери реально спалахують, а не гасяться рендерами.
import { useEffect, useRef } from 'react';
import { useSupportStore } from '../store/supportStore';

export type SupportSurface = 'reader' | 'training' | 'dictionary';

const READER_MIN_TIME = 90 * 1000;
const TRAINING_MIN_TIME = 3 * 60 * 1000;
const MIN_SHOW_AFTER_MS = 60 * 1000; // не повторювати одразу після показу (навіть якщо реклама не завантажилась)

// Backoff після відмови в МИНУТАХ (росте, cap 60).
const DISMISS_MINUTES = [3, 15, 30, 45, 60];
const MAX_PER_DAY = 2;

function todayKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}
function dayKey(ts: number): string {
  const d = new Date(ts);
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
  const lastShownAt = useSupportStore((s) => s.lastShownAt ?? 0);
  const markShown = useSupportStore((s) => s.markShown);
  const resetDismiss = useSupportStore((s) => s.resetDismiss);

  // Свіжі значення без додання їх у deps (щоб не перезапускати таймер на кожен рендер).
  const onShowRef = useRef(onShow);
  const answersRef = useRef(trigger.sessionAnswers ?? 0);
  useEffect(() => { onShowRef.current = onShow; }, [onShow]);
  useEffect(() => { answersRef.current = trigger.sessionAnswers ?? 0; }, [trigger.sessionAnswers]);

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
    // 2) backoff після відмови: 3,15,30,45,60 хв (скид, якщо остання відмова — минулого дня)
    if (lastDismissedAt > 0 && dayKey(lastDismissedAt) === today) {
      const gap = dismissGapMs(dismissCount);
      if (gap > 0 && now < lastDismissedAt + gap) blockedUntil = Math.max(blockedUntil, lastDismissedAt + gap);
    }
    // 3) мінімум 60с після будь-якого показу (не одразу після неуспішної загрузки)
    if (lastShownAt > 0) blockedUntil = Math.max(blockedUntil, lastShownAt + MIN_SHOW_AFTER_MS);
    // 4) максимум 2 покази на день
    if (todayShows >= MAX_PER_DAY) {
      const tomorrow = new Date();
      tomorrow.setDate(tomorrow.getDate() + 1);
      tomorrow.setHours(0, 0, 0, 0);
      blockedUntil = Math.max(blockedUntil, tomorrow.getTime());
    }

    const show = () => {
      shownThisSession.current = true;
      onShowRef.current();
      markShown();
      resetDismiss(); // успішний показ скидає backoff відмови
    };
    const clearTimer = () => {
      if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null; }
    };

    if (blockedUntil > now) {
      timerRef.current = setTimeout(show, blockedUntil - now);
      return clearTimer;
    }

    if (trigger.surface === 'dictionary') return;

    if (trigger.surface === 'training') {
      const n = answersRef.current ?? 0;
      if (n >= 10) { show(); return; } // щоденна мета — одразу на 10-му відповіді
      const start = Date.now();
      timerRef.current = setTimeout(() => {
        const elapsedOk = Date.now() - start >= TRAINING_MIN_TIME;
        const nn = answersRef.current ?? 0;
        if ((elapsedOk && nn >= 5) || nn >= 10) show();
      }, TRAINING_MIN_TIME);
      return clearTimer;
    }

    // reader (або інший): 90с, або 1.5с на піку
    timerRef.current = setTimeout(show, trigger.peakMoment ? 1500 : READER_MIN_TIME);
    return clearTimer;
  }, [adFreeUntil, dontShowSupport, dismissCount, lastDismissedAt, showsToday, lastShowDay, lastShownAt, markShown, resetDismiss, trigger.surface, trigger.peakMoment, trigger.sessionAnswers]);
}
