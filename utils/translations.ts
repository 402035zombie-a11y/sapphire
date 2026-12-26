// utils/translations.ts
// Утиліта для парсингу та валідації множинних варіантів перекладу слів (multi-translations)

/**
 * Розбиває рядок перекладу на масив варіантів (роздільники: кома, крапка з комою, слеш, новий рядок).
 * Очищає зайві пробіли та дублікати.
 */
export function splitTranslations(rawTranslation: string): string[] {
  if (!rawTranslation) return [];
  const parts = rawTranslation
    .split(/[,;/|\n\r]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  
  const unique: string[] = [];
  const seen = new Set<string>();
  for (const p of parts) {
    const norm = p.toLowerCase();
    if (!seen.has(norm)) {
      seen.add(norm);
      unique.push(p);
    }
  }
  return unique.length > 0 ? unique : [rawTranslation.trim()];
}

/**
 * Перевіряє, чи введена користувачем відповідь збігається хоча б з одним із варіантів перекладу.
 */
/**
 * Canonicalize a string for comparison: lowercase, trim, unify unicode dashes/hyphens to '-',
 * curly quotes/apostrophes to straight, collapse whitespace, strip terminal punctuation.
 * Keeps internal hyphens/apostrophes meaningful (compound words), and does NOT do stemming.
 */
function normalizeForMatch(s: string): string {
  return s
    .toLowerCase()
    .trim()
    .replace(/[\u2010-\u2015\u2212]/g, '-')      // unicode dashes/hyphens → '-'
    .replace(/[\u201C\u201D\u201E\u201F\u00AB\u00BB"]/g, '') // double quotes (curly+straight) → remove
    .replace(/[\u2018\u2019\u02BC]/g, "'")        // curly apostrophes → '
    .replace(/\s+/g, ' ')                         // collapse whitespace
    .replace(/[.,!?;:]/g, '')                     // strip punctuation
    .trim();
}

/**
 * Перевіряє, чи введена користувачем відповідь збігається хоча б з одним із варіантів перекладу.
 * Порівняння цілого токена (без префіксів/підрядників/стемінгу) після канонізації.
 */
export function matchAnyTranslation(userAnswer: string, expectedTranslation: string): boolean {
  if (!userAnswer || !expectedTranslation) return false;
  const normUser = normalizeForMatch(userAnswer);
  if (!normUser) return false;

  const variants = splitTranslations(expectedTranslation);
  return variants.some((v) => normalizeForMatch(v) === normUser);
}
