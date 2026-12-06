/** Yeni Şafak's Turkish video feed has occasionally paired a real headline
 * with another story's URL. Compare only its Turkish slugs so translated
 * English publisher URLs are not incorrectly compared with Turkish titles. */
export function isPublisherVideoTitleConsistent(headline, articleUrl) {
  let url;
  try {
    url = new URL(articleUrl);
  } catch {
    return true;
  }
  if (url.hostname !== 'www.yenisafak.com'
      || !url.pathname.split('/').some((segment) => segment.toLowerCase() === 'video')) {
    return true;
  }

  const normalizeWords = (value) => value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ı/g, 'i')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length > 2);
  const slugWords = new Set(normalizeWords(url.pathname.split('/').at(-1))
    .filter((word) => !/^\d+$/.test(word)));
  const headlineWords = new Set(normalizeWords(headline));
  const stopWords = new Set([
    'sonrasi', 'sonra', 'icin', 'gore', 'uzere', 'ile', 'daha', 'bazi', 'olan',
    'oldu', 'etti', 'eden', 'geldi', 'yeni', 'son', 'karsi', 'hakkinda',
  ]);
  const meaningfulWords = [...headlineWords].filter((word) => !stopWords.has(word));
  return meaningfulWords.filter((word) => slugWords.has(word)).length >= 2;
}
