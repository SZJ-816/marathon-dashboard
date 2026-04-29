'use strict';

/**
 * News Fetcher Service
 *
 * Fetches marathon/running news from multiple RSS feeds and web sources.
 * Supports both English (RSS) and Chinese (scraped) news sources.
 * Filters, deduplicates, and caches articles in memory.
 */

const Parser = require('rss-parser');
const cheerio = require('cheerio');
const sseManager = require('./sseManager');

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

const REQUEST_TIMEOUT_MS = 15_000;
const MAX_CACHE_SIZE = 100;
const USER_AGENT =
  'Mozilla/5.0 (compatible; MarathonDashboardBot/1.0; +https://github.com/marathon-dashboard)';

/** Keywords used to filter marathon / running related content */
const KEYWORDS = [
  // English
  'marathon',
  'running',
  '10K',
  '10k',
  'half marathon',
  '5K',
  '5k',
  'race',
  'track',
  'cross country',
  'ultramarathon',
  'trail running',
  'road race',
  'athletics',
  'jogging',
  'sprint',
  'long-distance',
  // Chinese
  '马拉松',
  '跑步',
  '半马',
  '全马',
  '赛事',
  '田径',
  '越野',
  '路跑',
  '长跑',
  '短跑',
  '中长跑',
];

/** Compile keyword regex once for performance */
const KEYWORD_REGEX = new RegExp(KEYWORDS.map(escapeRegex).join('|'), 'i');

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// ---------------------------------------------------------------------------
// RSS Sources (English)
// ---------------------------------------------------------------------------

const RSS_SOURCES = [
  { name: 'Athletics Weekly', url: 'https://athleticsweekly.com/feed/', language: 'en' },
  { name: 'RunBlogRun', url: 'https://www.runblogrun.com/atom.xml', language: 'en' },
  { name: 'BBC Sport Athletics', url: 'https://feeds.bbci.co.uk/sport/athletics/rss.xml', language: 'en' },
  { name: 'Marathon Handbook', url: 'https://marathonhandbook.com/feed/', language: 'en' },
];

// ---------------------------------------------------------------------------
// Scraping Sources (Chinese)
// ---------------------------------------------------------------------------

const SCRAPE_SOURCES = [
  { name: '搜狐跑步', url: 'https://running.sohu.com', language: 'zh' },
  { name: '新浪跑步', url: 'https://sports.sina.cn/running', language: 'zh' },
];

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

const rssParser = new Parser({
  timeout: REQUEST_TIMEOUT_MS,
  headers: {
    'User-Agent': USER_AGENT,
  },
});

let newsCache = [];
let autoRefreshTimer = null;
let isFetching = false;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Generate a simple hash from a URL to use as a unique article id.
 * @param {string} link
 * @returns {string}
 */
function generateId(link) {
  let hash = 0;
  const str = link || String(Date.now()) + Math.random();
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i);
    hash = (hash << 5) - hash + char;
    hash |= 0; // Convert to 32-bit integer
  }
  return 'art_' + Math.abs(hash).toString(36);
}

/**
 * Check whether a text string contains any marathon/running related keywords.
 * @param {string} text
 * @returns {boolean}
 */
function isMarathonRelated(text) {
  if (!text) return false;
  return KEYWORD_REGEX.test(text);
}

/**
 * Truncate text to a maximum length, appending ellipsis if needed.
 * @param {string} text
 * @param {number} maxLength
 * @returns {string}
 */
function truncate(text, maxLength = 150) {
  if (!text) return '';
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (cleaned.length <= maxLength) return cleaned;
  return cleaned.substring(0, maxLength).trim() + '...';
}

/**
 * Safely parse an ISO date string, falling back to current time.
 * @param {string|Date} dateInput
 * @returns {Date}
 */
function parseDate(dateInput) {
  if (!dateInput) return new Date();
  const d = new Date(dateInput);
  return isNaN(d.getTime()) ? new Date() : d;
}

/**
 * Perform an HTTP GET request with timeout.
 * @param {string} url
 * @param {Object} [options]
 * @returns {Promise<{ ok: boolean, status?: number, text?: string, error?: string }>}
 */
async function fetchWithTimeout(url, options = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      ...options,
      signal: controller.signal,
      headers: {
        'User-Agent': USER_AGENT,
        ...(options.headers || {}),
      },
    });

    clearTimeout(timeout);

    if (!response.ok) {
      return { ok: false, status: response.status, error: `HTTP ${response.status}` };
    }

    const text = await response.text();
    return { ok: true, text };
  } catch (err) {
    clearTimeout(timeout);
    const message = err.name === 'AbortError' ? 'Request timed out' : err.message;
    return { ok: false, error: message };
  }
}

// ---------------------------------------------------------------------------
// RSS Feed Fetching
// ---------------------------------------------------------------------------

/**
 * Fetch and parse articles from a single RSS feed.
 * @param {{ name: string, url: string, language: string }} source
 * @returns {Promise<Array>} Array of article objects
 */
async function fetchRSSFeed(source) {
  console.log(`[NewsFetcher] Fetching RSS: ${source.name} (${source.url})`);

  try {
    const feed = await rssParser.parseURL(source.url);
    const articles = [];

    for (const item of feed.items) {
      const title = (item.title || '').trim();
      const link = (item.link || '').trim();

      if (!title || !link) continue;
      if (!isMarathonRelated(title)) continue;

      const content = item.contentSnippet || item.content || item.summary || '';
      let imageUrl = null;

      // Try to extract image from enclosures or media:content
      if (item.enclosure && item.enclosure.url && item.enclosure.type && item.enclosure.type.startsWith('image')) {
        imageUrl = item.enclosure.url;
      }
      if (!imageUrl && item['media:content'] && item['media:content'].$ && item['media:content'].$.url) {
        imageUrl = item['media:content'].$.url;
      }
      if (!imageUrl && item['media:thumbnail'] && item['media:thumbnail'].$ && item['media:thumbnail'].$.url) {
        imageUrl = item['media:thumbnail'].$.url;
      }

      articles.push({
        id: generateId(link),
        title,
        link,
        source: source.name,
        language: source.language,
        publishedAt: parseDate(item.pubDate || item.isoDate).toISOString(),
        summary: truncate(content),
        imageUrl,
      });
    }

    console.log(`[NewsFetcher] ${source.name}: ${articles.length} article(s) found`);
    return articles;
  } catch (err) {
    console.error(`[NewsFetcher] Failed to fetch RSS ${source.name}: ${err.message}`);
    return [];
  }
}

// ---------------------------------------------------------------------------
// Web Scraping (Chinese Sources)
// ---------------------------------------------------------------------------

/**
 * Scrape article listings from 搜狐跑步.
 * @param {{ name: string, url: string, language: string }} source
 * @returns {Promise<Array>}
 */
async function scrapeSohuRunning(source) {
  console.log(`[NewsFetcher] Scraping: ${source.name} (${source.url})`);

  const result = await fetchWithTimeout(source.url);
  if (!result.ok) {
    console.error(`[NewsFetcher] Failed to scrape ${source.name}: ${result.error}`);
    return [];
  }

  const $ = cheerio.load(result.text);
  const articles = [];

  // 搜狐跑步 article structure: articles are typically in div.news or section items
  $('div.news, div.item, article, li.item, div.list-item, section[data-role="news-item"]').each((_, el) => {
    const $el = $(el);
    const titleEl = $el.find('h2 a, h3 a, h4 a, a.title, p a').first();
    const title = titleEl.text().trim();
    const link = titleEl.attr('href') || $el.find('a').first().attr('href') || '';

    if (!title || !link) return;
    if (!isMarathonRelated(title)) return;

    // Resolve relative URLs
    const fullLink = link.startsWith('http') ? link : `https:${link}`;

    // Try to find image
    let imageUrl = null;
    const imgEl = $el.find('img').first();
    if (imgEl.length) {
      imageUrl = imgEl.attr('src') || imgEl.attr('data-src') || null;
      if (imageUrl && !imageUrl.startsWith('http')) {
        imageUrl = `https:${imageUrl}`;
      }
    }

    // Try to find date
    let dateStr = '';
    const timeEl = $el.find('time, span.time, span.date, .time').first();
    if (timeEl.length) {
      dateStr = timeEl.attr('datetime') || timeEl.text().trim();
    }

    articles.push({
      id: generateId(fullLink),
      title,
      link: fullLink,
      source: source.name,
      language: source.language,
      publishedAt: parseDate(dateStr).toISOString(),
      summary: truncate(title), // Use title as summary since content may not be available
      imageUrl,
    });
  });

  console.log(`[NewsFetcher] ${source.name}: ${articles.length} article(s) scraped`);
  return articles;
}

/**
 * Scrape article listings from 新浪跑步.
 * @param {{ name: string, url: string, language: string }} source
 * @returns {Promise<Array>}
 */
async function scrapeSinaRunning(source) {
  console.log(`[NewsFetcher] Scraping: ${source.name} (${source.url})`);

  const result = await fetchWithTimeout(source.url);
  if (!result.ok) {
    console.error(`[NewsFetcher] Failed to scrape ${source.name}: ${result.error}`);
    return [];
  }

  const $ = cheerio.load(result.text);
  const articles = [];

  // 新浪跑步 article structure
  $('div.feed-card-item, div.news-item, article, .card-item, .feed-item, li.blk-item').each((_, el) => {
    const $el = $(el);
    const titleEl = $el.find('h2 a, h3 a, a.title, h2, h3').first();
    const title = titleEl.text().trim();
    const link = titleEl.attr('href') || $el.find('a').first().attr('href') || '';

    if (!title || !link) return;
    if (!isMarathonRelated(title)) return;

    const fullLink = link.startsWith('http') ? link : `https:${link}`;

    // Try to find image
    let imageUrl = null;
    const imgEl = $el.find('img').first();
    if (imgEl.length) {
      imageUrl = imgEl.attr('src') || imgEl.attr('data-src') || imgEl.attr('data-original') || null;
      if (imageUrl && !imageUrl.startsWith('http')) {
        imageUrl = `https:${imageUrl}`;
      }
    }

    // Try to find date
    let dateStr = '';
    const timeEl = $el.find('time, span.time, span.date, .time, .source-time').first();
    if (timeEl.length) {
      dateStr = timeEl.attr('datetime') || timeEl.text().trim();
    }

    articles.push({
      id: generateId(fullLink),
      title,
      link: fullLink,
      source: source.name,
      language: source.language,
      publishedAt: parseDate(dateStr).toISOString(),
      summary: truncate(title),
      imageUrl,
    });
  });

  console.log(`[NewsFetcher] ${source.name}: ${articles.length} article(s) scraped`);
  return articles;
}

/** Map source names to their scraper functions */
const SCRAPERS = {
  '搜狐跑步': scrapeSohuRunning,
  '新浪跑步': scrapeSinaRunning,
};

/**
 * Fetch articles from a Chinese scraping source.
 * @param {{ name: string, url: string, language: string }} source
 * @returns {Promise<Array>}
 */
async function fetchScrapeSource(source) {
  const scraper = SCRAPERS[source.name];
  if (scraper) {
    return scraper(source);
  }
  console.warn(`[NewsFetcher] No scraper found for source: ${source.name}`);
  return [];
}

// ---------------------------------------------------------------------------
// Core Functions
// ---------------------------------------------------------------------------

/**
 * Fetch all news from all configured sources.
 * Updates the internal cache and broadcasts new articles via SSE.
 * @returns {Promise<Array>} The updated news cache
 */
async function fetchAllNews() {
  if (isFetching) {
    console.log('[NewsFetcher] Already fetching, skipping...');
    return newsCache;
  }

  isFetching = true;
  console.log('[NewsFetcher] Starting news fetch from all sources...');
  const startTime = Date.now();

  try {
    // Fetch all sources in parallel
    const fetchPromises = [
      ...RSS_SOURCES.map((source) => fetchRSSFeed(source)),
      ...SCRAPE_SOURCES.map((source) => fetchScrapeSource(source)),
    ];

    const results = await Promise.allSettled(fetchPromises);

    // Collect all articles from successful fetches
    const allArticles = [];
    for (const result of results) {
      if (result.status === 'fulfilled' && Array.isArray(result.value)) {
        allArticles.push(...result.value);
      }
    }

    // Deduplicate by link
    const seenLinks = new Set();
    const dedupedArticles = [];
    for (const article of allArticles) {
      if (!seenLinks.has(article.link)) {
        seenLinks.add(article.link);
        dedupedArticles.push(article);
      }
    }

    // Sort by publishedAt descending (newest first)
    dedupedArticles.sort((a, b) => new Date(b.publishedAt) - new Date(a.publishedAt));

    // Determine which articles are new (not in existing cache)
    const existingLinks = new Set(newsCache.map((a) => a.link));
    const newArticles = dedupedArticles.filter((a) => !existingLinks.has(a.link));

    // Update cache (keep max MAX_CACHE_SIZE articles)
    newsCache = dedupedArticles.slice(0, MAX_CACHE_SIZE);

    const elapsed = Date.now() - startTime;
    console.log(
      `[NewsFetcher] Fetch complete in ${elapsed}ms. ` +
        `Total: ${allArticles.length}, Unique: ${dedupedArticles.length}, ` +
        `New: ${newArticles.length}, Cached: ${newsCache.length}`
    );

    // Broadcast new articles via SSE
    if (newArticles.length > 0) {
      sseManager.broadcastNewsUpdate(newArticles);
    }

    return newsCache;
  } catch (err) {
    console.error(`[NewsFetcher] Unexpected error during fetch: ${err.message}`);
    return newsCache;
  } finally {
    isFetching = false;
  }
}

/**
 * Get the current news cache.
 * @returns {Array} Cached news articles
 */
function getNewsCache() {
  return newsCache;
}

/**
 * Start automatic news refresh at the specified interval.
 * @param {number} [intervalMs=1800000] - Refresh interval in milliseconds (default: 30 minutes)
 */
function startAutoRefresh(intervalMs = 30 * 60 * 1000) {
  if (autoRefreshTimer) {
    clearInterval(autoRefreshTimer);
  }

  console.log(`[NewsFetcher] Auto-refresh started (interval: ${intervalMs / 1000}s)`);

  // Perform initial fetch immediately
  fetchAllNews().catch((err) => {
    console.error('[NewsFetcher] Initial fetch failed:', err.message);
  });

  // Schedule periodic refreshes
  autoRefreshTimer = setInterval(() => {
    fetchAllNews().catch((err) => {
      console.error('[NewsFetcher] Scheduled fetch failed:', err.message);
    });
  }, intervalMs);
}

/**
 * Stop automatic news refresh.
 */
function stopAutoRefresh() {
  if (autoRefreshTimer) {
    clearInterval(autoRefreshTimer);
    autoRefreshTimer = null;
    console.log('[NewsFetcher] Auto-refresh stopped');
  }
}

module.exports = {
  fetchAllNews,
  getNewsCache,
  startAutoRefresh,
  stopAutoRefresh,
};
