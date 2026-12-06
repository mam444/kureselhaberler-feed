import assert from 'node:assert/strict';
import test from 'node:test';
import { rewriteArticle } from './gemini.mjs';

test('uses the configured Groq key as a bounded JSON rewrite fallback', async () => {
  const originalFetch = globalThis.fetch;
  const originalGeminiKey = process.env.GEMINI_API_KEY;
  const originalAgnesKey = process.env.AGNES_API_KEY;
  const originalGroqKey = process.env.GROQ_API_KEY;
  process.env.GEMINI_API_KEY = '';
  process.env.AGNES_API_KEY = '';
  process.env.GROQ_API_KEY = 'test-groq-key';
  let request;
  globalThis.fetch = async (url, options) => {
    request = { url, options };
    return new Response(JSON.stringify({
      choices: [{ message: { content: JSON.stringify({
        headline: 'Başlık',
        body: 'Kaynakta bulunan doğrulanmış ayrıntıların Türkçe özeti.',
        imageKeyword: null,
        highlights: [],
      }) } }],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };

  try {
    const article = await rewriteArticle({ headline: 'Başlık', body: 'Kısa kaynak özeti.', category: 'Dünya' }, '');
    assert.equal(article.headline, 'Başlık');
    assert.equal(request.url, 'https://api.groq.com/openai/v1/chat/completions');
    assert.equal(request.options.headers.Authorization, 'Bearer test-groq-key');
    const payload = JSON.parse(request.options.body);
    assert.equal(payload.model, 'openai/gpt-oss-20b');
    assert.deepEqual(payload.response_format, { type: 'json_object' });
  } finally {
    globalThis.fetch = originalFetch;
    for (const [key, value] of Object.entries({
      GEMINI_API_KEY: originalGeminiKey,
      AGNES_API_KEY: originalAgnesKey,
      GROQ_API_KEY: originalGroqKey,
    })) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test('asks Groq for a longer version when a substantial source remains condensed', async () => {
  const originalFetch = globalThis.fetch;
  const originalGeminiKey = process.env.GEMINI_API_KEY;
  const originalAgnesKey = process.env.AGNES_API_KEY;
  const originalGroqKey = process.env.GROQ_API_KEY;
  process.env.GEMINI_API_KEY = 'test-gemini-key';
  process.env.AGNES_API_KEY = '';
  process.env.GROQ_API_KEY = 'test-groq-key';
  const wordBody = (word, count) => Array(count).fill(word).join(' ');
  let geminiCalls = 0;
  let groqCalls = 0;
  globalThis.fetch = async (url) => {
    let result;
    if (String(url).includes('generativelanguage.googleapis.com')) {
      geminiCalls += 1;
      result = { headline: 'Başlık', body: wordBody('ayrinti', geminiCalls === 1 ? 220 : 250), imageKeyword: null, highlights: [] };
      return new Response(JSON.stringify({
        candidates: [{ content: { parts: [{ text: JSON.stringify(result) }] } }],
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    groqCalls += 1;
    result = { headline: 'Başlık', body: wordBody('kaynak', 420), imageKeyword: null, highlights: [] };
    return new Response(JSON.stringify({
      choices: [{ message: { content: JSON.stringify(result) } }],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };

  try {
    const article = await rewriteArticle({
      headline: 'Başlık',
      body: wordBody('doğrulanmis', 130),
      category: 'Dünya',
    }, 'test-gemini-key', 0);
    assert.equal(geminiCalls, 2);
    assert.equal(groqCalls, 1);
    assert.equal(article.body.split(/\s+/u).length, 420);
  } finally {
    globalThis.fetch = originalFetch;
    for (const [key, value] of Object.entries({
      GEMINI_API_KEY: originalGeminiKey,
      AGNES_API_KEY: originalAgnesKey,
      GROQ_API_KEY: originalGroqKey,
    })) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
