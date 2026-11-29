// Run with NODE_EXTRA_CA_CERTS set to the server's public certificate when
// using the generated self-signed certificate. TLS verification stays enabled.
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
const url = new URL(process.env.MARGIN_MCP_URL || 'https://127.0.0.1:4311/mcp');
if (url.protocol !== 'https:') throw new Error('An HTTPS MCP URL is required');
if (!process.env.MARGIN_MCP_TOKEN_FILE) throw new Error('Set MARGIN_MCP_TOKEN_FILE to a current expiring token issued in local Access settings.');
const token = readFileSync(resolve(process.env.MARGIN_MCP_TOKEN_FILE), 'utf8').trim();
const client = new Client({ name: 'margin-remote-check', version: '0.1.0' });
try {
  await client.connect(new StreamableHTTPClientTransport(url, { requestInit: { headers: { Authorization: `Bearer ${token}` } } }));
  const tools = (await client.listTools()).tools.map(t => t.name);
  const result = await client.callTool({ name: 'list_documents', arguments: {} });
  if (result.isError) throw new Error('Document listing failed');
  console.log(JSON.stringify({ url: url.href, authenticated: true, tools, documentCount: JSON.parse(result.content[0].text).length, modifiedDocuments: false }, null, 2));
} finally { await client.close(); }
