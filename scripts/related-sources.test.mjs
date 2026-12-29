import assert from 'node:assert/strict';
import test from 'node:test';
import { relatedSources } from './related-sources.mjs';

test('uses up to four distinct same-event publishers as bounded extra context', () => {
  const publishedAt = '2026-12-29T12:00:00.000Z';
  const article = {
    id: 'main-story',
    headline: 'Türkiye enerji yatırımı yeni planı açıklandı bugün',
    source: 'Ana Kaynak',
    publishedAt,
  };
  const candidates = ['A', 'B', 'C', 'D', 'E'].map((source) => ({
    id: `story-${source}`,
    headline: article.headline,
    source,
    externalUrl: `https://${source.toLowerCase()}.example/story`,
    publishedAt,
    body: `${source} kaynak metni`,
  }));
  candidates.push({ ...candidates[0], id: 'duplicate-publisher-story' });

  const related = relatedSources(article, candidates);

  assert.equal(related.length, 4);
  assert.deepEqual(new Set(related.map((source) => source.source)), new Set(['A', 'B', 'C', 'D']));
});

test('does not combine unrelated or stale items just to lengthen a story', () => {
  const article = {
    id: 'main-story',
    headline: 'Türkiye enerji yatırımı yeni planı açıklandı bugün',
    source: 'Ana Kaynak',
    publishedAt: '2026-12-29T12:00:00.000Z',
  };
  const candidates = [
    { id: 'different', headline: 'Futbol takımı maçta yeni rekor kırdı', source: 'Spor', externalUrl: 'https://spor.example/1', publishedAt: article.publishedAt },
    { id: 'old', headline: article.headline, source: 'Eski Kaynak', externalUrl: 'https://old.example/1', publishedAt: '2026-12-27T12:00:00.000Z' },
  ];

  assert.deepEqual(relatedSources(article, candidates), []);
});
