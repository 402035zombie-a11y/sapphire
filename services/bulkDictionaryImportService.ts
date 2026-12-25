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
import { dictionaryCsvToEntries, type DictionaryCsvOptions } from './csvParser';

export interface BulkImportPersistence {
  importEntries(entries: DictionaryEntryLike[]): number;
  updateEntry(id: string, patch: { translation?: string; context?: string }): void;
  getAllEntries(): DictionaryEntryLike[];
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

/** Execute a plan through the injected storage and return the post-write snapshot. */
export function applyBulkImport(
  incoming: readonly DictionaryImportInput[],
  existing: readonly DictionaryEntryLike[],
  persistence: BulkImportPersistence,
): BulkImportResult {
  const plan = mergeDictionaryEntries(existing, incoming);

  if (plan.added.length > 0) persistence.importEntries(plan.added);

  for (const update of plan.updated) {
    if (update.entry.id == null) continue;
    const patch: { translation?: string; context?: string } = {};
    if (update.changes.includes('translation')) patch.translation = update.entry.translation;
    if (update.changes.includes('context')) patch.context = update.entry.context;
    persistence.updateEntry(update.entry.id, patch);
  }

  return { ...plan, entries: persistence.getAllEntries() };
}