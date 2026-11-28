const ENGLISH_HEADLINE_SIGNALS = new Set([
  'after', 'and', 'are', 'before', 'election', 'for', 'from', 'has', 'have',
  'in', 'is', 'mayor', 'on', 'race', 're-elected', 'reelected', 'the', 'tight',
  'was', 'were', 'with', 'amid', 'announces', 'against', 'calls', 'clashes',
  'been', 'being', 'could', 'during', 'faces', 'gets', 'however', 'into',
  'just', 'killed', 'launches', 'most', 'new', 'of', 'our', 'over', 'plans',
  'says', 'sees', 'seeks', 'spark', 'sparks', 'still', 'than', 'their', 'this',
  'under', 'who', 'will', 'would', 'warns',
  'activist', 'confronts', 'former', 'intelligence', 'chief', 'over',
  'attacks', 'report', 'says', 'case', 'remains', 'review',
]);

const ENGLISH_BODY_SIGNALS = new Set([
  'a', 'about', 'after', 'also', 'an', 'and', 'are', 'as', 'at', 'be', 'been',
  'but', 'by', 'could', 'during', 'for', 'from', 'had', 'has', 'have', 'he',
  'activist', 'confronts', 'former', 'intelligence', 'chief', 'attacks',
  'report', 'case', 'remains', 'review',
  'her', 'his', 'in', 'into', 'is', 'it', 'its', 'more', 'new', 'not', 'of',
  'on', 'or', 'our', 'said', 'she', 'that', 'the', 'their', 'they', 'this',
  'to', 'was', 'were', 'which', 'while', 'who', 'will', 'with', 'would',
]);

const TURKISH_BODY_SIGNALS = new Set([
  'açıklama', 'açıklamasında', 'açıklandı', 'ancak', 'ardından', 'başkanı',
  'başladı', 'belediye', 'bugün', 'duyurdu', 'dün',
  'edildi', 'ediyor', 'göre', 'için', 'ile', 'olarak', 'sonra', 'seçildi',
  'istendi', 'karar', 'nedeniyle', 'son', 'seçimlerde', 'sırasında',
  'tarafından', 'yaşandı', 'yeniden', 'yeni', 'yapılan', 'yerel',
  'oldu', 'olduğu', 'bir', 've', 'bu',
]);

function tokens(text) {
  return String(text ?? '').toLocaleLowerCase('tr-TR')
    .match(/[\p{L}\p{N}]+(?:[-'][\p{L}\p{N}]+)*/gu) ?? [];
}

/// Detects long English copy mislabeled as Turkish. Requiring several English
/// function words and no Turkish editorial signals keeps names and short quotes
/// from changing an article's language on their own.
export function isLikelyEnglishBody(body) {
  const words = tokens(body);
  if (words.length < 12) return false;
  const englishSignals = words.reduce(
    (count, word) => count + Number(ENGLISH_BODY_SIGNALS.has(word)),
    0,
  );
  const turkishSignals = words.reduce(
    (count, word) => count + Number(TURKISH_BODY_SIGNALS.has(word)),
    0,
  );
  return englishSignals >= 5 && turkishSignals === 0;
}

function isClearlyEnglishHeadline(headline) {
  const words = tokens(headline);
  let englishSignals = 0;
  let turkishSignals = 0;
  for (const word of words) {
    if (ENGLISH_HEADLINE_SIGNALS.has(word)) englishSignals++;
    if (TURKISH_BODY_SIGNALS.has(word)) turkishSignals++;
  }
  return englishSignals >= 2 && turkishSignals === 0;
}

export function hasTurkishBodyEvidence(body) {
  const words = tokens(body);
  const signalCount = words.reduce(
    (count, word) => count + Number(TURKISH_BODY_SIGNALS.has(word)),
    0,
  );
  return signalCount >= 2;
}

function firstSentence(body) {
  const maxHeadlineLength = 180;
  const firstParagraph = String(body ?? '').trim().split(/\n\s*\n/)[0] ?? '';
  const sentence = firstParagraph.match(/^.*?[.!?](?:\s|$)/u)?.[0]?.trim()
    ?? firstParagraph.trim();
  if (sentence.length <= maxHeadlineLength) return sentence;

  const words = sentence.split(/\s+/u);
  let shortened = '';
  for (const word of words) {
    const next = shortened ? `${shortened} ${word}` : word;
    if (next.length > maxHeadlineLength - 3) break;
    shortened = next;
  }
  if (/\s(?:bir|ve|ile|için|olarak|göre|daha)$/iu.test(shortened)) {
    shortened = shortened.replace(/\s+\S+$/u, '');
  }
  return shortened
    ? `${shortened.replace(/[,:;–-]+$/u, '')}…`
    : `${sentence.slice(0, maxHeadlineLength - 3).trimEnd()}…`;
}

/// Correct an English headline only when the paired article body clearly
/// contains Turkish editorial text. The replacement is a short extract from
/// that body, so it cannot introduce facts that the story does not contain.
export function repairTurkishHeadline(headline, body) {
  if (!isClearlyEnglishHeadline(headline) || !hasTurkishBodyEvidence(body)) {
    return String(headline ?? '');
  }
  return firstSentence(body) || String(headline ?? '');
}
