// components/ui/IconButton.tsx
// Металлическая кнопка с иконкой. Заменяет дубли
// <TouchableOpacity style={[surface(theme, 'circle'|'inset'|'primary', {size}), ...]}><Icon .../></TouchableOpacity>.
// variant: 'circle' (выпуклая круглая) | 'inset' (вдавленная) | 'primary' (залитая accent).
import { useState } from 'react';
import { TouchableOpacity, ViewStyle } from 'react-native';
import Icon, { IconName } from '../Icon';
import { useTheme } from '../../theme/ThemeContext';
import { useAdaptive } from '../../theme/useAdaptive';
import { surface } from '../../theme/neu';

export default function IconButton({
  icon,
  onPress,
  variant = 'circle',
  size,
  color,
  hitSlop = 8,
  style,
  accessibilityLabel,
}: {
  icon: IconName;
  onPress: () => void;
  variant?: 'circle' | 'inset' | 'primary';
  size?: number;
  color?: string;
  hitSlop?: number;
  style?: ViewStyle;
  accessibilityLabel?: string;
}) {
  const theme = useTheme();
  const a = useAdaptive();
  const [pressed, setPressed] = useState(false);
  const s = size ?? a.fab();
  const role = variant === 'primary' ? 'primary' : variant === 'inset' ? 'inset' : 'circle';
  const iconColor =
    color ?? (variant === 'primary' ? theme.onPrimary : theme.primaryText);
  return (
    <TouchableOpacity
      onPress={onPress}
      hitSlop={hitSlop}
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
      // activeOpacity=1: при нажатии не гасим вью — тень остаётся.
      activeOpacity={1}
      onPressIn={() => setPressed(true)}
      onPressOut={() => setPressed(false)}
      style={[
        surface(theme, role, { size: s }),
        { padding: 0 },
        // pressed-стейлл без гашения тени: лёгкий sink + сохраняем surface (тень)
        pressed && { transform: [{ scale: 0.96 }], shadowOpacity: 1 },
        style,
      ]}
    >
      <Icon name={icon} size={Math.round(s * 0.5)} color={iconColor} />
    </TouchableOpacity>
  );
}
