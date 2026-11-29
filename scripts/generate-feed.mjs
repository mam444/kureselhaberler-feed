import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { ALL_SOURCES } from './sources.mjs';
import { fetchAllSources, fetchPublisherArticleBody, fetchPublisherVideoAssets } from './fetch-rss.mjs';
import { rewriteArticle } from './gemini.mjs';
import { findPhoto } from './unsplash.mjs';
import { sendNewArticleNotification } from './onesignal.mjs';
import { fcmTopicForCategory, sendAndroidPush } from './fcm.mjs';
import { jaccardSimilarity } from './similarity.mjs';
import { decodeHtmlEntities } from './html-text.mjs';
import { classifyArticleCategory, isBreakingArticle } from './category.mjs';
import {
  hasTurkishBodyEvidence,
  isLikelyEnglishBody,
  repairTurkishHeadline,
} from './turkish-headline.mjs';

const FEED_PATH = path.resolve('docs/haberler.json');
// The feed runs every ten minutes. Keep a per-run and rolling-hour cap based
// on the measured number of distinct NTV RSS stories.
const MAX_NEW_PER_RUN = 2;
const MAX_NEW_PER_HOUR = 12;
const MAX_GEMINI_REWRITES_PER_RUN = 2;
const MAX_OLD_STORY_REWRITES_PER_RUN = 2;
const MAX_TOTAL_ARTICLES = 600;
// Keep a useful recent archive for browsing older stories, but never let a
// stale RSS backlog (or a publisher's ancient archive item) masquerade as
// current news in the app or on the website.
const MAX_ARTICLE_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_REJECTED_IDS = 2_000;
const MAX_SOURCE_SUMMARY_CHARS = 8000;
// Headlines alone do not contain enough evidence for a reliable article.
const MIN_SOURCE_SUMMARY_CHARS = 100;
// Gemini çıktısı kaynağa bu eşiğin üzerinde benzerse "yeterince yeniden
// yazılmadı" kabul edilip yayınlanmaz (bir sonraki çalıştırmada tekrar denenir).
const MAX_ALLOWED_SIMILARITY = 0.56;
const MAX_FUTURE_SKEW_MS = 5 * 60_000;
const RSS_FALLBACK_MAX_CHARS = 750;
// The workflow runs every ten minutes. Two backfills per run give missing
// stories another safe chance every six hours without broad stock-photo matches.
const MAX_IMAGE_BACKFILLS_PER_RUN = 2;
const MAX_PUBLISHER_RSS_COVER_BACKFILLS_PER_RUN = 12;
const MAX_PUBLISHER_VIDEO_EMBED_CHECKS_PER_RUN = 12;
const ENRICHMENT_RETRY_MS = 24 * 60 * 60 * 1000;
const IMAGE_RETRY_MS = 6 * 60 * 60 * 1000;
const VIDEO_EMBED_RETRY_MS = 6 * 60 * 60 * 1000;

function isWithinNewsWindow(article, now = Date.now()) {
  const publishedAt = Date.parse(article.publishedAt ?? '');
  return Number.isFinite(publishedAt)
    && publishedAt >= now - MAX_ARTICLE_AGE_MS
    && publishedAt <= now + MAX_FUTURE_SKEW_MS;
}

function normalizeHeadline(headline) {
  return String(headline ?? '')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLocaleLowerCase('tr-TR')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const UNSPLASH_ACCESS_KEY = process.env.UNSPLASH_ACCESS_KEY;
const ONESIGNAL_APP_ID = process.env.ONESIGNAL_APP_ID;
const ONESIGNAL_REST_API_KEY = process.env.ONESIGNAL_REST_API_KEY;
const FCM_ACCESS_TOKEN = process.env.FCM_ACCESS_TOKEN;
const FCM_PROJECT_ID = process.env.FCM_PROJECT_ID;

function timeAgoTrSnapshot(iso) {
  if (!iso) return 'şimdi';
  const diffMin = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60_000));
  if (diffMin < 1) return 'şimdi';
  if (diffMin < 60) return `${diffMin} dk önce`;
  const diffHour = Math.round(diffMin / 60);
  if (diffHour < 24) return `${diffHour} sa önce`;
  return `${Math.round(diffHour / 24)} gün önce`;
}

async function enrichWithPublisherBody(raw) {
  const rssBody = String(raw.body ?? '').trim();
  if (rssBody.length >= 2_200) return raw;
  const publisherBody = await fetchPublisherArticleBody(raw.externalUrl);
  if (!publisherBody || publisherBody.length <= rssBody.length + 300) return raw;
  console.log(`[article] "${raw.headline.slice(0, 60)}" için izin verilen, daha ayrıntılı yayıncı metni bulundu.`);
  return { ...raw, body: publisherBody };
}

async function enrichWithPublisherVideo(raw) {
  try {
    const url = new URL(raw.externalUrl);
    if (!url.pathname.split('/').some((segment) => /^(?:video|videos)$/i.test(segment))) return raw;
    const assets = await fetchPublisherVideoAssets(raw.externalUrl);
    const cover = !raw.imageUrl && assets?.coverUrl
      ? publisherVideoCover({ ...raw, imageUrl: assets.coverUrl })
      : null;
    if (assets?.embedUrl) console.log(`[video] "${raw.headline.slice(0, 60)}" için yayıncının resmî oynatıcı bağlantısı bulundu.`);
    if (cover) console.log(`[video] "${raw.headline.slice(0, 60)}" için yayıncı kapak görseli bulundu.`);
    return {
      ...raw,
      ...(assets?.embedUrl ? { videoEmbedUrl: assets.embedUrl } : {}),
      ...(cover ?? {}),
      videoEmbedAttemptedAt: new Date().toISOString(),
      ...(!raw.imageUrl ? { videoCoverAttemptedAt: new Date().toISOString() } : {}),
    };
  } catch {
    return raw;
  }
}

function publisherRssCover(raw) {
  try {
    const image = new URL(raw?.imageUrl ?? '');
    if (image.protocol !== 'https:' || !image.hostname || image.username || image.password) return null;
    if ([...image.searchParams.keys()].some((key) => /(?:token|auth|signature|secret|credential|policy|jwt|expires?)/i.test(key))) return null;
    const source = new URL(raw?.externalUrl ?? '');
    if (source.protocol !== 'https:' || !source.hostname || source.username || source.password) return null;
    return {
      imageUrl: image.href,
      imageCredit: {
        sourceType: 'publisher_rss',
        sourceName: raw.source || 'Haber kaynağı',
        sourceUrl: source.href,
      },
    };
  } catch {
    return null;
  }
}

function publisherVideoCover(raw) {
  const cover = publisherRssCover(raw);
  if (!cover) return null;
  return {
    ...cover,
    imageCredit: { ...cover.imageCredit, sourceType: 'publisher_video' },
  };
}

function hasPreservableImageCredit(credit) {
  if (credit?.unsplashUrl) return true;
  if (credit?.sourceType !== 'publisher_rss' && credit?.sourceType !== 'publisher_video') return false;
  try {
    const source = new URL(credit.sourceUrl ?? '');
    return source.protocol === 'https:' && Boolean(source.hostname) && !source.username && !source.password;
  } catch {
    return false;
  }
}

const CATEGORY_STOCK_IMAGE_TERMS = {
  'Gündem': 'news press conference',
  'Türkiye': 'Istanbul Turkey skyline',
  'Dünya': 'world city skyline',
  'Ekonomi': 'global economy market',
  'Teknoloji': 'technology computer chip',
  'Spor': 'football stadium',
  'Sağlık': 'medical hospital',
  'Bilim': 'science laboratory',
  'Kültür & Sanat': 'art museum',
  'Yaşam': 'nature travel',
  'Eğitim': 'students university',
  'Hava Durumu': 'storm clouds weather',
  'Son Dakika': 'news newsroom',
};

function categoryStockImageTerm(category) {
  return CATEGORY_STOCK_IMAGE_TERMS[category] || 'news world map';
}

async function loadPreviousFeed() {
  try {
    const raw = await readFile(FEED_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    return {
      articles: Array.isArray(parsed.articles) ? parsed.articles : [],
      rejectedIds: Array.isArray(parsed.rejectedIds) ? parsed.rejectedIds : [],
    };
  } catch {
    return { articles: [], rejectedIds: [] };
  }
}

async function rewriteAndIllustrate(raw) {
  try {
    const completeSummary = String(raw.body ?? '').trim();
    const sourceSummary = completeSummary.length <= MAX_SOURCE_SUMMARY_CHARS
      ? completeSummary
      : completeSummary.slice(0, MAX_SOURCE_SUMMARY_CHARS).replace(/\s+\S*$/, '').trim();
    if (sourceSummary.length < MIN_SOURCE_SUMMARY_CHARS) {
      console.warn(
        `[guard] "${raw.headline}" kaynak özeti yetersiz (${sourceSummary.length} karakter); haber uydurmamak için atlandı.`,
      );
      return { article: null, permanentlyRejected: true };
    }

    let rewritten = await rewriteArticle(
      { headline: raw.headline, body: sourceSummary, category: raw.category },
      GEMINI_API_KEY,
    );
    const sourceText = `${raw.headline} ${raw.body ?? ''}`;
    const rewrittenText = `${rewritten.headline} ${rewritten.body}`;
    let similarity = jaccardSimilarity(sourceText, rewrittenText);
    if (similarity > MAX_ALLOWED_SIMILARITY) {
      // A conservative token-overlap guard can flag a sound long-form rewrite
      // because names, figures and topic terms must remain. Make one fresh
      // pass with explicit paraphrasing guidance before falling back to a
      // short RSS excerpt; the source-similarity guard still decides what ships.
      try {
        const paraphrase = await rewriteArticle({
          headline: raw.headline,
          body: sourceSummary,
          category: raw.category,
          editorialNote: 'Önceki taslak kaynakla fazla benzeşti. Aynı olguları, kişi adlarını ve sayıları koru; cümle kuruluşlarını ve anlatım sırasını özgün biçimde değiştir. Kaynak cümlelerinden uzun kelime dizilerini kopyalama. Kaynak yeterliyse 450-650 kelime ve 6-9 paragraf hedefle; yeni bilgi veya dolgu ekleme.',
        }, GEMINI_API_KEY);
        const paraphraseSimilarity = jaccardSimilarity(
          sourceText,
          `${paraphrase.headline} ${paraphrase.body}`,
        );
        if (paraphraseSimilarity < similarity) {
          rewritten = paraphrase;
          similarity = paraphraseSimilarity;
        }
      } catch (error) {
        console.warn(`[gemini] benzerlik düzeltmesi başarısız; ilk taslak değerlendirilecek: ${error.message}`);
      }
    }
    if (similarity > MAX_ALLOWED_SIMILARITY) {
      console.warn(
        `[guard] "${raw.headline}" kaynağa çok benziyor (${similarity.toFixed(2)}), bu turda yayınlanmıyor.`,
      );
      return { article: null, permanentlyRejected: true };
    }

    const category = classifyArticleCategory({
      headline: raw.headline, body: raw.body,
      sourceCategory: raw.category, url: raw.externalUrl, lang: raw.lang,
    });
    const sourceCover = publisherRssCover(raw);
    const photo = sourceCover ? null : await findPhoto(
      [rewritten.imageKeyword, raw.headline, categoryStockImageTerm(category)].filter(Boolean),
      UNSPLASH_ACCESS_KEY,
    );

    return {
      article: {
        id: raw.id,
        headline: rewritten.headline,
        source: raw.source,
        sourceIconUrl: raw.sourceIconUrl,
        imageUrl: sourceCover?.imageUrl ?? photo?.imageUrl ?? null,
        imageCredit: sourceCover?.imageCredit ?? photo?.imageCredit ?? null,
        ...(raw.videoEmbedUrl ? { videoEmbedUrl: raw.videoEmbedUrl } : {}),
        ...(raw.videoEmbedAttemptedAt ? { videoEmbedAttemptedAt: raw.videoEmbedAttemptedAt } : {}),
        timeAgo: timeAgoTrSnapshot(raw.publishedAt),
        body: rewritten.body,
        highlights: rewritten.highlights ?? [],
        externalUrl: raw.externalUrl,
        publishedAt: raw.publishedAt,
        category,
        isBreaking: isBreakingArticle({
          headline: raw.headline, sourceCategory: raw.category, isBreaking: raw.isBreaking,
        }),
        // The rewrite normally produces Turkish. Verify its body before
        // assigning the display language; some provider responses can retain
        // source-language copy despite the Turkish rewrite prompt.
        lang: hasTurkishBodyEvidence(rewritten.body)
          && !isLikelyEnglishBody(rewritten.body) ? 'tr'
            : isLikelyEnglishBody(rewritten.body) ? 'en' : (raw.lang ?? 'tr'),
      },
      permanentlyRejected: false,
    };
  } catch (err) {
    console.warn(`[gemini] "${raw.headline}" yeniden yazılamadı: ${err.message}`);
    return {
      article: null,
      permanentlyRejected: false,
      dailyQuotaExceeded: err.code === 'GEMINI_DAILY_QUOTA_EXCEEDED',
    };
  }
}

async function createRssFallback(raw) {
  const summary = String(raw.body ?? '').trim();
  if (summary.length < MIN_SOURCE_SUMMARY_CHARS) {
    console.warn(`[fallback] "${raw.headline}" RSS özeti yetersiz; içerik uydurmamak için atlandı.`);
    return null;
  }
  const excerpt = summary.length <= RSS_FALLBACK_MAX_CHARS
    ? summary
    : `${summary.slice(0, RSS_FALLBACK_MAX_CHARS).replace(/\s+\S*$/, '').trim()}…`;
  const category = classifyArticleCategory({
    headline: raw.headline, body: raw.body,
    sourceCategory: raw.category, url: raw.externalUrl, lang: raw.lang,
  });
  const sourceCover = publisherRssCover(raw);
  const photo = sourceCover ? null : await findPhoto(
    [raw.headline, categoryStockImageTerm(category)],
    UNSPLASH_ACCESS_KEY,
  );
  return {
    id: raw.id,
    headline: raw.headline,
    source: raw.source,
    sourceIconUrl: raw.sourceIconUrl,
    // Prefer the image explicitly supplied by the publisher's RSS item. If it
    // has none, use a credited Unsplash photo matched to the actual story.
    imageUrl: sourceCover?.imageUrl ?? photo?.imageUrl ?? null,
    imageCredit: sourceCover?.imageCredit ?? photo?.imageCredit ?? null,
    ...(raw.videoEmbedUrl ? { videoEmbedUrl: raw.videoEmbedUrl } : {}),
    ...(raw.videoEmbedAttemptedAt ? { videoEmbedAttemptedAt: raw.videoEmbedAttemptedAt } : {}),
    timeAgo: timeAgoTrSnapshot(raw.publishedAt),
    body: excerpt,
    highlights: [],
    externalUrl: raw.externalUrl,
    publishedAt: raw.publishedAt,
    category,
    isBreaking: isBreakingArticle({
      headline: raw.headline, sourceCategory: raw.category, isBreaking: raw.isBreaking,
    }),
    lang: raw.lang,
  };
}

async function main() {
  if (!GEMINI_API_KEY) {
    console.log('[main] GEMINI_API_KEY tanımlı değil — uygun RSS haberleri kısa kaynak özetiyle yayınlanacak.');
  }

  console.log(`[main] ${ALL_SOURCES.length} kaynak taranıyor...`);
  const fetched = await fetchAllSources(ALL_SOURCES);

  const seenIds = new Set();
  const deduped = [];
  for (const a of fetched) {
    if (a.id && !seenIds.has(a.id)) {
      seenIds.add(a.id);
      deduped.push(a);
    }
  }
  deduped.sort((a, b) => new Date(b.publishedAt ?? 0) - new Date(a.publishedAt ?? 0));
  const now = Date.now();
  const futureArticles = deduped.filter((article) => {
    const publishedAt = Date.parse(article.publishedAt ?? '');
    return Number.isFinite(publishedAt) && publishedAt > now + MAX_FUTURE_SKEW_MS;
  });
  if (futureArticles.length > 0) {
    console.warn(`[guard] ${futureArticles.length} haberin yayın zamanı gelecekte; doğrulanana kadar akıştan çıkarıldı.`);
  }
  const publishable = deduped.filter((article) => isWithinNewsWindow(article, now));
  const expiredCount = deduped.length - publishable.length;
  if (expiredCount > 0) {
    console.log(`[guard] ${expiredCount} haber tarih bilgisi eksik, 7 günden eski veya gelecekte olduğu için akışa alınmadı.`);
  }
  console.log(`[main] ${deduped.length} benzersiz ham haber bulundu.`);

  const previousFeed = await loadPreviousFeed();
  const previous = previousFeed.articles.filter((article) => isWithinNewsWindow(article, now));
  const alreadyPublishedThisHour = previous.filter((article) => {
    const publishedAt = Date.parse(article.publishedAt ?? '');
    return Number.isFinite(publishedAt) && publishedAt > now - 60 * 60 * 1000;
  }).length;
  const hourlySlotsRemaining = Math.max(0, MAX_NEW_PER_HOUR - alreadyPublishedThisHour);
  const runSlotsRemaining = Math.min(MAX_NEW_PER_RUN, hourlySlotsRemaining);
  const previousIds = new Set(previous.map((a) => a.id));
  const rejectedIds = new Set(previousFeed.rejectedIds);

  const priorHeadlineKeys = new Set(previous.map((article) => normalizeHeadline(article.headline)));
  const unseenHeadlineKeys = new Set();
  let duplicateHeadlineCount = 0;
  const unseen = publishable.filter((article) => {
    if (previousIds.has(article.id) || rejectedIds.has(article.id)) return false;
    const key = normalizeHeadline(article.headline);
    if (key && (priorHeadlineKeys.has(key) || unseenHeadlineKeys.has(key))) {
      duplicateHeadlineCount += 1;
      return false;
    }
    if (key) unseenHeadlineKeys.add(key);
    return true;
  });
  if (duplicateHeadlineCount > 0) {
    console.log(`[guard] ${duplicateHeadlineCount} aynı başlık başka bir kaynakta zaten bulunduğu için yinelenmedi.`);
  }

  // A single fast-refreshing (or always-recent-pubDate) source can otherwise
  // fill every slot on every run. Keep one pick per source and, within each
  // language pool, prefer categories with fewer stories in the last 24 hours.
  const bySource = new Map();
  for (const a of unseen) {
    if (!bySource.has(a.source)) bySource.set(a.source, []);
    bySource.get(a.source).push(a); // already newest-first, from `deduped`'s sort
  }
  const languagePools = { tr: [], en: [] };
  for (const list of bySource.values()) {
    const language = list[0]?.lang === 'en' ? 'en' : 'tr';
    languagePools[language].push(list);
  }
  const languagePoolCursors = { tr: 0, en: 0 };
  const categoryCountsLast24Hours = new Map();
  for (const article of previous) {
    const publishedAt = Date.parse(article.publishedAt ?? '');
    const category = String(article.category ?? '').trim();
    if (Number.isFinite(publishedAt) && publishedAt > now - 24 * 60 * 60 * 1000 && category) {
      categoryCountsLast24Hours.set(category, (categoryCountsLast24Hours.get(category) ?? 0) + 1);
    }
  }
  const takeFromLanguage = (language) => {
    const pool = languagePools[language];
    if (!pool.length) return null;
    const available = pool.filter((list) => list.length > 0);
    if (!available.length) return null;
    const leastRepresentedCount = Math.min(...available.map((list) =>
      categoryCountsLast24Hours.get(String(list[0].category ?? '').trim()) ?? 0,
    ));
    for (let checked = 0; checked < pool.length; checked += 1) {
      const index = (languagePoolCursors[language] + checked) % pool.length;
      const article = pool[index][0];
      if (article && (categoryCountsLast24Hours.get(String(article.category ?? '').trim()) ?? 0)
        === leastRepresentedCount) {
        languagePoolCursors[language] = (index + 1) % pool.length;
        const selected = pool[index].shift();
        const category = String(selected.category ?? '').trim();
        if (category) {
          categoryCountsLast24Hours.set(category, (categoryCountsLast24Hours.get(category) ?? 0) + 1);
        }
        return selected;
      }
    }
    return null;
  };
  const brandNewRaw = [];
  while (brandNewRaw.length < runSlotsRemaining) {
    // Keep English-origin global feeds visible alongside Turkish coverage.
    const preferredLanguage = brandNewRaw.length % 2 === 0 ? 'en' : 'tr';
    const article = takeFromLanguage(preferredLanguage)
      ?? takeFromLanguage(preferredLanguage === 'en' ? 'tr' : 'en');
    if (!article) break;
    brandNewRaw.push(article);
  }
  console.log(`[main] ${brandNewRaw.length} yeni haber işlenecek (${alreadyPublishedThisHour}/${MAX_NEW_PER_HOUR} son saat kotası kullanılmış, çalıştırma sınırı ${MAX_NEW_PER_RUN}, ${bySource.size} kaynaktan).`);

  // Sıralı işlenir (paralel değil): dakikalık istek/token limitine paralel
  // isteklerle takılmamak için.
  const rewritten = [];
  const permanentlyRejected = [];
  let dailyGeminiQuotaExceeded = !GEMINI_API_KEY;
  let geminiRewriteCount = 0;
  for (const raw of brandNewRaw) {
    const videoSource = await enrichWithPublisherVideo(raw);
    const articleSource = await enrichWithPublisherBody(videoSource);
    if (
      dailyGeminiQuotaExceeded ||
      geminiRewriteCount >= MAX_GEMINI_REWRITES_PER_RUN
    ) {
      const fallback = await createRssFallback(articleSource);
      if (fallback) rewritten.push(fallback);
      continue;
    }
    geminiRewriteCount++;
    const result = await rewriteAndIllustrate(articleSource);
    if (result.article) rewritten.push(result.article);
    else if (result.dailyQuotaExceeded) {
      dailyGeminiQuotaExceeded = true;
      const fallback = await createRssFallback(articleSource);
      if (fallback) rewritten.push(fallback);
      console.warn('[fallback] Gemini günlük kotası dolu; kalan haberlerde yalnızca doğrulanmış RSS başlığı ve kısa özeti kullanılacak.');
    } else if (result.permanentlyRejected) {
      // If Gemini's rewrite is too close to its source, retain the verified
      // publisher summary instead of discarding a valid fresh report.
      const fallback = await createRssFallback(articleSource);
      if (fallback) rewritten.push(fallback);
      else permanentlyRejected.push(raw.id);
    } else {
      // A transient Gemini/photo error should not make a fresh story wait for
      // another ten-minute cycle when the publisher already supplied a summary.
      const fallback = await createRssFallback(articleSource);
      if (fallback) rewritten.push(fallback);
    }
  }

  // Enrich older short stories only when a publisher's current RSS item has
  // materially more source text. This runs slowly to stay inside Gemini
  // limits, does not send notifications, and never pads a short source.
  const oldStoryUpgrades = [];
  const rssById = new Map(fetched.filter((article) => article.id).map((article) => [article.id, article]));
  const publisherCoverUpgrades = previous
    .map((article) => ({ article, rss: rssById.get(article.id) }))
    .filter(({ article, rss }) => !article.imageUrl && publisherRssCover(rss))
    .slice(0, MAX_PUBLISHER_RSS_COVER_BACKFILLS_PER_RUN);
  for (const { article, rss } of publisherCoverUpgrades) {
    oldStoryUpgrades.push({
      ...article,
      ...publisherRssCover(rss),
      imageSearchAttemptedAt: new Date(now).toISOString(),
    });
  }
  const publisherVideoUpgrades = previous
    .filter((article) => {
      if (!article.externalUrl) return false;
      try {
        const url = new URL(article.externalUrl);
        if (!url.pathname.split('/').some((segment) => /^(?:video|videos)$/i.test(segment))) return false;
      } catch { return false; }
      const embedAttemptedAt = Date.parse(article.videoEmbedAttemptedAt ?? '');
      const coverAttemptedAt = Date.parse(article.videoCoverAttemptedAt ?? '');
      const needsEmbed = !article.videoEmbedUrl
        && (!Number.isFinite(embedAttemptedAt) || now - embedAttemptedAt >= VIDEO_EMBED_RETRY_MS);
      const needsCover = !article.imageUrl
        && (!Number.isFinite(coverAttemptedAt) || now - coverAttemptedAt >= VIDEO_EMBED_RETRY_MS);
      return needsEmbed || needsCover;
    })
    .filter((article) => !publisherCoverUpgrades.some((item) => item.article.id === article.id))
    .sort((a, b) => Number(Boolean(a.imageUrl)) - Number(Boolean(b.imageUrl))
      || new Date(b.publishedAt ?? 0) - new Date(a.publishedAt ?? 0))
    .slice(0, MAX_PUBLISHER_VIDEO_EMBED_CHECKS_PER_RUN);
  for (const article of publisherVideoUpgrades) {
    const assets = await fetchPublisherVideoAssets(article.externalUrl);
    const cover = !article.imageUrl && assets?.coverUrl
      ? publisherVideoCover({ ...article, imageUrl: assets.coverUrl })
      : null;
    oldStoryUpgrades.push({
      ...article,
      ...(assets?.embedUrl ? { videoEmbedUrl: assets.embedUrl } : {}),
      ...(cover ?? {}),
      videoEmbedAttemptedAt: new Date(now).toISOString(),
      ...(!article.imageUrl ? { videoCoverAttemptedAt: new Date(now).toISOString() } : {}),
    });
    if (assets?.embedUrl) console.log(`[video] "${article.headline.slice(0, 60)}" için yayıncının resmî oynatıcı bağlantısı eklendi.`);
    if (cover) console.log(`[video] "${article.headline.slice(0, 60)}" için yayıncı kapak görseli eklendi.`);
  }
  if (GEMINI_API_KEY) {
    const wordCount = (value) => String(value ?? '').trim().split(/\s+/).filter(Boolean).length;
    const oldCandidates = previous
      .filter((article) => !publisherCoverUpgrades.some((item) => item.article.id === article.id)
        && !publisherVideoUpgrades.some((item) => item.id === article.id))
      .map((article) => ({ article, rss: rssById.get(article.id) }))
      .map(({ article, rss }) => {
        const lastTextSearch = Date.parse(article.sourceTextAttemptedAt ?? '');
        const needsLongerCopy = wordCount(article.body) < 180
          && (!Number.isFinite(lastTextSearch) || now - lastTextSearch >= ENRICHMENT_RETRY_MS);
        const lastImageSearch = Date.parse(article.imageSearchAttemptedAt ?? '');
        const needsImageKeyword = Boolean(UNSPLASH_ACCESS_KEY)
          && !article.imageUrl
          && (!Number.isFinite(lastImageSearch) || now - lastImageSearch >= IMAGE_RETRY_MS)
          && wordCount(article.body) >= 60;
        return { article, rss, needsLongerCopy, needsImageKeyword };
      })
      .filter(({ needsLongerCopy, needsImageKeyword }) => needsLongerCopy || needsImageKeyword)
      .slice(0, MAX_OLD_STORY_REWRITES_PER_RUN);

    for (const { article, rss, needsLongerCopy, needsImageKeyword } of oldCandidates) {
      try {
        let sourceBody = String(rss?.body ?? article.body ?? '').trim();
        let usedPublisherPage = false;
        const rssHasMore = sourceBody.length > String(article.body ?? '').length + 450;
        if (needsLongerCopy && !rssHasMore && article.externalUrl) {
          const publisherBody = await fetchPublisherArticleBody(article.externalUrl);
          if (publisherBody && publisherBody.length > sourceBody.length + 450) {
            sourceBody = publisherBody;
            usedPublisherPage = true;
          }
        }
        sourceBody = sourceBody.slice(0, MAX_SOURCE_SUMMARY_CHARS);
        const hasMoreSourceText = sourceBody.length > String(article.body ?? '').length + 450;
        if (!hasMoreSourceText && !needsImageKeyword) {
          oldStoryUpgrades.push({ ...article, sourceTextAttemptedAt: new Date(now).toISOString() });
          continue;
        }
        const upgraded = await rewriteArticle(
          { headline: rss?.headline ?? article.headline, body: sourceBody, category: article.category ?? rss?.category },
          GEMINI_API_KEY,
        );
        const sourceText = `${rss?.headline ?? article.headline} ${sourceBody}`;
        const rewrittenText = `${upgraded.headline} ${upgraded.body}`;
        const canExpandBody = hasMoreSourceText
          && wordCount(upgraded.body) >= 150
          && wordCount(upgraded.body) > wordCount(article.body)
          && jaccardSimilarity(sourceText, rewrittenText) <= MAX_ALLOWED_SIMILARITY;
        const photo = needsImageKeyword && upgraded.imageKeyword
          ? await findPhoto([upgraded.imageKeyword, categoryStockImageTerm(article.category)], UNSPLASH_ACCESS_KEY)
          : null;
        if (canExpandBody || photo?.imageUrl || needsLongerCopy || needsImageKeyword) {
          oldStoryUpgrades.push({
            ...article,
            ...(canExpandBody ? { headline: upgraded.headline, body: upgraded.body } : {}),
            highlights: upgraded.highlights?.length ? upgraded.highlights : article.highlights,
            ...(photo?.imageUrl ? { imageUrl: photo.imageUrl, imageCredit: photo.imageCredit } : {}),
            ...(needsImageKeyword ? { imageSearchAttemptedAt: new Date(now).toISOString() } : {}),
            ...(needsLongerCopy ? { sourceTextAttemptedAt: new Date(now).toISOString() } : {}),
          });
          if (canExpandBody) {
            const origin = usedPublisherPage ? 'izin verilen yayıncı metninden' : 'ayrıntılı RSS metninden';
            console.log(`[backfill] "${article.headline.slice(0, 60)}" ${origin} genişletildi.`);
          }
          if (photo?.imageUrl) console.log(`[backfill] "${article.headline.slice(0, 60)}" için Unsplash görseli bulundu.`);
        }
      } catch (err) {
        console.warn(`[backfill] "${article.headline.slice(0, 60)}" genişletilemedi: ${err.message}`);
      }
    }
  }

  const merged = [...rewritten, ...oldStoryUpgrades, ...previous]
    .map((article) => {
      // Historical Gemini translations were incorrectly tagged with their
      // publisher's source language and English world category. The app
      // filters by display language/category, so expose them as Turkish news.
      const decodedHeadline = decodeHtmlEntities(article.headline);
      const decodedBody = article.body ? decodeHtmlEntities(article.body) : article.body;
      const bodyIsTurkish = hasTurkishBodyEvidence(decodedBody)
        && !isLikelyEnglishBody(decodedBody);
      const bodyIsEnglish = isLikelyEnglishBody(decodedBody);
      const headline = bodyIsTurkish
        ? repairTurkishHeadline(decodedHeadline, decodedBody)
        : decodedHeadline;
      const language = bodyIsTurkish ? 'tr'
        : bodyIsEnglish ? 'en'
          : article.lang;
      return {
        ...article,
        // Retain credited Unsplash stock imagery and images explicitly supplied
        // by the article's RSS item; discard uncredited legacy publisher URLs.
        imageUrl: hasPreservableImageCredit(article.imageCredit) ? article.imageUrl : null,
        imageCredit: hasPreservableImageCredit(article.imageCredit) ? article.imageCredit : null,
        headline,
        body: decodedBody,
        lang: language,
        category: classifyArticleCategory({
          headline: article.headline, body: article.body,
          sourceCategory: article.category, url: article.externalUrl, lang: language,
        }),
        isBreaking: isBreakingArticle({
          headline: article.headline, sourceCategory: article.category, isBreaking: article.isBreaking,
        }),
      };
    })
    .filter((article) => isWithinNewsWindow(article, now))
    .filter((a, i, arr) => arr.findIndex((b) => b.id === a.id) === i)
    .sort((a, b) => new Date(b.publishedAt ?? 0) - new Date(a.publishedAt ?? 0))
    .filter((() => {
      const headlineKeys = new Set();
      return (article) => {
        const key = normalizeHeadline(article.headline);
        if (!key || headlineKeys.has(key)) return false;
        headlineKeys.add(key);
        return true;
      };
    })())
    .slice(0, MAX_TOTAL_ARTICLES);

  // Gradually give image-less stories a topic-matched, credited Unsplash photo.
  // One search per candidate keeps the API comfortably below its hourly limit.
  if (UNSPLASH_ACCESS_KEY) {
    const imageBackfillCandidates = merged
      .filter((article) => !article.imageUrl && article.headline
        && (!Number.isFinite(Date.parse(article.imageSearchAttemptedAt ?? ''))
          || now - Date.parse(article.imageSearchAttemptedAt) >= IMAGE_RETRY_MS)
        && !brandNewRaw.some((fresh) => fresh.id === article.id))
      .slice(0, MAX_IMAGE_BACKFILLS_PER_RUN);
    for (const article of imageBackfillCandidates) {
      article.imageSearchAttemptedAt = new Date(now).toISOString();
      const photo = await findPhoto([article.headline, categoryStockImageTerm(article.category)], UNSPLASH_ACCESS_KEY);
      if (photo?.imageUrl) {
        article.imageUrl = photo.imageUrl;
        article.imageCredit = photo.imageCredit;
      }
    }
  }

  await mkdir(path.dirname(FEED_PATH), { recursive: true });
  await writeFile(
    FEED_PATH,
    JSON.stringify({
      generatedAt: new Date().toISOString(),
      articles: merged,
      // Remember only permanent quality rejections. Transient Gemini/photo
      // errors stay eligible for a later retry. This keeps the same short or
      // duplicate RSS items from starving newer articles on every 10-minute run.
      rejectedIds: [...rejectedIds, ...permanentlyRejected].slice(-MAX_REJECTED_IDS),
    }, null, 2),
    'utf8',
  );
  console.log(`[main] docs/haberler.json yazıldı — toplam ${merged.length} haber (${rewritten.length} yeni, ${permanentlyRejected.length} kalite filtresi).`);

  if (rewritten.length > 0) {
    // The mobile push topics are shared across locale settings. Send only
    // Turkish output there, so an untranslated English RSS fallback never
    // appears as a Turkish notification on the default app audience.
    const notificationArticles = rewritten.filter((article) => article.lang === 'tr');
    const androidPushes = [
      // One global-topic alert per story. Readers who follow categories are
      // unsubscribed from the global topic by the app and receive only the
      // relevant category alerts below.
      ...notificationArticles.map((article) =>
        sendAndroidPush(article, FCM_ACCESS_TOKEN, FCM_PROJECT_ID),
      ),
      ...notificationArticles.flatMap((article) => {
        const topic = fcmTopicForCategory(article.category);
        return topic
          ? [sendAndroidPush(article, FCM_ACCESS_TOKEN, FCM_PROJECT_ID, topic)]
          : [];
      }),
    ];
    const sends = await Promise.allSettled([
      ...androidPushes,
      ...notificationArticles.map((article) =>
        sendNewArticleNotification(article, {
          appId: ONESIGNAL_APP_ID,
          restApiKey: ONESIGNAL_REST_API_KEY,
          includeAndroid: !FCM_ACCESS_TOKEN || !FCM_PROJECT_ID,
        }),
      ),
    ]);
    const androidFailures = sends.slice(0, androidPushes.length)
      .filter((result) => result.status === 'rejected');
    if (androidFailures.length > 0) {
      // Don't let the workflow commit this story as processed when Android
      // push failed. The next scheduled run can retry it instead of silently
      // losing the alert after the feed has advanced.
      throw new Error(
        `Android bildirimi gönderilemedi: ${androidFailures.map((failure) => failure.reason?.message ?? failure.reason).join('; ')}`,
      );
    }
    const oneSignalFailures = sends.slice(androidPushes.length)
      .filter((result) => result.status === 'rejected');
    if (oneSignalFailures.length > 0) {
      console.warn(
        `[onesignal] ${oneSignalFailures.length} bildirim sağlayıcısı hatası:`,
        oneSignalFailures.map((failure) => failure.reason?.message ?? failure.reason).join('; '),
      );
    }
  }
}

main().catch((err) => {
  console.error('[main] beklenmeyen hata:', err);
  process.exitCode = 1;
});
