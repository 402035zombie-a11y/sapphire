/**
 * bulkDictionaryImportService.ts — thin orchestration between pure logic and storage.
 *
 * The core (dictionaryBulkImport.ts) is pure: it never touches the DB. This layer:
 *  - plans a CSV import (parse CSV -> map columns -> dedupe/merge), and
 *  - applies a plan through an injected persistence adapter, so it is testable with an
 *    in-memory fake and can be backed by dictDb in the app without dragging expo-sqlite
 *    into the pure modules.
 *
 * Persistence contract:
 *  - importEntries(entries) inserts only NEW keys (pure plan.added, no ids yet;
 *    dictDb.importEntriesBatch assigns them) and returns how many were inserted.
 *  - updateEntry(id, patch) patches an EXISTING row. Only translation/context are patched,
 *    matching dictDb.updateTranslation; ids/createdAt/surfaceForm/bookId/frequency are
 *    immutable under the merge rule.
 *  - getAllEntries() returns the post-write snapshot in the same DictionaryEntryLike shape.
 *  - runInTransaction / runInTransactionAsync are OPTIONAL. When present, the whole write
 *    phase runs in one transaction and a mid-way error rolls every write back (the
 *    dictionary keeps its pre-import state). Adapters that cannot transact omit them:
 *    the import then writes sequentially, and a mid-way error leaves partial updates —
 *    the documented limitation. The app adapter (dictDb) always provides both.
 *
 * The returned `entries` is the post-write snapshot; `added`/`updated` describe the plan
 * (added entries carry no id until the persistence layer assigns one).
 */

import {
  mergeDictionaryEntries,
  type BulkImportResult,
  type DictionaryEntryLike,
  type DictionaryImportInput,
} from './dictionaryBulkImport';
import {
  dictionaryCsvToEntries,
  dictionaryCsvToEntriesAsync,
  type DictionaryCsvEntry,
  type DictionaryCsvOptions,
} from './csvParser';

export interface BulkImportPersistence {
  importEntries(entries: DictionaryEntryLike[]): number;
  updateEntry(id: string, patch: { translation?: string; context?: string }): void;
  getAllEntries(): DictionaryEntryLike[];
  /**
   * Optional: run the entire write phase in one transaction. If `fn` throws, the
   * storage must roll back every write so the dictionary is exactly as it was before
   * the import (no partial inserts/updates).
   */
  runInTransaction?: <T>(fn: () => T) => T;
  /** Async variant: lets applyBulkImportAsync chunk writes and yield between chunks. */
  runInTransactionAsync?: <T>(fn: () => Promise<T>) => Promise<T>;
}

export interface PlanBulkImportFromCsvOptions extends DictionaryCsvOptions {
  existing: readonly DictionaryEntryLike[];
}

/** Pure CSV -> entries -> merge plan. Use this to show counts before writing. */
export function planBulkImportFromCsv(
  csvText: string,
  options: PlanBulkImportFromCsvOptions,
): BulkImportResult {
  const { existing, ...csvOptions } = options;
  const incoming = dictionaryCsvToEntries(csvText, csvOptions);
  return mergeDictionaryEntries(existing, incoming);
}

export interface BulkImportProgress {
  /** 'planning' = CSV rows parsed; 'writing' = rows inserted/patched. */
  phase: 'planning' | 'writing';
  /** Units completed (parsed rows while planning, writes while applying). */
  done: number;
  /** Total units; 0 while planning (the row count isn't known until the file ends). */
  total: number;
}

export interface ApplyBulkImportOptions {
  /** Writes per chunk between UI yields. Defaults to 500. */
  chunkSize?: number;
  /** Called after each chunk with progress. */
  onProgress?: (info: BulkImportProgress) => void;
  /** Awaited between chunks; defaults to a 0ms timer so React can paint. */
  yieldToUI?: () => Promise<void>;
}

const defaultChunkSize = 500;
const defaultYieldToUI = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

interface WritePlan {
  added: DictionaryEntryLike[];
  updates: { id: string; patch: { translation?: string; context?: string } }[];
}

/** Flatten the plan into the exact writes applyBulkImport performs (id-guard included). */
function splitWrites(plan: BulkImportResult): WritePlan {
  const updates: WritePlan['updates'] = [];
  for (const update of plan.updated) {
    if (update.entry.id == null) continue;
    const patch: { translation?: string; context?: string } = {};
    if (update.changes.includes('translation')) patch.translation = update.entry.translation;
    if (update.changes.includes('context')) patch.context = update.entry.context;
    updates.push({ id: update.entry.id, patch });
  }
  return { added: plan.added, updates };
}

function writeSync(persistence: BulkImportPersistence, writes: WritePlan): void {
  if (writes.added.length > 0) persistence.importEntries(writes.added);
  for (const update of writes.updates) persistence.updateEntry(update.id, update.patch);
}

function applyWritesSync(persistence: BulkImportPersistence, writes: WritePlan): void {
  if (persistence.runInTransaction) persistence.runInTransaction(() => writeSync(persistence, writes));
  else writeSync(persistence, writes); // documented fallback: no transaction support
}

/** Execute a plan through the injected storage and return the post-write snapshot. */
export function applyBulkImport(
  incoming: readonly DictionaryImportInput[],
  existing: readonly DictionaryEntryLike[],
  persistence: BulkImportPersistence,
): BulkImportResult {
  const plan = mergeDictionaryEntries(existing, incoming);
  applyWritesSync(persistence, splitWrites(plan));
  return { ...plan, entries: persistence.getAllEntries() };
}

/**
 * Apply with chunked writes + UI yields, optionally inside one transaction.
 *
 * The plan is computed once (same merge semantics as the sync path), then writes are
 * sent in chunks of `chunkSize` with `yieldToUI()` between chunks so the app stays
 * responsive and `onProgress` can render "Writing x of y". When the adapter provides
 * runInTransactionAsync every chunk runs in a single transaction: a mid-way error
 * rolls the whole import back (nothing partial remains). Without it the chunks are
 * committed one by one — a mid-way error then leaves partial updates (documented;
 * the app adapter always provides the transaction).
 */
export async function applyBulkImportAsync(
  incoming: readonly DictionaryImportInput[],
  existing: readonly DictionaryEntryLike[],
  persistence: BulkImportPersistence,
  options: ApplyBulkImportOptions = {},
): Promise<BulkImportResult> {
  const chunkSize = Math.max(1, options.chunkSize ?? defaultChunkSize);
  const yieldToUI = options.yieldToUI ?? defaultYieldToUI;

  const plan = mergeDictionaryEntries(existing, incoming);
  const writes = splitWrites(plan);
  const total = writes.added.length + writes.updates.length;

  const batches: { apply: () => void; count: number }[] = [];
  for (let i = 0; i < writes.added.length; i += chunkSize) {
    const entries = writes.added.slice(i, i + chunkSize);
    batches.push({ apply: () => persistence.importEntries(entries), count: entries.length });
  }
  for (let i = 0; i < writes.updates.length; i += chunkSize) {
    const updates = writes.updates.slice(i, i + chunkSize);
    batches.push({
      apply: () => {
        for (const update of updates) persistence.updateEntry(update.id, update.patch);
      },
      count: updates.length,
    });
  }

  let done = 0;
  const report = (): void => options.onProgress?.({ phase: 'writing', done, total });

  const runBatches = async (): Promise<void> => {
    for (const batch of batches) {
      batch.apply();
      done += batch.count;
      report();
      await yieldToUI();
    }
  };

  if (persistence.runInTransactionAsync) {
    await persistence.runInTransactionAsync(runBatches);
  } else {
    await runBatches();
  }

  return { ...plan, entries: persistence.getAllEntries() };
}

export interface PlannedCsvImport {
  /** Merged plan (counts + post-merge entries, no ids assigned yet). */
  result: BulkImportResult;
  /** Parsed rows in file order after empty-word/empty-translation filtering. */
  incoming: DictionaryCsvEntry[];
}

export interface PlanCsvImportAsyncOptions extends PlanBulkImportFromCsvOptions {
  /** Records parsed between UI yields. Defaults to 2000. */
  chunkSize?: number;
  /** Awaited between chunks; defaults to a 0ms timer so React can paint. */
  yieldToUI?: () => Promise<void>;
  /** Reporting hook; parse progress is reported as phase 'planning' with total 0. */
  onProgress?: (info: BulkImportProgress) => void;
}

/**
 * Parse a CSV in yielding chunks and merge it — one call for the UI's preview step.
 * Returns the parsed rows too, so apply can reuse them instead of re-parsing.
 */
export async function planCsvImportAsync(
  csvText: string,
  options: PlanCsvImportAsyncOptions,
): Promise<PlannedCsvImport> {
  const { existing, ...csvOptions } = options;
  const incoming = await dictionaryCsvToEntriesAsync(csvText, csvOptions, {
    chunkSize: options.chunkSize,
    yieldToUI: options.yieldToUI,
    onProgress: (info) => options.onProgress?.({ phase: 'planning', done: info.rows, total: 0 }),
  });
  return { result: mergeDictionaryEntries(existing, incoming), incoming };
}

/** Same as planBulkImportFromCsv but parses in chunks and yields to the UI. */
export async function planBulkImportFromCsvAsync(
  csvText: string,
  options: PlanCsvImportAsyncOptions,
): Promise<BulkImportResult> {
  return (await planCsvImportAsync(csvText, options)).result;
}