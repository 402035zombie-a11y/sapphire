// theme/ThemeContext.tsx
// Провайдер активной палитры. Читает theme из settingsStore и отдаёт THEMES[mode].
import React, { createContext, useContext, useMemo } from 'react';
import { useSettingsStore } from '../store/settingsStore';
import { THEMES, ThemeMode, ThemePalette } from './themes';

const ThemeContext = createContext<ThemePalette>(THEMES.night);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const mode = useSettingsStore((s) => s.theme) as ThemeMode;
  // ВАЖЛИО (баг теней): НЕ повертай стабільний THEMES[mode] як ref.
  // При day→blackout→day об'єкт THEMES.day той самий, тож споживачі з
  // useMemo([..., theme]) не перераховують стилі і кнопки «застигають» плоскими
  // (flat) до ремунта вікна. Тому тут свіжий об'єкт на КОЖНУ зміну режиму →
  // усі споживачі (включно з постійними вкладками) перерендерються й перерахують
  // стилі. useMemo залежить лише від mode → не фризить (не пер-рендер).
  // Не робіть flat=true для day/night і не кешуйте палиту на рівні модуля.
  const palette = useMemo<ThemePalette>(() => ({ ...(THEMES[mode] ?? THEMES.night) }), [mode]);
  return <ThemeContext.Provider value={palette}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemePalette {
  return useContext(ThemeContext);
}
