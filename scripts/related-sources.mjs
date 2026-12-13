// Conservative candidate selection. Only near-identical event headlines from
// different publishers in the same 24-hour window may supply extra context.
const tokens = text => new Set(String(text).toLocaleLowerCase('tr-TR')
  .replace(/[^\p{L}\p{N} ]/gu, ' ').split(/\s+/u).filter(t => t.length > 3));
export function relatedSources(article, candidates) {
  const base = tokens(article.headline);
  const time = Date.parse(article.publishedAt);
  if (base.size < 5 || !Number.isFinite(time)) return [];
  const publishers = new Set([article.source]);
  return candidates.filter(other => {
    if (!other.externalUrl || other.id === article.id || publishers.has(other.source)) return false;
    const delta = Math.abs(Date.parse(other.publishedAt) - time);
    if (!Number.isFinite(delta) || delta > 86400000) return false;
    const words = tokens(other.headline);
    const common = [...base].filter(t => words.has(t)).length;
    if (common < 5 || common / Math.max(base.size, words.size) < .75) return false;
    publishers.add(other.source);
    return true;
  }).slice(0, 2);
}
