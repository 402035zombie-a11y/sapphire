// Wiring smoke: BulkImportSheet → dictDb adapter → planBulkImportFromCsv/applyBulkImport → results.
// Covers the existing-wins merge, in-batch duplicates, skipped empty-word rows, the
// CSV parse error path, and a second import being a no-op.
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import BulkImportSheet from '../components/BulkImportSheet';
import DictionaryScreen from '../screens/DictionaryScreen';
import { useSettingsStore } from '../store/settingsStore';
import type { DictionaryEntryLike } from '../services/dictionaryBulkImport';

// Mocks are accessed via requireMock so the test file doesn't pull the native
// expo-file-system typings into tsc (the runtime mock comes from tests/setup.ts).
const docPicker = jest.requireMock('expo-document-picker') as { getDocumentAsync: jest.Mock };
const fileSystem = jest.requireMock('expo-file-system/legacy') as { readAsStringAsync: jest.Mock };

type Row = DictionaryEntryLike;

const seedRows: Row[] = [
  { id: '1', word: 'hello', surfaceForm: 'hello', translation: 'привіт', context: '', lang: 'en', frequency: 2, createdAt: 1 },
  { id: '2', word: 'world', surfaceForm: 'world', translation: '', context: '', lang: 'en', frequency: 1, createdAt: 2 },
];

const mockDbRows: Row[] = seedRows.map((row) => ({ ...row }));
let mockNextId = 100;

jest.mock('../services/dictDb', () => ({
  getAllEntries: () => mockDbRows.map((row) => ({ ...row })),
  importEntriesBatch: (entries: Row[]) => {
    let added = 0;
    for (const entry of entries) {
      const existing = mockDbRows.find((row) => row.word === entry.word && row.lang === entry.lang);
      if (existing) {
        existing.frequency = (existing.frequency ?? 1) + (entry.frequency ?? 1);
      } else {
        mockDbRows.push({ ...entry, id: String(mockNextId++) });
        added += 1;
      }
    }
    return added;
  },
  updateTranslation: (id: number, patch: { translation?: string; context?: string }) => {
    const row = mockDbRows.find((item) => item.id === String(id));
    if (row) Object.assign(row, patch);
  },
  // Transaction passthrough: the app adapter wraps the write phase in one; the mock
  // just runs it (rollback itself is covered in tests/bulkImportAtomicAsync.test.ts).
  withDictTransactionSync: (fn: () => unknown) => fn(),
  withDictTransactionAsync: async (fn: () => Promise<unknown>) => fn(),
}));

const CSV = [
  'word,translation,context',
  'hello,привіт,Hello world',
  'world,світ,World',
  'new,нове,',
  'dup,дублік,',
  'dup,дублік-2,',
  ',empty word',
].join('\n');

const resetDb = () => {
  mockDbRows.length = 0;
  for (const row of seedRows) mockDbRows.push({ ...row });
  mockNextId = 100;
};

describe('BulkImportSheet wiring', () => {
  beforeEach(() => {
    useSettingsStore.setState({ appLang: 'en' });
    resetDb();
  });

  it('previews the plan, confirms with existing-wins, and reports results + skipped row', async () => {
    render(<BulkImportSheet visible onClose={jest.fn()} />);

    fireEvent.changeText(screen.getByLabelText('CSV text'), CSV);
    fireEvent.press(screen.getByLabelText('Preview import'));

    // Confirm step: counts + the product decision stated explicitly.
    // Preview is async (chunked parse with yields), so wait for the plan.
    await waitFor(() => expect(screen.getByText(/To add: 2/)).toBeTruthy());
    expect(screen.getByText(/Will complete \(fill empty fields\): 2/)).toBeTruthy();
    expect(screen.getByText(/Already complete: 0/)).toBeTruthy();
    expect(screen.getByText(/Duplicate rows in file: 1/)).toBeTruthy();
    expect(screen.getByText(/Existing entries win/)).toBeTruthy();

    fireEvent.press(screen.getByLabelText('Confirm import'));

    await waitFor(() => expect(screen.getByText(/Added: 2/)).toBeTruthy());

    expect(screen.getByText(/Filled existing: 2/)).toBeTruthy();
    expect(screen.getByText(/Already complete: 0/)).toBeTruthy();
    expect(screen.getByText(/Skipped: 1/)).toBeTruthy();
    expect(screen.getByText(/Data row 6: empty word — not imported\./)).toBeTruthy();

    // Adapter mapping: new rows inserted, existing rows patched only where empty.
    expect(mockDbRows.filter((row) => row.word === 'new')).toHaveLength(1);
    expect(mockDbRows.filter((row) => row.word === 'dup')).toHaveLength(1);
    expect(mockDbRows.find((row) => row.word === 'dup')!.frequency).toBe(2); // folded duplicate

    const hello = mockDbRows.find((row) => row.word === 'hello')!;
    expect(hello.translation).toBe('привіт'); // non-empty existing translation wins
    expect(hello.context).toBe('Hello world'); // empty context filled

    const world = mockDbRows.find((row) => row.word === 'world')!;
    expect(world.translation).toBe('світ');
    expect(world.context).toBe('World');
  });

  it('shows the CSV parse error and writes nothing when the header lacks a word or translation column', async () => {
    render(<BulkImportSheet visible onClose={jest.fn()} />);

    // Header detected, but no word/term column.
    fireEvent.changeText(screen.getByLabelText('CSV text'), 'name,notes\ncat,animal');
    fireEvent.press(screen.getByLabelText('Preview import'));
    expect(await screen.findByText(/no word\/term/)).toBeTruthy();

    // Header detected, but no translation/definition column.
    fireEvent.changeText(screen.getByLabelText('CSV text'), 'word,notes\ncat,animal');
    fireEvent.press(screen.getByLabelText('Preview import'));
    expect(await screen.findByText(/no translation/)).toBeTruthy();

    expect(mockDbRows).toHaveLength(2);
    expect(mockDbRows.some((row) => row.word === 'cat')).toBe(false);
  });

  it('is a no-op when the same CSV is imported again', async () => {
    const first = render(<BulkImportSheet visible onClose={jest.fn()} />);
    fireEvent.changeText(screen.getByLabelText('CSV text'), CSV);
    fireEvent.press(screen.getByLabelText('Preview import'));
    await waitFor(() => expect(screen.getByLabelText('Confirm import')).toBeTruthy());
    fireEvent.press(screen.getByLabelText('Confirm import'));
    await waitFor(() => expect(screen.getByText(/Added: 2/)).toBeTruthy());
    first.unmount();

    // Reopen: everything is complete now, so the plan must report zero writes.
    render(<BulkImportSheet visible onClose={jest.fn()} />);
    fireEvent.changeText(screen.getByLabelText('CSV text'), CSV);
    fireEvent.press(screen.getByLabelText('Preview import'));

    await waitFor(() => expect(screen.getByText(/To add: 0/)).toBeTruthy());
    await waitFor(() => expect(screen.getByLabelText('Confirm import')).toBeTruthy());
    expect(screen.getByText(/Will complete \(fill empty fields\): 0/)).toBeTruthy();
    expect(screen.getByText(/Already complete: 4/)).toBeTruthy();

    fireEvent.press(screen.getByLabelText('Confirm import'));
    await waitFor(() => expect(screen.getByText(/Added: 0/)).toBeTruthy());
    expect(screen.getByText(/Filled existing: 0/)).toBeTruthy();
    expect(screen.getByText(/Already complete: 4/)).toBeTruthy();
  });

  it('loads a CSV file through the document picker', async () => {
    docPicker.getDocumentAsync.mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file:///tmp/words.csv', name: 'words.csv', size: 128 }],
    });
    fileSystem.readAsStringAsync.mockResolvedValue(CSV);

    render(<BulkImportSheet visible onClose={jest.fn()} />);
    fireEvent.press(screen.getByLabelText('Choose CSV file…'));

    await waitFor(() => expect(screen.getByText('words.csv')).toBeTruthy());
    fireEvent.press(screen.getByLabelText('Preview import'));
    await waitFor(() => expect(screen.getByText(/To add: 2/)).toBeTruthy());
  });

  it('opens the bulk import sheet from the dictionary menu', async () => {
    const Stack = createNativeStackNavigator();
    render(
      <NavigationContainer>
        <Stack.Navigator screenOptions={{ headerShown: false }}>
          <Stack.Screen name="Dictionary">{() => <DictionaryScreen />}</Stack.Screen>
        </Stack.Navigator>
      </NavigationContainer>,
    );

    // The screen starts on the "choose source" modal.
    fireEvent.press(screen.getByText('General dictionary'));
    fireEvent.press(screen.getByLabelText('Dictionary menu'));

    expect(await screen.findByText(/Import CSV \(bulk\)/)).toBeTruthy();
    fireEvent.press(screen.getByText(/Import CSV \(bulk\)/));
    expect(await screen.findByText('Bulk CSV import')).toBeTruthy();
  });
});