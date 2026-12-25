// components/ui/Button.tsx
// Металлическая кнопка. variant: 'primary' (выпуклая залитая) | 'inset' (вдавленная).
// Заменяет style={[styles.x, surface(theme,'primary'|'inset',{...})]} + TouchableOpacity.
import React, { useState } from 'react';
import { TouchableOpacity, Text, ViewStyle, TextStyle } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { surface } from '../../theme/neu';

export default function Button({
  label,
  onPress,
  variant = 'primary',
  size,
  radius,
  style,
  textStyle,
  disabled,
}: {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'inset';
  size?: number;
  radius?: number;
  style?: ViewStyle;
  textStyle?: TextStyle;
  disabled?: boolean;
}) {
  const theme = useTheme();
  const [pressed, setPressed] = useState(false);
  const role = variant === 'primary' ? 'primary' : 'inset';
  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={disabled}
      // activeOpacity=1: при нажатии не гасим вью — тень (boxShadow/elevation) остаётся.
      activeOpacity={1}
      onPressIn={() => setPressed(true)}
      onPressOut={() => setPressed(false)}
      style={[
        surface(theme, role, { size, radius: radius ?? 12 }),
        { alignItems: 'center', justifyContent: 'center' },
        // pressed-стейлл без гашения тени: лёгкий sink + сохраняем surface (тень)
        pressed && { transform: [{ scale: 0.98 }], shadowOpacity: 1 },
        style,
      ]}
    >
      <Text style={[{ color: variant === 'primary' ? theme.primaryText : theme.primaryText, fontFamily: 'System', fontWeight: '700' }, textStyle]}>
        {label}
      </Text>
    </TouchableOpacity>
  );
}
