import { Platform } from 'react-native';

export const FONTS = {
  // в Expo по умолчанию доступен системный шрифт; кастомные подключаются через expo-font позже
  regular: Platform.select({ ios: 'System', android: 'sans-serif', default: 'normal' }),
  bold: Platform.select({ ios: 'System', android: 'sans-serif-medium', default: 'bold' }),
};

export const SIZES = {
  radius: 12,
  padding: 16,
  gap: 12,
  headerHeight: 56,
};
