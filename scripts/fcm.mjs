import { notificationBodyExcerpt } from './notification-text.mjs';
import { notificationDeliveryWindow } from './notification-freshness.mjs';

const TOPIC = 'kuresel_haberler';
const CATEGORY_TOPICS = new Map([
  ['Gündem', 'gundem'],
  ['Son Dakika', 'son_dakika'],
  ['Dünya', 'dunya'],
  ['Ekonomi', 'ekonomi'],
  ['Spor', 'spor'],
  ['Teknoloji', 'teknoloji'],
  ['Bilim ve Teknoloji', 'bilim_teknoloji'],
  ['Sağlık', 'saglik'],
  ['World', 'world'],
]);

export function fcmTopicForCategory(category) {
  const slug = CATEGORY_TOPICS.get(category);
  return slug ? `${TOPIC}_${slug}` : null;
}

/** Sends one Android push to the app's FCM topic. */
export async function sendAndroidPush(article, accessToken, projectId, topic = TOPIC) {
  if (!notificationDeliveryWindow(article)) return;
  if (!accessToken || !projectId) {
    throw new Error('[fcm] GitHub OIDC FCM erişim belirteci yok; Android bildirimi gönderilemedi.');
  }
  const imageUrl = article.imageUrl || undefined;
  const url = `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/messages:send`;
  const payload = {
    message: {
      topic,
      // Android displays this itself when the Flutter process is not running.
      notification: {
        title: 'Küresel Haberler',
        body: String(article.headline || ''),
      },
      data: {
        articleId: String(article.id),
        // The notification is branded as our app. The article ID still
        // resolves to its original publisher and source link in the reader.
        source: 'Küresel Haberler',
        headline: String(article.headline || ''),
        body: notificationBodyExcerpt(article.body),
        originalSource: String(article.source || ''),
        category: String(article.category || ''),
        publishedAt: String(article.publishedAt || ''),
        isBreaking: String(article.isBreaking === true || article.category === 'Son Dakika'),
        ...(article.externalUrl ? { externalUrl: String(article.externalUrl) } : {}),
        ...(imageUrl ? { imageUrl: String(imageUrl) } : {}),
      },
      // Wake a backgrounded Android app promptly, but don't show yesterday's
      // headline if a device reconnects after being offline for a long time.
      android: {
        priority: 'HIGH',
        notification: {
          channel_id: article.isBreaking || article.category === 'Son Dakika' ? 'breaking_news' : 'general_news',
          title: article.isBreaking || article.category === 'Son Dakika' ? 'Son Dakika · Küresel Haberler' : 'Haberler · Küresel Haberler',
          icon: 'ic_stat_news',
          tag: String(article.id),
          sticky: true,
          ...(imageUrl ? { image: imageUrl } : {}),
        },
      },
    },
  };

  for (let attempt = 1; attempt <= 3; attempt++) {
    // Recompute after backoff too: a retry must not revive an expired alert.
    const delivery = notificationDeliveryWindow(article);
    if (!delivery) return;
    payload.message.android.ttl = `${delivery.ttlSeconds}s`;
    payload.message.data.sentAt = new Date().toISOString();
    payload.message.data.expiresAt = delivery.expiresAt;
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(15_000),
      });
      const body = await response.json();
      if (response.ok && body.name) {
        console.log(`[fcm] Android bildirimi kabul edildi: ${body.name}`);
        return;
      }
      const error = new Error(`FCM send failed (${response.status}): ${JSON.stringify(body)}`);
      error.retryable = response.status === 429 || response.status >= 500;
      throw error;
    } catch (error) {
      if (attempt === 3 || error.retryable === false) throw error;
      const delayMs = 1000 * (2 ** (attempt - 1));
      console.warn(`[fcm] ${error.message}; ${delayMs} ms sonra yeniden denenecek (${attempt}/3).`);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
}
