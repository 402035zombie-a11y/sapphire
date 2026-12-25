// store/supportStore.ts
// Флаги окна поддержки автора (попап «Watch an ad / Donate / Not now»).
// - dontShowSupport: ТІЛЬКИ після донату → назавгда без реклами
// - adFreeUntil: timestamp кінця 6-годинного ad-free нагороди після перегляду реклами
// - dismissCount/lastDismissedAt: відмова → backoff 3,15,30,45,60 хв (ростуть)
// - showsToday/lastShowDay: максимум 2 покази на добу
// persist → AsyncStorage.
import { persist } from './createStore';

const todayKey = () => {
  const d = new Date();
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
};

interface SupportState {
  dontShowSupport: boolean;
  setDontShowSupport: (v: boolean) => void;
  adFreeUntil: number;
  markAdWatched: () => void;
  dismissCount: number;
  lastDismissedAt: number;
  incrementDismiss: () => void;
  resetDismiss: () => void;
  showsToday: number;
  lastShowDay: string;
  lastShownAt: number;
  markShown: () => void;
}

export const useSupportStore = persist<SupportState>(
  (set) => ({
    dontShowSupport: false,
    setDontShowSupport: (v) => set({ dontShowSupport: v }),
    adFreeUntil: 0,
    markAdWatched: () => set({ adFreeUntil: Date.now() + 6 * 60 * 60 * 1000 }),
    dismissCount: 0,
    lastDismissedAt: 0,
    incrementDismiss: () =>
      set((s) => ({ dismissCount: (s.dismissCount ?? 0) + 1, lastDismissedAt: Date.now() })),
    resetDismiss: () => set({ dismissCount: 0, lastDismissedAt: 0 }),
    showsToday: 0,
    lastShowDay: '',
    lastShownAt: 0,
    markShown: () =>
      set((s) => {
        const t = todayKey();
        return { lastShowDay: t, showsToday: s.lastShowDay === t ? (s.showsToday ?? 0) + 1 : 1, lastShownAt: Date.now() };
      }),
  }),
  { name: 'sapphire-support', legacyName: 'bookreader-support' },
);
