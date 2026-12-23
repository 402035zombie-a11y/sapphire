// services/rtfParser.ts
// RTF (Rich Text Format) — извлечение текста с правильным декодированием кавычек и спецсимволов.
// RTF часто содержит «умные» кавычки (\'93, \'94, \'91, \'92) и другие спецсимволы,
// которые при наивном чтении как текст превращаются в мусор. Этот парсер их декодирует.

export interface RtfParseResult {
  text: string;
  title?: string;
}

// Маппинг RTF hex-кодов (Windows-1252) в Unicode
const RTF_HEX_MAP: Record<string, string> = {
  '91': '\u2018', // left single quote
  '92': '\u2019', // right single quote
  '93': '\u201C', // left double quote
  '94': '\u201D', // right double quote
  '95': '\u2022', // bullet
  '96': '\u2013', // en dash
  '97': '\u2014', // em dash
  '99': '\u2122', // trademark
  'a0': '\u00A0', // non-breaking space
  'a9': '\u00A9', // copyright
  'ae': '\u00AE', // registered
};

export function parseRtfText(rtf: string): RtfParseResult {
  let text = '';
  let i = 0;
  const len = rtf.length;

  // Пропускаем заголовок RTF (всё до первой '{' или начала текста)
  // Ищем начало текста после заголовка
  let depth = 0;
  let inHeader = true;
  let skipGroup = false; // для пропуска групп типа {\fonttbl}, {\colortbl} и т.д.

  // Группы, которые нужно полностью пропустить
  const skipGroups = new Set(['fonttbl', 'colortbl', 'stylesheet', 'info', 'pict', 'object', 'themedata', 'datastore', 'rsidtbl']);

  while (i < len) {
    const ch = rtf[i];

    if (ch === '{') {
      depth++;
      // Проверяем, начинается ли группа с пропускаемого ключевого слова
      const next = rtf.substring(i + 1, i + 20);
      const match = next.match(/^\\(fonttbl|colortbl|stylesheet|info|pict|object|themedata|datastore|rsidtbl)/);
      if (match) {
        skipGroup = true;
      }
      i++;
      continue;
    }

    if (ch === '}') {
      depth--;
      if (skipGroup && depth === 0) {
        skipGroup = false;
      }
      i++;
      continue;
    }

    if (skipGroup) {
      i++;
      continue;
    }

    if (ch === '\\') {
      // Контрольное слово
      i++;
      if (i >= len) break;

      // Hex-код символа: \'XX
      if (rtf[i] === "'") {
        const hex = rtf.substring(i + 1, i + 3).toLowerCase();
        if (RTF_HEX_MAP[hex]) {
          text += RTF_HEX_MAP[hex];
        } else {
          // Попытка декодировать как Windows-1252
          const code = parseInt(hex, 16);
          if (!isNaN(code)) {
            text += String.fromCharCode(code);
          }
        }
        i += 3;
        continue;
      }

      // Unicode: \uN
      if (rtf[i] === 'u') {
        i++;
        let numStr = '';
        while (i < len && (rtf[i] === '-' || (rtf[i] >= '0' && rtf[i] <= '9'))) {
          numStr += rtf[i];
          i++;
        }
        // Пропускаем пробел после \uN
        if (i < len && rtf[i] === ' ') i++;
        const code = parseInt(numStr, 10);
        if (!isNaN(code)) {
          text += String.fromCharCode(code >= 0 ? code : code + 65536);
        }
        continue;
      }

      // Читаем контрольное слово
      let word = '';
      while (i < len && rtf[i] >= 'a' && rtf[i] <= 'z') {
        word += rtf[i];
        i++;
      }
      // Пропускаем числовый параметр
      let param = '';
      while (i < len && (rtf[i] === '-' || (rtf[i] >= '0' && rtf[i] <= '9'))) {
        param += rtf[i];
        i++;
      }
      // Пропускаем пробел после контрольного слова
      if (i < len && rtf[i] === ' ') i++;

      // Обработка известных контрольных слов
      if (word === 'par' || word === 'line') {
        text += '\n';
      } else if (word === 'tab') {
        text += '\t';
      } else if (word === 'emdash') {
        text += '\u2014';
      } else if (word === 'endash') {
        text += '\u2013';
      } else if (word === 'lquote') {
        text += '\u2018';
      } else if (word === 'rquote') {
        text += '\u2019';
      } else if (word === 'ldblquote') {
        text += '\u201C';
      } else if (word === 'rdblquote') {
        text += '\u201D';
      }
      // Остальные контрольные слова игнорируем
      continue;
    }

    // Обычный текст
    if (ch !== '\n' && ch !== '\r') {
      text += ch;
    }
    i++;
  }

  // Нормализация переносов строк
  text = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  // Убираем множественные пустые строки
  text = text.replace(/\n{3,}/g, '\n\n');

  return { text, title: undefined };
}