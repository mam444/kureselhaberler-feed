import assert from 'node:assert/strict';
import test from 'node:test';
import { isPublisherVideoTitleConsistent } from './publisher-guards.mjs';

test('rejects a Yeni Şafak video when its URL slug is for a different story', () => {
  assert.equal(isPublisherVideoTitleConsistent(
    'Tokat’ta tefecilik operasyonu: 71,5 milyon liralık mal varlığına el konuldu',
    'https://www.yenisafak.com/video/gundem/catalcada-kar-yagisi-kisa-sureli-etkili-oldu-4878602',
  ), false);
});

test('keeps a Yeni Şafak video when headline and URL describe the same event', () => {
  assert.equal(isPublisherVideoTitleConsistent(
    'Çatalca’da sağanak sonrası dere taştı: Mahsur kalan vatandaşlar kurtarıldı',
    'https://www.yenisafak.com/video/gundem/saganak-sonrasi-catalcada-tasan-dere-yuzunden-mahsur-kalan-vatandaslarin-kurtarilma-ani-kamerada-4877710',
  ), true);
});

test('does not compare Turkish titles to translated publisher URL slugs', () => {
  assert.equal(isPublisherVideoTitleConsistent(
    'Rusya saldırısında altı kişi hayatını kaybetti',
    'https://www.france24.com/en/video/20261202-russian-strike-kills-six-at-kharkiv-bus-station',
  ), true);
});
