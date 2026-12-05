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
