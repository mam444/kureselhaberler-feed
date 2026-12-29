// Use Gemini's native REST endpoint. The OpenAI-compat route expects a Bearer
// key, but this key is an API key and the native GenerateContent endpoint
// authenticates it with x-goog-api-key (not Authorization: Bearer).
// Active Gemini limits vary by project, model, and usage tier. The feed
// generator caps Gemini article rewrites per run and falls back to a verified
// publisher RSS summary when the API reports a daily quota limit. Check the
// project's active values in Google AI Studio: https://ai.dev/rate-limit.
const MODEL = 'gemini-3.5-flash-lite';
const FALLBACK_MODEL = 'gemini-3.6-flash';
const LAST_RESORT_MODEL = 'gemini-3.8-flash';
const geminiUrl = (model) => `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
const AGNES_URL = 'https://apihub.agnes-ai.com/v1/chat/completions';
const AGNES_MODEL = 'agnes-2.0-flash';
// Llama 3.3 70B is on Cloudflare's documented JSON Mode compatibility list.
// GLM-4.7-Flash is not, which caused malformed JSON fallback responses.
const CLOUDFLARE_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
const CLOUDFLARE_MAX_TOKENS = 4000;
const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';
const GROQ_MODEL = 'openai/gpt-oss-20b';
const GROQ_MAX_COMPLETION_TOKENS = 3000;
// Qwen has a much higher request ceiling than gpt-oss-120b on Cerebras' Free
// Trial. Keep the reserved completion size reasonable for a long news story.
const CEREBRAS_MODEL = process.env.CEREBRAS_MODEL || 'qwen-3.8-27b';
const CEREBRAS_MAX_COMPLETION_TOKENS = Number(process.env.CEREBRAS_MAX_COMPLETION_TOKENS) || 3000;
const NVIDIA_URL = 'https://integrate.api.nvidia.com/v1/chat/completions';
const NVIDIA_MODEL = 'nvidia/nemotron-3.5-bolt-e4b';
const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';
// Automatically choose from OpenRouter's currently available free text models.
// Per-model free endpoints can be exhausted independently, so avoid pinning one.
const OPENROUTER_MODEL = 'openrouter/free';
const MAX_GROQ_CALLS_PER_PROCESS = 8;
const GROQ_DAILY_SOFT_LIMIT = 90;
// Groq's free plan allows up to 100 requests per day for this model. Keep a
// 10-request daily buffer while raising hourly throughput for the feed's
// five-minute publishing schedule.
const GROQ_HOURLY_SOFT_LIMIT = 30;
const GROQ_MIN_REQUEST_INTERVAL_MS = 30_000;
let groqCallsThisProcess = 0;
let groqCallTimestamps = [];
let nvidiaRateLimited = false;
let openRouterRateLimited = false;
let geminiUnavailable = false;
let geminiFallbackModelActive = false;
let geminiLastResortModelActive = false;
let agnesUnavailable = false;
let cerebrasUnavailable = false;
let groqUnavailable = false;
let cloudflareUnavailable = false;
const MIN_SOURCE_WORDS_FOR_LONG_FORM = 120;
const MIN_SOURCE_WORDS_FOR_FINAL_EXPANSION = 550;
const GROQ_ARTICLE_RESPONSE_FORMAT = {
  type: 'json_schema',
  json_schema: {
    name: 'kuresel_haber_article',
    strict: true,
    schema: {
      type: 'object',
      properties: {
        headline: { type: 'string' },
        body: { type: 'string' },
        imageKeyword: { type: ['string', 'null'] },
        highlights: { type: 'array', items: { type: 'string' } },
      },
      required: ['headline', 'body', 'imageKeyword', 'highlights'],
      additionalProperties: false,
    },
  },
};

export function setGroqUsageHistory(timestamps = []) {
  const cutoff = Date.now() - 24 * 60 * 60 * 1000;
  groqCallTimestamps = timestamps
    .map((value) => Date.parse(value))
    .filter((value) => Number.isFinite(value) && value >= cutoff)
    .sort((a, b) => a - b);
  groqCallsThisProcess = 0;
}

export function getGroqUsageHistory() {
  return groqCallTimestamps.map((timestamp) => new Date(timestamp).toISOString());
}

const SYSTEM_PROMPT = `Sen Küresel Haberler için kaynak metne sadık bir haber editörüsün. Sana bir haberin
başlığı ve RSS kaynağının sağladığı metin veya tarama kuralları izin verdiğinde yayıncının yapılandırılmış
haber metni verilir. Bunlar dışında haber metnini açıp doğrulayamazsın.
Görevin yalnızca verilen bilgileri açık, doğal Türkçe ile yeniden yazmaktır.

DOĞRULUK KURALLARI (uzunluk veya üslup hedeflerinden önce gelir):
1. Kaynakta bulunmayan hiçbir olguyu ekleme: kişi/kurum/yer adı, tarih, sayı, sonuç, açıklama,
   alıntı, neden, tahmin veya arka plan bilgisi UYDURMA. Genel gazetecilik kalıplarıyla metni
   uzatma; kaynakta olmayan bir bağlamı ima etme.
2. Kişi adlarını, kurumları, yerleri, sayıları, tarihleri, belirsizlikleri ve iddiaların kime ait
   olduğunu aynen koru. İddiaları kesinleşmiş gerçek gibi sunma. Kaynakta olmayan ayrıntı yoksa
   yalnızca mevcut bilgiyi yaz; kısa bir haber özeti uzun ama dayanaksız metinden iyidir.
3. Başlıkta haberin temel iddiasını değiştirme veya büyütme. Kaynak tümü büyük harfliyse normal
   Türkçe yazımına çevir; yeni bir iddia ekleme.
4. Body'yi kaynakta bulunan ayrıntı miktarına göre, doğal haber diliyle 7-10 paragrafta yaklaşık
   1000-1500 kelime olarak yaz; kapsamlı ve birden fazla kaynak varsa 1500-2000 kelimeye çıkabilirsin. Haberin
   temel gelişmesini, kaynakta verilen nedenleri, zaman çizelgesini, tarafların açıklamalarını,
   sayıları, etkileri ve doğrulanmış arka planı ayrı paragraflarda anlaşılır biçimde aktar. Her
   paragraf farklı ve kaynakta desteklenen bir ayrıntı taşısın. RSS veya izin verilen yapılandırılmış
   haber metni bu kadar ayrıntı içermiyorsa yalnızca mevcut bilgiyi kullanıp daha kısa yaz; uzunluk
   uğruna tekrar, tahmin, geçmiş bilgi, varsayımsal bağlam veya genel dolgu ekleme. Kaynak
   cümlelerini kopyalamadan özgün ifadelerle özetle ve iddiaları kime ait olduğunu koru.
5. İngilizce kaynakları Türkçeye çevirirken yeni bilgi ekleme. Kaynağın dili veya anlamı belirsizse
   belirsizliği koru; boşlukları kendi varsayımınla doldurma.
6. 1-3 kelimelik, İngilizce, Unsplash'ta aramaya uygun ve haber konusuna gerçekten uyan somut bir
   imageKeyword seç. Habere uygun görsel bulunamıyorsa genel veya yanıltıcı bir sahne tarif etme;
   null döndür.
7. Kategori üretme; kategori ayrıca atanıyor. Ek kaynaklar verilirse önce aynı olaydan söz
   ettiklerini kontrol et. Farklı olay ayrıntılarını birleştirme. Çelişen iddiaları kaynak adını
   belirterek ayrı aktar; hangisinin doğru olduğunu tahmin etme. Ek kaynaklar desteklemiyorsa
   yalnızca ana metni kullan. Kaynakta desteklenen ayrıntıları açıklayıcı paragraflarla düzenle.
8. highlights alanında body'de açıkça bulunan en fazla 3 kısa noktayı ver. Kaynakta üç ayrı bilgi
   yoksa daha az öğe döndür; hiçbir noktayı çıkarım yoluyla ekleme.

Yalnızca şu JSON şemasında cevap ver, başka hiçbir şey yazma:
{"headline":"...","body":"...","imageKeyword":"...","highlights":["...","..."]}`;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Gemini occasionally returns rate limits and temporary model-capacity errors.
// Retry those short-lived failures so a fresh story is not lost for a full feed cycle.
const RETRYABLE_STATUS = new Set([429, 500, 502, 503, 504]);

function isDailyQuotaExhausted(errorText) {
  return /per day limit exceeded|retry in \d+h\d*m/i.test(errorText);
}

function retryDelayMs(response, errorText, attempt) {
  const retryAfter = response.headers.get('retry-after');
  if (retryAfter) {
    const seconds = Number(retryAfter);
    const dateDelay = Date.parse(retryAfter) - Date.now();
    const parsed = Number.isFinite(seconds) ? seconds * 1000 : dateDelay;
    if (Number.isFinite(parsed) && parsed > 0) return Math.min(parsed, 60_000);
  }

  try {
    const payload = JSON.parse(errorText);
    const retryInfo = payload?.error?.details?.find?.((detail) =>
      String(detail['@type'] ?? '').endsWith('.RetryInfo'),
    );
    const seconds = retryInfo?.retryDelay ? Number.parseFloat(retryInfo.retryDelay) : NaN;
    if (Number.isFinite(seconds) && seconds > 0) return Math.min(seconds * 1000, 60_000);
  } catch {
    // Fall back to bounded exponential backoff for plain-text API errors.
  }

  const match = /retry.{0,20}?([\d.]+)s/i.exec(errorText);
  if (match) return Math.min(Math.ceil(Number.parseFloat(match[1]) * 1000) + 300, 60_000);
  return Math.min(1500 * (2 ** attempt), 12_000) + Math.floor(Math.random() * 500);
}

export function removeRepeatedParagraphs(body) {
  const seen = new Set();
  return String(body)
    .replace(/\r\n?/g, '\n')
    .split(/\n\s*\n+/u)
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => {
      const key = paragraph.toLocaleLowerCase('tr-TR')
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .trim();
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .join('\n\n');
}

async function generateContentWithModel(payload, apiKey, retries, model) {
  for (let attempt = 0; ; attempt += 1) {
    let response;
    try {
      response = await fetch(geminiUrl(model), {
        method: 'POST',
        headers: {
          'x-goog-api-key': apiKey.replace(/^Bearer\s+/i, ''),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(45_000),
      });
    } catch (error) {
      if (attempt >= retries) throw error;
      const waitMs = Math.min(1500 * (2 ** attempt), 12_000) + Math.floor(Math.random() * 500);
      console.warn(`[gemini] geçici bağlantı hatası; ${waitMs}ms sonra yeniden denenecek.`);
      await sleep(waitMs);
      continue;
    }

    if (response.ok) return response;
    const errorText = await response.text();
    if (!RETRYABLE_STATUS.has(response.status) || attempt >= retries || isDailyQuotaExhausted(errorText)) {
      const error = new Error(`Gemini API ${response.status}: ${errorText}`);
      error.status = response.status;
      if (response.status === 429 && isDailyQuotaExhausted(errorText)) {
        error.code = 'GEMINI_DAILY_QUOTA_EXCEEDED';
      }
      throw error;
    }

    const waitMs = retryDelayMs(response, errorText, attempt);
    console.warn(`[gemini] API ${response.status}; ${waitMs}ms sonra yeniden denenecek (${retries - attempt} deneme kaldı).`);
    await sleep(waitMs);
  }
}

async function generateContent(payload, apiKey, retries) {
  if (geminiLastResortModelActive) {
    return generateContentWithModel(payload, apiKey, retries, LAST_RESORT_MODEL);
  }
  if (geminiFallbackModelActive) {
    try {
      return await generateContentWithModel(payload, apiKey, retries, FALLBACK_MODEL);
    } catch (error) {
      if (error.code !== 'GEMINI_DAILY_QUOTA_EXCEEDED') throw error;
      geminiLastResortModelActive = true;
      console.warn(`[gemini] ${FALLBACK_MODEL} günlük kotası dolu; ${LAST_RESORT_MODEL} son yedek modeli deneniyor.`);
      return generateContentWithModel(payload, apiKey, Math.min(retries, 2), LAST_RESORT_MODEL);
    }
  }
  try {
    return await generateContentWithModel(payload, apiKey, retries, MODEL);
  } catch (error) {
    const dailyQuotaExceeded = error.code === 'GEMINI_DAILY_QUOTA_EXCEEDED';
    // Model limits can differ within the same project. After a daily quota
    // failure, switch to the already configured fallback for the rest of this
    // process instead of paying the failed primary request on every story.
    if (![500, 502, 503, 504].includes(error.status) && !dailyQuotaExceeded) throw error;
    if (dailyQuotaExceeded) geminiFallbackModelActive = true;
    console.warn(`[gemini] ${MODEL} kullanılamıyor; ${FALLBACK_MODEL} yedek modeli deneniyor.`);
    try {
      return await generateContentWithModel(payload, apiKey, Math.min(retries, 2), FALLBACK_MODEL);
    } catch (fallbackError) {
      if (fallbackError.code !== 'GEMINI_DAILY_QUOTA_EXCEEDED') throw fallbackError;
      geminiLastResortModelActive = true;
      console.warn(`[gemini] ${FALLBACK_MODEL} günlük kotası dolu; ${LAST_RESORT_MODEL} son yedek modeli deneniyor.`);
      return generateContentWithModel(payload, apiKey, Math.min(retries, 2), LAST_RESORT_MODEL);
    }
  }
}

async function generateAgnesContent(payload, apiKey) {
  const systemText = payload.systemInstruction?.parts?.map((part) => part.text ?? '').join('\n').trim();
  const messages = [
    ...(systemText ? [{ role: 'system', content: systemText }] : []),
    ...(payload.contents ?? []).map((item) => ({
      role: item.role === 'model' ? 'assistant' : item.role,
      content: (item.parts ?? []).map((part) => part.text ?? '').join('\n'),
    })),
  ];
  const response = await fetch(AGNES_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: AGNES_MODEL,
      messages,
      max_tokens: payload.generationConfig?.maxOutputTokens ?? 6500,
    }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) {
    const details = (await response.text()).slice(0, 500);
    throw new Error(`Agnes API ${response.status}: ${details}`);
  }
  return response;
}

async function generateGroqContent(payload, apiKey) {
  if (groqCallsThisProcess >= MAX_GROQ_CALLS_PER_PROCESS) {
    throw new Error('Groq yedek çağrı sınırına ulaşıldı');
  }
  const now = Date.now();
  groqCallTimestamps = groqCallTimestamps.filter((timestamp) => timestamp >= now - 24 * 60 * 60 * 1000);
  if (groqCallTimestamps.length >= GROQ_DAILY_SOFT_LIMIT) {
    throw new Error('Groq günlük ücretsiz kullanım güvenlik bütçesi doldu');
  }
  if (groqCallTimestamps.filter((timestamp) => timestamp >= now - 60 * 60 * 1000).length >= GROQ_HOURLY_SOFT_LIMIT) {
    throw new Error('Groq saatlik ücretsiz kullanım güvenlik bütçesi doldu');
  }
  const lastCallAt = groqCallTimestamps.at(-1);
  if (lastCallAt && now - lastCallAt < GROQ_MIN_REQUEST_INTERVAL_MS) {
    await sleep(GROQ_MIN_REQUEST_INTERVAL_MS - (now - lastCallAt));
  }
  groqCallsThisProcess += 1;
  groqCallTimestamps.push(Date.now());
  const systemText = payload.systemInstruction?.parts?.map((part) => part.text ?? '').join('\n').trim();
  const messages = [
    ...(systemText ? [{ role: 'system', content: systemText }] : []),
    ...(payload.contents ?? []).map((item) => ({
      role: item.role === 'model' ? 'assistant' : item.role,
      content: (item.parts ?? []).map((part) => part.text ?? '').join('\n'),
    })),
  ];
  const response = await fetch(GROQ_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: GROQ_MODEL,
      messages,
      max_completion_tokens: Math.min(payload.generationConfig?.maxOutputTokens ?? GROQ_MAX_COMPLETION_TOKENS,
        GROQ_MAX_COMPLETION_TOKENS),
      reasoning_effort: 'low',
      response_format: GROQ_ARTICLE_RESPONSE_FORMAT,
      temperature: 0.2,
    }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) {
    const details = (await response.text()).slice(0, 500);
    throw new Error(`Groq API ${response.status}: ${details}`);
  }
  return response;
}

async function generateCerebrasContent(payload, apiKey) {
  const messages = [
    { role: 'system', content: payload.systemInstruction.parts.map(p => p.text).join('\n') },
    ...payload.contents.map(item => ({ role: item.role, content: item.parts.map(p => p.text).join('\n') })),
  ];
  const response = await fetch('https://api.cerebras.ai/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: CEREBRAS_MODEL, messages,
      max_completion_tokens: Math.min(payload.generationConfig?.maxOutputTokens ?? CEREBRAS_MAX_COMPLETION_TOKENS,
        CEREBRAS_MAX_COMPLETION_TOKENS),
      response_format: GROQ_ARTICLE_RESPONSE_FORMAT }),
    signal: AbortSignal.timeout(90000),
  });
  if (!response.ok) {
    // Never print provider response bodies which may echo request metadata.
    throw new Error(`Cerebras API ${response.status}`);
  }
  return response;
}

async function generateNvidiaContent(payload, apiKey) {
  const messages = [
    { role: 'system', content: payload.systemInstruction.parts.map(p => p.text).join('\n') },
    ...payload.contents.map(item => ({ role: item.role === 'model' ? 'assistant' : item.role,
      content: item.parts.map(p => p.text).join('\n') })),
  ];
  const response = await fetch(NVIDIA_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: NVIDIA_MODEL, messages,
      max_tokens: Math.min(payload.generationConfig?.maxOutputTokens ?? 4500, 4500),
      temperature: 0.2, response_format: { type: 'json_object' } }),
    signal: AbortSignal.timeout(45_000),
  });
  if (!response.ok) throw new Error(`NVIDIA API ${response.status}`);
  return response;
}

async function generateOpenRouterContent(payload, apiKey) {
  const messages = [
    { role: 'system', content: payload.systemInstruction.parts.map(p => p.text).join('\n') },
    ...payload.contents.map(item => ({ role: item.role === 'model' ? 'assistant' : item.role,
      content: item.parts.map(p => p.text).join('\n') })),
  ];
  const response = await fetch(OPENROUTER_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: OPENROUTER_MODEL, messages,
      max_tokens: Math.min(payload.generationConfig?.maxOutputTokens ?? 4500, 4500),
      temperature: 0.2, response_format: { type: 'json_object' },
      plugins: [{ id: 'response-healing' }] }),
    signal: AbortSignal.timeout(35_000),
  });
  if (!response.ok) throw new Error(`OpenRouter API ${response.status}`);
  return response;
}

async function generateCloudflareContent(payload, apiToken, accountId) {
  if (!accountId) throw new Error('Cloudflare account ID tanımlı değil');
  const messages = [
    { role: 'system', content: payload.systemInstruction.parts.map((part) => part.text ?? '').join('\n') },
    ...(payload.contents ?? []).map((item) => ({
      role: item.role === 'model' ? 'assistant' : item.role,
      content: (item.parts ?? []).map((part) => part.text ?? '').join('\n'),
    })),
  ];
  const response = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/ai/v1/chat/completions`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: CLOUDFLARE_MODEL,
        messages,
        temperature: payload.generationConfig?.temperature ?? 0.2,
        max_tokens: Math.min(payload.generationConfig?.maxOutputTokens ?? CLOUDFLARE_MAX_TOKENS,
          CLOUDFLARE_MAX_TOKENS),
        response_format: { type: 'json_object' },
      }),
      signal: AbortSignal.timeout(90_000),
    },
  );
  if (!response.ok) {
    const details = (await response.text()).slice(0, 500);
    const error = new Error(`Cloudflare Workers AI API ${response.status}: ${details}`);
    error.status = response.status;
    if (response.status === 429 && /3036|daily free allocation|daily.*neuron/i.test(details)) {
      error.code = 'CLOUDFLARE_DAILY_QUOTA_EXCEEDED';
    }
    throw error;
  }
  return response;
}

export async function rewriteArticle({ headline, body, category, editorialNote }, apiKey, retries = 2) {
  const groqCallsAtStart = groqCallsThisProcess;
  const userContent = [
    `Başlık: ${headline}`,
    body ? `Kaynakta doğrulanabilen haber metni: ${body}` : null,
    category ? `Kategori (referans amaçlı, değiştirme): ${category}` : null,
    editorialNote ? `Ek editoryal yönerge: ${editorialNote}` : null,
  ]
    .filter(Boolean)
    .join('\n');

  const payload = {
    systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
    contents: [{ role: 'user', parts: [{ text: userContent }] }],
    generationConfig: {
      temperature: 0.2,
      maxOutputTokens: 6500,
      responseMimeType: 'application/json',
    },
  };

  const agnesApiKey = process.env.AGNES_API_KEY;
  const groqApiKey = process.env.GROQ_API_KEY;
  const cerebrasApiKey = process.env.CEREBRAS_API_KEY;
  const nvidiaApiKey = process.env.NVIDIA_API_KEY;
  const openRouterApiKey = process.env.OPENROUTER_API_KEY;
  const cloudflareApiToken = process.env.CLOUDFLARE_API_TOKEN;
  const cloudflareAccountId = process.env.CLOUDFLARE_ACCOUNT_ID;
  const parseResponse = async (res, provider = 'Gemini') => {
    const data = await res.json();
    const choice = data?.choices?.[0];
    const raw = provider === 'Gemini'
      ? data?.candidates?.[0]?.content?.parts?.map((part) => part.text ?? '').join('').trim()
      : String(choice?.message?.content ?? '').trim();
    if (!raw) throw new Error(`${provider} yanıtı boş döndü (finish_reason=${choice?.finish_reason ?? 'yok'})`);

    const unfenced = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```\s*$/, '').trim();
    let parsed;
    try {
      parsed = JSON.parse(unfenced);
    } catch (error) {
      const start = unfenced.indexOf('{');
      const end = unfenced.lastIndexOf('}');
      if (start < 0 || end <= start) throw error;
      parsed = JSON.parse(unfenced.slice(start, end + 1));
    }
    if (!parsed.headline || !parsed.body) {
      throw new Error(`${provider} yanıtı beklenen alanları içermiyor`);
    }
    return {
      headline: String(parsed.headline).trim(),
      body: removeRepeatedParagraphs(parsed.body),
      imageKeyword: parsed.imageKeyword && String(parsed.imageKeyword).trim().toLowerCase() !== 'null'
        ? String(parsed.imageKeyword).trim()
        : null,
      highlights: Array.isArray(parsed.highlights)
        ? parsed.highlights.map((h) => String(h).trim()).filter(Boolean).slice(0, 3)
        : [],
    };
  };

  const requestArticle = async (requestPayload) => {
    let geminiError = null;
    if (nvidiaApiKey && !nvidiaRateLimited) {
      try {
        const article = await parseResponse(await generateNvidiaContent(requestPayload, nvidiaApiKey), 'NVIDIA');
        console.log('[nvidia] Haber taslağı üretildi.');
        return { article, provider: 'NVIDIA' };
      } catch (error) {
        nvidiaRateLimited = true;
        console.warn(`[nvidia] Üretim başarısız, diğer sağlayıcılar deneniyor: ${error.message}`);
      }
    }
    if (openRouterApiKey && !openRouterRateLimited) {
      try {
        const article = await parseResponse(await generateOpenRouterContent(requestPayload, openRouterApiKey), 'OpenRouter');
        console.log('[openrouter] Haber taslağı üretildi.');
        return { article, provider: 'OpenRouter' };
      } catch (error) {
        openRouterRateLimited = true;
        console.warn(`[openrouter] Üretim başarısız, diğer sağlayıcılar deneniyor: ${error.message}`);
      }
    }
    if (apiKey && !geminiUnavailable) {
      try {
        return {
          article: await parseResponse(await generateContent(requestPayload, apiKey, retries)),
          provider: 'Gemini',
        };
      } catch (error) {
        geminiError = error;
        if ([401, 403, 429, 500, 502, 503, 504].includes(error.status)
            || error.name === 'AbortError' || error.name === 'TimeoutError') {
          geminiUnavailable = true;
        }
        if (!agnesApiKey && !groqApiKey && !cerebrasApiKey && !nvidiaApiKey && !openRouterApiKey && !cloudflareApiToken) throw error;
        console.warn(`[model] Gemini yanıt veremedi; yedek sağlayıcı deneniyor: ${error.message}`);
      }
    }
    let agnesError = null;
    let cerebrasError = null;
    if (agnesApiKey && !agnesUnavailable) {
      try {
        return {
          article: await parseResponse(await generateAgnesContent(requestPayload, agnesApiKey), 'Agnes'),
          provider: 'Agnes',
        };
      } catch (error) {
        agnesError = error;
        agnesUnavailable = true;
        console.warn(`[agnes] yedek üretim başarısız: ${error.message}`);
      }
    }
    if (cerebrasApiKey && !cerebrasUnavailable) {
      try {
        return { article: await parseResponse(await generateCerebrasContent(requestPayload, cerebrasApiKey), 'Cerebras'), provider: 'Cerebras' };
      } catch (error) {
        cerebrasError = error;
        cerebrasUnavailable = true;
        console.warn(`[cerebras] Yedek üretim başarısız: ${error.message}`);
      }
    }
    let groqError = null;
    if (groqApiKey && !groqUnavailable) {
      try {
        return {
          article: await parseResponse(await generateGroqContent(requestPayload, groqApiKey), 'Groq'),
          provider: 'Groq',
        };
      } catch (error) {
        groqError = error;
        groqUnavailable = true;
        console.warn(`[groq] yedek üretim başarısız: ${error.message}`);
      }
    }
    let cloudflareError = null;
    if (cloudflareApiToken && !cloudflareUnavailable) {
      try {
        return {
          article: await parseResponse(
            await generateCloudflareContent(requestPayload, cloudflareApiToken, cloudflareAccountId),
            'Cloudflare Workers AI',
          ),
          provider: 'Cloudflare Workers AI',
        };
      } catch (error) {
        cloudflareError = error;
        cloudflareUnavailable = true;
        console.warn(`[cloudflare] son yedek sağlayıcı başarısız: ${error.message}`);
      }
    }
    if (cloudflareError?.code === 'CLOUDFLARE_DAILY_QUOTA_EXCEEDED') throw cloudflareError;
    if (geminiError?.code === 'GEMINI_DAILY_QUOTA_EXCEEDED') throw geminiError;
    throw cloudflareError ?? groqError ?? cerebrasError ?? agnesError ?? geminiError
      ?? new Error('Gemini, Agnes, Groq veya Cloudflare Workers AI anahtarı tanımlı değil');
  };

  const firstResult = await requestArticle(payload);
  const first = firstResult.article;
  const sourceWordCount = String(body ?? '').trim().split(/\s+/u).filter(Boolean).length;
  const targetWords = sourceWordCount >= 3000 ? 2200 : sourceWordCount >= 2200 ? 1800 : sourceWordCount >= 1500 ? 1500 : sourceWordCount >= 800 ? 1000 : 600;
  const firstWordCount = first.body.split(/\s+/u).filter(Boolean).length;
  if (sourceWordCount < MIN_SOURCE_WORDS_FOR_LONG_FORM || firstWordCount >= targetWords) return first;

  // Ask for one fuller pass only when the publisher supplied substantial
  // source material. Keep the first verified rewrite if a retry fails or
  // yields a shorter result; never pad short source feeds with invented facts.
  const fullerPayload = {
      ...payload,
      contents: [{
        role: 'user',
        parts: [{ text: `${userContent}\n\nÖnceki taslak ${firstWordCount} kelimeyle fazla kısa kaldı. Kaynakta bulunan farklı ayrıntıları atlamadan ${targetWords}-${targetWords + 300} kelimelik, özgün ve ayrıntılı bir haber yaz. Kaynak bunu desteklemiyorsa uzatma; hiçbir bilgiyi tekrar ederek veya uydurarak uzunluk doldurma.` }],
      }],
  };
  let best = first;
  let bestWordCount = firstWordCount;
  let fullerProvider = null;
  try {
    const fullerResult = await requestArticle(fullerPayload);
    fullerProvider = fullerResult.provider;
    const fullerWordCount = fullerResult.article.body.split(/\s+/u).filter(Boolean).length;
    if (fullerWordCount > bestWordCount) {
      best = fullerResult.article;
      bestWordCount = fullerWordCount;
    }
  } catch (error) {
    console.warn(`[gemini] uzun sürüm yeniden üretilemedi; ilk taslak korunuyor: ${error.message}`);
  }

  // A short Gemini response can be content-safe but still too condensed.
  // Let Agnes attempt one source-bounded expansion, while retaining the longest draft.
  if (bestWordCount < targetWords && agnesApiKey
      && firstResult.provider !== 'Agnes' && fullerProvider !== 'Agnes') {
    try {
      const agnesDraft = await parseResponse(await generateAgnesContent(fullerPayload, agnesApiKey), 'Agnes');
      const agnesWordCount = agnesDraft.body.split(/\s+/u).filter(Boolean).length;
      if (agnesWordCount > bestWordCount) {
        console.log(`[agnes] Uzun haber taslağı ${bestWordCount} kelimeden ${agnesWordCount} kelimeye genişletildi.`);
        best = agnesDraft;
        bestWordCount = agnesWordCount;
      }
    } catch (error) {
      console.warn(`[agnes] uzun sürüm denemesi başarısız; en uzun geçerli taslak korunuyor: ${error.message}`);
    }
  }

  // A source close to or above the requested article length can support one
  // final careful pass when Gemini's first expansion is still too condensed.
  // Do not spend another call on short briefs or pad them with speculation.
  if (bestWordCount < targetWords && sourceWordCount >= MIN_SOURCE_WORDS_FOR_FINAL_EXPANSION) {
    const finalPayload = {
      ...payload,
      contents: [{
        role: 'user',
        parts: [{ text: `${userContent}\n\nÖnceki en ayrıntılı taslak ${bestWordCount} kelime oldu. Kaynak metin ${sourceWordCount} kelime. Kaynaktaki farklı ve somut bilgileri atlamadan, tekrar etmeden, ayrıntılı, yaklaşık ${targetWords} kelimelik bir haber oluştur. Yalnızca kaynakta açıkça bulunan bilgileri kullan; bu uzunluk kaynaktan çıkarılamıyorsa daha kısa kal.` }],
      }],
    };
    try {
      const finalResult = await requestArticle(finalPayload);
      const finalWordCount = finalResult.article.body.split(/\s+/u).filter(Boolean).length;
      if (finalWordCount > bestWordCount) {
        best = finalResult.article;
        bestWordCount = finalWordCount;
      }
    } catch (error) {
      console.warn(`[gemini] son ayrıntılandırma başarısız; geçerli en uzun taslak korunuyor: ${error.message}`);
    }
  }

  if (bestWordCount > firstWordCount) {
    console.log(`[haber] Uzun sürüm ${firstWordCount} kelimeden ${bestWordCount} kelimeye genişletildi.`);
  }

  // If Gemini and Agnes still return a condensed draft despite a substantial
  // source, use the configured Groq key for one source-bounded expansion. The
  // per-process cap also keeps the scheduled feed's fallback usage bounded.
  if (bestWordCount < targetWords
      && sourceWordCount >= MIN_SOURCE_WORDS_FOR_LONG_FORM
      && groqApiKey
      && !groqUnavailable
      && groqCallsThisProcess === groqCallsAtStart) {
    try {
      const groqDraft = await parseResponse(
        await generateGroqContent(fullerPayload, groqApiKey),
        'Groq',
      );
      const groqWordCount = groqDraft.body.split(/\s+/u).filter(Boolean).length;
      if (groqWordCount > bestWordCount) {
        console.log(`[groq] Uzun haber taslağı ${bestWordCount} kelimeden ${groqWordCount} kelimeye genişletildi.`);
        best = groqDraft;
      }
    } catch (error) {
      groqUnavailable = true;
      console.warn(`[groq] Uzun sürüm genişletilemedi; en uzun geçerli taslak korundu: ${error.message}`);
    }
  }

  return best;
}

const HIGHLIGHTS_PROMPT = `Sana zaten yayınlanmış bir haberin tam metni verilecek. Bu metnin en
can alıcı 3 noktasını, her biri tek ve kısa bir cümle (en fazla ~110 karakter) olacak şekilde
özetle. Cümleler metindeki cümlelerin birebir kopyası olmasın, kendi kısa ifaden olsun; metinde
olmayan hiçbir bilgi uydurma. Metin çok kısaysa 1-2 öğe de yeterli.
Sadece şu JSON şemasında cevap ver: {"highlights": ["...", "...", "..."]}`;

export async function generateHighlights(body, apiKey, retries = 3) {
  const res = await generateContent({
    systemInstruction: { parts: [{ text: HIGHLIGHTS_PROMPT }] },
    contents: [{ role: 'user', parts: [{ text: body }] }],
    generationConfig: {
      temperature: 0.5,
      maxOutputTokens: 400,
      responseMimeType: 'application/json',
    },
  }, apiKey, retries);

  const data = await res.json();
  const raw = data?.candidates?.[0]?.content?.parts
    ?.map((part) => part.text ?? '')
    .join('')
    .trim();
  if (!raw) throw new Error('Gemini yanıtı boş döndü');
  const parsed = JSON.parse(raw);
  return Array.isArray(parsed.highlights)
    ? parsed.highlights.map((h) => String(h).trim()).filter(Boolean).slice(0, 3)
    : [];
}
