/**
 * BulkImportSheet.tsx — CSV bulk import wired into the Dictionary UI.
 *
 * Flow: choose a .csv/.txt/.tsv file (expo-document-picker) or paste CSV text →
 * plan (pure, no writes) → CONFIRM (existing-wins policy stated explicitly) →
 * apply through a dictDb-backed adapter → results (counts + skipped rows/errors).
 *
 * The plan/apply logic is the pure service from 22075c7:
 *   services/csvParser.ts (dictionaryCsvToEntries / parseCsv)
 *   services/dictionaryBulkImport.ts (mergeDictionaryEntries)
 *   services/bulkDictionaryImportService.ts (planBulkImportFromCsv / applyBulkImport)
 * This file only adapts dictDb (books.db, services/dictDb.ts) to the
 * BulkImportPersistence contract and drives the UX. It never rewrites the service.
 *
 * Merge rule surfaced to the user: an existing entry is canonical — the import only
 * fills an EMPTY translation or context. Non-empty values, ids, createdAt, word
 * casing, surfaceForm, bookId and frequency are preserved.
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import ModalSheet from './ModalSheet';
import { useTheme } from '../theme/ThemeContext';
import { useAdaptive } from '../theme/useAdaptive';
import { surface } from '../theme/neu';
import { FONTS } from '../theme/constants';
import { useT } from '../i18n';
import * as dictDb from '../services/dictDb';
import {
  applyBulkImport,
  planBulkImportFromCsv,
  type BulkImportPersistence,
} from '../services/bulkDictionaryImportService';
import { dictionaryCsvToEntries, parseCsv } from '../services/csvParser';
import type {
  BulkImportResult,
  DictionaryEntryLike,
} from '../services/dictionaryBulkImport';
import { useDictionaryStore } from '../store/dictionaryStore';

export interface BulkImportSheetProps {
  visible: boolean;
  onClose: () => void;
}

/** Mirror of csvParser's auto-detected word column (reporting only — the plan is authoritative). */
const WORD_COLUMN_RE = /^(word|term|lemma|front|source|question|original|text|expression)$/i;
/** Mirror of csvParser's auto-detected translation column (reporting only). */
const TRANSLATION_COLUMN_RE = /^(translation|translate|definition|meaning|back|response|target|equivalent)$/i;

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
 * authoritative plan/apply is still planBulkImportFromCsv/applyBulkImport.
 * When the header is custom (no recognized word/translation token) we return empty
 * and let the plan's descriptive error surface instead.
 */
function scanDroppedRows(csvText: string): DroppedRows {
  const parsed = parseCsv(csvText, { skipEmptyRows: true });
  if (parsed.rows.length === 0) return EMPTY_DROPPED;

  let wordIndex = 0;
  let translationIndex = 1;
  if (parsed.hasHeader && parsed.headers) {
    const word = parsed.headers.findIndex((h) => WORD_COLUMN_RE.test(h.trim()));
    const translation = parsed.headers.findIndex((h) => TRANSLATION_COLUMN_RE.test(h.trim()));
    if (word < 0 || translation < 0) return EMPTY_DROPPED;
    wordIndex = word;
    translationIndex = translation;
  }

  const emptyWord: number[] = [];
  const emptyTranslation: number[] = [];
  parsed.rows.forEach((row, index) => {
    const rowNumber = index + 1; // data rows only, 1-based
    if (!(row[wordIndex] ?? '').trim()) emptyWord.push(rowNumber);
    else if (!(row[translationIndex] ?? '').trim()) emptyTranslation.push(rowNumber);
  });
  return { emptyWord, emptyTranslation };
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
 * The adapter required by applyBulkImport:
 *  - importEntries  → dictDb.importEntriesBatch (one transaction; returns inserted count)
 *  - updateEntry    → dictDb.updateTranslation(Number(id), patch) (translation/context only)
 *  - getAllEntries  → fresh dictDb snapshot mapped to DictionaryEntryLike
 */
function createPersistence(): BulkImportPersistence {
  return {
    importEntries: (entries) => dictDb.importEntriesBatch(entries),
    updateEntry: (id, patch) => dictDb.updateTranslation(Number(id), patch),
    getAllEntries: () => dictDb.getAllEntries().map(rowToEntryLike),
  };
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
  const [result, setResult] = useState<BulkImportResult | null>(null);
  const [dropped, setDropped] = useState<DroppedRows>(EMPTY_DROPPED);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Reset whenever the sheet is closed so a reopen always starts from the input.
  useEffect(() => {
    if (visible) return;
    setCsv('');
    setFileName('');
    setStage('input');
    setPlan(null);
    setResult(null);
    setDropped(EMPTY_DROPPED);
    setError(null);
    setBusy(false);
  }, [visible]);

  const preview = useCallback(() => {
    setError(null);
    if (!csv.trim()) {
      setError(t('Paste CSV text or choose a CSV file first.'));
      return;
    }
    try {
      const existing = dictDb.getAllEntries().map(rowToEntryLike);
      const next = planBulkImportFromCsv(csv, { existing });
      if (next.stats.totalIncoming === 0) {
        setError(
          t('No rows with a word and a translation were found. Add headers like "word,translation" or check the file.'),
        );
        return;
      }
      setDropped(scanDroppedRows(csv));
      setPlan(next);
      setStage('confirm');
    } catch (e: any) {
      // Missing word/translation column, bad delimiter/index, malformed CSV, etc.
      setError(e?.message ?? String(e));
    }
  }, [csv, t]);

  const apply = useCallback(() => {
    if (!plan) return;
    setBusy(true);
    setError(null);
    try {
      // Re-read the DB and re-parse so the apply uses the freshest state; the
      // result (and its post-write snapshot) is what the user sees.
      const existing = dictDb.getAllEntries().map(rowToEntryLike);
      const incoming = dictionaryCsvToEntries(csv, {});
      const next = applyBulkImport(incoming, existing, createPersistence());
      useDictionaryStore.getState().reload();
      setResult(next);
      setStage('results');
    } catch (e: any) {
      setError(e?.message ?? String(e));
    } finally {
      setBusy(false);
    }
  }, [plan, csv]);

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

  return (
    <ModalSheet visible={visible} onClose={onClose} backdropLabel={t('Close')}>
      <Text style={styles.title}>{t('Bulk CSV import')}</Text>

      {stage === 'input' && (
        <View>
          <Text style={styles.hint}>
            {t('Choose a .csv/.txt/.tsv file or paste CSV text below. Columns: word, translation, optional context. One language per file (en by default).')}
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

          {error ? (
            <View style={styles.error} accessibilityRole="alert">
              <Text style={styles.errorText}>{error}</Text>
            </View>
          ) : null}

          {renderButton(t('Preview import'), preview, false, busy || !csv.trim())}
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

          {renderButton(t('Back'), () => setStage('input'), true)}
          {renderButton(t('Confirm import'), apply, false, busy)}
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