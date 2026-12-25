// Jest setup for component smoke tests (RNTL).
// Mocks the native/expo modules that screens import at module scope so that pure
// jest (node env) can render them. Pure logic tests (fsrs/cloze/translations) are unaffected.
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async () => null),
    setItem: jest.fn(async () => {}),
    removeItem: jest.fn(async () => {}),
    mergeItem: jest.fn(async () => {}),
    clear: jest.fn(async () => {}),
    getAllKeys: jest.fn(async () => []),
    multiGet: jest.fn(async () => []),
    multiSet: jest.fn(async () => {}),
    multiRemove: jest.fn(async () => {}),
  },
}));

jest.mock('react-native-reanimated', () => require('react-native-reanimated/mock'));

// FlashList needs layout measurement mocks in jsdom/node env.
require('@shopify/flash-list/jestSetup');

// Safe-area: give deterministic insets instead of native module errors.
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

jest.mock('expo-blur', () => {
  const React = require('react');
  const { View } = require('react-native');
  return {
    __esModule: true,
    BlurView: ({ children, ...rest }: any) => React.createElement(View, rest, children),
  };
});

// expo-sqlite pulls expo-modules-core, which needs a native runtime; provide a stub DB.
// expo-constants/expo-sqlite pull expo-modules-core, which needs a native runtime; stub them.
jest.mock('expo-constants', () => ({
  __esModule: true,
  default: {
    expoConfig: { extra: {}, version: '2.2.440', android: { package: 'com.mike.wolfskin' } },
    constants: {},
    isDevice: true,
    executionEnvironment: 'bare',
    pluginVersions: {},
  },
}));

jest.mock('expo-sqlite', () => {
  const stmt = { executeSync: () => ({}), execute: () => ({}), getAllSync: () => [], getSync: () => null, runSync: () => ({}) };
  const db = {
    getAllSync: () => [],
    getFirstSync: () => ({ user_version: 100 }),
    getAll: () => [],
    getSync: () => null,
    execSync: () => {},
    execAsync: async () => {},
    runSync: () => ({}),
    runAsync: async () => ({}),
    prepareSync: () => stmt,
    closeSync: () => {},
    closeAsync: async () => {},
  };
  return {
    __esModule: true,
    openDatabaseSync: () => db,
    openDatabase: () => db,
    getAllAsync: async () => [],
    getAll: async () => [],
    runAsync: async () => ({}),
    execAsync: async () => {},
  };
});

const fileSystemMock = () => {
  const base = {
    cacheDirectory: 'file:///cache/',
    documentDirectory: 'file:///documents/',
    readAsStringAsync: jest.fn(async () => ''),
    writeAsStringAsync: jest.fn(async () => {}),
    getInfoAsync: jest.fn(async () => ({ exists: true, size: 0, modificationTime: 0 })),
    copyAsync: jest.fn(async () => {}),
    moveAsync: jest.fn(async () => {}),
    deleteAsync: jest.fn(async () => {}),
    readDirectoryAsync: jest.fn(async () => []),
    makeDirectoryAsync: jest.fn(async () => {}),
    createDirectoryAsync: jest.fn(async () => {}),
    getUriAsync: jest.fn(async () => 'file:///mock'),
    downloadAsync: jest.fn(async () => ({ status: 200, uri: 'file:///mock', headers: {}, mimeType: '' })),
  };
  return { __esModule: true, default: base, ...base };
};

jest.mock('expo-file-system', () => fileSystemMock());
jest.mock('expo-file-system/legacy', () => fileSystemMock());

jest.mock('expo-document-picker', () => ({
  __esModule: true,
  getDocumentAsync: jest.fn(async () => ({ canceled: true })),
  getFieldOfViewAsync: jest.fn(async () => ({})),
  getSensorPermissionsAsync: jest.fn(async () => ({ status: 'granted' })),
  requestPermissionsAsync: jest.fn(async () => ({ status: 'granted' })),
}));

jest.mock('expo-sharing', () => ({
  __esModule: true,
  isAvailableAsync: jest.fn(async () => false),
  shareAsync: jest.fn(async () => {}),
}));

jest.mock('expo-speech', () => ({
  __esModule: true,
  speak: jest.fn(),
  stop: jest.fn(),
  pause: jest.fn(),
  resume: jest.fn(),
  isSpeakingAsync: jest.fn(async () => false),
  playAudioAsync: jest.fn(async () => {}),
  stopAsync: jest.fn(async () => {}),
  getSupportedVoicesAsync: jest.fn(async () => []),
  SpeechAvailable: true,
}));