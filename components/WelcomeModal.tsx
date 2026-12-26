// components/WelcomeModal.tsx
// Компактне вітальне вікно на першому запуску (не туторіал). Показується раз,
// потім флаг hasSeenWelcome у appStore приховує його.
import React from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import ModalSheet from './ModalSheet';
import { useT } from '../i18n';
import { useTheme } from '../theme/ThemeContext';
import { useAdaptive } from '../theme/useAdaptive';
import { surface } from '../theme/neu';

export default function WelcomeModal({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const t = useT();
  const theme = useTheme();
  const a = useAdaptive();
  return (
    <ModalSheet visible={visible} onClose={onClose} backdropLabel={t('Close')}>
      <View style={{ width: '100%', maxWidth: 440, padding: a.pad * 2, alignItems: 'center' }}>
        <Text style={{ fontSize: a.fs(22), fontFamily: 'bold', color: theme.primaryText, textAlign: 'center', marginBottom: a.gap }}>
          {t('Welcome')}
        </Text>
        <Text style={{ fontSize: a.body, color: theme.secondaryText, textAlign: 'center' }}>
          {t('WelcomeBody')}
        </Text>
        <TouchableOpacity
          style={[surface(theme, 'primary', { size: a.fab() }), { marginTop: a.gap * 2, paddingHorizontal: a.pad * 2, paddingVertical: a.pad, borderRadius: a.radius, alignItems: 'center' }]}
          onPress={onClose}
          accessibilityLabel={t('Close')}
          accessibilityRole="button"
        >
          <Text style={{ color: theme.onPrimary, fontSize: a.body, fontFamily: 'bold' }}>{t('Close')}</Text>
        </TouchableOpacity>
      </View>
    </ModalSheet>
  );
}