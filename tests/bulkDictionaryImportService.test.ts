// TDD: thin bulk-import service + injected persistence (no expo-sqlite in tests).
import {
  applyBulkImport,
  planBulkImportFromCsv,
  type BulkImportPersistence,
} from '../services/bulkDictionaryImportService';
import { dictionaryCsvToEntries } from '../services/csvParser';
import type { DictionaryEntryLike } from '../services/dictionaryBulkImport';

interface MemoryPersistence {
  readonly rows: DictionaryEntryLike[];
  readonly imports: DictionaryEntryLike[];
  readonly updates: { id: string; patch: { translation?: string; context?: string } }[];
  readonly persistence: BulkImportPersistence;
}

function createMemoryPersistence(initial: DictionaryEntryLike[] = []): MemoryPersistence {
  const state = { rows: initial.map((entry) => ({ ...entry })) };
  let nextId = 100;
  const imports: DictionaryEntryLike[] = [];
  const updates: { id: string; patch: { translation?: string; context?: string } }[] = [];

  const persistence: BulkImportPersistence = {
    importEntries: (entries) => {
      imports.push(...entries.map((entry) => ({ ...entry })));
      for (const entry of entries) {
        state.rows.push({ ...entry, id: String(nextId++) });
      }
      return entries.length;
    },
    updateEntry: (id, patch) => {
      updates.push({ id, patch });
      state.rows = state.rows.map((entry) => (entry.id === id ? { ...entry, ...patch } : entry));
    },
    getAllEntries: () => state.rows.map((entry) => ({ ...entry })),
  };

  return {
    get rows() {
      return state.rows;
    },
    imports,
    updates,
    persistence,
  };
}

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

describe('planBulkImportFromCsv — pure planning', () => {
  const csv = '\uFEFFword;translation;context\r\n"cat";кіт;"pet, companion"\r\n\r\nCAT;котик;\r\ndog;собака;\r\nbird;\r\n';

  it('plans counts without writing and leaves new ids unassigned', () => {
    const plan = planBulkImportFromCsv(csv, { existing: [existingCat] });

    expect(plan.stats).toEqual({
      totalIncoming: 3, // bird has an empty translation and is filtered by the CSV mapper
      uniqueIncoming: 2,
      duplicatesInBatch: 1, // CAT
      added: 1, // dog
      updated: 1, // cat fills translation/context
      unchanged: 0,
      skipped: 0,
    });
    expect(plan.entries).toHaveLength(2);
    expect(plan.added[0]).toMatchObject({ word: 'dog', translation: 'собака', lang: 'en' });
    expect(plan.added[0].id).toBeUndefined();
    expect(plan.updated[0].previousId).toBe('7');
    expect(plan.updated[0].entry.context).toBe('pet, companion'); // quoted comma preserved
  });
});

describe('applyBulkImport — persistence wiring', () => {
  it('inserts only new rows and patches only empty existing fields', () => {
    const memory = createMemoryPersistence([existingCat]);
    const result = applyBulkImport(
      [
        { word: 'cat', translation: 'gato', context: 'animal', frequency: 100 },
        { word: 'dog', translation: 'собака' },
      ],
      [existingCat],
      memory.persistence,
    );

    expect(memory.imports).toHaveLength(1); // only dog
    expect(memory.imports[0].word).toBe('dog');
    expect(memory.updates).toHaveLength(1);
    expect(memory.updates[0].id).toBe('7');
    expect(Object.keys(memory.updates[0].patch).sort()).toEqual(['context', 'translation']);

    const cat = memory.rows.find((entry) => entry.id === '7')!;
    expect(cat).toMatchObject({
      translation: 'gato',
      context: 'animal',
      frequency: 4, // not inflated by the incoming frequency 100
      createdAt: 123,
      surfaceForm: 'Cat',
      bookId: 'book-1',
    });

    const dog = memory.rows.find((entry) => entry.word === 'dog')!;
    expect(dog.id).toBe('100');
    expect(dog).toMatchObject({ translation: 'собака', surfaceForm: 'dog', lang: 'en', frequency: 1 });

    expect(result.stats.added).toBe(1);
    expect(result.stats.updated).toBe(1);
    expect(result.entries).toHaveLength(2);
  });

  it('is idempotent when re-applied against the post-write snapshot', () => {
    const memory = createMemoryPersistence([existingCat]);
    const incoming = [
      { word: 'cat', translation: 'gato', context: 'animal' },
      { word: 'dog', translation: 'собака' },
    ];

    applyBulkImport(incoming, [existingCat], memory.persistence);
    const snapshot = memory.persistence.getAllEntries();
    const updatesAfterFirst = memory.updates.length;

    const second = applyBulkImport(incoming, snapshot, memory.persistence);

    expect(second.stats.added).toBe(0);
    expect(second.stats.updated).toBe(0);
    expect(second.stats.unchanged).toBe(2);
    expect(memory.updates).toHaveLength(updatesAfterFirst); // no second write
    expect(memory.imports).toHaveLength(1); // no second insert
  });

  it('returns the post-write snapshot with assigned ids', () => {
    const memory = createMemoryPersistence([existingCat]);
    const result = applyBulkImport([{ word: 'dog', translation: 'собака' }], [existingCat], memory.persistence);

    expect(result.entries).toHaveLength(2);
    expect(result.entries.every((entry) => entry.id != null)).toBe(true);
    expect(result.entries.find((entry) => entry.word === 'dog')).toMatchObject({ id: '100' });
  });
});

describe('applyBulkImport — CSV end-to-end-ish', () => {
  it('parses, dedupes, merges and persists a real-ish CSV', () => {
    const csv = '\uFEFFword;translation;context\r\n"cat";кіт;"pet, companion"\r\n\r\nCAT;котик;\r\ndog;собака;\r\nbird;\r\n';
    const memory = createMemoryPersistence([existingCat]);

    const result = applyBulkImport(
      dictionaryCsvToEntries(csv, { delimiter: ';' }),
      [existingCat],
      memory.persistence,
    );

    expect(result.stats).toEqual({
      totalIncoming: 3,
      uniqueIncoming: 2,
      duplicatesInBatch: 1,
      added: 1,
      updated: 1,
      unchanged: 0,
      skipped: 0,
    });
    expect(result.entries).toHaveLength(2);
    expect(result.updated[0].entry).toMatchObject({
      id: '7',
      word: 'cat',
      translation: 'кіт',
      context: 'pet, companion',
      frequency: 4,
    });
    expect(result.added[0]).toMatchObject({
      word: 'dog',
      translation: 'собака',
      context: '',
      lang: 'en',
    });
    expect(memory.rows).toHaveLength(2);
    expect(memory.rows.find((entry) => entry.word === 'dog')?.id).toBe('100');
  });
});