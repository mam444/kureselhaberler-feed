import assert from 'node:assert/strict';
import test from 'node:test';

import {
  hasTurkishBodyEvidence,
  isLikelyEnglishBody,
  repairTurkishHeadline,
} from './turkish-headline.mjs';

test('detects English copy that was mislabeled as Turkish', () => {
  assert.equal(
    isLikelyEnglishBody('South Korea’s residents were urged to seek shelter as Russian military jets approached its airspace on Tuesday.'),
    true,
  );
  assert.equal(
    isLikelyEnglishBody('An activist confronts the former intelligence chief over attacks. The report says the case remains under review.'),
    true,
  );
  assert.equal(
    isLikelyEnglishBody('Diyarbakır’ın Silvan ilçesinde yürütülen çalışmalar sonucunda önemli bir gelişme yaşandı.'),
    false,
  );
  assert.equal(isLikelyEnglishBody('New York Times reports'), false);
  assert.equal(
    isLikelyEnglishBody('The story was translated. Ancak son açıklamaya göre yeni karar bugün duyuruldu.'),
    false,
  );
  assert.equal(
    hasTurkishBodyEvidence('Türkiye, yeni kararın bugün açıklanacağını duyurdu.'),
    true,
  );
});

test('recognizes English video headlines paired with Turkish story text', () => {
  const body = 'South Korea’nın hava sahasına yaklaşan Rus askeri uçakları nedeniyle bölge sakinlerinden sığınaklara gitmeleri istendi.';
  assert.equal(isLikelyEnglishBody(body), false);
  assert.equal(
    repairTurkishHeadline('Russian jets spark air raid alert in South Korea', body),
    body,
  );
});

test('replaces an English headline with a concise sentence from Turkish body', () => {
  const headline = "Taipei's Kuomintang mayor Chiang Wan-an re-elected in tight election race";
  const body = 'Taipei Belediye Başkanı Chiang Wan-an, ada genelinde gerçekleştirilen yerel seçimlerde çekişmeli geçen bir yarışın ardından Cumartesi günü yeniden seçildi.\n\nİkinci paragraf.';
  assert.equal(
    repairTurkishHeadline(headline, body),
    'Taipei Belediye Başkanı Chiang Wan-an, ada genelinde gerçekleştirilen yerel seçimlerde çekişmeli geçen bir yarışın ardından Cumartesi günü yeniden seçildi.',
  );
});

test('keeps a Turkish headline unchanged', () => {
  const headline = 'Taipei Belediye Başkanı Chiang Wan-an yeniden seçildi';
  const body = 'Taipei Belediye Başkanı Chiang Wan-an yeniden seçildi.';
  assert.equal(repairTurkishHeadline(headline, body), headline);
});

test('does not rewrite an English story body or a title without clear evidence', () => {
  const headline = 'Taipei mayor wins local election';
  assert.equal(
    repairTurkishHeadline(headline, 'The mayor won after a close race.'),
    headline,
  );
  assert.equal(
    repairTurkishHeadline('Türkiye and Japan discuss cooperation', 'short text'),
    'Türkiye and Japan discuss cooperation',
  );
});
