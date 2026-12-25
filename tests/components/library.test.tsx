// Component smoke: Library screen (browse + open book).
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react-native';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import LibraryScreen from '../../screens/LibraryScreen';
import { useLibraryStore, type Book } from '../../store/libraryStore';
import { useSettingsStore } from '../../store/settingsStore';

const Stack = createNativeStackNavigator();

// LibraryScreen calls navigation.setOptions in a layout effect, so it must render
// inside an actual navigator (not a bare NavigationContainer).
const renderLibrary = (onSelectBook: (id: string) => void) => (
  <NavigationContainer>
    <Stack.Navigator screenOptions={{ headerShown: false }}>
      <Stack.Screen name="Library">
        {() => <LibraryScreen onSelectBook={onSelectBook} />}
      </Stack.Screen>
    </Stack.Navigator>
  </NavigationContainer>
);

// FlashList renders every row synchronously (no virtualisation) so tests can assert content.
jest.mock('@shopify/flash-list', () => {
  const React = require('react');
  const { View } = require('react-native');
  const FlashList = ({ data, renderItem, ListEmptyComponent }: any) => {
    if (!data || data.length === 0) return ListEmptyComponent ? <ListEmptyComponent /> : null;
    return (
      <View>
        {data.map((item: any, index: number) => (
          <React.Fragment key={item.id ?? index}>
            {renderItem({ item, index, separators: {} })}
          </React.Fragment>
        ))}
      </View>
    );
  };
  return { __esModule: true, FlashList, default: FlashList };
});

const makeBook = (over: Partial<Book>): Book => ({
  id: 'b1',
  title: 'Book One',
  author: 'Author One',
  format: 'txt',
  uri: 'file:///books/book-one.txt',
  language: 'en',
  targetLang: 'uk',
  paragraphs: [
    { index: 0, original: 'Hello world.' },
    { index: 1, original: 'Second sentence.' },
  ],
  sections: [],
  createdAt: 1,
  progress: 0.25,
  lastPosition: 1,
  bookmarks: [],
  status: 'ready',
  importProgress: 100,
  ...over,
});

const seedBooks = (books: Book[]) => {
  useLibraryStore.setState({ books });
  return books;
};

describe('LibraryScreen smoke', () => {
  beforeEach(() => {
    // Deterministic English UI text (app default is Ukrainian).
    useSettingsStore.setState({ appLang: 'en' });
  });
  it('renders the loaded books', () => {
    seedBooks([
      makeBook({ id: 'b1', title: 'Book One', author: 'Author One' }),
      makeBook({ id: 'b2', title: 'Book Two', author: 'Author Two', createdAt: 2 }),
    ]);

    render(renderLibrary(jest.fn()));

    expect(screen.getByText('Book One')).toBeTruthy();
    expect(screen.getByText('Book Two')).toBeTruthy();
    expect(screen.getByText(/Author One/)).toBeTruthy();
  });

  it('opens a book through onSelectBook with its id', () => {
    const onSelectBook = jest.fn();
    seedBooks([makeBook({ id: 'b1', title: 'Book One' })]);

    render(renderLibrary(onSelectBook));

    fireEvent.press(screen.getByText('Book One'));
    expect(onSelectBook).toHaveBeenCalledTimes(1);
    expect(onSelectBook).toHaveBeenCalledWith('b1');
  });

  it('shows the empty state when there are no books', () => {
    seedBooks([]);
    render(renderLibrary(jest.fn()));

    expect(screen.getByText(/Library is empty/)).toBeTruthy();
  });
});