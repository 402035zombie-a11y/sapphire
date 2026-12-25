// Component smoke: Training screen (start multiple-choice quiz, answer correctly).
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react-native';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import TrainingScreen from '../../screens/TrainingScreen';
import { useDictionaryStore } from '../../store/dictionaryStore';
import { useTrainingStore } from '../../store/trainingStore';
import { useLibraryStore } from '../../store/libraryStore';
import { useSettingsStore } from '../../store/settingsStore';

const Stack = createNativeStackNavigator();

// Quiz distractors come from SQLite; return a small pool so the card has 4 options.
jest.mock('../../services/dictDb', () => ({
  __esModule: true,
  getRandomTranslations: () => ['good', 'bad', 'okay'],
  getRandomWords: () => [],
}));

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

const renderTraining = () => (
  <NavigationContainer>
    <Stack.Navigator screenOptions={{ headerShown: false }}>
      <Stack.Screen name="Training">{() => <TrainingScreen />}</Stack.Screen>
    </Stack.Navigator>
  </NavigationContainer>
);

describe('TrainingScreen smoke', () => {
  beforeEach(() => {
    useSettingsStore.setState({ appLang: 'en', targetLang: 'uk' });
    useDictionaryStore.setState({
      entries: [entry({})],
    });
    useTrainingStore.setState({ progress: {} });
    useLibraryStore.setState({
      books: [
        {
          id: 'b1',
          title: 'Training Book',
          format: 'txt',
          uri: 'file:///books/training.txt',
          language: 'en',
          targetLang: 'uk',
          paragraphs: [],
          sections: [],
          createdAt: 1,
          progress: 0,
          lastPosition: 0,
          bookmarks: [],
          status: 'ready',
          importProgress: 100,
        },
      ],
    });
  });

  it('shows the start screen with the dictionary size', () => {
    render(renderTraining());

    expect(screen.getByText('Multiple choice')).toBeTruthy();
    expect(screen.getByText(/in dictionary/)).toBeTruthy();
  });

  it('starts a multiple-choice quiz and records a correct answer', () => {
    render(renderTraining());

    fireEvent.press(screen.getByText('Multiple choice'));

    expect(screen.getByText('hello')).toBeTruthy();
    // 4 options: correct translation + 3 mocked distractors.
    expect(screen.getAllByText(/привіт|good|bad|okay/).length).toBeGreaterThanOrEqual(4);

    fireEvent.press(screen.getByText('привіт'));

    const progress = useTrainingStore.getState().progress as Record<string, any>;
    expect(progress['hello|en']).toBeTruthy();
    expect(progress['hello|en'].correctCount).toBeGreaterThan(0);
  });
});