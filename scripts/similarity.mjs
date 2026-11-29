function wordSet(text) {
  return new Set(
    String(text ?? '')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 4),
  );
}

function wordSequence(text) {
  return String(text ?? '')
    .toLocaleLowerCase('tr-TR')
    .normalize('NFKC')
    .match(/[\p{L}\p{N}]+/gu) ?? [];
}

/**
 * Jaccard benzerliği (0-1). Haber metinlerindeki ortak konu sözcüklerini
 * ölçer; tek başına verbatim kopya kararı vermek için kullanılmamalıdır.
 */
export function jaccardSimilarity(a, b) {
  const setA = wordSet(a);
  const setB = wordSet(b);
  if (setA.size === 0 || setB.size === 0) return 0;

  let intersection = 0;
  for (const w of setA) {
    if (setB.has(w)) intersection++;
  }
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

/**
 * Fraction of the source's exact eight-word phrases that also appear in a
 * rewrite. Shared names and topic vocabulary are normal in news; long exact
 * phrases are a much stronger signal that the source was copied verbatim.
 */
export function sourcePhraseOverlap(source, rewrite, phraseLength = 8) {
  const sourceWords = wordSequence(source);
  const rewriteWords = wordSequence(rewrite);
  if (sourceWords.length < phraseLength || rewriteWords.length < phraseLength) return 0;

  const sourcePhrases = new Set();
  for (let i = 0; i <= sourceWords.length - phraseLength; i += 1) {
    sourcePhrases.add(sourceWords.slice(i, i + phraseLength).join(' '));
  }

  let shared = 0;
  const checked = new Set();
  for (let i = 0; i <= rewriteWords.length - phraseLength; i += 1) {
    const phrase = rewriteWords.slice(i, i + phraseLength).join(' ');
    if (sourcePhrases.has(phrase) && !checked.has(phrase)) {
      checked.add(phrase);
      shared += 1;
    }
  }
  return sourcePhrases.size === 0 ? 0 : shared / sourcePhrases.size;
}
