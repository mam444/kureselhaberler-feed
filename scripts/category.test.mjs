import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyArticleCategory } from './category.mjs';

test('medical cosmetic-procedure coverage overrides an unrelated sports source label', () => {
  assert.equal(classifyArticleCategory({
    headline: '13 ilde kaçak botoks ve estetik ürün operasyonu: 44 şüpheliden 3\'ü tutuklandı',
    sourceCategory: 'Spor',
  }), 'Sağlık');
});

test('Togg coverage is not assigned to sports when the source section is broad', () => {
  assert.equal(classifyArticleCategory({
    headline: 'Bakan Kacır: 139 bin Togg yollarda',
    sourceCategory: 'Spor',
  }), 'Teknoloji');
});

test('snowfall coverage is assigned to lifestyle instead of a mislabeled sports feed', () => {
  assert.equal(classifyArticleCategory({
    headline: 'Üç kent beyaza büründü',
    body: 'Ağrı, Kars ve Ardahan\'da etkili olan kar yağışı ulaşımı olumsuz etkiledi.',
    sourceCategory: 'Spor',
    url: 'https://www.haberturk.com/gundem/agri-kars-ve-ardahan-da-kar-yagisi-yasami-olumsuz-etkiledi',
  }), 'Yaşam');
});

test('publisher entertainment paths override a mislabeled sports feed', () => {
  assert.equal(classifyArticleCategory({
    headline: 'Çocukken pazarda çalıştım',
    body: 'Oyuncu Rahimcan Kapkap çocukluk yıllarını ve oyunculuk kariyerini anlattı.',
    sourceCategory: 'Spor',
    url: 'https://www.haberturk.com/magazin/foto/rahimcan-kapkap-cocukken-pazarda-calistim',
  }), 'Kültür & Sanat');
});

test('technology topics remain technology when a publisher uses a broad world URL section', () => {
  assert.equal(classifyArticleCategory({
    headline: 'Atmosfer uydular için yakıta dönüşüyor: Yeni nesil itki sistemleri geliyor',
    body: 'Yeni itki sistemleri atmosferi uydu yakıtı olarak kullanmayı hedefliyor.',
    sourceCategory: 'Teknoloji',
    url: 'https://www.donanimhaber.com/dunya-nin-atmosferi-uydular-icin-sinirsiz-yakita-donusuyor',
  }), 'Teknoloji');
});

test('HIV testing coverage stays in health on World AIDS Day URLs', () => {
  assert.equal(classifyArticleCategory({
    headline: 'Antalya\'da Anonim HIV Testi Merkezi Bulunmuyor',
    body: 'Dünya AIDS Günü kapsamında kentteki sağlık hizmetleri değerlendirildi.',
    sourceCategory: 'Sağlık',
    url: 'https://medyascope.tv/2026/12/01/1-aralik-dunya-aids-gunu-antalyada-anonim-hiv-testi-merkezi-bulunmuyor/',
  }), 'Sağlık');
});

test('snow-day school closures are categorized as education', () => {
  assert.equal(classifyArticleCategory({
    headline: 'Eğitime kar engeli! Çanakkale\'den tatil haberi geldi',
    body: 'Kar yağışı nedeniyle Çanakkale\'de okullar tatil edildi.',
    sourceCategory: 'Türkiye',
    url: 'https://www.cnnturk.com/turkiye/egitime-kar-engeli-canakkaleden-tatil-haberi-geldi',
  }), 'Eğitim');
});

test('foreign conflict coverage overrides a misleading health feed section', () => {
  assert.equal(classifyArticleCategory({
    headline: 'Rusya\'nın Kharkiv otogarına düzenlediği saldırıda altı kişi hayatını kaybetti',
    body: 'Saldırının ardından yaralılar hastanelere kaldırıldı.',
    sourceCategory: 'Sağlık',
    feedCategories: ['Health'],
    url: 'https://www.france24.com/en/video/20261202-russian-strike-kills-six-at-kharkiv-bus-station',
  }), 'Dünya');
});

test('international disaster coverage remains world news even when the headline mentions hospitals', () => {
  assert.equal(classifyArticleCategory({
    headline: 'Şiddetli Yağmur Savaşın Harabeye Çevirdiği Gazze\'de Çadırları, Okulları ve Hastaneleri Su Altında Bıraktı',
    sourceCategory: 'Sağlık',
    feedCategories: ['Health'],
    url: 'https://www.france24.com/en/video/20261203-heavy-rain-floods-tents-schools-hospitals-in-war-battered-gaza',
  }), 'Dünya');
});

test('art therapy coverage is not mistaken for active international conflict news', () => {
  assert.equal(classifyArticleCategory({
    headline: 'Lübnan ve Irak\'taki Savaş Mağdurları Sanat Yoluyla İyileşiyor',
    sourceCategory: 'Dünya',
    feedCategories: ['World'],
    url: 'https://www.aljazeera.com/video/al-jazeera-world/witnessing-the-wounds-war-survivors-heal-through-art',
  }), 'Kültür & Sanat');
});

test('an international attack tribute does not fall into the lifestyle category', () => {
  assert.equal(classifyArticleCategory({
    headline: 'Paris Yakınlarında Irkçı Saldırıda Yaşamını Yitiren Siyahi Genç İçin Ulusal Tören Düzenlendi',
    body: 'Fransa\'da tören düzenlendi. Kurbanın ailesi ve yakınları katıldı.',
    sourceCategory: 'Dünya',
    url: 'https://www.france24.com/en/video/20261202-racial-attack-paris-tribute',
  }), 'Dünya');
});

test('publisher photography feature overrides a broad economy feed label', () => {
  assert.equal(classifyArticleCategory({
    headline: 'İkonik Windows XP duvar kağıdının fotoğrafçısı hayatını kaybetti',
    sourceCategory: 'Ekonomi',
    feedCategories: ['Economy'],
    url: 'https://www.donanimhaber.com/ikonik-windows-xp-duvar-kagidinin-fotografcisi-hayatini-kaybetti',
  }), 'Kültür & Sanat');
});

test('a military report mentioning a photograph remains world news', () => {
  assert.equal(classifyArticleCategory({
    headline: 'Fotoğraf, İran Devrim Muhafızları\'nın Sıralarında Starlink Ekipmanını Ortaya Çıkardı',
    body: 'FRANCE 24\'ün doğruladığına göre askeri birlikler Starlink terminallerini kullanıyor. Haberdeki fotoğraf sosyal medyada yayınlandı.',
    sourceCategory: 'Dünya',
    url: 'https://www.france24.com/en/middle-east/20261204-iran-revolutionary-guards-irgc-starlink-military-use',
  }), 'Dünya');
});

test('a museum feature about Monet is categorized as culture', () => {
  assert.equal(classifyArticleCategory({
    headline: 'Paris museums celebrate French Impressionist Monet 100 years after his death',
    body: 'Paris museums mark the anniversary with exhibitions of the painter\'s work.',
    sourceCategory: 'Dünya',
    url: 'https://www.france24.com/en/france/20261205-paris-museums-celebrate-french-impressionist-monet-100-years-after-his-death',
  }), 'Kültür & Sanat');
});

test('a museum exhibit story is not mistaken for economy news', () => {
  assert.equal(classifyArticleCategory({
    headline: 'A Mumbai slum exhibit brings broad lessons to Europe’s museums',
    sourceCategory: 'Ekonomi',
    feedCategories: ['Economy'],
    url: 'https://www.france24.com/en/asia-pacific/20261202-a-mumbai-slum-exhibit-brings-broad-lessons-to-europe-s-museums',
  }), 'Kültür & Sanat');
});

test('a fashion design initiative belongs to culture, not lifestyle by default', () => {
  assert.equal(classifyArticleCategory({
    headline: 'Fashion Trust Arabia opens global doors for young Arab designers',
    sourceCategory: 'Yaşam',
    url: 'https://tr.euronews.com/2026/12/02/fashion-trust-arabia-genc-arap-tasarimcilara-kuresel-moda-kapilarini-aciyor',
  }), 'Kültür & Sanat');
});

test('a family-reunion story with a photo is not misclassified as culture', () => {
  assert.equal(classifyArticleCategory({
    headline: '30 yıllık baba arayışında beklenmedik gelişme: Elinde tek bir fotoğrafla Türkiye\'ye geldi',
    body: 'Taylandlı kadın, yıllar sonra Türkiye\'de babasını arıyor.',
    sourceCategory: 'Yaşam',
    url: 'https://www.milliyet.com.tr/gundem/30-yillik-baba-arayisi',
  }), 'Yaşam');
});
