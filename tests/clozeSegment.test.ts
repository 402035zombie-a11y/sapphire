// TDD: unicode-aware whole-word cloze masking (utils/clozeSegment.ts)
import {
  buildFallbackCard,
  maskWholeWord,
  normalizeClozeToken,
  resolveCloze,
} from '../utils/clozeSegment';

describe('normalizeClozeToken', () => {
  it('NFC-composes, lowercases and ignores internal apostrophes/hyphens', () => {
    expect(normalizeClozeToken("Don't")).toBe('dont');
    expect(normalizeClozeToken('well-known')).toBe('wellknown');
    expect(normalizeClozeToken('cafe\u0301')).toBe('café');
  });
});

describe('maskWholeWord — whole words only (Latin)', () => {
  it('masks the whole word and leaves the rest of the sentence intact', () => {
    const mask = maskWholeWord('The cat sat on the mat.', 'cat');
    expect(mask).not.toBeNull();
    expect(mask!.sentence).toBe('The ______ sat on the mat.');
    expect(mask!.maskedWord).toBe('cat');
    expect(mask!.start).toBe(4);
    expect(mask!.end).toBe(7);
  });

  it('matches case-insensitively but keeps the surface form in maskedWord', () => {
    const mask = maskWholeWord('The CAT sat.', 'cat');
    expect(mask!.maskedWord).toBe('CAT');
    expect(mask!.sentence).toBe('The ______ sat.');
  });

  it('never extends a prefix: category is not masked as cat', () => {
    expect(maskWholeWord('The category is here.', 'cat')).toBeNull();
  });

  it('does not mask an inflection as a prefix: cats is not masked as cat', () => {
    expect(maskWholeWord('The cats are here.', 'cat')).toBeNull();
  });

  it('masks only the first occurrence, not every occurrence', () => {
    const mask = maskWholeWord('The cat and the cat sat.', 'cat');
    expect(mask!.sentence).toBe('The ______ and the cat sat.');
    expect(mask!.sentence.match(/______/g)).toHaveLength(1);
  });

  it('treats punctuation as a boundary, not as part of the word', () => {
    expect(maskWholeWord('Hello, cat! Yes?', 'cat')!.sentence).toBe('Hello, ______! Yes?');
  });

  it('does not partially mask a multi-word target', () => {
    expect(maskWholeWord('ice cream is good.', 'ice cream')).toBeNull();
  });

  it('returns null for empty text/target', () => {
    expect(maskWholeWord('', 'cat')).toBeNull();
    expect(maskWholeWord('The cat.', '')).toBeNull();
  });
});

describe('maskWholeWord — Cyrillic/UA whole words', () => {
  it('masks a whole Ukrainian word, case-insensitively', () => {
    const mask = maskWholeWord('Кіт сидить на матері.', 'кіт');
    expect(mask).not.toBeNull();
    expect(mask!.sentence).toBe('______ сидить на матері.');
    expect(mask!.maskedWord).toBe('Кіт');
  });

  it('does not mask the prefix inside a longer Cyrillic word', () => {
    expect(maskWholeWord('Кітливий кіт біжить.', 'кіт')!.sentence).toBe('Кітливий ______ біжить.');
  });

  it('returns null when only the prefixed form exists', () => {
    expect(maskWholeWord('Кітливий час іде.', 'кіт')).toBeNull();
  });

  it('keeps an internal apostrophe in one token (м\'яч)', () => {
    expect(maskWholeWord("М'яч великий.", "м'яч")!.maskedWord).toBe("М'яч");
    expect(maskWholeWord("М'яч великий.", "м'яч")!.sentence).toBe('______ великий.');
    // без апострофа — та сама лексема, не часткове слово
    expect(maskWholeWord("М'яч великий.", 'мяч')!.maskedWord).toBe("М'яч");
    // але «мя» не маскується як префікс
    expect(maskWholeWord("М'яч великий.", 'мя')).toBeNull();
  });
});

describe('resolveCloze — sentence choice and fallback-to-card', () => {
  it('picks the first sentence with a clean whole-word match', () => {
    expect(resolveCloze('The cat sat here. A dog ran.', 'cat')!.sentence).toBe('The ______ sat here.');
  });

  it('skips an earlier prefix-only sentence and masks the clean later one', () => {
    expect(resolveCloze('The category is here. A cat sleeps.', 'cat')!.sentence).toBe('A ______ sleeps.');
  });

  it('returns null (caller shows the full card) when there is no clean occurrence', () => {
    expect(resolveCloze('The category is here.', 'cat')).toBeNull();
    expect(resolveCloze('The cats are here.', 'cat')).toBeNull();
    expect(resolveCloze('', 'cat')).toBeNull();
  });

  it('builds the fallback card as the full word → translation prompt', () => {
    expect(buildFallbackCard('cat', 'кіт')).toEqual({ sentence: 'cat → ______', maskedWord: 'кіт' });
  });
});

describe('maskWholeWord — edge cases: apostrophes, combining marks, quotes', () => {
  it("treats an apostrophe as internal: don't is one word, do is not its prefix", () => {
    expect(maskWholeWord("Don't stop.", "don't")!.sentence).toBe('______ stop.');
    expect(maskWholeWord("Don't stop.", "don't")!.maskedWord).toBe("Don't");
    expect(maskWholeWord("Don't stop.", 'don')).toBeNull();
  });

  it('matches decomposed vs precomposed accents without splitting the word', () => {
    const nfd = 'cafe\u0301'; // e + combining acute
    expect(maskWholeWord(`${nfd} is here.`, 'café')!.sentence).toBe('______ is here.');
    expect(maskWholeWord(`${nfd} is here.`, 'café')!.maskedWord).toBe(nfd);
    expect(maskWholeWord('café is here.', nfd)!.sentence).toBe('______ is here.');
  });

  it('does not include surrounding quotes in the token', () => {
    expect(maskWholeWord("'cat', said the dog.", 'cat')!.sentence).toBe("'______', said the dog.");
  });

  it('keeps digits as separate tokens and does not mask inside a number', () => {
    expect(maskWholeWord('Room 12 is ready.', '12')!.sentence).toBe('Room ______ is ready.');
    expect(maskWholeWord('Version 12.5 is out.', '12')).toBeNull();
    expect(maskWholeWord('Version 12.5 is out.', '12.5')!.sentence).toBe('Version ______ is out.');
  });
});