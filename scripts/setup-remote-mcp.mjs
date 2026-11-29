import { X509Certificate } from 'node:crypto';
import { mkdirSync, existsSync, readFileSync, writeFileSync, chmodSync, renameSync } from 'node:fs';
import { networkInterfaces, hostname } from 'node:os';
import { resolve, join } from 'node:path';
import { openAccessStore } from '../server/remote-access.mjs';
import { execFileSync } from 'node:child_process';

const dataDir = resolve(process.env.MARGIN_DATA_DIR || '.margin');
const dir = join(dataDir, 'remote');
mkdirSync(dir, { recursive: true, mode: 0o700 });
chmodSync(dir, 0o700);
if (process.argv.includes('--rotate-token')) throw new Error('Renew individual tokens in local Access settings. Legacy permanent tokens are no longer accepted.');
const configPath = join(dir, 'config.json');
if (existsSync(configPath) && !process.argv.includes('--renew-cert')) {
  const config = JSON.parse(readFileSync(configPath, 'utf8'));
  const access = openAccessStore(dataDir,{defaultNetworks:config.allowedClientCidrs}); access.close();
  console.log(`Configured endpoint: ${config.url}\nCertificate: ${config.tlsCert}`);
  console.log('Access settings preserved. Create expiring tokens in the local editor.');
  process.exit(0);
}
const ips = [...new Set(Object.entries(networkInterfaces()).filter(([name]) => !/^(utun|awdl|llw)/.test(name)).flatMap(([,addresses]) => addresses).filter(a => !a.internal && a.family === 'IPv4').map(a => a.address))];
const host = process.env.MARGIN_MCP_NAME || ips[0] || 'localhost';
if (!/^[a-zA-Z0-9.-]+$/.test(host)) throw new Error('MARGIN_MCP_NAME must be a DNS name or IPv4 address');
const names = [...new Set(['localhost', hostname(), host])].filter(n => /^[a-zA-Z0-9.-]+$/.test(n) && !/^\d+\.\d+\.\d+\.\d+$/.test(n));
const addresses = [...new Set(['127.0.0.1', ...ips, ...(/^\d+\.\d+\.\d+\.\d+$/.test(host) ? [host] : [])])];
const port = Number(process.env.MARGIN_MCP_PORT || 4311);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid MCP port');
const tlsKey = join(dir, 'server-key.pem');
const tlsCert = join(dir, 'server-cert.pem');
const previousUmask = process.umask(0o077);
try {
  execFileSync('openssl', ['req','-x509','-newkey','rsa:3072','-sha256','-nodes','-keyout',tlsKey,'-out',tlsCert,'-days','365','-subj','/CN=Draftroom MCP','-addext',`subjectAltName=${[...names.map(n=>`DNS:${n}`),...addresses.map(a=>`IP:${a}`)].join(',')}`,'-addext','extendedKeyUsage=serverAuth'], { stdio: ['ignore','pipe','pipe'] });
} finally { process.umask(previousUmask); }
chmodSync(tlsKey, 0o600);
// The certificate is public; never copy server-key.pem to a client.
chmodSync(tlsCert, 0o644);
const localNetworks = Object.values(networkInterfaces()).flat().filter(a => !a.internal && a.family === 'IPv4' && addresses.includes(a.address)).map(a => a.cidr);
const config = { allowedClientCidrs: ['127.0.0.1/32', ...new Set(localNetworks)], listenHost: '0.0.0.0', port, url: `https://${host}:${port}/mcp`, allowedHosts: [...names,...addresses].map(h=>`${h}:${port}`), allowedOrigins: [], tlsKey, tlsCert };
writeFileSync(configPath, JSON.stringify(config, null, 2) + '\n', { mode: 0o600 });
const access = openAccessStore(dataDir,{defaultNetworks:config.allowedClientCidrs}); access.close();
console.log(`Configured endpoint: ${config.url}\nPublic certificate: ${tlsCert}\nCertificate SHA-256: ${new X509Certificate(readFileSync(tlsCert)).fingerprint256}\nStart: npm run mcp:http`);
