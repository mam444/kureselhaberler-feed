const ENGLISH_HEADLINE_SIGNALS = new Set([
  'after', 'and', 'are', 'before', 'election', 'for', 'from', 'has', 'have',
  'in', 'is', 'mayor', 'on', 'race', 're-elected', 'reelected', 'the', 'tight',
  'was', 'were', 'with', 'amid', 'announces', 'against', 'calls', 'clashes',
  'killed', 'launches', 'plans', 'says', 'seeks', 'warns',
]);

const TURKISH_BODY_SIGNALS = new Set([
  'ancak', 'ardından', 'başkanı', 'belediye', 'bugün', 'dün',
  'edildi', 'ediyor', 'göre', 'için', 'ile', 'olarak', 'sonra', 'seçildi',
  'seçimlerde', 'sırasında', 'tarafından', 'yeniden', 'yapılan', 'yerel',
  'oldu', 'olduğu', 'bir', 've', 'bu',
]);

function tokens(text) {
  return String(text ?? '').toLocaleLowerCase('tr-TR')
    .match(/[\p{L}\p{N}]+(?:[-'][\p{L}\p{N}]+)*/gu) ?? [];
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

function hasTurkishBodyEvidence(body) {
  const words = tokens(body);
  const signalCount = words.reduce(
    (count, word) => count + Number(TURKISH_BODY_SIGNALS.has(word)),
    0,
  );
  return signalCount >= 2;
}

function firstSentence(body) {
  const firstParagraph = String(body ?? '').trim().split(/\n\s*\n/)[0] ?? '';
  const sentence = firstParagraph.match(/^.*?[.!?](?:\s|$)/u)?.[0]?.trim()
    ?? firstParagraph.trim();
  if (sentence.length <= 112) return sentence;

  const words = sentence.split(/\s+/u);
  let shortened = '';
  for (const word of words) {
    const next = shortened ? `${shortened} ${word}` : word;
    if (next.length > 109) break;
    shortened = next;
  }
  if (/\s(?:bir|ve|ile|için|olarak|göre|daha)$/iu.test(shortened)) {
    shortened = shortened.replace(/\s+\S+$/u, '');
  }
  return shortened ? `${shortened.replace(/[,:;–-]+$/u, '')}…` : sentence.slice(0, 109).trimEnd() + '…';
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
