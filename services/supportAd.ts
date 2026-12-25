// services/supportAd.ts
// Обгортка показу реклами з урахуванням нагороди: якщо активен 6-годинний
// ad-free (після перегляду) — рекламу НЕ показуємо і кажемо, що вона вже безкоштовна.
import { Alert } from 'react-native';
import { useSupportStore } from '../store/supportStore';
import { tStatic } from '../i18n';
import { showSupportAd as showRawAd } from './monetization';

export async function showSupportAdGuarded(): Promise<boolean> {
  if (useSupportStore.getState().adFreeUntil > Date.now()) {
    Alert.alert(tStatic('6 hours without ads'));
    return false;
  }
  // Frequency cap: max 2 rewarded views/day (per documented intent + AdMob/UX guidance).
  if (useSupportStore.getState().showsToday >= 2) {
    Alert.alert(tStatic('No more ads today'));
    return false;
  }
  const ok = await showRawAd();
  if (ok) useSupportStore.getState().markShown(); // count the successful show once, app-wide (all callers)
  return ok;
}
