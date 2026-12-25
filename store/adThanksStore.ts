// store/adThanksStore.ts
// Показ «спасибо за рекламу» — не чаще раза в час (persist между запусками).
import { persist } from './createStore';

export const AD_THANKS_COOLDOWN_MS = 60 * 60 * 1000; // 1 час

interface AdThanksState {
  visible: boolean;
  lastShownAt: number;
  show: () => boolean;   // true — показали (или можно было), false — в кулдауне
  dismiss: () => void;
}

export const useAdThanksStore = persist<AdThanksState>(
  (set, get) => ({
    visible: false,
    lastShownAt: 0,
    show: () => {
      const now = Date.now();
      if (now - get().lastShownAt < AD_THANKS_COOLDOWN_MS) return false;
      set({ lastShownAt: now, visible: true });
      return true;
    },
    dismiss: () => set({ visible: false }),
  }),
  {
    name: 'sapphire-ad-thanks',
    partialize: (s) => ({ lastShownAt: s.lastShownAt }), // visible — не персистим
  },
);
