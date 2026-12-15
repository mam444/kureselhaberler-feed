import test from 'node:test';
import assert from 'node:assert/strict';
import { notificationDeliveryWindow } from './notification-freshness.mjs';
import { sendAndroidPush } from './fcm.mjs';
import { sendNewArticleNotification } from './onesignal.mjs';

const now = Date.parse('2026-12-15T15:00:00Z');
const story = (minutes, extra = {}) => ({ id: 'freshness-test', headline: 'Test',
  publishedAt: new Date(now - minutes * 60_000).toISOString(), ...extra });

test('ten-hour and expired stories cannot become new alerts', () => {
  for (const minutes of [60, 61, 600]) {
    assert.equal(notificationDeliveryWindow(story(minutes), now), null);
  }
  assert.equal(notificationDeliveryWindow(story(30, { isBreaking: true }), now), null);
  assert.equal(notificationDeliveryWindow(story(30, { category: 'Son Dakika' }), now), null);
});

test('queue budget uses source publication age, not collection or rewrite time', () => {
  assert.equal(notificationDeliveryWindow(story(50), now).ttlSeconds, 600);
  assert.equal(notificationDeliveryWindow(story(20, { isBreaking: true }), now).ttlSeconds, 600);
  assert.equal(notificationDeliveryWindow(story(-2), now).ttlSeconds, 3600);
  assert.equal(notificationDeliveryWindow(story(-6), now), null);
  for (const publishedAt of [undefined, null, '', 'bad-date']) {
    assert.equal(notificationDeliveryWindow({ publishedAt }, now), null);
  }
});

test('both providers skip stale stories without making network requests', async (t) => {
  t.mock.method(globalThis, 'fetch', () => { throw new Error('unexpected network'); });
  const old = { ...story(600), publishedAt: new Date(Date.now() - 10 * 3600_000).toISOString() };
  await sendAndroidPush(old, 'test-token', 'test-project');
  await sendNewArticleNotification(old, { appId: 'test', restApiKey: 'test' });
  assert.equal(fetch.mock.calls.length, 0);
});

test('FCM and OneSignal send matching short TTL and diagnostic timestamps', async (t) => {
  const captured = [];
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    captured.push(JSON.parse(options.body));
    return { ok: true, json: async () => ({ name: 'test-message', id: 'test' }) };
  });
  const fresh = { id: 'test', headline: 'Test', category: 'Son Dakika',
    publishedAt: new Date(Date.now() - 20 * 60_000).toISOString() };
  await sendAndroidPush(fresh, 'test-token', 'test-project');
  await sendNewArticleNotification(fresh, { appId: 'test', restApiKey: 'test' });
  const message = captured[0].message;
  assert.equal(message.android.priority, 'HIGH');
  const ttl = Number.parseInt(message.android.ttl, 10);
  assert.ok(ttl > 590 && ttl <= 600);
  assert.equal(message.data.isBreaking, 'true');
  assert.ok(Date.parse(message.data.expiresAt) > Date.parse(message.data.sentAt));
  assert.equal(captured[1].priority, 10);
  assert.ok(captured[1].ttl > 590 && captured[1].ttl <= 600);
  assert.equal(captured[1].existing_android_channel_id, 'breaking_news');
});
