// components/ModalSheet.tsx
// Единая замена <Modal> для экранов внутри навигатора (Rule 23):
// react-native <Modal> и @gorhom/bottom-sheet НЕ рендерятся надёжно в RN-web навигаторе.
// Собственный оверлей на чистом RN (View+TouchableOpacity) — гарантированно рисуется на web.
// ModalSheet = оверлей (затемнение) + ЕДИНСТВЕННАЯ surface-панель. Дочерние компоненты
// рисуют ТОЛЬКО контент (заголовок, кнопки) — НЕ свою панель, иначе «окно-в-окне».
//
// КЛАССЫ (props) — один компонент, разные варианты без дублирования:
//   variant:  'center' (дефолт: панель по центру, maxWidth 560)
//             'sheet'  (прижата к низу/боку, как FontSettingsSheet — для десктопа справа)
//   maxWidth / maxHeight  — переопределение размеров панели
//   panelStyle            — доп. стили панели (bg, radius)
//   dismissable           — закрытие по тапу вне (дефолт true)
import React from 'react';
import { View, TouchableOpacity, Modal as RNModal } from 'react-native';
import { BlurView } from 'expo-blur';
import { useTheme } from '../theme/ThemeContext';
import { useAdaptive } from '../theme/useAdaptive';
import { surface } from '../theme/neu';

export type ModalVariant = 'center' | 'sheet';

export default function ModalSheet({
  visible,
  onClose,
  children,
  variant = 'center',
  maxWidth,
  maxHeight,
  panelStyle,
  dismissable = true,
  backdropLabel,
  blurBackdrop = true,
  // dim фону позаду модалки (затемнення). FontSettingsSheet вимикає, щоб юзер бачив текст позаду.
  dimBackdrop = true,
  allowNested = false,
  role = 'raised',
}: {
  visible: boolean;
  onClose: () => void;
  children: React.ReactNode;
  variant?: ModalVariant;
  maxWidth?: number;
  maxHeight?: number | string;
  panelStyle?: any;
  dismissable?: boolean;
  /**
   * Accessible name for the full-screen dismiss area.
   * Leave it unset (default) when the panel has its own close control: the
   * backdrop is then hidden from screen readers, so no duplicate "Close".
   * Pass it only for panels that can be dismissed by tapping outside but have
   * no close button of their own (otherwise they would get an unnamed button).
   */
  backdropLabel?: string;
  // blur фона позади модалки (без затемнения). FontSettingsSheet отключает,
  // чтобы пользователь видел изменения шрифта на заднем фоне в реальном времени.
  blurBackdrop?: boolean;
  dimBackdrop?: boolean;
  allowNested?: boolean;
  role?: 'raised' | 'inset' | 'convexConcave';
}) {
  const theme = useTheme();
  const a = useAdaptive();
  if (!visible) return null;
  const mw = maxWidth ?? Math.min(480, a.contentMaxW - a.pad * 2);
  const mh = maxHeight ?? '88%';
  const isSheet = variant === 'sheet';
  // Фон-дисмисс — отдельный фокусируемый элемент только при явном имени;
  // иначе скрываем от скринридеров (иначе был бы безымянный «button»).
  const backdropA11y: Record<string, any> = backdropLabel
    ? { accessible: true, accessibilityLabel: backdropLabel, accessibilityRole: 'button' }
    : { accessible: false, accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' };
  const overlay = (
    <View style={[{ position: 'absolute' as any, left: 0, right: 0, top: 0, bottom: 0, display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center', zIndex: 1000 }, { paddingVertical: a.pad, paddingHorizontal: a.pad }] as any}>
      {blurBackdrop && (
        <BlurView intensity={80} tint="dark" style={{ position: 'absolute' as any, left: 0, right: 0, top: 0, bottom: 0 }} />
      )}
      {dimBackdrop && (
        <View style={{ position: 'absolute' as any, left: 0, right: 0, top: 0, bottom: 0, backgroundColor: theme.backdrop }} />
      )}
      {dismissable && (
        <TouchableOpacity
          style={{ position: 'absolute' as any, left: 0, right: 0, top: 0, bottom: 0 }}
          activeOpacity={1}
          onPress={onClose}
          {...backdropA11y}
        />
      )}
      <View
        style={[
          surface(theme, role, { radius: a.radius + 4, strength: 0.85 }),
          {
            width: '100%',
            maxHeight: mh,
            padding: a.pad,
            backgroundColor: theme.surface ?? theme.neu.base,
            overflow: 'visible',
            display: 'flex',
            flexDirection: 'column',
            alignSelf: isSheet ? (a.landscape ? 'flex-end' : 'center') : 'center',
            marginBottom: isSheet ? 0 : undefined,
          },
          panelStyle,
          { maxWidth: mw, pointerEvents: 'auto' as any },
        ]}
      >
        {children}
      </View>
    </View>
  );
  return (
      <RNModal visible={visible} transparent animationType="none" statusBarTranslucent onRequestClose={dismissable ? onClose : undefined}>
        {overlay}
      </RNModal>
    );
}

