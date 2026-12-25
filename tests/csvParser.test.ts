// TDD: pure CSV parser (services/csvParser.ts) — quoting, delimiters, CRLF/BOM, headers.
import { parseCsv, dictionaryCsvToEntries } from '../services/csvParser';

describe('parseCsv — basic structure', () => {
  it('parses simple rows and auto-detects a comma delimiter', () => {
    const parsed = parseCsv('word,translation\ncat,кіт\ndog,собака');
    expect(parsed.delimiter).toBe(',');
    expect(parsed.hasHeader).toBe(true);
    expect(parsed.headers).toEqual(['word', 'translation']);
    expect(parsed.rows).toEqual([
      ['cat', 'кіт'],
      ['dog', 'собака'],
    ]);
  });

  it('honours an explicit delimiter', () => {
    const parsed = parseCsv('word;translation\ncat;кіт', { delimiter: ';' });
    expect(parsed.delimiter).toBe(';');
    expect(parsed.headers).toEqual(['word', 'translation']);
    expect(parsed.rows).toEqual([['cat', 'кіт']]);
  });

  it('auto-detects semicolon and tab delimiters', () => {
    expect(parseCsv('word;translation\ncat;кіт').delimiter).toBe(';');
    expect(parseCsv('word\ttranslation\ncat\tкіт').delimiter).toBe('\t');
  });

  it('does not treat a single-column file as having a delimiter', () => {
    const parsed = parseCsv('cat\ndog\n');
    expect(parsed.delimiter).toBe(',');
    expect(parsed.headers).toBeNull();
    expect(parsed.rows).toEqual([['cat'], ['dog']]);
  });
});

describe('parseCsv — quoting and escapes', () => {
  it('keeps commas inside quoted fields', () => {
    const parsed = parseCsv('word,translation\n"cat, the feline",кіт');
    expect(parsed.rows).toEqual([['cat, the feline', 'кіт']]);
  });

  it('unescapes doubled quotes inside quoted fields', () => {
    const parsed = parseCsv('word,translation\n"say ""hi""",ok');
    expect(parsed.rows).toEqual([['say "hi"', 'ok']]);
  });

  it('keeps commas and escaped quotes together', () => {
    const parsed = parseCsv('word,translation\n"a,b""c",d');
    expect(parsed.rows).toEqual([['a,b"c', 'd']]);
  });

  it('keeps newlines inside quoted fields as data', () => {
    const parsed = parseCsv('word,translation\n"line1\nline2",кіт');
    expect(parsed.rows).toEqual([['line1\nline2', 'кіт']]);
  });

  it('preserves CRLF inside quoted fields', () => {
    const parsed = parseCsv('word,translation\r\n"line1\r\nline2",кіт\r\n');
    expect(parsed.rows).toEqual([['line1\r\nline2', 'кіт']]);
  });
});

describe('parseCsv — line endings, BOM and blank rows', () => {
  it('handles CRLF line endings without leaking \r into cells', () => {
    const parsed = parseCsv('word,translation\r\ncat,кіт\r\ndog,собака\r\n');
    expect(parsed.headers).toEqual(['word', 'translation']);
    expect(parsed.rows).toEqual([
      ['cat', 'кіт'],
      ['dog', 'собака'],
    ]);
    expect(parsed.rows.flat().every((cell) => !cell.includes('\r'))).toBe(true);
  });

  it('handles lone CR line endings', () => {
    const parsed = parseCsv('word,translation\rcat,кіт\rdog,собака\r');
    expect(parsed.rows).toEqual([
      ['cat', 'кіт'],
      ['dog', 'собака'],
    ]);
  });

  it('strips a leading UTF-8 BOM', () => {
    const parsed = parseCsv('\uFEFFword,translation\ncat,кіт');
    expect(parsed.headers).toEqual(['word', 'translation']);
    expect(parsed.rows).toEqual([['cat', 'кіт']]);
  });

  it('skips blank lines but keeps a trailing newline from creating a row', () => {
    const parsed = parseCsv('word,translation\n\ncat,кіт\n\n\ndog,собака\n');
    expect(parsed.rows).toEqual([
      ['cat', 'кіт'],
      ['dog', 'собака'],
    ]);
  });

  it('can keep blank rows when skipEmptyRows is false', () => {
    const parsed = parseCsv('word,translation\n\ncat,кіт', { skipEmptyRows: false });
    expect(parsed.rows).toEqual([[''], ['cat', 'кіт']]);
  });
});

describe('parseCsv — header detection and overrides', () => {
  it('auto-detects a header from known header tokens', () => {
    const parsed = parseCsv('term,definition,note\nkitten,кіт,pet');
    expect(parsed.hasHeader).toBe(true);
    expect(parsed.headers).toEqual(['term', 'definition', 'note']);
    expect(parsed.rows).toEqual([['kitten', 'кіт', 'pet']]);
  });

  it('treats the first row as data when hasHeader is false', () => {
    const parsed = parseCsv('cat,кіт\ndog,собака', { hasHeader: false });
    expect(parsed.hasHeader).toBe(false);
    expect(parsed.headers).toBeNull();
    expect(parsed.rows).toEqual([
      ['cat', 'кіт'],
      ['dog', 'собака'],
    ]);
  });

  it('honours an explicit hasHeader override on data-like rows', () => {
    const parsed = parseCsv('cat,кіт\ndog,собака', { hasHeader: true });
    expect(parsed.headers).toEqual(['cat', 'кіт']);
    expect(parsed.rows).toEqual([['dog', 'собака']]);
  });
});

describe('dictionaryCsvToEntries — column mapping and filtering', () => {
  it('maps word/translation/context by header, with BOM/CRLF/quoted comma', () => {
    const csv = '\uFEFFword;translation;context\r\n"cat, domestic";кіт;pet\r\ndog;собака;\r\n';
    expect(dictionaryCsvToEntries(csv, { delimiter: ';' })).toEqual([
      { word: 'cat, domestic', translation: 'кіт', context: 'pet', lang: 'en' },
      { word: 'dog', translation: 'собака', context: '', lang: 'en' },
    ]);
  });

  it('maps positional columns when there is no header', () => {
    expect(dictionaryCsvToEntries('cat,кіт\ndog,собака', { hasHeader: false })).toEqual([
      { word: 'cat', translation: 'кіт', context: '', lang: 'en' },
      { word: 'dog', translation: 'собака', context: '', lang: 'en' },
    ]);
  });

  it('uses explicit column names/indices and a custom language', () => {
    const csv = 'term,notes,definition\nkitten,small cat,кіт';
    expect(
      dictionaryCsvToEntries(csv, {
        wordColumn: 'term',
        translationColumn: 'definition',
        contextColumn: 'notes',
        lang: 'uk',
      }),
    ).toEqual([{ word: 'kitten', translation: 'кіт', context: 'small cat', lang: 'uk' }]);
  });

  it('skips rows with an empty translation by default', () => {
    const csv = 'word,translation\ncat,кіт\ndog,\nbird,птах';
    expect(dictionaryCsvToEntries(csv).map((entry) => entry.word)).toEqual(['cat', 'bird']);
  });

  it('can keep rows with an empty translation when asked', () => {
    const csv = 'word,translation\ncat,кіт\ndog,';
    expect(dictionaryCsvToEntries(csv, { skipEmptyTranslation: false })).toEqual([
      { word: 'cat', translation: 'кіт', context: '', lang: 'en' },
      { word: 'dog', translation: '', context: '', lang: 'en' },
    ]);
  });

  it('skips rows with an empty word even when a translation exists', () => {
    const csv = 'word,translation\n,orphan\ncat,кіт';
    expect(dictionaryCsvToEntries(csv).map((entry) => entry.word)).toEqual(['cat']);
  });

  it('throws a descriptive error when the header has no word column', () => {
    expect(() => dictionaryCsvToEntries('foo,bar\n1,2', { hasHeader: true })).toThrow(/no word\/term/);
  });

  it('throws a descriptive error when the header has no translation column', () => {
    expect(() => dictionaryCsvToEntries('word,note\ncat,meow', { hasHeader: true })).toThrow(/translation/);
  });

  it('rejects an explicit column index beyond the header row', () => {
    expect(() => dictionaryCsvToEntries('word,translation\ncat,кіт', { wordColumn: 5 })).toThrow(/out of range/);
  });

  it('treats short rows as missing trailing cells', () => {
    expect(dictionaryCsvToEntries('word,translation\ncat', { skipEmptyTranslation: false })).toEqual([
      { word: 'cat', translation: '', context: '', lang: 'en' },
    ]);
  });
});