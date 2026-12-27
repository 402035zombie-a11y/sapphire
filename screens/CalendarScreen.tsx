// screens/CalendarScreen.tsx
// Календар читання: місячна сітка, клітинки відображають активність (кількість сесій/день),
// тап по дню показує прогрес дня. Компактний, без bloat.
import React, { useMemo, useState } from 'react';
import { View, Text, TouchableOpacity, ScrollView, Pressable } from 'react-native';
import Screen from '../components/Screen';
import { useT } from '../i18n';
import { useTheme } from '../theme/ThemeContext';
import { useAdaptive } from '../theme/useAdaptive';
import { surface } from '../theme/neu';
import { useLibraryStore } from '../store/libraryStore';
import { useNavigation } from '@react-navigation/native';
import Icon from '../components/Icon';

const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];
const MONTHS_UA = ['Січень','Лютий','Березень','Квітень','Травень','Червень','Липень','Серпень','Вересень','Жовтень','Листопад','Грудень'];
const DOW = ['Пн','Вт','Ср','Чт','Пт','Сб','Нд']; // Mon-Sun (grid starts Monday)

function dateKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export default function CalendarScreen() {
  const t = useT();
  const theme = useTheme();
  const a = useAdaptive();
  const readingLog = useLibraryStore((s) => s.readingLog);
  const [year, setYear] = useState(() => new Date().getFullYear());
  const [month, setMonth] = useState(() => new Date().getMonth());
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const navigation = useNavigation<any>();

  const weeks = useMemo(() => {
    const first = new Date(year, month, 1);
    const startDow = (first.getDay() + 6) % 7; // Mon=0
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const cells: (Date | null)[] = [];
    for (let i = 0; i < startDow; i++) cells.push(null);
    for (let d = 1; d <= daysInMonth; d++) cells.push(new Date(year, month, d));
    while (cells.length % 7 !== 0) cells.push(null);
    const weeksArr: (Date | null)[][] = [];
    for (let i = 0; i < cells.length; i += 7) weeksArr.push(cells.slice(i, i + 7));
    return weeksArr;
  }, [year, month]);

  const maxActivity = Math.max(1, ...Object.values(readingLog));
  const todayKey = dateKey(new Date());

  const shift = (d: number) => {
    const m = month + d;
    setYear(year + Math.floor(m / 12));
    setMonth(((m % 12) + 12) % 12);
  };

  return (
    <Screen contentStyle={{ padding: a.pad }}>
      <View style={[surface(theme, 'raised', { radius: a.radius + 6 }), { flexDirection: 'row', alignItems: 'center', padding: a.pad, marginBottom: a.gap }]}>
        <TouchableOpacity onPress={() => navigation.goBack()} hitSlop={12} accessibilityLabel={t('Back')} accessibilityRole="button" style={{ marginRight: a.gap }}>
          <Icon name="arrow-back" size={a.h2} color={theme.primaryText} />
        </TouchableOpacity>
        {/* Month-switch: round ВДАВЛЕНИ (recessed, circleInset) neomorphic + pressed scale.
         На raised-контейнері рецесівні кнопки НЕ накладають тіні на батька (inward-тіні).
         ВАРТОВИЙ: НЕ робіть їх raised/convex — тоді їх зовнішні тіні стекнуться з батьківською. */}
        <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: a.gap }}>
          <Pressable onPress={() => shift(-1)} hitSlop={12} accessibilityLabel={t('Previous month')} accessibilityRole="button" style={({ pressed }) => [surface(theme, 'circleInset', { size: a.icon(40) }), { transform: [{ scale: pressed ? 0.94 : 1 }] }]}>
            <Text style={{ fontSize: a.h2, color: theme.primaryText }}>‹</Text>
          </Pressable>
          <Text style={{ fontSize: a.fs(18), fontFamily: 'bold', color: theme.primaryText }}>
            {MONTHS_UA[month]} {year}
          </Text>
          <Pressable onPress={() => shift(1)} hitSlop={12} accessibilityLabel={t('Next month')} accessibilityRole="button" style={({ pressed }) => [surface(theme, 'circleInset', { size: a.icon(40) }), { transform: [{ scale: pressed ? 0.94 : 1 }] }]}>
            <Text style={{ fontSize: a.h2, color: theme.primaryText }}>›</Text>
          </Pressable>
        </View>
      </View>
      <ScrollView showsVerticalScrollIndicator={false}>
        <View style={{ flexDirection: 'row', marginBottom: 4 }}>
          {DOW.map((d, i) => (
            <View key={i} style={{ flex: 1, alignItems: 'center' }}>
              <Text style={{ fontSize: a.small_fs, color: theme.secondaryText }}>{d}</Text>
            </View>
          ))}
        </View>
        {weeks.map((wk, wi) => (
          <View key={wi} style={{ flexDirection: 'row', marginBottom: 4 }}>
            {wk.map((d, di) => {
              // Усі клітинки (день + порожня) мають ОДНИЙ розмір/радіус/бордюр/відступ —
              // інакше виділений день (borderWidth 2) або порожня клітинка «розтягується» і ламає сітку.
              const cellBase = { flex: 1, aspectRatio: 1, margin: 2, borderRadius: a.radius - 4, borderWidth: 1, borderColor: theme.border };
              if (!d) return <View key={`e${di}`} style={cellBase} />;
              const k = dateKey(d);
              const act = readingLog[k] || 0;
              const intensity = Math.min(1, act / maxActivity);
              const bg = act === 0
                ? surface(theme, 'inset', { radius: a.radius - 4 })
                : surface(theme, 'primary', { size: Math.round(4 + intensity * 12) });
              const isToday = k === todayKey;
              const isSelected = k === selectedDay;
              return (
                <TouchableOpacity
                  key={k}
                  style={[bg, { ...cellBase, borderColor: isSelected ? theme.danger : theme.border }]}
                  onPress={() => setSelectedDay(k)}
                  accessibilityLabel={`${d.getDate()} ${MONTHS[month]}: ${act} ${t('sessions')}${isSelected ? ' (selected)' : ''}`}
                  accessibilityRole="button"
                >
                  <Text style={{ fontSize: a.small_fs, color: act > 0 ? theme.onPrimary : theme.secondaryText }}>{d.getDate()}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        ))}
        {Object.keys(readingLog).length === 0 && (
          <View style={{ marginTop: a.gap, alignItems: 'center' }}>
            <Text style={{ fontSize: a.small_fs, color: theme.secondaryText }}>
              {t('No reading yet')}
            </Text>
          </View>
        )}
      </ScrollView>
    </Screen>
  );
}