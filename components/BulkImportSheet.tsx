/**
 * BulkImportSheet.tsx — CSV bulk import wired into the Dictionary UI.
 *
 * Flow: choose a .csv/.txt/.tsv file (expo-document-picker) or paste CSV text →
 * chunked preview plan (pure, no writes; yields so the UI can show progress and stay
 * responsive) → CONFIRM (existing-wins policy stated explicitly) → chunked apply
 * inside a single DB transaction with progress → results (counts + skipped rows/errors).
 *
 * The plan/apply logic is the pure service from 22075c7:
 *   services/csvParser.ts (dictionaryCsvToEntries(_Async) / parseCsv(_Async))
 *   services/dictionaryBulkImport.ts (mergeDictionaryEntries)
 *   services/bulkDictionaryImportService.ts (planCsvImportAsync / applyBulkImport(_Async))
 * This file only adapts dictDb (books.db, services/dictDb.ts) to the
 * BulkImportPersistence contract and drives the UX. It never rewrites the service.
 *
 * Merge rule surfaced to the user: an existing entry is canonical — the import only
 * fills an EMPTY translation or context. Non-empty values, ids, createdAt, word
 * casing, surfaceForm, bookId and frequency are preserved.
 *
 * Large files: parsing and writing are chunked (2000 rows / 500 writes per chunk) with
 * a yield between chunks, so the JS thread is not blocked for the whole file and the
 * progress indicator stays live. A single-language CSV without a language column uses
 * the selector below (default "en"); a "lang"/"language"/"locale" column wins per row
 * and empty cells fall back to the selector. Column index overrides (0-based) let the
 * importer map non-standard layouts; leave blank to auto-detect.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, TextInput, TouchableOpacity, View, ActivityIndicator } from 'react-native';
import ModalSheet from './ModalSheet';
import ProgressBar from './ProgressBar';
import { useTheme } from '../theme/ThemeContext';
import { useAdaptive } from '../theme/useAdaptive';
import { surface } from '../theme/neu';
import { FONTS } from '../theme/constants';
import { useT } from '../i18n';
import * as dictDb from '../services/dictDb';
import {
  applyBulkImportAsync,
  planCsvImportAsync,
  type BulkImportPersistence,
} from '../services/bulkDictionaryImportService';
import {
  findDroppedCsvRows,
  findLangColumn,
  inspectCsvHeader,
  type DictionaryCsvOptions,
} from '../services/csvParser';
import type { BulkImportResult, DictionaryEntryLike } from '../services/dictionaryBulkImport';
import type { DictionaryCsvEntry } from '../services/csvParser';
import type { BulkImportProgress } from '../services/bulkDictionaryImportService';
import { useDictionaryStore } from '../store/dictionaryStore';

export interface BulkImportSheetProps {
  visible: boolean;
  onClose: () => void;
}

/** Quick-pick languages for the "file-wide language" fallback (default en). */
const QUICK_LANGS = ['en', 'uk', 'de', 'fr', 'es', 'it', 'pt', 'pl', 'ru'] as const;

/** Mirror of csvParser's auto-detected word column (reporting only — the plan is authoritative). */
const WORD_COLUMN_RE = /^(word|term|lemma|front|source|question|original|text|expression)$/i;
/** Mirror of csvParser's auto-detected translation column (reporting only). */
const TRANSLATION_COLUMN_RE = /^(translation|translate|definition|meaning|back|response|target|equivalent)$/i;

const PARSE_CHUNK_SIZE = 2000;
const WRITE_CHUNK_SIZE = 500;

export interface DroppedRows {
  /** 1-based data-row numbers (header excluded) with an empty word cell. */
  emptyWord: number[];
  /** 1-based data-row numbers with a word but an empty translation cell. */
  emptyTranslation: number[];
}

const EMPTY_DROPPED: DroppedRows = { emptyWord: [], emptyTranslation: [] };

/**
 * Rows the CSV mapper silently drops (csvParser skips empty words and, by default,
 * empty translations). Reported here so the results screen can name them; the
 * authoritative plan/apply is still planCsvImportAsync/applyBulkImportAsync.
 * Column overrides are honoured so the reported rows match what will be imported.
 * When the header is custom (no recognized word/translation token) we return empty
 * and let the plan's descriptive error surface instead.
 */
function scanDroppedRows(csvText: string, options: DictionaryCsvOptions): DroppedRows {
  try {
    return findDroppedCsvRows(csvText, options);
  } catch {
    return EMPTY_DROPPED;
  }
}

/** dictDb row → the plain shape the bulk-import service expects (id becomes a string). */
function rowToEntryLike(row: dictDb.DictRow): DictionaryEntryLike {
  return {
    id: String(row.id),
    word: row.word,
    surfaceForm: row.surfaceForm,
    translation: row.translation,
    context: row.context,
    lang: row.lang,
    bookId: row.bookId,
    frequency: row.frequency,
    createdAt: row.createdAt,
  };
}

/**
 * The adapter required by applyBulkImportAsync:
 *  - importEntries  → dictDb.importEntriesBatch (one transaction; returns inserted count)
 *  - updateEntry    → dictDb.updateTranslation(Number(id), patch) (translation/context only)
 *  - getAllEntries  → fresh dictDb snapshot mapped to DictionaryEntryLike
 *  - runInTransaction(Async) → dictDb's transaction helpers, so the whole write phase
 *    commits or rolls back together. dictDb joins an outer transaction instead of
 *    nesting BEGIN, so this is safe even if a later change wraps the apply again.
 */
function createPersistence(): BulkImportPersistence {
  return {
    importEntries: (entries) => dictDb.importEntriesBatch(entries),
    updateEntry: (id, patch) => dictDb.updateTranslation(Number(id), patch),
    getAllEntries: () => dictDb.getAllEntries().map(rowToEntryLike),
    runInTransaction: (fn) => dictDb.withDictTransactionSync(fn),
    runInTransactionAsync: (fn) => dictDb.withDictTransactionAsync(fn),
  };
}

/** Parse a 0-based column override; blank means "auto-detect". */
function parseColumnOverride(raw: string, label: string): number | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const value = Number(trimmed);
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`${label} must be a non-negative whole number (0-based column index).`);
  }
  return value;
}

function makeStyles(a: ReturnType<typeof useAdaptive>, theme: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    title: { fontSize: a.h2, fontFamily: FONTS.bold, color: theme.primaryText },
    hint: { fontSize: a.small_fs, color: theme.secondaryText, lineHeight: a.small_fs * 1.35 },
    section: { fontSize: a.body, fontFamily: FONTS.bold, color: theme.primaryText, marginTop: a.gap },
    line: { fontSize: a.body, color: theme.primaryText, marginTop: 4 },
    policy: { ...surface(theme, 'inset', { radius: a.radius }), padding: a.pad, marginTop: a.gap },
    policyText: { fontSize: a.small_fs, color: theme.primaryText, lineHeight: a.small_fs * 1.4 },
    list: { fontSize: a.small_fs, color: theme.secondaryText, marginTop: 4 },
    error: {
      ...surface(theme, 'inset', { radius: a.radius }),
      padding: a.pad,
      marginTop: a.gap,
      borderWidth: 1,
      borderColor: theme.danger,
    },
    errorText: { fontSize: a.small_fs, color: theme.danger, lineHeight: a.small_fs * 1.4 },
    button: {
      ...surface(theme, 'primary', { radius: a.radius }),
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: Math.round(14 * Math.max(0.9, a.scale)),
      borderRadius: a.radius,
      marginTop: a.gap,
    },
    buttonText: { fontSize: a.body, fontFamily: FONTS.bold, color: theme.onPrimary },
    buttonSecondary: {
      ...surface(theme, 'inset', { radius: a.radius }),
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: Math.round(14 * Math.max(0.9, a.scale)),
      borderRadius: a.radius,
      marginTop: a.gap,
    },
    buttonTextSecondary: { fontSize: a.body, fontFamily: FONTS.bold, color: theme.primaryText },
    input: {
      ...surface(theme, 'inset', { radius: a.radius }),
      borderRadius: a.radius,
      paddingHorizontal: a.pad,
      paddingVertical: 10,
      minHeight: 170,
      fontSize: a.body,
      color: theme.primaryText,
      textAlignVertical: 'top',
    },
    fileRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    langRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: a.gap },
    langChip: {
      ...surface(theme, 'inset', { radius: a.radius / 2 }),
      paddingHorizontal: a.pad,
      paddingVertical: 6,
      borderWidth: 1,
      borderColor: theme.border,
    },
    langChipActive: { borderColor: theme.primary, backgroundColor: theme.selected },
    langChipText: { fontSize: a.small_fs, color: theme.primaryText, fontFamily: FONTS.bold },
    progressBox: { marginTop: a.gap },
    progressRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 },
    progressText: { fontSize: a.small_fs, color: theme.secondaryText },
    columnRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: a.gap },
    columnLabel: { fontSize: a.small_fs, color: theme.secondaryText, flex: 1 },
    columnInput: {
      ...surface(theme, 'inset', { radius: a.radius / 2 }),
      width: 72,
      paddingHorizontal: a.pad,
      paddingVertical: 6,
      fontSize: a.small_fs,
      color: theme.primaryText,
      textAlign: 'center',
    },
  });
}

export default function BulkImportSheet({ visible, onClose }: BulkImportSheetProps) {
  const t = useT();
  const theme = useTheme();
  const a = useAdaptive();
  const styles = useMemo(() => makeStyles(a, theme), [a, theme]);

  const [csv, setCsv] = useState('');
  const [fileName, setFileName] = useState('');
  const [stage, setStage] = useState<'input' | 'confirm' | 'results'>('input');
  const [plan, setPlan] = useState<BulkImportResult | null>(null);
  /** Parsed rows behind `plan`; reused by apply so the CSV is parsed only once. */
  const [incoming, setIncoming] = useState<DictionaryCsvEntry[] | null>(null);
  const [result, setResult] = useState<BulkImportResult | null>(null);
  const [dropped, setDropped] = useState<DroppedRows>(EMPTY_DROPPED);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<BulkImportProgress | null>(null);
  const [language, setLanguage] = useState('en');
  const [wordColumn, setWordColumn] = useState('');
  const [translationColumn, setTranslationColumn] = useState('');
  const [contextColumn, setContextColumn] = useState('');
  /** Guards against double-submit (the async preview/apply outlive the button disable). */
  const inFlight = useRef(false);

  // Reset whenever the sheet is closed so a reopen always starts from the input.
  useEffect(() => {
    if (visible) return;
    setCsv('');
    setFileName('');
    setStage('input');
    setPlan(null);
    setIncoming(null);
    setResult(null);
    setDropped(EMPTY_DROPPED);
    setError(null);
    setBusy(false);
    inFlight.current = false;
    setProgress(null);
    setLanguage('en');
    setWordColumn('');
    setTranslationColumn('');
    setContextColumn('');
  }, [visible]);

  /** Column overrides parsed from the text inputs; blank means "auto-detect". */
  function readColumnOptions(): DictionaryCsvOptions | null {
    try {
      return {
        wordColumn: parseColumnOverride(wordColumn, 'Word column'),
        translationColumn: parseColumnOverride(translationColumn, 'Translation column'),
        contextColumn: parseColumnOverride(contextColumn, 'Context column'),
      };
    } catch (e: any) {
      setError(e?.message ?? String(e));
      return null;
    }
  }

  const preview = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setError(null);
    if (!csv.trim()) {
      setError(t('Paste CSV text or choose a CSV file first.'));
      inFlight.current = false;
      return;
    }
    const columns = readColumnOptions();
    if (!columns) {
      inFlight.current = false; // error already surfaced
      return;
    }

    // A lang/language/locale column wins per row; empty cells fall back to `language`.
    const detectedLangColumn = findLangColumn(inspectCsvHeader(csv).headers);
    const importOptions: DictionaryCsvOptions = {
      ...columns,
      lang: language,
      ...(detectedLangColumn != null ? { langColumn: detectedLangColumn } : {}),
    };

    setBusy(true);
    setProgress({ phase: 'planning', done: 0, total: 0 });
    try {
      const existing = dictDb.getAllEntries().map(rowToEntryLike);
      const planned = await planCsvImportAsync(csv, {
        existing,
        ...importOptions,
        chunkSize: PARSE_CHUNK_SIZE,
        onProgress: (info) => setProgress(info),
      });

      if (planned.result.stats.totalIncoming === 0) {
        setError(
          t('No rows with a word and a translation were found. Add headers like "word,translation" or check the file.'),
        );
        setProgress(null);
        return;
      }

      setDropped(scanDroppedRows(csv, importOptions));
      setIncoming(planned.incoming);
      setPlan(planned.result);
      setStage('confirm');
    } catch (e: any) {
      // Missing word/translation column, bad delimiter/column index, malformed CSV, etc.
      setError(e?.message ?? String(e));
    } finally {
      setBusy(false);
      inFlight.current = false;
      setProgress(null);
    }
  }, [csv, wordColumn, translationColumn, contextColumn, language, t]);

  const apply = useCallback(async () => {
    if (!plan || !incoming) return;
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    setProgress({ phase: 'writing', done: 0, total: plan.stats.added + plan.stats.updated });
    try {
      // Re-read the DB so the apply uses the freshest state; the parsed rows from the
      // preview are reused (the CSV was already parsed with the same options). The
      // result (and its post-write snapshot) is what the user sees.
      const existing = dictDb.getAllEntries().map(rowToEntryLike);
      const next = await applyBulkImportAsync(incoming, existing, createPersistence(), {
        chunkSize: WRITE_CHUNK_SIZE,
        onProgress: (info) => {
          if (info.phase === 'writing') setProgress(info);
        },
      });
      useDictionaryStore.getState().reload();
      setResult(next);
      setStage('results');
    } catch (e: any) {
      // A transactional adapter rolls the whole import back here; the dictionary is
      // unchanged and the user sees the error instead of a partial import.
      setError(e?.message ?? String(e));
    } finally {
      setBusy(false);
      inFlight.current = false;
      setProgress(null);
    }
  }, [plan, incoming]);

  const pickFile = useCallback(async () => {
    setError(null);
    try {
      // Static require: lazy at call time and Jest-friendly (the node test environment
      // has no VM-modules dynamic-import support).
      const DocumentPicker = require('expo-document-picker') as typeof import('expo-document-picker');
      const res = await DocumentPicker.getDocumentAsync({
        type: ['text/csv', 'text/plain', 'application/vnd.ms-excel', 'application/octet-stream', '*/*'],
        copyToCacheDirectory: true,
      });
      if (res.canceled || !res.assets?.[0]) return;
      const asset = res.assets[0];
      const name = asset.name ?? '';
      if (!/\.(csv|txt|tsv)$/i.test(name)) {
        setError(t('Please choose a .csv, .txt or .tsv file.'));
        return;
      }
      // @ts-ignore — legacy API (same pattern as the JSON import)
      const FileSystem = require('expo-file-system/legacy');
      const text = await FileSystem.readAsStringAsync(asset.uri, { encoding: 'utf8' });
      setCsv(String(text));
      setFileName(name);
    } catch (e: any) {
      setError(e?.message ?? String(e));
    }
  }, [t]);

  const skippedTotal = (result?.stats.skipped ?? plan?.stats.skipped ?? 0) + dropped.emptyWord.length + dropped.emptyTranslation.length;

  const skippedDetails = useMemo(() => {
    const lines = [
      ...dropped.emptyWord.map((n) => `Data row ${n}: empty word — not imported.`),
      ...dropped.emptyTranslation.map((n) => `Data row ${n}: empty translation — not imported.`),
    ];
    // Defensive: the CSV mapper drops empty words before the merge, so this is
    // normally empty; if it ever fires, show the service's reported indices.
    for (const skip of result?.skipped ?? []) lines.push(`Row ${skip.index + 1}: ${skip.reason} — not imported.`);
    return lines;
  }, [dropped, result]);

  /** Languages present in the parsed file, counts included (null when a single language). */
  const languageSummary = useMemo(() => {
    if (!incoming) return null;
    const counts = new Map<string, number>();
    for (const entry of incoming) counts.set(entry.lang, (counts.get(entry.lang) ?? 0) + 1);
    if (counts.size <= 1) return null;
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([lang, n]) => `${lang} (${n})`).join(', ');
  }, [incoming]);

  const addedPreview = (plan?.added ?? []).slice(0, 12).map((e) => e.surfaceForm || e.word);
  const completingPreview = (plan?.updated ?? []).slice(0, 12).map((u) => u.entry.surfaceForm || u.entry.word);

  const renderButton = (label: string, onPress: () => void, secondary = false, disabled = false) => (
    <TouchableOpacity
      style={[secondary ? styles.buttonSecondary : styles.button, disabled && { opacity: 0.5 }]}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <Text style={[secondary ? styles.buttonTextSecondary : styles.buttonText]}>{label}</Text>
    </TouchableOpacity>
  );

  const renderProgress = () => {
    if (!progress) return null;
    const isWriting = progress.phase === 'writing';
    const label = isWriting
      ? t('Writing: {n} of {m}').replace(/\{n\}/g, String(progress.done)).replace(/\{m\}/g, String(progress.total))
      : t('Reading CSV… row {n}').replace(/\{n\}/g, String(progress.done));
    return (
      <View style={styles.progressBox}>
        <View style={styles.progressRow}>
          <ActivityIndicator size="small" />
          <Text style={styles.progressText}>{label}</Text>
        </View>
        {progress.total > 0 ? <ProgressBar progress={progress.done / progress.total} /> : null}
      </View>
    );
  };

  return (
    <ModalSheet visible={visible} onClose={onClose} backdropLabel={t('Close')}>
      <Text style={styles.title}>{t('Bulk CSV import')}</Text>

      {stage === 'input' && (
        <View>
          <Text style={styles.hint}>
            {t('Choose a .csv/.txt/.tsv file or paste CSV text below. Columns: word, translation, optional context. One language per file (en by default), or a lang column for mixed languages.')}
          </Text>

          <View style={{ marginTop: a.gap }}>
            {renderButton(t('Choose CSV file…'), pickFile)}
          </View>

          {fileName ? <Text style={[styles.list, { marginTop: 6 }]}>{fileName}</Text> : null}

          <TextInput
            accessibilityLabel="CSV text"
            style={[styles.input, { marginTop: a.gap }]}
            placeholder={'word,translation,context\nhello,hello world,"A greeting"\ncat,кіт,"animal"'}
            placeholderTextColor={theme.secondaryText}
            value={csv}
            onChangeText={(text) => {
              setCsv(text);
              setError(null);
            }}
            multiline
            textAlignVertical="top"
          />

          <Text style={[styles.section, { marginTop: a.gap }]}>{t('Language')}</Text>
          <Text style={styles.hint}>
            {t('Used for rows without a language column. A lang/language/locale column in the file wins per row; empty cells use this.')}
          </Text>
          <View style={styles.langRow}>
            {QUICK_LANGS.map((code) => {
              const active = language === code;
              return (
                <TouchableOpacity
                  key={code}
                  style={[styles.langChip, active && styles.langChipActive]}
                  onPress={() => setLanguage(code)}
                  accessibilityRole="button"
                  accessibilityLabel={`Language ${code}`}
                  accessibilityState={{ selected: active }}
                >
                  <Text style={styles.langChipText}>{code}</Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <Text style={[styles.section, { marginTop: a.gap }]}>{t('Columns (optional)')}</Text>
          <Text style={styles.hint}>
            {t('0-based column indices, blank = auto-detect. Override when the layout is not word,translation,context.')}
          </Text>
          <View style={styles.columnRow}>
            <Text style={styles.columnLabel}>{t('Word column')}</Text>
            <TextInput
              accessibilityLabel="Word column index"
              style={styles.columnInput}
              value={wordColumn}
              onChangeText={setWordColumn}
              keyboardType="number-pad"
              placeholder="0"
              placeholderTextColor={theme.secondaryText}
            />
            <Text style={styles.columnLabel}>{t('Translation column')}</Text>
            <TextInput
              accessibilityLabel="Translation column index"
              style={styles.columnInput}
              value={translationColumn}
              onChangeText={setTranslationColumn}
              keyboardType="number-pad"
              placeholder="1"
              placeholderTextColor={theme.secondaryText}
            />
            <Text style={styles.columnLabel}>{t('Context column')}</Text>
            <TextInput
              accessibilityLabel="Context column index"
              style={styles.columnInput}
              value={contextColumn}
              onChangeText={setContextColumn}
              keyboardType="number-pad"
              placeholder="2"
              placeholderTextColor={theme.secondaryText}
            />
          </View>

          {error ? (
            <View style={styles.error} accessibilityRole="alert">
              <Text style={styles.errorText}>{error}</Text>
            </View>
          ) : null}

          {busy ? renderProgress() : null}

          {renderButton(t('Preview import'), () => void preview(), false, busy || !csv.trim())}
        </View>
      )}

      {stage === 'confirm' && plan && (
        <View>
          <Text style={styles.hint}>
            {t('Review what the import will do. Nothing is written until you confirm.')}
          </Text>

          <Text style={styles.section}>{t('Summary')}</Text>
          <Text style={styles.line}>{t('To add: {n}').replace(/\{n\}/g, String(plan.stats.added))}</Text>
          <Text style={styles.line}>
            {t('Will complete (fill empty fields): {n}').replace(/\{n\}/g, String(plan.stats.updated))}
          </Text>
          <Text style={styles.line}>{t('Already complete: {n}').replace(/\{n\}/g, String(plan.stats.unchanged))}</Text>
          {plan.stats.duplicatesInBatch > 0 ? (
            <Text style={styles.line}>
              {t('Duplicate rows in file: {n}').replace(/\{n\}/g, String(plan.stats.duplicatesInBatch))}
            </Text>
          ) : null}
          {languageSummary ? (
            <Text style={styles.line}>{t('Languages: {n}').replace(/\{n\}/g, languageSummary)}</Text>
          ) : null}
          {dropped.emptyWord.length + dropped.emptyTranslation.length > 0 ? (
            <Text style={styles.line}>
              {t('Rows not imported (empty word/translation): {n}').replace(
                /\{n\}/g,
                String(dropped.emptyWord.length + dropped.emptyTranslation.length),
              )}
            </Text>
          ) : null}

          <Text style={styles.policy}>
            <Text style={styles.policyText}>
              {t('Existing entries win. The import only fills an EMPTY translation or context; if a word is already in your dictionary with a translation or context, that value is kept and is never overwritten. Frequencies and ids are not changed.')}
            </Text>
          </Text>

          {addedPreview.length > 0 ? (
            <Text style={styles.list}>
              {t('New words:')} {addedPreview.join(', ')}
              {plan.added.length > addedPreview.length ? ` (+${plan.added.length - addedPreview.length} more)` : ''}
            </Text>
          ) : null}
          {completingPreview.length > 0 ? (
            <Text style={styles.list}>
              {t('Completing existing words:')} {completingPreview.join(', ')}
              {plan.updated.length > completingPreview.length ? ` (+${plan.updated.length - completingPreview.length} more)` : ''}
            </Text>
          ) : null}

          {error ? (
            <View style={styles.error} accessibilityRole="alert">
              <Text style={styles.errorText}>{error}</Text>
            </View>
          ) : null}

          {busy ? renderProgress() : null}

          {renderButton(t('Back'), () => setStage('input'), true)}
          {renderButton(t('Confirm import'), () => void apply(), false, busy)}
        </View>
      )}

      {stage === 'results' && result && (
        <View>
          <Text style={styles.hint}>{t('Import finished. Your dictionary has been updated.')}</Text>

          <Text style={styles.section}>{t('Results')}</Text>
          <Text style={styles.line}>{t('Added: {n}').replace(/\{n\}/g, String(result.stats.added))}</Text>
          <Text style={styles.line}>
            {t('Filled existing: {n}').replace(/\{n\}/g, String(result.stats.updated))}
          </Text>
          <Text style={styles.line}>
            {t('Already complete: {n}').replace(/\{n\}/g, String(result.stats.unchanged))}
          </Text>
          <Text style={styles.line}>{t('Skipped: {n}').replace(/\{n\}/g, String(skippedTotal))}</Text>
          {result.stats.duplicatesInBatch > 0 ? (
            <Text style={styles.line}>
              {t('Duplicate rows in file: {n}').replace(/\{n\}/g, String(result.stats.duplicatesInBatch))}
            </Text>
          ) : null}

          {skippedDetails.length > 0 ? (
            <View style={{ marginTop: a.gap }}>
              <Text style={styles.section}>{t('Not imported')}</Text>
              {skippedDetails.map((line) => (
                <Text key={line} style={styles.list}>
                  {line}
                </Text>
              ))}
            </View>
          ) : null}

          {result.stats.added === 0 && result.stats.updated === 0 ? (
            <Text style={styles.list}>
              {t('Nothing new was added and no existing word was completed — everything already had a translation and context.')}
            </Text>
          ) : null}

          {renderButton(t('Done'), onClose)}
        </View>
      )}
    </ModalSheet>
  );
}