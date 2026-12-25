// Component smoke: Reader screen (open book, word lookup, font settings, missing book).
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react-native';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import ReaderScreen from '../../screens/ReaderScreen';
import { useLibraryStore, type Book } from '../../store/libraryStore';
import { useSettingsStore } from '../../store/settingsStore';

const Stack = createNativeStackNavigator();

// Reader data comes from the SQLite-backed reader service; stub it deterministically.
jest.mock('../../services/readerSentences', () => {
  const paragraphs = [
    { index: 0, original: 'Hello world.' },
    { index: 1, original: 'Second sentence.' },
  ];
  const sentences = [
    { index: 0, paragraphIndex: 0, sentenceIndex: 0, original: 'Hello world.' },
    { index: 1, paragraphIndex: 1, sentenceIndex: 0, original: 'Second sentence.' },
  ];
  return {
    __esModule: true,
    getReaderSentences: () => ({
      paragraphs,
      sentences,
      paraToFirstSentence: { 0: 0, 1: 1 },
      segmentsByParagraph: {},
      fromDb: false,
    }),
    clearReaderSentencesCache: () => {},
  };
});

// No chapters in the DB in tests; skip the background re-import effect.
jest.mock('../../services/bookImport', () => ({
  __esModule: true,
  getBookChapters: () => [],
  ensureBookChapters: async () => [],
}));

const makeBook = (over: Partial<Book>): Book => ({
  id: 'b1',
  title: 'Reader Book',
  author: 'Author',
  format: 'txt',
  uri: 'file:///books/reader.txt',
  language: 'en',
  targetLang: 'uk',
  paragraphs: [
    { index: 0, original: 'Hello world.' },
    { index: 1, original: 'Second sentence.' },
  ],
  sections: [],
  createdAt: 1,
  progress: 0,
  lastPosition: 0,
  bookmarks: [],
  status: 'ready',
  importProgress: 100,
  ...over,
});

const renderReader = (bookId: string) => (
  <NavigationContainer>
    <Stack.Navigator screenOptions={{ headerShown: false }}>
      <Stack.Screen name="Reader" initialParams={{ bookId }}>
        {({ route }: any) => <ReaderScreen route={route} />}
      </Stack.Screen>
    </Stack.Navigator>
  </NavigationContainer>
);

describe('ReaderScreen smoke', () => {
  beforeEach(() => {
    useSettingsStore.setState({ appLang: 'en' });
    useLibraryStore.setState({ books: [makeBook({})] });
  });

  it('renders the book title and reader text', () => {
    render(renderReader('b1'));

    expect(screen.getByText('Reader Book')).toBeTruthy();
    expect(screen.getByText('Hello world.')).toBeTruthy();
    expect(screen.getByText('Second sentence.')).toBeTruthy();
  });

  it('opens the word action sheet when a word is tapped', () => {
    render(renderReader('b1'));

    fireEvent.press(screen.getByText('Hello'));

    // WordActionSheet opens with a word header and a Close button.
    expect(screen.getByLabelText('Close')).toBeTruthy();
  });

  it('opens the font settings sheet from the header', () => {
    render(renderReader('b1'));

    fireEvent.press(screen.getByLabelText('Font settings'));

    expect(screen.getByText('Text side margins')).toBeTruthy();
  });

  it('shows the not-found state for an unknown book', () => {
    render(renderReader('missing'));

    expect(screen.getByText('Book not found.')).toBeTruthy();
  });
});