import assert from 'node:assert/strict';
import test from 'node:test';

import { rewriteArticle } from './gemini.mjs';

test('uses Cloudflare Workers AI as the last JSON-compatible article provider', async () => {
  const previous = {
    fetch: globalThis.fetch,
    gemini: process.env.GEMINI_API_KEY,
    agnes: process.env.AGNES_API_KEY,
    cloudflareToken: process.env.CLOUDFLARE_API_TOKEN,
    cloudflareAccountId: process.env.CLOUDFLARE_ACCOUNT_ID,
  };
  let request;
  try {
    delete process.env.GEMINI_API_KEY;
    delete process.env.AGNES_API_KEY;
    process.env.CLOUDFLARE_API_TOKEN = 'unit-test-token';
    process.env.CLOUDFLARE_ACCOUNT_ID = 'unit-test-account';
    globalThis.fetch = async (url, options) => {
      request = { url: String(url), options, body: JSON.parse(options.body) };
      return new Response(JSON.stringify({
        choices: [{
          message: {
            content: JSON.stringify({
              headline: 'Test haberi',
              body: 'Kaynağa bağlı doğrulanmış test metni.',
              imageKeyword: null,
              highlights: ['Test özeti'],
            }),
          },
        }],
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    };

    const article = await rewriteArticle({
      headline: 'Test haberi',
      body: 'Kısa ve doğrulanmış kaynak özeti.',
      category: 'Gündem',
    }, null, 0);

    assert.equal(request.url, 'https://api.cloudflare.com/client/v4/accounts/unit-test-account/ai/v1/chat/completions');
    assert.equal(request.options.headers.Authorization, 'Bearer unit-test-token');
    assert.equal(request.body.model, '@cf/meta/llama-3.3-70b-instruct-fp8-fast');
    assert.equal(request.body.max_tokens, 4000);
    assert.equal(request.body.response_format.type, 'json_object');
    assert.equal(article.headline, 'Test haberi');
    assert.deepEqual(article.highlights, ['Test özeti']);
  } finally {
    globalThis.fetch = previous.fetch;
    if (previous.gemini === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = previous.gemini;
    if (previous.agnes === undefined) delete process.env.AGNES_API_KEY;
    else process.env.AGNES_API_KEY = previous.agnes;
    if (previous.cloudflareToken === undefined) delete process.env.CLOUDFLARE_API_TOKEN;
    else process.env.CLOUDFLARE_API_TOKEN = previous.cloudflareToken;
    if (previous.cloudflareAccountId === undefined) delete process.env.CLOUDFLARE_ACCOUNT_ID;
    else process.env.CLOUDFLARE_ACCOUNT_ID = previous.cloudflareAccountId;
  }
});
