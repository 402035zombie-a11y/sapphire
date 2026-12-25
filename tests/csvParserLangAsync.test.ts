// Per-row language support + chunked async parsing (services/csvParser.ts).
import {
  dictionaryCsvToEntries,
  dictionaryCsvToEntriesAsync,
  parseCsv,
  parseCsvAsync,
  findDroppedCsvRows,
  findLangColumn,
  inspectCsvHeader,
} from '../services/csvParser';

describe('dictionaryCsvToEntries — per-row language column', () => {
  const csv = 'word,translation,lang\ncat,кіт,en\ndog,собака,uk\nbird,птах,\n';

  it('uses the per-row language and falls back to `lang` for empty cells', () => {
    expect(dictionaryCsvToEntries(csv, { lang: 'de' })).toEqual([
      { word: 'cat', translation: 'кіт', context: '', lang: 'en' },
      { word: 'dog', translation: 'собака', context: '', lang: 'uk' },
      { word: 'bird', translation: 'птах', context: '', lang: 'de' },
    ]);
  });

  it('auto-detects a lang header when no column is specified', () => {
    expect(dictionaryCsvToEntries(csv).map((entry) => entry.lang)).toEqual(['en', 'uk', 'en']);
  });

  it('detects language/locale headers too', () => {
    expect(dictionaryCsvToEntries('word,translation,locale\ncat,кіт,uk\ndog,собака,de').map((e) => e.lang)).toEqual([
      'uk',
      'de',
    ]);
    expect(dictionaryCsvToEntries('word,translation,language\ncat,кіт,fr').map((e) => e.lang)).toEqual(['fr']);
  });

  it('honours an explicit lang column by name and by index', () => {
    const byName = dictionaryCsvToEntries('word,translation,lang\ncat,кіт,uk', { langColumn: 'lang' });
    expect(byName[0].lang).toBe('uk');
    const byIndex = dictionaryCsvToEntries('word,translation,lang\ncat,кіт,uk', { langColumn: 2 });
    expect(byIndex[0].lang).toBe('uk');
  });

  it('supports a numeric lang column when the file has no header', () => {
    expect(
      dictionaryCsvToEntries('cat,кіт,en\ndog,собака,uk', { hasHeader: false, langColumn: 2, lang: 'en' }),
    ).toEqual([
      { word: 'cat', translation: 'кіт', context: '', lang: 'en' },
      { word: 'dog', translation: 'собака', context: '', lang: 'uk' },
    ]);
  });

  it('disables per-row languages when langColumn is null', () => {
    expect(dictionaryCsvToEntries(csv, { lang: 'de', langColumn: null }).map((e) => e.lang)).toEqual([
      'de',
      'de',
      'de',
    ]);
  });

  it('trims language codes and keeps them distinct per row', () => {
    const entries = dictionaryCsvToEntries('word,translation,lang\ncat,кіт, UK \ndog,собака,uk', {
      langColumn: 'lang',
    });
    expect(entries.map((e) => e.lang)).toEqual(['UK', 'uk']);
  });

  it('throws for a missing named lang column and for an out-of-range index', () => {
    expect(() => dictionaryCsvToEntries('word,translation\ncat,кіт', { langColumn: 'lang' })).toThrow(
      /column "lang" not found/,
    );
    expect(() => dictionaryCsvToEntries('word,translation\ncat,кіт', { langColumn: 4 })).toThrow(/out of range/);
  });

  it('still defaults to en for a file with no language information', () => {
    expect(dictionaryCsvToEntries('word,translation\ncat,кіт').every((e) => e.lang === 'en')).toBe(true);
  });
});

describe('csvParser — async chunking matches the sync parser', () => {
  const tricky =
    '\uFEFFword;translation;context;lang\r\n' +
    '"cat; the feline",кіт;"pet, companion",en\r\n' +
    'CAT;котик;;uk\r\n' +
    '"line1\nline2",птах,"multi",de\r\n' +
    '\r\n' +
    'dog,собака,en\r\n' +
    '"say ""hi""",ok,en\r\n';

  it('returns identical entries and parsed structures', async () => {
    const options = { delimiter: ';' };
    const syncEntries = dictionaryCsvToEntries(tricky, options);
    const asyncEntries = await dictionaryCsvToEntriesAsync(tricky, options, {
      chunkSize: 2,
      yieldToUI: async () => {},
    });
    expect(asyncEntries).toEqual(syncEntries);

    const syncParsed = parseCsv(tricky, options);
    const asyncParsed = await parseCsvAsync(tricky, options, { chunkSize: 3, yieldToUI: async () => {} });
    expect(asyncParsed).toEqual(syncParsed);
  });

  it('applies column overrides and per-row languages in the async path', async () => {
    const csv = 'definition,term,lang\nкіт,cat,en\nсобака,dog,uk';
    const entries = await dictionaryCsvToEntriesAsync(csv, {
      wordColumn: 1,
      translationColumn: 0,
      langColumn: 2,
    });
    expect(entries).toEqual([
      { word: 'cat', translation: 'кіт', context: '', lang: 'en' },
      { word: 'dog', translation: 'собака', context: '', lang: 'uk' },
    ]);
  });

  it('reports chunk progress and yields between chunks', async () => {
    const rows = Array.from({ length: 10 }, (_, i) => `w${i},t${i}`).join('\n');
    const csv = `word,translation\n${rows}`;
    const progress: number[] = [];
    let yields = 0;

    const entries = await dictionaryCsvToEntriesAsync(csv, {}, {
      chunkSize: 3,
      yieldToUI: async () => {
        yields += 1;
      },
      onProgress: (info) => progress.push(info.rows),
    });

    expect(entries).toHaveLength(10);
    expect(progress).toEqual([3, 6, 9, 10]); // chunk boundaries + final partial
    expect(yields).toBe(3); // one yield per full chunk, none for the tail
  });

  it('handles a single-row chunk without losing rows', async () => {
    const csv = 'word,translation\na,1\nb,2\nc,3';
    const entries = await dictionaryCsvToEntriesAsync(csv, {}, { chunkSize: 1, yieldToUI: async () => {} });
    expect(entries.map((e) => e.word)).toEqual(['a', 'b', 'c']);
  });

  it('surfaces a column override error before writing anything', async () => {
    await expect(
      dictionaryCsvToEntriesAsync('word,translation\ncat,кіт', { wordColumn: 9 }, { chunkSize: 1 }),
    ).rejects.toThrow(/out of range/);
  });
});

describe('findDroppedCsvRows / inspectCsvHeader', () => {
  it('reports dropped rows using the same column overrides as the importer', () => {
    const csv = 'translation,word,context\nкіт,,x\n,dog,\n, ,y\n';
    expect(findDroppedCsvRows(csv, { wordColumn: 1, translationColumn: 0 })).toEqual({
      emptyWord: [1, 3],
      emptyTranslation: [2],
    });
  });

  it('peeks only the header (cheap for large files) and finds the lang column', () => {
    const info = inspectCsvHeader('word,translation,lang\ncat,кіт,en\ndog,собака,uk');
    expect(info.headers).toEqual(['word', 'translation', 'lang']);
    expect(findLangColumn(info.headers)).toBe(2);
    expect(findLangColumn(['word', 'translation'])).toBeNull();
    expect(findLangColumn(null)).toBeNull();
  });
});