// components/BackFab.tsx
// Плавающая круглая кнопка «назад»: вместо пустого нативного хедера.
// Экономит вертикальное место, но возврат остаётся доступен в любом режиме.

import { TouchableOpacity, View, Platform } from 'react-native';
import Icon from './Icon';
import { useTheme } from '../theme/ThemeContext';
import { useAdaptive } from '../theme/useAdaptive';
import { surface } from '../theme/neu';

export default function BackFab({
  onPress,
  size,
  top,
  left,
}: {
  onPress?: () => void;
  size?: number;
  top?: number;
  left?: number;
}) {
  const theme = useTheme();
  const a = useAdaptive();
  const s = size ?? a.fab();
  const pad = Math.max(28, a.pad * 2.5); // збільшено: зовнішня тінь не обрізається (T7б) + кнопка трохи нижче/лівіше (T7а)
  const safeTop = Platform.OS === 'ios' ? 8 : 0;
  return (
    <TouchableOpacity
      onPress={onPress}
      hitSlop={10}
      accessibilityLabel="Back"
      accessibilityRole="button"
      style={[
        surface(theme, 'circle', { size: s }),
        {
          position: 'absolute',
          top: (top ?? pad) + safeTop,
          left: left ?? pad,
          zIndex: 50,
        },
      ]}
    >
      <Icon name="arrow-back" size={Math.round(s * 0.5)} color={theme.primaryText} />
      <View />
    </TouchableOpacity>
  );
}
