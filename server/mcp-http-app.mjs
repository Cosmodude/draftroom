import express from 'express';
import { BlockList, isIP } from 'node:net';
import { createHash, timingSafeEqual } from 'node:crypto';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { createMcpServer } from './mcp-tools.mjs';

const digest = value => createHash('sha256').update(value).digest();
export function validateToken(token) {
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43,256}$/.test(token)) {
    throw new Error('MCP token must be 43–256 base64url characters. Run npm run mcp:setup.');
  }
  return token;
}

// A separate app: deliberately no editor, files, or /api routes here.
export function createMcpHttpApp({ store, getToken, allowedHosts, allowedOrigins = [], allowedClientCidrs = ['127.0.0.1/32'] }) {
  if (!allowedHosts?.length || allowedHosts.includes('*')) throw new Error('Explicit MCP hosts are required');
  if (allowedOrigins.includes('*')) throw new Error('Wildcard MCP origins are not allowed');
  validateToken(getToken());
  const hosts = new Set(allowedHosts.map(h => h.toLowerCase()));
  const origins = new Set(allowedOrigins);
  const clients = new BlockList();
  if (!allowedClientCidrs.length) throw new Error('At least one client network is required');
  for (const cidr of allowedClientCidrs) {
    const [address, prefix] = cidr.split('/');
    const family = isIP(address);
    const bits = Number(prefix);
    if (!family || prefix === undefined || !Number.isInteger(bits) || bits < 1 || bits > (family === 4 ? 32 : 128)) throw new Error('Invalid client network');
    clients.addSubnet(address, bits, family === 4 ? 'ipv4' : 'ipv6');
  }
  const app = express();
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    const address = (req.socket.remoteAddress || '').replace(/^::ffff:/, '');
    if (!clients.check(address, isIP(address) === 6 ? 'ipv6' : 'ipv4')) return res.status(403).json({ error: 'Client network is not allowed' });
    res.set('X-Content-Type-Options', 'nosniff');
    if (!hosts.has((req.headers.host || '').toLowerCase())) return res.status(403).json({ error: 'Unrecognized MCP host' });
    if (req.headers.origin && !origins.has(req.headers.origin)) return res.status(403).json({ error: 'Origin is not allowed' });
    // No browser CORS is enabled. This listener is for native agent clients.
    next();
  });
  app.all('/mcp', (req, res, next) => {
    const match = /^Bearer ([A-Za-z0-9_-]{43,256})$/.exec(req.headers.authorization || '');
    let expected;
    try { expected = validateToken(getToken()); }
    catch { return res.status(503).json({ error: 'MCP authentication is unavailable' }); }
    if (!match || !timingSafeEqual(digest(match[1]), digest(expected))) {
      res.set('WWW-Authenticate', 'Bearer realm="margin-mcp"');
      return res.status(401).json({ error: 'A valid MCP bearer token is required' });
    }
    next();
  });
  app.post('/mcp', express.json({ limit: '2mb' }), async (req, res) => {
    // Each request owns its server and transport. Never share transport state
    // across clients. The store is shared; writes have revision checks.
    const server = createMcpServer(store);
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
