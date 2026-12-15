import { notificationBodyExcerpt } from './notification-text.mjs';
import { notificationDeliveryWindow } from './notification-freshness.mjs';

const NOTIFICATIONS_URL = 'https://onesignal.com/api/v1/notifications';

/** Yeni yayınlanan bir haber için tüm abonelere tek bir push bildirimi gönderir. */
export async function sendNewArticleNotification(article, { appId, restApiKey, includeAndroid = true }) {
  const delivery = notificationDeliveryWindow(article);
  if (!delivery) return;
  if (!appId || !restApiKey) {
    console.log('[onesignal] ONESIGNAL_APP_ID / ONESIGNAL_REST_API_KEY yok, bildirim atlanıyor');
    return;
  }

  const categoryEmoji = {
    'Spor': '⚽',
    'Bilim ve Teknoloji': '🔬',
    'Teknoloji': '🔬',
    'Ekonomi': '📈',
    'Sağlık': '🩺',
    'Dünya': '🌍',
    'Son Dakika': '⚡',
    'Gündem': '📰',
    'World': '🌍',
  }[article.category] ?? '📰';
  const heading = `${categoryEmoji} ${article.category || 'Son Haberler'} · Küresel Haberler`;

  const res = await fetch(NOTIFICATIONS_URL, {
    method: 'POST',
    headers: {
      Authorization: `Key ${restApiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      app_id: appId,
      included_segments: ['Subscribed Users'],
      ttl: delivery.ttlSeconds,
      priority: 10,
      // Preserve existing Android delivery until FCM credentials are set.
      // After setup, Android is handled directly by Firebase Cloud Messaging.
      isAndroid: includeAndroid,
      isIos: true,
      isAnyWeb: true,
      headings: { tr: heading, en: heading },
      contents: { tr: article.headline, en: article.headline },
      url: `https://mam444.github.io/kureselhaberler-feed/#${encodeURIComponent(article.id)}`,
      // Use the credited cover URL chosen by the feed. This can be a stock
      // image or the cover explicitly supplied in the publisher's RSS item.
      big_picture: article.imageUrl ?? undefined,
      chrome_web_image: article.imageUrl ?? undefined,
      data: {
        articleId: article.id,
        body: notificationBodyExcerpt(article.body),
        externalUrl: article.externalUrl ?? '',
        originalSource: article.source ?? '',
        category: article.category ?? '',
        publishedAt: article.publishedAt ?? '',
        isBreaking: delivery.isBreaking,
        sentAt: new Date().toISOString(),
        expiresAt: delivery.expiresAt,
      },
      // Routes into the Flutter app's own "breaking_news" Android channel
      // (created client-side in notification_service.dart) so a real push
      // uses the same custom sound + vibration pattern as an in-app local
      // notification, instead of the OS default. Ignored on platforms/apps
      // where that channel doesn't exist (e.g. web push).
      existing_android_channel_id: delivery.isBreaking ? 'breaking_news' : 'general_news',
    }),
    signal: AbortSignal.timeout(15_000),
  });

  const body = await res.json();
  if (!res.ok || body.errors) {
    const errors = Array.isArray(body.errors) ? body.errors : [];
    const noSubscribers = errors.some((error) =>
      /all included players are not subscribed/i.test(String(error)),
    );
    if (res.ok && noSubscribers) {
      console.log('[onesignal] aktif abone yok; OneSignal bildirimi atlandı (Android bildirimleri FCM üzerinden gönderilir)');
    } else {
      console.warn(`[onesignal] bildirim gönderilemedi (${res.status}): ${JSON.stringify(body)}`);
    }
  } else {
    console.log(`[onesignal] bildirim gönderildi: ${article.headline}`);
  }
}
