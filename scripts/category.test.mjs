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
