'use strict';

/**
 * API Routes
 *
 * Defines all REST API endpoints for the marathon dashboard.
 */

const express = require('express');
const newsFetcher = require('../services/newsFetcher');
const sseManager = require('../services/sseManager');

const router = express.Router();

// ---------------------------------------------------------------------------
// GET /api/news - Return cached news articles
// ---------------------------------------------------------------------------

router.get('/news', (req, res) => {
  try {
    const articles = newsFetcher.getNewsCache();

    // Support optional language filter via query parameter
    const { lang } = req.query;
    let filtered = articles;
    if (lang === 'en' || lang === 'zh') {
      filtered = articles.filter((a) => a.language === lang);
    }

    res.json({
      success: true,
      count: filtered.length,
      data: filtered,
    });
  } catch (err) {
    console.error('[API] Error serving news:', err.message);
    res.status(500).json({
      success: false,
      error: 'Failed to retrieve news articles',
    });
  }
});

// ---------------------------------------------------------------------------
// GET /api/news/stream - SSE endpoint for real-time news updates
// ---------------------------------------------------------------------------

router.get('/news/stream', (req, res) => {
  sseManager.addClient(res);
});

// ---------------------------------------------------------------------------
// GET /api/health - Health check endpoint
// ---------------------------------------------------------------------------

router.get('/health', (req, res) => {
  res.json({
    success: true,
    status: 'healthy',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    sseClients: sseManager.getClientCount(),
    cachedArticles: newsFetcher.getNewsCache().length,
  });
});

module.exports = router;
