import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { createServer as createNetServer } from 'node:net';
import { request as httpsRequest } from 'node:https';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { createMcpHttpApp } from '../server/mcp-http-app.mjs';
import { openAccessStore, networkList } from '../server/remote-access.mjs';
import { openStore, plainDoc } from '../server/store.mjs';

async function freePort() {
  const server = createNetServer();
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  await new Promise(r => server.close(r));
  return port;
}
// A test-only fetch adapter using the explicit test certificate as a trust root.
// Hostname verification remains enabled. No rejectUnauthorized:false or -k.
function trustedFetch(ca) {
  return async (input, init) => {
    const request = new Request(input, init);
    const bytes = ['GET','HEAD'].includes(request.method) ? undefined : Buffer.from(await request.arrayBuffer());
    return new Promise((resolve, reject) => {
      const req = httpsRequest(request.url, { method: request.method, headers: Object.fromEntries(request.headers), ca, servername: 'localhost', signal: request.signal }, res => {
        const chunks = [];
        res.on('data', chunk => chunks.push(chunk));
        res.on('error', reject);
        res.on('end', () => resolve(new Response([204,304].includes(res.statusCode) ? null : Buffer.concat(chunks), { status: res.statusCode, headers: res.headers })));
      });
      req.on('error', reject);
      req.end(bytes);
    });
  };
}

test('remote MCP requires explicit hosts and valid client networks', () => {
  assert.throws(() => createMcpHttpApp({ allowedHosts:['*'] }),/hosts/);
  assert.throws(() => networkList(['0.0.0.0/0']),/network/);
  assert.throws(() => networkList(['not-an-ip/24']),/network/);
});

test('HTTPS MCP authenticates each request, isolates editor routes, and supports concurrent authoring clients', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'margin-remote-'));
  const port = await freePort();
  const env = { ...process.env, MARGIN_DATA_DIR: dir, MARGIN_MCP_NAME: 'localhost', MARGIN_MCP_PORT: String(port) };
  execFileSync(process.execPath, ['scripts/setup-remote-mcp.mjs'], { env, stdio: 'pipe' });
  const access=openAccessStore(dir);
  access.updateSettings({enabled:true,allowedClientCidrs:['127.0.0.1/32']});
  const issued=access.issue({label:'Test author',role:'write',ttlHours:24,documentIds:null});
  const token=issued.token;
  const ca = readFileSync(join(dir,'remote/server-cert.pem'));
  const fetch = trustedFetch(ca);
  const url = new URL(`https://127.0.0.1:${port}/mcp`);
  const processServer = spawn(process.execPath, ['server/mcp-http.mjs'], { env, stdio: ['ignore','pipe','pipe'] });
  const clients = [];
  const store = openStore(dir);
  try {
    await new Promise((resolve,reject) => {
      const timeout = setTimeout(() => reject(new Error('HTTPS MCP did not start')), 10000);
      processServer.once('error', reject);
      processServer.once('exit', code => reject(new Error(`HTTPS MCP exited ${code}`)));
      processServer.stdout.on('data', b => { if (String(b).includes('Authenticated MCP is ready')) { clearTimeout(timeout); resolve(); } });
    });
    const headers = { Authorization: `Bearer ${token}`, Accept: 'application/json, text/event-stream', 'Content-Type': 'application/json' };
    const rpc = { jsonrpc:'2.0', id:1, method:'tools/list' };
    const post = (extra = {}, requestBody = rpc) => fetch(url, { method: 'POST', headers: { ...headers, ...extra }, body: JSON.stringify(requestBody) });
    assert.equal((await fetch(url, { method:'POST' })).status, 401);
    assert.equal((await post({ Authorization: `Bearer ${randomBytes(32).toString('base64url')}` })).status, 401);
    assert.equal((await post({ Origin: 'https://attacker.example' })).status, 403);
    assert.equal((await post({ Host: 'attacker.example' })).status, 403);
    assert.equal((await fetch(`${url.origin}/api/documents`, { headers })).status, 404);
    assert.equal((await fetch(`${url.origin}/api/access`, { headers })).status, 404);
    assert.equal((await fetch(`${url.origin}/api/access/tokens`, { method:'POST', headers, body:'{}' })).status, 404);
    assert.equal((await fetch(`${url.origin}/`, { headers })).status, 404);
    assert.equal((await fetch(`${url.origin}/assets/local/a.png`, { headers })).status, 404);
    assert.equal((await fetch(url, { method:'GET', headers })).status, 405);
    assert.equal((await fetch(url, { method:'DELETE', headers })).status, 405);
    assert.equal((await fetch(url, { method:'POST', headers, body:'{' })).status, 400);
    assert.equal((await post({}, { ...rpc, extra: 'x'.repeat(2*1024*1024) })).status, 413);
    // TLS must reject an untrusted certificate, even with the correct token.
    await assert.rejects(globalThis.fetch(url, { headers }));

    for (let i = 0; i < 2; i++) {
      const client = new Client({ name:`remote-client-${i}`, version:'1' });
      clients.push(client);
      await client.connect(new StreamableHTTPClientTransport(url, { requestInit: { headers: { Authorization:`Bearer ${token}` } }, fetch }));
    }
    const listed = await clients[0].listTools();
    assert.equal(listed.tools.length, 7);
    const results = await Promise.all(clients.map((client, i) => client.callTool({ name:'create_document', arguments:{title:`Remote paper ${i}`,kind:'paper',content:plainDoc(`Draft ${i}`)} })));
    const drafts = results.map(r => JSON.parse(r.content[0].text));
    assert.notEqual(drafts[0].id, drafts[1].id);
    assert.equal(drafts[0].title,'Remote paper 0');
    assert.equal(drafts[1].title,'Remote paper 1');
    const edit = await clients[0].callTool({ name:'update_document', arguments:{...drafts[0],content:plainDoc('Edited through authenticated HTTPS')} });
    assert.ok(!edit.isError);
    assert.equal(store.get(drafts[0].id).revision, 2);
    const conflict = await clients[1].callTool({ name:'update_document', arguments:drafts[0] });
    assert.equal(conflict.isError,true);
    const comment = await clients[1].callTool({ name:'add_comment', arguments:{documentId:drafts[0].id,revision:2,quote:'Edited through authenticated HTTPS',body:'Remote review',author:'Remote test'} });
    assert.ok(!comment.isError);
    assert.equal(store.reviews(drafts[0].id).length,1);
    const read = await clients[0].callTool({ name:'read_document', arguments:{id:drafts[0].id} });
    assert.equal(JSON.parse(read.content[0].text).text,'Edited through authenticated HTTPS');
    // Rotation is read from disk on every request, without server restart.
    const newToken=access.renew(issued.grant.id,1).token;
    assert.equal((await post()).status,401);
    assert.equal((await post({ Authorization:`Bearer ${newToken}` })).status,200);
    access.revoke(issued.grant.id);
    assert.equal((await post({ Authorization:`Bearer ${newToken}` })).status,401);
    access.updateSettings({enabled:false,allowedClientCidrs:['127.0.0.1/32']});
    assert.equal((await post()).status,403);
  } finally {
    await Promise.all(clients.map(client => client.close()));
    processServer.kill();
    await new Promise(r => processServer.once('close',r));
    store.close(); access.close();
    rmSync(dir,{recursive:true,force:true});
  }
});

test('remote MCP rejects clients outside its configured network even with a valid token', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'margin-network-'));
  const store = openStore(dir);
  const access=openAccessStore(dir);
  access.updateSettings({enabled:true,allowedClientCidrs:['192.0.2.0/24']});
  const {token}=access.issue({label:'Network test'});
  const app=createMcpHttpApp({store,access,allowedHosts:['localhost']});
  const listener = app.listen(0, '127.0.0.1');
  try {
    await new Promise(r => listener.once('listening',r));
    const result = await fetch(`http://127.0.0.1:${listener.address().port}/mcp`, { method:'POST', headers:{Authorization:`Bearer ${token}`,Host:'localhost','X-Forwarded-For':'192.0.2.10'} });
    assert.equal(result.status,403);
    assert.equal((await result.json()).error,'Client network is not allowed');
  } finally { await new Promise(r => listener.close(r)); store.close(); access.close(); rmSync(dir,{recursive:true,force:true}); }
});
