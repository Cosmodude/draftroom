import { createServer } from 'node:https';
import { readFileSync, statSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { dataDir, openStore } from './store.mjs';
import { createMcpHttpApp } from './mcp-http-app.mjs';

const configPath = resolve(process.env.MARGIN_MCP_CONFIG || join(dataDir, 'remote/config.json'));
let config;
try { config = JSON.parse(readFileSync(configPath, 'utf8')); }
catch { throw new Error(`Remote MCP is not configured. Run npm run mcp:setup first. Expected ${configPath}`); }
const tokenFile = resolve(config.tokenFile);
const getToken = () => {
  const mode = statSync(tokenFile).mode;
  if (process.platform !== 'win32' && (mode & 0o077)) throw new Error('MCP token file must be readable only by its owner (chmod 600)');
  return readFileSync(tokenFile, 'utf8').trim();
};
if (!Number.isInteger(config.port) || config.port < 1 || config.port > 65535) throw new Error('Invalid MCP port');
// TLS is mandatory: no plaintext switch and no reliance on forwarded headers.
const tls = { key: readFileSync(config.tlsKey), cert: readFileSync(config.tlsCert), minVersion: 'TLSv1.2' };
const store = openStore();
const app = createMcpHttpApp({ store, getToken, allowedHosts: config.allowedHosts, allowedOrigins: config.allowedOrigins || [], allowedClientCidrs: config.allowedClientCidrs });
const server = createServer(tls, app);
server.requestTimeout = 30000;
server.headersTimeout = 10000;
server.keepAliveTimeout = 5000;
server.on('error', err => { console.error(`Remote MCP could not start: ${err.code || err.message}`); store.close(); process.exitCode = 1; });
server.listen(config.port, config.listenHost || '0.0.0.0', () => {
  console.log(`Authenticated MCP is ready at ${config.url}`);
  console.log('HTTPS + bearer token required. The editor is not served on this listener.');
});
let stopping = false;
function stop() {
  if (stopping) return; stopping = true;
  server.close(() => { store.close(); process.exit(0); });
  server.closeIdleConnections();
  setTimeout(() => { server.closeAllConnections(); }, 3000).unref();
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
