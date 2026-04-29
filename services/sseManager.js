'use strict';

/**
 * SSE (Server-Sent Events) Connection Manager
 *
 * Manages SSE client connections, broadcasts news updates,
 * and sends periodic heartbeats to keep connections alive.
 */

const clients = [];
let heartbeatTimer = null;

/**
 * Add a new SSE client connection.
 * @param {import('express').Response} res - Express response object (SSE stream)
 */
function addClient(res) {
  // Set SSE headers
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no', // Disable nginx buffering
  });

  // Send initial connection confirmation
  res.write(`data: ${JSON.stringify({ type: 'connected', timestamp: new Date().toISOString() })}\n\n`);

  // Track client
  const client = { res, id: Date.now() + Math.random() };
  clients.push(client);

  console.log(`[SSE] Client connected. Total clients: ${clients.length}`);

  // Clean up on client disconnect
  res.on('close', () => {
    removeClient(client);
  });
}

/**
 * Remove an SSE client connection.
 * @param {{ res: import('express').Response, id: number }} client - Client object to remove
 */
function removeClient(client) {
  const index = clients.indexOf(client);
  if (index !== -1) {
    clients.splice(index, 1);
    console.log(`[SSE] Client disconnected. Total clients: ${clients.length}`);
  }
}

/**
 * Broadcast news update to all connected SSE clients.
 * @param {Array} articles - Array of new/updated news articles
 */
function broadcastNewsUpdate(articles) {
  if (clients.length === 0) {
    return;
  }

  const payload = JSON.stringify({
    type: 'news_update',
    articles,
    timestamp: new Date().toISOString(),
  });

  const message = `data: ${payload}\n\n`;

  let sentCount = 0;
  for (let i = clients.length - 1; i >= 0; i--) {
    try {
      clients[i].res.write(message);
      sentCount++;
    } catch (err) {
      console.error('[SSE] Failed to send to client, removing:', err.message);
      // Remove broken connections
      clients.splice(i, 1);
    }
  }

  if (sentCount > 0) {
    console.log(`[SSE] Broadcast news update to ${sentCount} client(s) (${articles.length} articles)`);
  }
}

/**
 * Send a heartbeat comment to all connected clients to keep connections alive.
 */
function sendHeartbeat() {
  if (clients.length === 0) {
    return;
  }

  const comment = `: heartbeat ${new Date().toISOString()}\n\n`;

  for (let i = clients.length - 1; i >= 0; i--) {
    try {
      clients[i].res.write(comment);
    } catch (err) {
      console.error('[SSE] Heartbeat failed, removing client:', err.message);
      clients.splice(i, 1);
    }
  }
}

/**
 * Start the heartbeat timer. Sends a keep-alive comment every 30 seconds.
 */
function startHeartbeat() {
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer);
  }

  heartbeatTimer = setInterval(() => {
    sendHeartbeat();
  }, 30 * 1000);

  console.log('[SSE] Heartbeat started (interval: 30s)');
}

/**
 * Stop the heartbeat timer.
 */
function stopHeartbeat() {
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
    console.log('[SSE] Heartbeat stopped');
  }
}

/**
 * Get the current number of connected SSE clients.
 * @returns {number}
 */
function getClientCount() {
  return clients.length;
}

/**
 * Close all SSE client connections (useful for graceful shutdown).
 */
function closeAll() {
  stopHeartbeat();

  for (const client of clients) {
    try {
      client.res.end();
    } catch (err) {
      // Ignore errors during shutdown
    }
  }

  clients.length = 0;
  console.log('[SSE] All connections closed');
}

module.exports = {
  addClient,
  removeClient,
  broadcastNewsUpdate,
  startHeartbeat,
  stopHeartbeat,
  getClientCount,
  closeAll,
};
