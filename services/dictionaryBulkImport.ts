/**
 * dictionaryBulkImport.ts — pure dedupe/merge logic for Dictionary bulk import.
 *
 * WHY: The Dictionary is stored in books.db (services/dictDb.ts) with a UNIQUE index on
 * (word, lang). dictDb.insertEntry() lowercases the word and, on conflict, only increments
 * frequency — it silently drops a translated/contextual import. Bulk import needs an explicit,
 * testable plan before touching the DB, so this module has no IO and no side effects.
 *
 * MERGE RULE (documented and implemented exactly):
 *  1. Key = normalizeTerm(word) + "\u0000" + normalizeLang(lang).
 *     normalizeTerm = NFC, collapse whitespace, trim, lowercase. No stemming/lemmatization:
 *     the dictionary key is the surface form the app looks up; a lemma would need a
 *     morphological analyzer and is out of scope.
 *  2. Incoming duplicates inside one import are folded into the first occurrence:
 *     first non-empty translation/context/surfaceForm/bookId wins, frequencies add.
 *  3. An existing entry is canonical. Its id, createdAt, word (existing casing),
 *     surfaceForm, bookId and frequency are preserved. The import only fills fields that
 *     are empty in the existing row: translation, then context. It never overwrites a
 *     non-empty translation/context and never inflates frequency.
 *  4. New keys become entries with normalized word (lowercase, as dictDb stores it),
 *     original surfaceForm, and frequency = summed in-import frequency (default 1).
 *  5. Rows with an empty/whitespace-only word are skipped and reported; they are never
 *    written. Missing lang defaults to "en" (same default as the JSON importer).
 *
 * Consequences: importing the same CSV twice adds nothing and updates nothing (idempotent);
 * importing a curated translation over an existing user translation is a no-op by design.
 * If a product decision later wants "import wins", change mergeWithExisting only.
 */

export interface DictionaryEntryLike {
  /** Omit for new rows; dictDb assigns the integer id and the store exposes it as a string. */
  id?: string;
  word: string;
  surfaceForm?: string;
  translation: string;
  context: string;
  lang: string;
  bookId?: string;
  frequency?: number;
  createdAt?: number;
}

export interface DictionaryImportInput {
  word: string;
  translation?: string;
  context?: string;
  surfaceForm?: string;
  lang?: string;
  bookId?: string;
  frequency?: number;
}

export type MergeChange = 'translation' | 'context';

export interface BulkImportUpdate {
  entry: DictionaryEntryLike;
  /** id of the pre-existing row, for auditing/patching. */
  previousId?: string;
  changes: MergeChange[];
}

export interface BulkImportSkip {
  word: string;
  lang: string;
  reason: 'empty-word';
  /** Index in the original incoming array (useful for reporting/UI). */
  index: number;
}

export interface BulkImportStats {
  totalIncoming: number;
  /** Distinct non-empty keys after in-batch dedupe (includes keys that match existing). */
  uniqueIncoming: number;
  /** Incoming rows folded into an earlier row of the same batch. */
  duplicatesInBatch: number;
  added: number;
  updated: number;
  unchanged: number;
  skipped: number;
}

export interface BulkImportResult {
  /** Merged snapshot: existing order preserved, new entries appended in import order. */
  entries: DictionaryEntryLike[];
  added: DictionaryEntryLike[];
  updated: BulkImportUpdate[];
  skipped: BulkImportSkip[];
  stats: BulkImportStats;
}

export const DEFAULT_DICTIONARY_LANG = 'en';

/** NFC + collapse whitespace + trim + lowercase. Locale-independent (no toLocaleLowerCase). */
export function normalizeTerm(term: string): string {
  return term.normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();
}

export function normalizeLang(lang?: string | null): string {
  const trimmed = (lang ?? '').trim();
  return trimmed ? trimmed.toLowerCase() : DEFAULT_DICTIONARY_LANG;
}

function clean(value?: string | null): string {
  return (value ?? '').trim();
}

function hasText(value?: string | null): boolean {
  return clean(value).length > 0;
}

function toFrequency(value?: number | null): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 1;
  return Math.max(1, Math.floor(value));
}

function makeKey(word: string, lang: string): string {
  return `${normalizeTerm(word)}\u0000${normalizeLang(lang)}`;
}

interface BatchEntry extends DictionaryImportInput {
  frequency: number;
}

/** Fold a duplicate row into the first row of the batch: fill empties, add frequency. */
function mergeBatchDuplicate(target: BatchEntry, extra: DictionaryImportInput): BatchEntry {
  return {
    ...target,
    translation: hasText(target.translation) ? target.translation : extra.translation,
    context: hasText(target.context) ? target.context : extra.context,
    surfaceForm: hasText(target.surfaceForm) ? target.surfaceForm : extra.surfaceForm,
    bookId: hasText(target.bookId) ? target.bookId : extra.bookId,
    frequency: target.frequency + toFrequency(extra.frequency),
  };
}

/** Existing is canonical: fill only empty translation/context, preserve everything else. */
function mergeWithExisting(existing: DictionaryEntryLike, incoming: DictionaryImportInput): DictionaryEntryLike {
  const translation = hasText(existing.translation) ? existing.translation : clean(incoming.translation);
  const context = hasText(existing.context) ? existing.context : clean(incoming.context);
  if (translation === existing.translation && context === existing.context) return existing;

  return { ...existing, translation, context };
}

function createEntry(input: DictionaryImportInput): DictionaryEntryLike {
  const word = clean(input.word);
  const entry: DictionaryEntryLike = {
    // dictDb stores the lowercase/normalized word and keeps the original in surfaceForm.
    word: normalizeTerm(word),
    surfaceForm: clean(input.surfaceForm) || word,
    translation: clean(input.translation),
    context: clean(input.context),
    lang: normalizeLang(input.lang),
    frequency: toFrequency(input.frequency),
  };

  const bookId = clean(input.bookId);
  if (bookId) entry.bookId = bookId;

  return entry;
}

/**
 * Pure dedupe/merge. No DB, no mutation of inputs, deterministic output order.
 *
 * Invariant: added + updated + unchanged + skipped + duplicatesInBatch === totalIncoming.
 */
export function mergeDictionaryEntries(
  existing: readonly DictionaryEntryLike[],
  incoming: readonly DictionaryImportInput[],
): BulkImportResult {
  // Existing entries first, in their current order. First row wins a duplicate key
  // (the DB unique index makes this impossible in practice; keeps the function total).
  const finalByKey = new Map<string, DictionaryEntryLike>();
  const order: string[] = [];

  existing.forEach((entry, index) => {
    const word = clean(entry.word);
    const lang = normalizeLang(entry.lang);
    const key = word ? makeKey(word, lang) : `__invalid_${index}`;
    if (finalByKey.has(key)) return;
    finalByKey.set(key, entry);
    order.push(key);
  });

  // Pass 1: dedupe the import itself (first row wins, frequencies add).
  const batchOrder: string[] = [];
  const batch = new Map<string, BatchEntry>();
  const skipped: BulkImportSkip[] = [];
  let duplicatesInBatch = 0;

  incoming.forEach((raw, index) => {
    const word = clean(raw.word);
    const lang = normalizeLang(raw.lang);

    if (!word) {
      skipped.push({ word, lang, reason: 'empty-word', index });
      return;
    }

    const key = makeKey(word, lang);
    const current = batch.get(key);
    if (!current) {
      batch.set(key, { ...raw, word, lang, frequency: toFrequency(raw.frequency) });
      batchOrder.push(key);
      return;
    }

    duplicatesInBatch += 1;
    batch.set(key, mergeBatchDuplicate(current, { ...raw, word, lang }));
  });

  // Pass 2: reconcile the de-duplicated batch with existing rows.
  const added: DictionaryEntryLike[] = [];
  const updated: BulkImportUpdate[] = [];
  let unchanged = 0;

  for (const key of batchOrder) {
    const incomingEntry = batch.get(key)!;
    const existingEntry = finalByKey.get(key);

    if (!existingEntry) {
      const created = createEntry(incomingEntry);
      finalByKey.set(key, created);
      order.push(key);
      added.push(created);
      continue;
    }

    const merged = mergeWithExisting(existingEntry, incomingEntry);
    if (merged === existingEntry) {
      unchanged += 1;
      continue;
    }

    finalByKey.set(key, merged);
    const changes: MergeChange[] = [];
    if (merged.translation !== existingEntry.translation) changes.push('translation');
    if (merged.context !== existingEntry.context) changes.push('context');
    updated.push({ entry: merged, previousId: existingEntry.id, changes });
  }

  return {
    entries: order.map((key) => finalByKey.get(key)!),
    added,
    updated,
    skipped,
    stats: {
      totalIncoming: incoming.length,
      uniqueIncoming: batchOrder.length,
      duplicatesInBatch,
      added: added.length,
      updated: updated.length,
      unchanged,
      skipped: skipped.length,
    },
  };
}