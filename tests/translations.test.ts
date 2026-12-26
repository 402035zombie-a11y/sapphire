// TDD: failing-first expectations for pure translation helpers (utils/translations.ts)
import { splitTranslations, matchAnyTranslation } from '../utils/translations';

describe('splitTranslations', () => {
  it('splits on , ; / | and newlines and trims', () => {
    expect(splitTranslations(' cat , dog ; bird / fish \n parrot ')).toEqual([
      'cat',
      'dog',
      'bird',
      'fish',
      'parrot',
    ]);
  });

  it('returns [] for empty input only', () => {
    expect(splitTranslations('')).toEqual([]);
  });

  it('documents current behavior: whitespace-only yields one empty entry', () => {
    // split/filter drops all parts, so the fallback keeps the trimmed raw string.
    expect(splitTranslations('   ')).toEqual(['']);
  });

  it('dedupes case-insensitively but keeps first casing', () => {
    expect(splitTranslations('Cat, cat, CAT, dog')).toEqual(['Cat', 'dog']);
  });

  it('keeps apostrophes and hyphens intact', () => {
    expect(splitTranslations("don't, well-known, rock 'n' roll")).toEqual([
      "don't",
      'well-known',
      "rock 'n' roll",
    ]);
  });

  it('preserves non-Latin unicode and does not split on it', () => {
    expect(splitTranslations('привіт, Їжак, café')).toEqual(['привіт', 'Їжак', 'café']);
    expect(splitTranslations('naïve')).toEqual(['naïve']);
  });

  it('handles empty/multi-translation where the first variant is empty', () => {
    expect(splitTranslations(',dog,,cat')).toEqual(['dog', 'cat']);
  });
});

describe('matchAnyTranslation', () => {
  it('does NOT accept prefix or substring matches', () => {
    expect(matchAnyTranslation('cat', 'category')).toBe(false);
    expect(matchAnyTranslation('category', 'cat')).toBe(false);
    expect(matchAnyTranslation('the cat', 'cat')).toBe(false);
  });

  it('matches case-insensitively and trims/strips punctuation', () => {
    expect(matchAnyTranslation('  Cat! ', 'cat')).toBe(true);
    expect(matchAnyTranslation('DOG,', 'dog; cat')).toBe(true);
  });

  it('matches any variant in a multi-translation', () => {
    expect(matchAnyTranslation('bird', 'cat, dog / bird')).toBe(true);
  });

  it('returns false for empty input and non-matching inflections', () => {
    expect(matchAnyTranslation('', 'cat')).toBe(false);
    expect(matchAnyTranslation('cat', '')).toBe(false);
    // exact-match policy: no stemming/plural tolerance
    expect(matchAnyTranslation('dogs', 'dog')).toBe(false);
  });

  it('normalizes unicode dashes/hyphens (non-breaking, en, em) to "-"', () => {
    expect(matchAnyTranslation('well\u2011known', 'well-known')).toBe(true);
    expect(matchAnyTranslation('word\u2013word', 'word-word')).toBe(true);
    expect(matchAnyTranslation('word\u2014word', 'word-word')).toBe(true);
  });

  it('normalizes curly quotes/apostrophes to straight', () => {
    expect(matchAnyTranslation('don\u2019t', "don't")).toBe(true);
    expect(matchAnyTranslation('\u201Ccat\u201D', 'cat')).toBe(true);
  });

  it('collapses whitespace', () => {
    expect(matchAnyTranslation('  cat   dog  ', 'cat dog')).toBe(true);
  });

  it('STILL does NOT partial-match or stem after normalization', () => {
    expect(matchAnyTranslation('the cat', 'cat')).toBe(false);
    expect(matchAnyTranslation('dogs', 'dog')).toBe(false);
  });
});