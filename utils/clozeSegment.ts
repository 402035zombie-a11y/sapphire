// utils/clozeSegment.ts
// Cloze-маскування: завжди ЦІЛЕ слово, без префіксного роздування (cat ≠ category,
// cat ≠ cats). Токен unicode-aware: літери/цифри + комбінуючі маркери (\p{M});
// апостроф/дефіс — лише всередині слова, а не роздільник. Якщо ціле слово не
// знайдено — null, і викликач показує ПОВНУ картку word → translation, а не
// хибний cloze з виділеним частком слова.
//
// Навіщо ціле слово: у стандартному cloze видаляють цілі слова (C-test/prefix
// deletion — це окремий, важчий формат із зрізаними половинами слів:
// Sigott & Köberl 1996; d-nb.info/1297189027). Залишені літери звужують відповідь
// і погіршують пізній відтворення порівняно з меншою кількістю підказок
// (Eigma, "Cloze and its traps"); для subword-токенів усі підслова маскуються
// разом (ACL 2026 AIMEMO, "Source-Text-Conditioned Cloze Generation"). Тут
// жодного prefix-extension немає: збіг — лише повний токен.

import { splitIntoSentences } from './sentenceSplitter';

export const CLOZE_PLACEHOLDER = '______';

export interface ClozeMask {
  /** Текст із пропуском замість цілого слова */
  sentence: string;
  /** Слово рівно так, як воно стоїло в реченні (регістр/апостроф збережено) */
  maskedWord: string;
  /** Позиція входу у вихідному тексті (для дебагу/тестів) */
  start: number;
  end: number;
}

export interface FallbackCard {
  /** Повна картка word → translation (без пропуску в реченні) */
  sentence: string;
  maskedWord: string;
}

// Токен слова: букви/цифри + комбінуючі маркери; апостроф/дефіс лише всередині.
// Числа з крапкою (12.5, 1.2.3) — один токен, щоб не маскувати частину числа.
// \p{M} зберігає комбінуючі знаки (cafe\u0301) в межах одного токена.
const TOKEN_SOURCE = "(?:\\d+(?:\\.\\d+)*|[\\p{L}\\p{N}\\p{M}]+(?:['\\u2019\\u2011-][\\p{L}\\p{N}\\p{M}]+)*)";

/** Нормалізація для ПОРІВНЯННЯ токенів: NFC + lower case + прибрати внутрішні апостроф/дефіс. */
export function normalizeClozeToken(raw: string): string {
  return raw
    .normalize('NFC')
    .toLowerCase()
    .normalize('NFC')
    .replace(/['\u2019\u2011-]/g, '');
}

/** Маскує перше ЦІЛЕ входження target у одному реченні. null — немає чистого входження. */
export function maskWholeWord(sentence: string, target: string): ClozeMask | null {
  if (!sentence || !target) return null;
  // Ціль із пробілом — фраза, не одне слово; часткового маскування немає.
  if (/\s/u.test(target)) return null;
  const want = normalizeClozeToken(target);
  if (!want) return null;

  const re = new RegExp(TOKEN_SOURCE, 'gu');
  let m: RegExpExecArray | null;
  while ((m = re.exec(sentence)) !== null) {
    if (normalizeClozeToken(m[0]) === want) {
      const start = m.index;
      const end = start + m[0].length;
      return {
        sentence: sentence.slice(0, start) + CLOZE_PLACEHOLDER + sentence.slice(end),
        maskedWord: m[0],
        start,
        end,
      };
    }
  }
  return null;
}

/** Маскує перше ЦІЛЕ входження target у контексті (по реченнях). null — fallback. */
export function resolveCloze(context: string, target: string): ClozeMask | null {
  if (!context) return null;
  const sentences = splitIntoSentences(context);
  const list = sentences.length > 0 ? sentences : [context];
  for (const sentence of list) {
    const mask = maskWholeWord(sentence, target);
    if (mask) return mask;
  }
  return null;
}

/** Повна картка замість cloze, коли ціле слово не можна замаскувати. */
export function buildFallbackCard(word: string, translation: string): FallbackCard {
  return { sentence: `${word} → ______`, maskedWord: translation };
}