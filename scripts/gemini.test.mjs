import assert from 'node:assert/strict';
import test from 'node:test';
import { getGroqUsageHistory, rewriteArticle, setGroqUsageHistory } from './gemini.mjs';

test('falls from a rate-limited NVIDIA request to OpenRouter without losing the article', async () => {
  const originalFetch = globalThis.fetch;
  const previous = Object.fromEntries(['NVIDIA_API_KEY', 'OPENROUTER_API_KEY', 'GEMINI_API_KEY', 'AGNES_API_KEY', 'CEREBRAS_API_KEY', 'GROQ_API_KEY']
    .map(key => [key, process.env[key]]));
  Object.assign(process.env, { NVIDIA_API_KEY: 'test-nvidia', OPENROUTER_API_KEY: 'test-openrouter',
    GEMINI_API_KEY: '', AGNES_API_KEY: '', CEREBRAS_API_KEY: '', GROQ_API_KEY: '' });
  const called = [];
  globalThis.fetch = async (url) => {
    called.push(String(url));
    if (String(url).includes('nvidia.com')) return new Response('{}', { status: 429 });
    return new Response(JSON.stringify({ choices: [{ message: { content: `\`\`\`json\n${JSON.stringify({
      headline: 'Doğrulanmış başlık', body: 'Kaynağa dayalı kısa test metni.', highlights: [], imageKeyword: null,
    })}\n\`\`\`` } }] }), { status: 200 });
  };
  try {
    const article = await rewriteArticle({ headline: 'Doğrulanmış başlık', body: 'Kısa kaynak.', category: 'Dünya' }, '');
    assert.equal(article.headline, 'Doğrulanmış başlık');
    assert.deepEqual(called, ['https://integrate.api.nvidia.com/v1/chat/completions',
      'https://openrouter.ai/api/v1/chat/completions']);
    called.length = 0;
    await rewriteArticle({ headline: 'İkinci başlık', body: 'Başka kısa kaynak.', category: 'Dünya' }, '');
    assert.deepEqual(called, ['https://openrouter.ai/api/v1/chat/completions']);
  } finally {
    globalThis.fetch = originalFetch;
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
});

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
    assert.equal(payload.max_completion_tokens, 3000);
    assert.equal(payload.response_format.type, 'json_schema');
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

test('uses Cerebras Qwen with a bounded completion reservation', async () => {
  const previousFetch = globalThis.fetch;
  const keys = ['GEMINI_API_KEY', 'AGNES_API_KEY', 'CEREBRAS_API_KEY', 'GROQ_API_KEY',
    'NVIDIA_API_KEY', 'OPENROUTER_API_KEY', 'CLOUDFLARE_API_TOKEN'];
  const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  Object.assign(process.env, {
    GEMINI_API_KEY: '', AGNES_API_KEY: '', CEREBRAS_API_KEY: 'test-cerebras', GROQ_API_KEY: '',
    NVIDIA_API_KEY: '', OPENROUTER_API_KEY: '', CLOUDFLARE_API_TOKEN: '',
  });
  let request;
  globalThis.fetch = async (url, options) => {
    request = { url: String(url), body: JSON.parse(options.body) };
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({
      headline: 'Cerebras testi', body: 'Kaynağa bağlı haber metni.', imageKeyword: null, highlights: [],
    }) } }] }), { status: 200 });
  };
  try {
    const article = await rewriteArticle({ headline: 'Cerebras testi', body: 'Kısa RSS metni.', category: 'Dünya' }, '');
    assert.equal(article.headline, 'Cerebras testi');
    assert.equal(request.url, 'https://api.cerebras.ai/v1/chat/completions');
    assert.equal(request.body.model, 'qwen-3.8-27b');
    assert.equal(request.body.max_completion_tokens, 3000);
  } finally {
    globalThis.fetch = previousFetch;
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
});

test('does not spend the remainder of a feed run retrying a failed Cerebras provider', async () => {
  const previousFetch = globalThis.fetch;
  const keys = ['GEMINI_API_KEY', 'AGNES_API_KEY', 'CEREBRAS_API_KEY', 'GROQ_API_KEY',
    'NVIDIA_API_KEY', 'OPENROUTER_API_KEY', 'CLOUDFLARE_API_TOKEN'];
  const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  Object.assign(process.env, {
    GEMINI_API_KEY: '', AGNES_API_KEY: '', CEREBRAS_API_KEY: 'test-cerebras', GROQ_API_KEY: '',
    NVIDIA_API_KEY: '', OPENROUTER_API_KEY: '', CLOUDFLARE_API_TOKEN: '',
  });
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    return new Response('{}', { status: 503 });
  };
  try {
    await assert.rejects(rewriteArticle({ headline: 'Birinci haber', body: 'Kaynak.' }, ''), /Cerebras/);
    await assert.rejects(rewriteArticle({ headline: 'İkinci haber', body: 'Kaynak.' }, ''), /anahtarı/);
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = previousFetch;
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
});

test('keeps Groq requests within the rolling free daily budget', async () => {
  const previousFetch = globalThis.fetch;
  const keys = ['GEMINI_API_KEY', 'AGNES_API_KEY', 'CEREBRAS_API_KEY', 'GROQ_API_KEY',
    'NVIDIA_API_KEY', 'OPENROUTER_API_KEY', 'CLOUDFLARE_API_TOKEN'];
  const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  Object.assign(process.env, {
    GEMINI_API_KEY: '', AGNES_API_KEY: '', CEREBRAS_API_KEY: '', GROQ_API_KEY: 'test-groq',
    NVIDIA_API_KEY: '', OPENROUTER_API_KEY: '', CLOUDFLARE_API_TOKEN: '',
  });
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    return new Response('{}', { status: 500 });
  };
  try {
    setGroqUsageHistory(Array(90).fill(new Date().toISOString()));
    await assert.rejects(rewriteArticle({ headline: 'Günlük sınır', body: 'Kaynak.' }, ''), /günlük ücretsiz kullanım/);
    assert.equal(calls, 0);
    assert.equal(getGroqUsageHistory().length, 90);
  } finally {
    setGroqUsageHistory([]);
    globalThis.fetch = previousFetch;
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
});

test('switches through Gemini models when daily quotas are exhausted', async () => {
  const originalFetch = globalThis.fetch;
  const keys = ['GEMINI_API_KEY', 'AGNES_API_KEY', 'CEREBRAS_API_KEY', 'GROQ_API_KEY',
    'NVIDIA_API_KEY', 'OPENROUTER_API_KEY', 'CLOUDFLARE_API_TOKEN'];
  const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  Object.assign(process.env, {
    GEMINI_API_KEY: 'test-gemini-key', AGNES_API_KEY: '', CEREBRAS_API_KEY: '', GROQ_API_KEY: '',
    NVIDIA_API_KEY: '', OPENROUTER_API_KEY: '', CLOUDFLARE_API_TOKEN: '',
  });
  const called = [];
  globalThis.fetch = async (url) => {
    called.push(String(url));
    if (String(url).includes('/gemini-3.5-flash-lite:') || String(url).includes('/gemini-3.6-flash:')) {
      return new Response(JSON.stringify({ error: { message: 'Generate content requests per day limit exceeded' } }), { status: 429 });
    }
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({
      headline: 'Yedek model başlığı', body: 'Doğrulanmış yedek model metni.', imageKeyword: null, highlights: [],
    }) }] } }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  try {
    const article = await rewriteArticle({ headline: 'Test başlığı', body: 'Test kaynak metni.', category: 'Dünya' }, 'test-gemini-key', 0);
    assert.equal(article.headline, 'Yedek model başlığı');
    assert.deepEqual(called, [
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent',
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.6-flash:generateContent',
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent',
    ]);
  } finally {
    globalThis.fetch = originalFetch;
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
});
