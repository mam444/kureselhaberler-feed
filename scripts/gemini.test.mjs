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
