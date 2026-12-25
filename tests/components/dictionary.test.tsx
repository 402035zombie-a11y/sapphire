// Component smoke: Dictionary screen (list saved words, search/filter).
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react-native';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { TouchableOpacity } from 'react-native';
import DictionaryScreen from '../../screens/DictionaryScreen';
import { useDictionaryStore } from '../../store/dictionaryStore';
import { useSettingsStore } from '../../store/settingsStore';

const Stack = createNativeStackNavigator();

const entry = (over: Record<string, unknown>) => ({
  id: 'e1',
  word: 'hello',
  surfaceForm: 'hello',
  translation: 'привіт',
  context: 'Hello world.',
  lang: 'en',
  bookId: 'b1',
  frequency: 100,
  createdAt: 1,
  ...over,
});

const renderDictionary = () => (
  <NavigationContainer>
    <Stack.Navigator screenOptions={{ headerShown: false }}>
      <Stack.Screen name="Dictionary">{() => <DictionaryScreen />}</Stack.Screen>
    </Stack.Navigator>
  </NavigationContainer>
);

// The screen starts on a "choose source" modal; pick the general dictionary to see the list.
const renderDictionaryOpen = () => {
  const utils = render(renderDictionary());
  fireEvent.press(screen.getByText('General dictionary'));
  return utils;
};

describe('DictionaryScreen smoke', () => {
  beforeEach(() => {
    useSettingsStore.setState({ appLang: 'en' });
    useDictionaryStore.setState({
      entries: [
        entry({ id: 'e1', word: 'hello', translation: 'привіт' }),
        entry({ id: 'e2', word: 'world', translation: 'світ', createdAt: 2 }),
      ],
    });
  });

  it('lists saved words with translations', () => {
    renderDictionaryOpen();

    expect(screen.getByText('привіт')).toBeTruthy();
    expect(screen.getByText('світ')).toBeTruthy();
  });

  it('opens the add-word dialog from the FAB and cancels', () => {
    renderDictionaryOpen();

    // The "+" FAB is the only touchable containing a plus icon.
    const hasPlus = (node: any): boolean => {
      if (!node || typeof node !== 'object') return false;
      if (node.props?.name === 'plus') return true;
      return Array.isArray(node.children) && node.children.some(hasPlus);
    };
    const plusFab = screen
      .UNSAFE_getAllByType(TouchableOpacity)
      .find((t) => hasPlus(t));
    expect(plusFab).toBeTruthy();

    fireEvent.press(plusFab as any);
    expect(screen.getByText('Add word')).toBeTruthy();

    fireEvent.press(screen.getByText('Cancel'));
    expect(screen.queryByText('Add word')).toBeNull();
  });
});