// BulkImportSheet UI: multi-language column, language fallback selector, column overrides,
// progress during the write phase, and rollback of a failed atomic apply.
import React from 'react';
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react-native';
import BulkImportSheet from '../components/BulkImportSheet';
import type { DictionaryEntryLike } from '../services/dictionaryBulkImport';

type Row = DictionaryEntryLike;

// The dictDb mock is created inside the factory (jest hoisting) and exposes controls.
jest.mock('../services/dictDb', () => {
  // Plain `any` rows: the mock factory cannot reference out-of-scope types.
  const state = {
    rows: [] as any[],
    nextId: 200,
    failAfter: null as number | null,
    writes: 0,
    hold: null as Promise<void> | null,
    holdResolve: null as (() => void) | null,
  };

  const snapshot = () => state.rows.map((row) => ({ ...row }));

  const commitInsert = (entries: any[]): void => {
    state.writes += 1;
    if (state.failAfter != null && state.writes === state.failAfter) throw new Error('disk full (simulated)');
    for (const entry of entries) {
      const existing = state.rows.find((row) => row.word === entry.word && row.lang === entry.lang);
      if (existing) existing.frequency = (existing.frequency ?? 1) + (entry.frequency ?? 1);
      else state.rows.push({ ...entry, id: String(state.nextId++) });
    }
  };

  const commitUpdate = (id: number, patch: { translation?: string; context?: string }): void => {
    state.writes += 1;
    if (state.failAfter != null && state.writes === state.failAfter) throw new Error('disk full (simulated)');
    const row = state.rows.find((item) => item.id === String(id));
    if (row) Object.assign(row, patch);
  };

  return {
    getAllEntries: () => state.rows.map((row) => ({ ...row })),
    importEntriesBatch: (entries: any[]) => {
      commitInsert(entries);
      return entries.length;
    },
    updateTranslation: (id: number, patch: { translation?: string; context?: string }) => commitUpdate(id, patch),
    withDictTransactionSync: (fn: () => unknown) => {
      const snap = snapshot();
      try {
        return fn();
      } catch (error) {
        state.rows = snap.map((row) => ({ ...row }));
        throw error;
      }
    },
    withDictTransactionAsync: async (fn: () => Promise<unknown>) => {
      const snap = snapshot();
      if (state.hold) await state.hold;
      try {
        return await fn();
      } catch (error) {
        state.rows = snap.map((row) => ({ ...row }));
        throw error;
      }
    },
    __reset: (initial: any[]) => {
      state.rows = initial.map((row) => ({ ...row }));
      state.nextId = 200;
      state.failAfter = null;
      state.writes = 0;
      state.hold = null;
      state.holdResolve = null;
    },
    __setFailAfter: (n: number | null) => {
      state.failAfter = n;
    },
    __hold: () => {
      state.hold = new Promise<void>((resolve) => {
        state.holdResolve = resolve;
      });
    },
    __releaseHold: () => {
      state.holdResolve?.();
      state.holdResolve = null;
      state.hold = null;
    },
    __rows: () => state.rows.map((row) => ({ ...row })),
  };
});

const db = jest.requireMock('../services/dictDb') as {
  __reset: (initial: Row[]) => void;
  __setFailAfter: (n: number | null) => void;
  __hold: () => void;
  __releaseHold: () => void;
  __rows: () => Row[];
};

const CAT_EN: Row = {
  id: '1',
  word: 'cat',
  surfaceForm: 'Cat',
  translation: '',
  context: '',
  lang: 'en',
  frequency: 2,
  createdAt: 1,
};

const DOG_EN: Row = {
  id: '2',
  word: 'dog',
  surfaceForm: 'dog',
  translation: 'собака',
  context: '',
  lang: 'en',
  frequency: 1,
  createdAt: 2,
};

describe('BulkImportSheet — multi-language and column overrides', () => {
  beforeEach(() => {
    db.__reset([CAT_EN, DOG_EN]);
  });

  it('imports a per-row lang column and keeps languages separate in the dictionary', async () => {
    // Only cat/en exists in the dictionary, so fox/en, cat/uk and bird/de are new.
    db.__reset([CAT_EN]);
    const csv = 'word,translation,lang\ncat,кіт,en\ncat,котик,uk\nfox,лиса,en\nbird,птах,de\n';

    render(<BulkImportSheet visible onClose={jest.fn()} />);
    fireEvent.changeText(screen.getByLabelText('CSV text'), csv);
    fireEvent.press(screen.getByLabelText('Preview import'));

    // en/cat already exists with an empty translation -> completed; uk/de are new.
    await waitFor(() => expect(screen.getByText(/To add: 3/)).toBeTruthy());
    expect(screen.getByText(/Languages: en \(2\), uk \(1\), de \(1\)/)).toBeTruthy();

    fireEvent.press(screen.getByLabelText('Confirm import'));
    await waitFor(() => expect(screen.getByText(/Added: 3/)).toBeTruthy());

    const rows = db.__rows();
    expect(rows.filter((row) => row.word === 'cat' && row.lang === 'en')[0].translation).toBe('кіт'); // filled
    expect(rows.find((row) => row.word === 'cat' && row.lang === 'uk')!.translation).toBe('котик');
    expect(rows.find((row) => row.word === 'fox' && row.lang === 'en')!.translation).toBe('лиса');
    expect(rows.find((row) => row.word === 'bird' && row.lang === 'de')!.translation).toBe('птах');
    expect(rows).toHaveLength(4);
  });

  it('uses the language selector as the fallback when the CSV has no lang column', async () => {
    const csv = 'word,translation\ncat,кіт\ndog,собака\n';

    render(<BulkImportSheet visible onClose={jest.fn()} />);
    fireEvent.press(screen.getByLabelText('Language uk'));
    fireEvent.changeText(screen.getByLabelText('CSV text'), csv);
    fireEvent.press(screen.getByLabelText('Preview import'));
    await waitFor(() => expect(screen.getByLabelText('Confirm import')).toBeTruthy());
    fireEvent.press(screen.getByLabelText('Confirm import'));
    await waitFor(() => expect(screen.getByText(/Added: 2/)).toBeTruthy());

    const rows = db.__rows();
    // The seeded en rows stay; the two new rows must be in the selected language.
    expect(rows.find((row) => row.word === 'cat' && row.lang === 'uk')!.translation).toBe('кіт');
    expect(rows.find((row) => row.word === 'dog' && row.lang === 'uk')!.translation).toBe('собака');
    expect(rows).toHaveLength(4); // 2 seeded (en) + 2 new (uk)
  });

  it('honours column index overrides when the layout is not word,translation,context', async () => {
    const reversed = 'translation,word,context\nкіт,fox,"pet"\nсобака,wolf,""\n';

    render(<BulkImportSheet visible onClose={jest.fn()} />);
    fireEvent.changeText(screen.getByLabelText('Word column index'), '1');
    fireEvent.changeText(screen.getByLabelText('Translation column index'), '0');
    fireEvent.changeText(screen.getByLabelText('CSV text'), reversed);
    fireEvent.press(screen.getByLabelText('Preview import'));

    await waitFor(() => expect(screen.getByText(/To add: 2/)).toBeTruthy());
    fireEvent.press(screen.getByLabelText('Confirm import'));
    await waitFor(() => expect(screen.getByText(/Added: 2/)).toBeTruthy());

    expect(db.__rows().find((row) => row.word === 'fox')!.translation).toBe('кіт');
    expect(db.__rows().find((row) => row.word === 'fox')!.context).toBe('pet');
    expect(db.__rows().find((row) => row.word === 'wolf')!.context).toBe('');
  });
});

describe('BulkImportSheet — column override errors and atomic rollback', () => {
  beforeEach(() => {
    db.__reset([CAT_EN, DOG_EN]);
  });

  it('surfaces an out-of-range column override without writing anything', async () => {
    render(<BulkImportSheet visible onClose={jest.fn()} />);
    fireEvent.changeText(screen.getByLabelText('Word column index'), '9');
    fireEvent.changeText(screen.getByLabelText('CSV text'), 'word,translation\ncat,кіт\n');
    fireEvent.press(screen.getByLabelText('Preview import'));

    expect(await screen.findByText(/out of range/)).toBeTruthy();
    expect(db.__rows()).toHaveLength(2); // seed only
  });

  it('shows write progress and rolls the whole import back when a write fails', async () => {
    // 3 inserts (batch 1) + 1 update (batch 2); the last write fails -> full rollback.
    const csv = 'word,translation,context\ncat,голуб,цвях\nfox,лиса,\nbird,птах,\nfish,риба,\n';

    render(<BulkImportSheet visible onClose={jest.fn()} />);
    fireEvent.changeText(screen.getByLabelText('CSV text'), csv);
    fireEvent.press(screen.getByLabelText('Preview import'));
    await waitFor(() => expect(screen.getByLabelText('Confirm import')).toBeTruthy());

    db.__setFailAfter(2); // insert batch (1) + update batch (2 -> throws)
    db.__hold();
    fireEvent.press(screen.getByLabelText('Confirm import'));

    // The write phase is running and the progress indicator is visible (transaction held open).
    await waitFor(() => expect(screen.getByText(/Writing: 0 of 4/)).toBeTruthy());

    act(() => db.__releaseHold());

    expect(await screen.findByText(/disk full/)).toBeTruthy();
    // Nothing partial: the inserts from the first batch were rolled back with the rest.
    const rows = db.__rows();
    expect(rows.some((row) => row.word === 'bird')).toBe(false);
    expect(rows.some((row) => row.word === 'fish')).toBe(false);
    expect(rows.find((row) => row.word === 'cat')!.translation).toBe(''); // update not applied
    expect(rows.find((row) => row.word === 'dog')!.translation).toBe('собака'); // untouched
    expect(rows).toHaveLength(2);
  });
});