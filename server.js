'use strict';

/**
 * Marathon Statistics Dashboard - Main Server
 *
 * Express server that serves the dashboard frontend and provides
 * REST API endpoints for news data and SSE streaming.
 */

const express = require('express');
const cors = require('cors');
const path = require('path');

const apiRoutes = require('./routes/api');
const newsFetcher = require('./services/newsFetcher');
const sseManager = require('./services/sseManager');

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

const PORT = process.env.PORT || 3000;
const NEWS_REFRESH_INTERVAL_MS = 30 * 60 * 1000; // 30 minutes

// ---------------------------------------------------------------------------
// Express App Setup
// ---------------------------------------------------------------------------

const app = express();

// Enable CORS for all routes
app.use(cors());

// Parse JSON request bodies
app.use(express.json());

// Mount API routes
app.use('/api', apiRoutes);

// Serve static files from ./public
app.use(express.static(path.join(__dirname, 'public')));

// Fallback: serve index.html for any non-API route (SPA support)
app.get('*', (req, res) => {
  // Don't intercept API routes
  if (req.path.startsWith('/api')) {
    return res.status(404).json({ error: 'API endpoint not found' });
  }
  res.sendFile(path.join(__dirname, 'public', 'marathon-dashboard.html'));
});

// ---------------------------------------------------------------------------
// Error Handler
// ---------------------------------------------------------------------------

app.use((err, req, res, _next) => {
  console.error('[Server] Unhandled error:', err.message);
  res.status(500).json({
    success: false,
    error: 'Internal server error',
  });
});

// ---------------------------------------------------------------------------
// Start Server
// ---------------------------------------------------------------------------

const server = app.listen(PORT, () => {
  console.log('='.repeat(60));
  console.log('  Marathon Statistics Dashboard Server');
  console.log('='.repeat(60));
  console.log(`  Server running at:    http://localhost:${PORT}`);
  console.log(`  API endpoint:         http://localhost:${PORT}/api/news`);
  console.log(`  SSE stream:           http://localhost:${PORT}/api/news/stream`);
  console.log(`  Health check:         http://localhost:${PORT}/api/health`);
  console.log(`  News refresh interval: ${NEWS_REFRESH_INTERVAL_MS / 1000}s`);
  console.log('='.repeat(60));

  // Start SSE heartbeat
  sseManager.startHeartbeat();

  // Start automatic news fetching
  newsFetcher.startAutoRefresh(NEWS_REFRESH_INTERVAL_MS);
});

// ---------------------------------------------------------------------------
// Graceful Shutdown
// ---------------------------------------------------------------------------

function gracefulShutdown(signal) {
  console.log(`\n[Server] Received ${signal}. Shutting down gracefully...`);

  // Stop fetching news
  newsFetcher.stopAutoRefresh();

  // Close all SSE connections
  sseManager.closeAll();

  // Close the HTTP server
  server.close(() => {
    console.log('[Server] HTTP server closed.');
    process.exit(0);
  });

  // Force exit after 10 seconds if graceful shutdown fails
  setTimeout(() => {
    console.error('[Server] Forced shutdown after timeout.');
    process.exit(1);
  }, 10_000);
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

module.exports = app;
