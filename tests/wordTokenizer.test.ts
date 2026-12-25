// TDD: pure word normalization/tokenization (utils/wordTokenizer.ts)
import { normalizeWord, extractWords } from '../utils/wordTokenizer';

describe('normalizeWord', () => {
  it('lowercases and strips digits/punctuation but keeps letters+diacritics', () => {
    expect(normalizeWord("Don't")).toBe('dont');
    expect(normalizeWord('well-known')).toBe('wellknown');
    expect(normalizeWord('café')).toBe('café');
    expect(normalizeWord('Їжак 123')).toBe('їжак');
  });

  it('returns empty string for punctuation-only input', () => {
    expect(normalizeWord('--- ...')).toBe('');
  });
});

describe('extractWords', () => {
  it('splits on whitespace, keeps diacritics, drops 1-char tokens and punctuation', () => {
    expect(extractWords("The cat's cat, and category.")).toEqual([
      'the',
      'cats',
      'cat',
      'and',
      'category',
    ]);
  });

  it('keeps unicode words and does not merge prefix with full word', () => {
    expect(extractWords('Їжак їсть category cats')).toEqual([
      'їжак',
      'їсть',
      'category',
      'cats',
    ]);
  });

  it('returns [] for empty or whitespace-only text', () => {
    expect(extractWords('')).toEqual([]);
    expect(extractWords('   ')).toEqual([]);
  });
});