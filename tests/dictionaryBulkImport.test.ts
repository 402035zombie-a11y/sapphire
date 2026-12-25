// TDD: pure Dictionary bulk-import dedupe/merge (services/dictionaryBulkImport.ts).
import {
  mergeDictionaryEntries,
  normalizeTerm,
  normalizeLang,
  type DictionaryEntryLike,
  type DictionaryImportInput,
} from '../services/dictionaryBulkImport';

const existingCat: DictionaryEntryLike = {
  id: '7',
  word: 'cat',
  surfaceForm: 'Cat',
  translation: '',
  context: '',
  lang: 'en',
  bookId: 'book-1',
  frequency: 4,
  createdAt: 123,
};

describe('normalizeTerm / normalizeLang', () => {
  it('normalizes terms with NFC, whitespace, trim and lowercase', () => {
    expect(normalizeTerm('  Blue   Bird ')).toBe('blue bird');
    expect(normalizeTerm('e\u0301')).toBe('é'); // combining acute -> NFC
  });

  it('normalizes language codes and defaults missing ones to en', () => {
    expect(normalizeLang(' EN ')).toBe('en');
    expect(normalizeLang('')).toBe('en');
    expect(normalizeLang(undefined)).toBe('en');
    expect(normalizeLang(null)).toBe('en');
  });
});

describe('mergeDictionaryEntries — dedupe within one import', () => {
  it('folds case/whitespace duplicates into the first row and sums frequency', () => {
    const result = mergeDictionaryEntries([], [
      { word: 'Cat', translation: 'кіт', lang: 'en' },
      { word: ' cat ', translation: 'котик', lang: 'en' },
      { word: 'CAT', translation: '', lang: 'en' },
    ]);

    expect(result.stats.totalIncoming).toBe(3);
    expect(result.stats.uniqueIncoming).toBe(1);
    expect(result.stats.duplicatesInBatch).toBe(2);
    expect(result.stats.added).toBe(1);
    expect(result.stats.updated).toBe(0);
    expect(result.stats.unchanged).toBe(0);
    expect(result.stats.skipped).toBe(0);

    expect(result.added).toHaveLength(1);
    expect(result.added[0]).toMatchObject({
      word: 'cat',
      surfaceForm: 'Cat',
      translation: 'кіт', // first non-empty wins; duplicate translations do not overwrite
      context: '',
      lang: 'en',
      frequency: 3, // 1 + 1 + 1
    });
  });

  it('fills empty fields from a later duplicate but keeps the first non-empty values', () => {
    const result = mergeDictionaryEntries([], [
      { word: 'cat', translation: '', context: '' },
      { word: 'CAT', translation: 'кіт', context: 'pet' },
    ]);

    expect(result.added[0]).toMatchObject({
      word: 'cat',
      translation: 'кіт',
      context: 'pet',
      frequency: 2,
    });
  });

  it('skips empty words and reports their original index', () => {
    const result = mergeDictionaryEntries([], [
      { word: '', translation: 'orphan' },
      { word: '   ', translation: 'also orphan' },
      { word: 'ok', translation: 'fine' },
    ]);

    expect(result.stats.totalIncoming).toBe(3);
    expect(result.stats.uniqueIncoming).toBe(1);
    expect(result.stats.skipped).toBe(2);
    expect(result.skipped.map((skip) => skip.reason)).toEqual(['empty-word', 'empty-word']);
    expect(result.skipped[0].index).toBe(0);
    expect(result.skipped[1].index).toBe(1);
    expect(result.added.map((entry) => entry.word)).toEqual(['ok']);
  });

  it('keeps language in the dedupe key', () => {
    const result = mergeDictionaryEntries([], [
      { word: 'cat', translation: 'кіт', lang: 'en' },
      { word: 'cat', translation: 'кот', lang: 'uk' },
    ]);

    expect(result.stats.duplicatesInBatch).toBe(0);
    expect(result.stats.added).toBe(2);
    expect(result.added.map((entry) => entry.lang).sort()).toEqual(['en', 'uk']);
  });
});

describe('mergeDictionaryEntries — merge with existing entries', () => {
  it('does not overwrite a non-empty existing translation or context', () => {
    const existing: DictionaryEntryLike[] = [
      { ...existingCat, translation: 'кіт', context: 'pet' },
    ];
    const result = mergeDictionaryEntries(existing, [
      { word: 'CAT', translation: 'gato', context: 'animal', frequency: 100 },
    ]);

    expect(result.stats.updated).toBe(0);
    expect(result.stats.unchanged).toBe(1);
    expect(result.updated).toHaveLength(0);
    expect(result.entries[0]).toBe(existing[0]);
    expect(result.entries[0].translation).toBe('кіт');
    expect(result.entries[0].context).toBe('pet');
  });

  it('fills only empty existing fields and preserves id/createdAt/surfaceForm/bookId/frequency', () => {
    const result = mergeDictionaryEntries([existingCat], [
      { word: 'CAT', translation: 'gato', context: 'animal', frequency: 100 },
    ]);

    expect(result.stats.updated).toBe(1);
    expect(result.stats.unchanged).toBe(0);
    expect(result.updated).toHaveLength(1);
    expect(result.updated[0].previousId).toBe('7');
    expect(result.updated[0].changes).toEqual(['translation', 'context']);
    expect(result.updated[0].entry).toMatchObject({
      id: '7',
      word: 'cat',
      surfaceForm: 'Cat',
      bookId: 'book-1',
      frequency: 4, // existing frequency is authoritative, not inflated by the import
      createdAt: 123,
      translation: 'gato',
      context: 'animal',
    });
    expect(result.entries[0]).toBe(result.updated[0].entry);
  });

  it('fills only the empty half when one side already exists', () => {
    const existing: DictionaryEntryLike[] = [
      { ...existingCat, translation: 'кіт', context: '' },
    ];
    const result = mergeDictionaryEntries(existing, [
      { word: 'cat', translation: 'gato', context: 'pet' },
    ]);

    expect(result.updated[0].changes).toEqual(['context']);
    expect(result.updated[0].entry.translation).toBe('кіт');
    expect(result.updated[0].entry.context).toBe('pet');
  });

  it('keeps existing surfaceForm/bookId even when the import provides different ones', () => {
    const existing: DictionaryEntryLike[] = [
      { ...existingCat, translation: '', context: '' },
    ];
    const result = mergeDictionaryEntries(existing, [
      { word: 'cat', translation: 'кіт', surfaceForm: 'kitty', bookId: 'other-book' },
    ]);

    expect(result.updated[0].entry).toMatchObject({
      surfaceForm: 'Cat',
      bookId: 'book-1',
      translation: 'кіт',
    });
  });

  it('does not inflate an existing frequency when a duplicate appears twice in the import', () => {
    const result = mergeDictionaryEntries([existingCat], [
      { word: 'cat', translation: 'кіт' },
      { word: 'CAT', translation: '', frequency: 50 },
    ]);

    expect(result.stats.duplicatesInBatch).toBe(1);
    expect(result.stats.updated).toBe(1);
    expect(result.updated[0].entry.frequency).toBe(4);
    expect(result.updated[0].entry.translation).toBe('кіт');
  });

  it('treats the same word in another language as a new entry', () => {
    const result = mergeDictionaryEntries([existingCat], [
      { word: 'cat', translation: 'кот', lang: 'uk' },
    ]);

    expect(result.stats.added).toBe(1);
    expect(result.stats.unchanged).toBe(0); // the en entry is untouched but not part of this batch
    expect(result.entries).toHaveLength(2);
    expect(result.added[0]).toMatchObject({ word: 'cat', lang: 'uk', translation: 'кот' });
  });

  it('appends new entries after existing ones and keeps their order', () => {
    const existing: DictionaryEntryLike[] = [
      { id: '1', word: 'cat', surfaceForm: 'Cat', translation: 'кіт', context: '', lang: 'en', frequency: 1, createdAt: 1 },
      { id: '2', word: 'dog', surfaceForm: 'Dog', translation: 'собака', context: '', lang: 'en', frequency: 1, createdAt: 2 },
    ];
    const result = mergeDictionaryEntries(existing, [
      { word: 'bird', translation: 'птах', lang: 'en' },
      { word: 'CAT', translation: 'gato', lang: 'en' },
    ]);

    expect(result.entries.map((entry) => entry.word)).toEqual(['cat', 'dog', 'bird']);
    expect(result.stats.added).toBe(1);
    expect(result.stats.updated).toBe(0); // existing cat translation wins
    expect(result.stats.unchanged).toBe(1);
  });
});

describe('mergeDictionaryEntries — result shape and invariants', () => {
  it('returns a coherent result for a mixed batch and keeps the stats invariant', () => {
    const existing: DictionaryEntryLike[] = [
      { id: '1', word: 'cat', surfaceForm: 'Cat', translation: '', context: '', lang: 'en', frequency: 2, createdAt: 1 },
      { id: '2', word: 'dog', surfaceForm: 'Dog', translation: 'собака', context: '', lang: 'en', frequency: 1, createdAt: 2 },
    ];
    const incoming: DictionaryImportInput[] = [
      { word: 'cat', translation: 'кіт', context: 'pet' },
      { word: 'CAT', translation: 'котик', context: '' },
      { word: 'bird', translation: 'птах' },
      { word: '   ', translation: 'orphan' },
      { word: 'fish', translation: 'риба', lang: 'uk' },
    ];

    const result = mergeDictionaryEntries(existing, incoming);

    expect(result.stats.totalIncoming).toBe(5);
    expect(result.stats.duplicatesInBatch).toBe(1);
    expect(result.stats.uniqueIncoming).toBe(3);
    expect(result.stats.added).toBe(2); // bird, fish
    expect(result.stats.updated).toBe(1); // cat fills translation/context
    expect(result.stats.unchanged).toBe(0); // dog is not in this batch
    expect(result.stats.skipped).toBe(1); // empty word
    expect(
      result.stats.added +
        result.stats.updated +
        result.stats.unchanged +
        result.stats.skipped +
        result.stats.duplicatesInBatch,
    ).toBe(result.stats.totalIncoming);

    expect(result.entries.map((entry) => entry.word)).toEqual(['cat', 'dog', 'bird', 'fish']);
    expect(result.updated[0].entry).toMatchObject({ id: '1', translation: 'кіт', context: 'pet', frequency: 2 });
    expect(result.added.map((entry) => entry.word)).toEqual(['bird', 'fish']);
    expect(result.skipped[0]).toMatchObject({ word: '', reason: 'empty-word', index: 3 });
  });

  it('does not mutate the input arrays', () => {
    const existing: DictionaryEntryLike[] = [existingCat];
    const incoming: DictionaryImportInput[] = [{ word: 'cat', translation: 'gato' }];
    const existingSnapshot = JSON.parse(JSON.stringify(existing));
    const incomingSnapshot = JSON.parse(JSON.stringify(incoming));

    mergeDictionaryEntries(existing, incoming);

    expect(existing).toEqual(existingSnapshot);
    expect(incoming).toEqual(incomingSnapshot);
  });
});