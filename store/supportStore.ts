// store/supportStore.ts
// Флаги окна поддержки автора (попап «Watch an ad / Donate / Not now»).
// - dontShowSupport: донат/отписка → больше не показывать (навсегда)
// - adWatchedAt: timestamp последнего просмотра рекламы → 6 год кулдаун (после 6 год можно снова, а не навсегда/на день)
// - lastShownTime: когда последний раз показывали → мін 6 год между показами
// - dismissCount: отказы («Not now») → растущее затискание 6→12→24 год (cap)
// - showsToday/lastShowDay: максимум 2 показа в сутки
// persist → AsyncStorage (как остальные сторы).
import { persist } from './createStore';

const todayKey = () => {
  const d = new Date();
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
};

interface SupportState {
  dontShowSupport: boolean;
  setDontShowSupport: (v: boolean) => void;
  adWatchedAt: number;
  markAdWatched: () => void;
  lastShownTime: number;
  markShown: () => void;
  dismissCount: number;
  incrementDismiss: () => void;
  showsToday: number;
  lastShowDay: string;
}

export const useSupportStore = persist<SupportState>(
  (set) => ({
    dontShowSupport: false,
    setDontShowSupport: (v) => set({ dontShowSupport: v }),
    adWatchedAt: 0,
    markAdWatched: () => set({ adWatchedAt: Date.now() }),
    lastShownTime: 0,
    markShown: () =>
      set((s) => {
        const t = todayKey();
        return {
          lastShownTime: Date.now(),
          lastShowDay: t,
          showsToday: s.lastShowDay === t ? (s.showsToday ?? 0) + 1 : 1,
        };
      }),
    dismissCount: 0,
    incrementDismiss: () => set((s) => ({ dismissCount: (s.dismissCount ?? 0) + 1 })),
    showsToday: 0,
    lastShowDay: '',
  }),
  { name: 'sapphire-support', legacyName: 'bookreader-support' },
);