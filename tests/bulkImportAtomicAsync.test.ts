// Atomic apply + chunked async apply (services/bulkDictionaryImportService.ts).
// The fake storage mimics dictDb's semantics (unique word|lang, frequency merge) and can
// roll a transaction back, so both the real rollback path and the documented
// no-transaction fallback are covered.
import {
  applyBulkImport,
  applyBulkImportAsync,
  planBulkImportFromCsv,
  planCsvImportAsync,
  type BulkImportPersistence,
} from '../services/bulkDictionaryImportService';
import type { DictionaryEntryLike } from '../services/dictionaryBulkImport';

interface MemoryOptions {
  initial?: DictionaryEntryLike[];
  /** Provide runInTransaction/runInTransactionAsync with real rollback. */
  transactional?: boolean;
  /** 1-based write index that throws (simulates a mid-apply DB error). */
  failOnWrite?: number;
}

function createMemoryPersistence(options: MemoryOptions = {}) {
  const { initial = [], transactional = false, failOnWrite } = options;
  const state = { rows: initial.map((entry) => ({ ...entry })) };
  const imports: DictionaryEntryLike[] = [];
  const updates: { id: string; patch: { translation?: string; context?: string } }[] = [];
  let nextId = 100;
  let writes = 0;
  let snapshot: DictionaryEntryLike[] | null = null;

  const commitInsert = (entries: DictionaryEntryLike[]): void => {
    writes += 1;
    if (failOnWrite != null && writes === failOnWrite) throw new Error('disk full (simulated)');
    imports.push(...entries.map((entry) => ({ ...entry })));
    for (const entry of entries) {
      const existing = state.rows.find((row) => row.word === entry.word && row.lang === entry.lang);
      if (existing) existing.frequency = (existing.frequency ?? 1) + (entry.frequency ?? 1);
      else state.rows.push({ ...entry, id: String(nextId++) });
    }
  };

  const commitUpdate = (id: string, patch: { translation?: string; context?: string }): void => {
    writes += 1;
    if (failOnWrite != null && writes === failOnWrite) throw new Error('disk full (simulated)');
    updates.push({ id, patch });
    const row = state.rows.find((entry) => entry.id === id);
    if (row) Object.assign(row, patch);
  };

  const persistence: BulkImportPersistence = {
    importEntries: (entries) => {
      commitInsert(entries);
      return entries.length;
    },
    updateEntry: (id, patch) => commitUpdate(id, patch),
    getAllEntries: () => state.rows.map((entry) => ({ ...entry })),
  };

  if (transactional) {
    persistence.runInTransaction = (fn) => {
      snapshot = state.rows.map((entry) => ({ ...entry }));
      try {
        return fn();
      } catch (error) {
        state.rows = snapshot!.map((entry) => ({ ...entry }));
        throw error;
      }
    };
    persistence.runInTransactionAsync = async (fn) => {
      snapshot = state.rows.map((entry) => ({ ...entry }));
      try {
        return await fn();
      } catch (error) {
        state.rows = snapshot!.map((entry) => ({ ...entry }));
        throw error;
      }
    };
  }

  return {
    get rows() {
      return state.rows;
    },
    persistence,
    imports,
    updates,
    get writes() {
      return writes;
    },
  };
}

const existingCat: DictionaryEntryLike = {
  id: '7',
  word: 'cat',
  surfaceForm: 'Cat',
  translation: '',
  context: '',
  lang: 'en',
  frequency: 4,
  createdAt: 123,
};

describe('applyBulkImport — atomicity (sync transaction)', () => {
  it('rolls back every insert and update when a mid-apply write fails', () => {
    const memory = createMemoryPersistence({ initial: [existingCat], transactional: true, failOnWrite: 2 });

    expect(() =>
      applyBulkImport(
        [
          { word: 'cat', translation: 'gato', context: 'animal' }, // update (write 2)
          { word: 'dog', translation: 'собака' }, // insert (write 1, before the update)
          { word: 'bird', translation: 'птах' }, // insert (same batch as dog)
        ],
        [existingCat],
        memory.persistence,
      ),
    ).toThrow(/disk full/);

    // Nothing partial: the batch insert and the first update were rolled back too.
    expect(memory.rows).toEqual([existingCat]);
    // Note: imports/updates are audit logs in the fake and are not transactional; the
    // authoritative state (rows) is fully restored.
  });

  it('commits everything when every write succeeds', () => {
    const memory = createMemoryPersistence({ initial: [existingCat], transactional: true });
    const result = applyBulkImport(
      [
        { word: 'cat', translation: 'gato', context: 'animal' },
        { word: 'dog', translation: 'собака' },
      ],
      [existingCat],
      memory.persistence,
    );

    expect(result.stats).toMatchObject({ added: 1, updated: 1, unchanged: 0, skipped: 0 });
    expect(memory.rows).toHaveLength(2);
    expect(memory.rows.find((row) => row.word === 'cat')).toMatchObject({
      translation: 'gato',
      context: 'animal',
      frequency: 4, // not inflated
    });
  });

  it('still applies sequentially when the adapter cannot transact (documented fallback)', () => {
    const memory = createMemoryPersistence({ initial: [existingCat], failOnWrite: 2 });

    expect(() =>
      applyBulkImport(
        [
          { word: 'dog', translation: 'собака' },
          { word: 'bird', translation: 'птах' },
          { word: 'cat', translation: 'gato' }, // update (write 2 -> throws)
        ],
        [existingCat],
        memory.persistence,
      ),
    ).toThrow(/disk full/);

    // Non-transactional adapter: the first batch survives — this is the limitation
    // the optional transaction exists to remove (the app adapter always provides it).
    expect(memory.rows.map((row) => row.word)).toEqual(['cat', 'dog', 'bird']);
    expect(memory.rows.find((row) => row.word === 'cat')!.translation).toBe(''); // update rolled back by the error, not by a transaction
  });
});

describe('applyBulkImportAsync — chunking, progress, atomicity', () => {
  const incoming = [
    { word: 'cat', translation: 'gato', context: 'animal' },
    { word: 'dog', translation: 'собака' },
    { word: 'bird', translation: 'птах' },
    { word: 'fish', translation: 'риба' },
  ];

  it('writes in chunks, reports progress, and returns the post-write snapshot', async () => {
    const memory = createMemoryPersistence({ initial: [existingCat], transactional: true });
    const progress: { phase: string; done: number; total: number }[] = [];
    let yields = 0;

    const result = await applyBulkImportAsync(incoming, [existingCat], memory.persistence, {
      chunkSize: 2,
      yieldToUI: async () => {
        yields += 1;
      },
      onProgress: (info) => progress.push({ ...info }),
    });

    // 1 update + 3 inserts = 4 writes, 3 chunks of 2 (2, 2, ... -> 3 batches)
    expect(yields).toBe(3);
    expect(progress[0]).toEqual({ phase: 'writing', done: 2, total: 4 });
    expect(progress[progress.length - 1]).toEqual({ phase: 'writing', done: 4, total: 4 });
    expect(progress.every((point) => point.phase === 'writing')).toBe(true);
    for (let i = 1; i < progress.length; i += 1) expect(progress[i].done).toBeGreaterThan(progress[i - 1].done);

    expect(result.stats).toMatchObject({ added: 3, updated: 1, unchanged: 0, skipped: 0 });
    expect(result.entries).toHaveLength(4);
    expect(result.entries.every((entry) => entry.id != null)).toBe(true);
    expect(memory.rows).toHaveLength(4);
  });

  it('rolls the whole chunked import back when a later chunk fails', async () => {
    const memory = createMemoryPersistence({ initial: [existingCat], transactional: true, failOnWrite: 4 });

    await expect(
      applyBulkImportAsync(incoming, [existingCat], memory.persistence, { chunkSize: 1 }),
    ).rejects.toThrow(/disk full/);

    // The last chunk (the update) failed after the insert chunks were written.
    expect(memory.rows).toEqual([existingCat]);
  });

  it('is idempotent when re-applied against the post-write snapshot', async () => {
    const memory = createMemoryPersistence({ initial: [existingCat], transactional: true });
    const first = await applyBulkImportAsync(incoming, [existingCat], memory.persistence, { chunkSize: 2 });
    const writesAfterFirst = memory.writes;
    const snapshot = memory.persistence.getAllEntries();

    const second = await applyBulkImportAsync(incoming, snapshot, memory.persistence, { chunkSize: 2 });

    expect(second.stats.added).toBe(0);
    expect(second.stats.updated).toBe(0);
    expect(second.stats.unchanged).toBe(incoming.length);
    expect(memory.writes).toBe(writesAfterFirst); // no second write phase
    expect(first.stats.added + first.stats.updated + first.stats.unchanged + first.stats.skipped).toBe(
      incoming.length,
    );
  });

  it('falls back to chunked non-transactional writes when the adapter cannot transact', async () => {
    const memory = createMemoryPersistence({ initial: [existingCat], failOnWrite: 3 });

    await expect(
      applyBulkImportAsync(incoming, [existingCat], memory.persistence, { chunkSize: 1 }),
    ).rejects.toThrow(/disk full/);

    // Documented limitation: without a transaction the already-committed chunks stay.
    expect(memory.rows.length).toBeGreaterThan(1);
    expect(memory.rows.some((row) => row.word === 'cat' && row.translation === 'gato')).toBe(false); // update came later
  });
});

describe('multi-language imports through the service', () => {
  const csv = 'word,translation,lang\ncat,кіт,en\ncat,котик,uk\ndog,собака,en\nbird,птах,de\n';

  it('keys rows by (word, lang): same word in different languages is a separate entry', async () => {
    const memory = createMemoryPersistence({ initial: [existingCat] });
    const planned = await planCsvImportAsync(csv, { existing: [existingCat], langColumn: 'lang' });

    // en/cat is completed by the file (existing translation is empty), uk/de are new.
    expect(planned.result.stats).toMatchObject({ added: 3, updated: 1, unchanged: 0 });
    expect(planned.result.added.map((entry) => `${entry.word}:${entry.lang}`).sort()).toEqual([
      'bird:de',
      'cat:uk',
      'dog:en',
    ]);
    expect(planned.result.updated[0].entry).toMatchObject({ word: 'cat', lang: 'en', translation: 'кіт' });
    // The parsed rows carry per-row languages and are reusable by the apply step.
    expect(planned.incoming.map((entry) => `${entry.word}:${entry.lang}`)).toEqual([
      'cat:en',
      'cat:uk',
      'dog:en',
      'bird:de',
    ]);

    const applied = await applyBulkImportAsync(planned.incoming, [existingCat], memory.persistence, { chunkSize: 2 });
    expect(applied.stats.added).toBe(3);
    expect(applied.entries.filter((entry) => entry.lang === 'uk').map((entry) => entry.word)).toEqual(['cat']);
    expect(applied.entries.find((entry) => entry.word === 'cat' && entry.lang === 'en')).toMatchObject({
      translation: 'кіт',
      frequency: 4, // existing frequency preserved
    });
  });

  it('plans and applies a CSV without a lang column using the default en', async () => {
    const memory = createMemoryPersistence();
    const planned = await planCsvImportAsync('word,translation\ncat,кіт\ndog,собака', { existing: [] });
    expect(planned.incoming.every((entry) => entry.lang === 'en')).toBe(true);

    const applied = await applyBulkImportAsync(planned.incoming, [], memory.persistence);
    expect(applied.entries.every((entry) => entry.lang === 'en')).toBe(true);
    expect(applied.stats.added).toBe(2);
  });

  it('planBulkImportFromCsv (sync) still works for callers that do not need progress', () => {
    const plan = planBulkImportFromCsv(csv, { existing: [existingCat], langColumn: 'lang' });
    expect(plan.stats.added).toBe(3);
    expect(plan.updated).toHaveLength(1);
  });
});