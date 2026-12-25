// components/AdThanksPopup.tsx
// Всплывашка «спасибо за рекламу» после просмотра рекламы (не чаще раза в час).
// Стиль приложения (neu surface), центрирована, адаптивная (ModalSheet center).

import { View, Text, TouchableOpacity } from 'react-native';
import ModalSheet from './ModalSheet';
import { useTheme } from '../theme/ThemeContext';
import { useAdaptive } from '../theme/useAdaptive';
import { surface } from '../theme/neu';
import { FONTS } from '../theme/constants';
import { useT } from '../i18n';
import { useAdThanksStore } from '../store/adThanksStore';

export default function AdThanksPopup() {
  const theme = useTheme();
  const a = useAdaptive();
  const t = useT();
  const visible = useAdThanksStore((s) => s.visible);
  const dismiss = useAdThanksStore((s) => s.dismiss);

  if (!visible) return null;

  return (
    <ModalSheet
      visible={visible}
      onClose={dismiss}
      variant="center"
      blurBackdrop
      panelStyle={{
        backgroundColor: theme.surface,
        padding: a.pad,
        gap: Math.round(a.gap * 0.9),
        maxWidth: a.isDesktop ? 420 : undefined,
        alignItems: 'center',
        textAlign: 'center',
      }}
    >
      <View style={{ alignItems: 'center', gap: Math.round(a.gap * 0.6) }}>
        <Text style={{ fontSize: a.fs(20), fontFamily: FONTS.bold, color: theme.primaryText, textAlign: 'center' }}>
          {t('Thanks for watching an ad')}
        </Text>
        <Text style={{ fontSize: a.body, color: theme.secondaryText, textAlign: 'center' }}>
          {t('You will not see this message for one hour.')}
        </Text>
        <TouchableOpacity
          onPress={dismiss} accessibilityRole="button"
          style={[{ ...surface(theme, 'primary', { radius: a.radius }), backgroundColor: theme.primary },
            { paddingVertical: Math.max(10, Math.round(13 * a.scale)), paddingHorizontal: a.pad * 1.4, alignItems: 'center', marginTop: a.gap * 0.5 }]}
          hitSlop={8}
        >
          <Text style={{ color: theme.onPrimary, fontFamily: FONTS.bold, fontSize: a.body }}>{t('OK')}</Text>
        </TouchableOpacity>
      </View>
    </ModalSheet>
  );
}
