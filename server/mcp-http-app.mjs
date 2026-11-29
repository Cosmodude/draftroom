import express from 'express';
import { isIP } from 'node:net';
import { networkList } from './remote-access.mjs';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { createMcpServer } from './mcp-tools.mjs';

// A separate app: deliberately no editor, files, or /api routes here.
export function createMcpHttpApp({ store, access, allowedHosts, allowedOrigins = [] }) {
  if (!allowedHosts?.length || allowedHosts.includes('*')) throw new Error('Explicit MCP hosts are required');
  if (allowedOrigins.includes('*')) throw new Error('Wildcard MCP origins are not allowed');
  networkList(access.settings().allowedClientCidrs);
  const hosts = new Set(allowedHosts.map(h => h.toLowerCase()));
  const origins = new Set(allowedOrigins);
  const app = express();
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    const address = (req.socket.remoteAddress || '').replace(/^::ffff:/, '');
    let settings;
    try { settings = access.settings(); } catch { return res.status(503).json({error:'Access settings unavailable'}); }
    if (!settings.enabled) return res.status(403).json({error:'Remote access is disabled'});
    const clients = networkList(settings.allowedClientCidrs);
    if (!clients.check(address, isIP(address) === 6 ? 'ipv6' : 'ipv4')) return res.status(403).json({ error: 'Client network is not allowed' });
    res.set('X-Content-Type-Options', 'nosniff');
    if (!hosts.has((req.headers.host || '').toLowerCase())) return res.status(403).json({ error: 'Unrecognized MCP host' });
    if (req.headers.origin && !origins.has(req.headers.origin)) return res.status(403).json({ error: 'Origin is not allowed' });
    // No browser CORS is enabled. This listener is for native agent clients.
    next();
  });
  app.all('/mcp', (req, res, next) => {
    const match = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(req.headers.authorization || '');
    let policy;
    try { policy = match && access.verify(match[1]); }
    catch { return res.status(503).json({ error: 'MCP authentication is unavailable' }); }
    if (!policy) {
      res.set('WWW-Authenticate', 'Bearer realm="margin-mcp", error="invalid_token"');
      return res.status(401).json({ error: 'Token is invalid, expired, or revoked. Renew from local access settings.' });
    }
    res.locals.policy = policy;
    res.locals.getPolicy = () => access.verify(match[1]);
    next();
  });
  app.post('/mcp', express.json({ limit: '2mb' }), async (req, res) => {
    // Each request owns its server and transport. Never share transport state
    // across clients. The store is shared; writes have revision checks.
    const server = createMcpServer(store, { policy:res.locals.policy, getPolicy:res.locals.getPolicy });
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    res.on('close', () => { void server.close().catch(() => {}); });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch {
      if (!res.headersSent) res.status(500).json({ jsonrpc: '2.0', id: null, error: { code: -32603, message: 'MCP request failed' } });
    }
  });
  app.all('/mcp', (req, res) => {
    res.set('Allow', 'POST');
    res.status(405).json({ jsonrpc: '2.0', id: null, error: { code: -32000, message: 'Stateless MCP supports POST only' } });
  });
  app.use((req, res) => res.status(404).json({ error: 'Not found' }));
  app.use((err, req, res, next) => {
    res.status(err.type === 'entity.too.large' ? 413 : 400).json({ error: 'Invalid MCP request body' });
  });
  return app;
}
