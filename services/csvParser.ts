/**
 * csvParser.ts — dependency-free CSV parser (RFC 4180 flavour) + dictionary column mapper.
 *
 * WHY: Dictionary bulk import accepts .csv in addition to the existing JSON/Anki paths.
 * The parser is pure (no IO, no React) so it can be tested with plain jest fixtures.
 *
 * CSV RULES IMPLEMENTED:
 *  - Fields may be quoted with "; quoted commas, semicolons, tabs and newlines are data.
 *  - A doubled quote inside a quoted field is an escaped quote ("" -> ").
 *  - CRLF, LF and lone CR are record separators outside quotes; newlines inside quotes
 *    are preserved verbatim (CRLF stays CRLF).
 *  - A leading UTF-8 BOM (U+FEFF) is stripped.
 *  - Blank lines (a single empty/whitespace-only cell) are skipped by default; rows with
 *    delimiters but empty cells are kept, because their shape may matter.
 *  - Delimiter auto-detection looks at the first record outside quotes and picks the
 *    delimiter with the most occurrences (comma > semicolon > tab on ties); default comma.
 *  - Header detection is automatic when the first row contains a known header token
 *    (word/term/lemma/front/translation/definition/...); override with hasHeader.
 *
 * LIMITATIONS (documented, not hidden): an unterminated quote is tolerated by consuming
 * the rest of the input; a data cell that is literally "word" + a header-like second
 * column can be misread as a header — pass hasHeader:false in that case.
 */

export interface CsvParseOptions {
  /** Field delimiter. Defaults to auto-detection (comma/semicolon/tab). */
  delimiter?: string;
  /** true = first row is a header, false = no header, 'auto' = sniff (default). */
  hasHeader?: boolean | 'auto';
  /** Quote character, must be a single character. Defaults to ". */
  quote?: string;
  /** Skip blank single-cell lines. Defaults to true. */
  skipEmptyRows?: boolean;
}

export interface ParsedCsv {
  /** Header row when hasHeader is true, otherwise null. */
  headers: string[] | null;
  /** Data rows (header excluded when hasHeader is true). */
  rows: string[][];
  /** The delimiter actually used. */
  delimiter: string;
  /** Whether the first row was treated as a header. */
  hasHeader: boolean;
}

const DEFAULT_DELIMITER = ',';
const DEFAULT_QUOTE = '"';

const HEADER_TOKENS = new Set([
  'word',
  'term',
  'lemma',
  'front',
  'source',
  'question',
  'original',
  'text',
  'expression',
  'translation',
  'translate',
  'definition',
  'meaning',
  'back',
  'response',
  'target',
  'equivalent',
  'context',
  'note',
  'notes',
  'example',
  'examples',
  'comment',
  'comments',
]);

const WORD_COLUMN = /^(word|term|lemma|front|source|question|original|text|expression)$/i;
const TRANSLATION_COLUMN = /^(translation|translate|definition|meaning|back|response|target|equivalent)$/i;
const CONTEXT_COLUMN = /^(context|note|notes|example|examples|comment|comments)$/i;

export interface DictionaryCsvOptions extends CsvParseOptions {
  /** Language assigned to every row. Defaults to "en". */
  lang?: string;
  /** Column name (header) or zero-based index for the word/term column. */
  wordColumn?: string | number;
  /** Column name (header) or zero-based index for the translation column. */
  translationColumn?: string | number;
  /** Column name (header) or zero-based index for the optional context column. */
  contextColumn?: string | number;
  /** Skip rows with an empty translation. Defaults to true. */
  skipEmptyTranslation?: boolean;
}

export interface DictionaryCsvEntry {
  /** Original trimmed term (surface form); the merge layer normalizes the key. */
  word: string;
  translation: string;
  context: string;
  lang: string;
}

interface ResolvedColumns {
  word: number;
  translation: number;
  context: number | null;
}

/** Parse CSV text into raw records (header included, blank single-cell lines dropped). */
function parseRecords(
  source: string,
  delimiter: string,
  quote: string,
  skipEmptyRows: boolean,
): string[][] {
  const records: string[][] = [];
  let field = '';
  let row: string[] = [];
  let inQuotes = false;
  let rowHasData = false;

  const endField = (): void => {
    row.push(field);
    field = '';
  };
  const endRow = (): void => {
    endField();
    records.push(row);
    row = [];
    rowHasData = false;
  };

  for (let i = 0; i < source.length; i++) {
    const char = source[i];

    if (inQuotes) {
      if (char === quote) {
        if (source[i + 1] === quote) {
          field += quote;
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }
      rowHasData = true;
      continue;
    }

    if (char === quote) {
      inQuotes = true;
      rowHasData = true;
      continue;
    }
    if (char === delimiter) {
      endField();
      rowHasData = true;
      continue;
    }
    if (char === '\r') {
      if (source[i + 1] === '\n') i++;
      endRow();
      continue;
    }
    if (char === '\n') {
      endRow();
      continue;
    }

    field += char;
    rowHasData = true;
  }

  // EOF: flush a trailing row (including a final quoted empty field).
  if (rowHasData || field.length > 0) endRow();

  if (skipEmptyRows) {
    return records.filter((record) => !(record.length === 1 && record[0].trim() === ''));
  }
  return records;
}

/** Count delimiter occurrences in the first record, ignoring quoted sections. */
function detectDelimiter(source: string, quote: string): string {
  const counts: Record<string, number> = { ',': 0, ';': 0, '\t': 0 };
  let inQuotes = false;

  for (let i = 0; i < source.length; i++) {
    const char = source[i];
    if (char === quote) {
      inQuotes = !inQuotes;
      continue;
    }
    if (!inQuotes && (char === '\n' || char === '\r')) break;
    if (!inQuotes && Object.prototype.hasOwnProperty.call(counts, char)) {
      counts[char] += 1;
    }
  }

  const max = Math.max(counts[','], counts[';'], counts['\t']);
  if (max === 0) return DEFAULT_DELIMITER;
  // Tie-break order: comma, then semicolon, then tab.
  if (counts[','] === max) return ',';
  if (counts[';'] === max) return ';';
  return '\t';
}

function looksLikeHeader(row: string[]): boolean {
  return row.some((cell) => HEADER_TOKENS.has(cell.trim().toLowerCase()));
}

/**
 * Parse CSV text into headers + data rows.
 *
 * Bare CR/LF inside quotes are data; bare CR/LF outside quotes terminate the record.
 * A trailing newline does not produce an empty trailing row.
 */
export function parseCsv(text: string, options: CsvParseOptions = {}): ParsedCsv {
  const withBom = typeof text === 'string' && text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const quote = options.quote && options.quote.length === 1 ? options.quote : DEFAULT_QUOTE;
  const delimiter = options.delimiter ?? detectDelimiter(withBom, quote);
  const skipEmptyRows = options.skipEmptyRows ?? true;

  const records = parseRecords(withBom, delimiter, quote, skipEmptyRows);
  const hasHeader =
    options.hasHeader === true ? true : options.hasHeader === false ? false : records.length > 0 && looksLikeHeader(records[0]);
  const headers = hasHeader ? (records.shift() ?? null) : null;

  return { headers, rows: records, delimiter, hasHeader };
}

function specifiedColumn(
  headers: string[] | null,
  spec: string | number,
  label: string,
): number {
  if (typeof spec === 'number') {
    if (!Number.isInteger(spec) || spec < 0) {
      throw new Error(`CSV: ${label} column index must be a non-negative integer.`);
    }
    if (headers && spec >= headers.length) {
      throw new Error(`CSV: ${label} column index ${spec} is out of range (header has ${headers.length} columns).`);
    }
    return spec;
  }
  if (!headers) {
    throw new Error(`CSV: cannot resolve ${label} column "${spec}" without a header row; use a zero-based index instead.`);
  }
  const wanted = spec.trim().toLowerCase();
  const index = headers.findIndex((header) => header.trim().toLowerCase() === wanted);
  if (index < 0) {
    throw new Error(`CSV: column "${spec}" not found. Available headers: ${headers.map((h) => `"${h}"`).join(', ')}`);
  }
  return index;
}

function resolveColumns(parsed: ParsedCsv, options: DictionaryCsvOptions): ResolvedColumns {
  const { headers } = parsed;

  if (headers) {
    const word =
      options.wordColumn !== undefined
        ? specifiedColumn(headers, options.wordColumn, 'word')
        : headers.findIndex((header) => WORD_COLUMN.test(header.trim()));
    const translation =
      options.translationColumn !== undefined
        ? specifiedColumn(headers, options.translationColumn, 'translation')
        : headers.findIndex((header) => TRANSLATION_COLUMN.test(header.trim()));
    const context =
      options.contextColumn !== undefined
        ? specifiedColumn(headers, options.contextColumn, 'context')
        : headers.findIndex((header) => CONTEXT_COLUMN.test(header.trim()));

    if (word < 0) {
      throw new Error('CSV: no word/term/lemma/front column found. Add a header such as "word" or pass wordColumn.');
    }
    if (translation < 0) {
      throw new Error('CSV: no translation/definition/meaning/back column found. Add a header such as "translation" or pass translationColumn.');
    }
    return { word, translation, context: context >= 0 ? context : null };
  }

  // No header: positional columns (word, translation, optional context).
  if (options.wordColumn !== undefined && typeof options.wordColumn === 'string') {
    throw new Error('CSV: wordColumn must be a number when the file has no header row.');
  }
  if (options.translationColumn !== undefined && typeof options.translationColumn === 'string') {
    throw new Error('CSV: translationColumn must be a number when the file has no header row.');
  }
  if (options.contextColumn !== undefined && typeof options.contextColumn === 'string') {
    throw new Error('CSV: contextColumn must be a number when the file has no header row.');
  }

  return {
    word: options.wordColumn !== undefined ? Number(options.wordColumn) : 0,
    translation: options.translationColumn !== undefined ? Number(options.translationColumn) : 1,
    context: options.contextColumn !== undefined ? Number(options.contextColumn) : null,
  };
}

function cell(row: string[], index: number): string {
  return row[index] ?? '';
}

/**
 * Convert CSV text into dictionary entries using header names (or explicit columns).
 *
 * Defaults: lang "en", skip rows with an empty translation, context optional.
 * Throws a descriptive Error when the header row has no recognizable word/translation column.
 */
export function dictionaryCsvToEntries(
  text: string,
  options: DictionaryCsvOptions = {},
): DictionaryCsvEntry[] {
  const parsed = parseCsv(text, options);
  const { word, translation, context } = resolveColumns(parsed, options);
  const lang = options.lang?.trim() || 'en';
  const skipEmptyTranslation = options.skipEmptyTranslation ?? true;

  const entries: DictionaryCsvEntry[] = [];
  for (const row of parsed.rows) {
    const wordValue = cell(row, word).trim();
    if (!wordValue) continue;

    const translationValue = cell(row, translation).trim();
    if (skipEmptyTranslation && !translationValue) continue;

    entries.push({
      word: wordValue,
      translation: translationValue,
      context: context != null ? cell(row, context).trim() : '',
      lang,
    });
  }
  return entries;
}