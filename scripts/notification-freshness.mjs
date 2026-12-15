// Feed history and push freshness are separate: old stories may stay readable,
// but must never become fresh alerts just because collection/AI was delayed.
export function notificationDeliveryWindow(article, now = Date.now()) {
  const publishedAt = typeof article.publishedAt === 'string'
    ? Date.parse(article.publishedAt) : NaN;
  const isBreaking = article.isBreaking === true || article.category === 'Son Dakika';
  const maxAgeMs = (isBreaking ? 30 : 60) * 60_000;
  if (!Number.isFinite(publishedAt) || publishedAt > now + 5 * 60_000) return null;
  // A slightly future-dated source must not extend the maximum queue lifetime.
  const expiresAt = Math.min(publishedAt, now) + maxAgeMs;
  const ttlSeconds = Math.floor((expiresAt - now) / 1000);
  if (ttlSeconds < 1) return null;
  return { isBreaking, ttlSeconds, expiresAt: new Date(expiresAt).toISOString() };
}
