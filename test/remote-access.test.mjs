import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync,rmSync,readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { openAccessStore } from '../server/remote-access.mjs';
import { openStore,plainDoc } from '../server/store.mjs';
import { createMcpHttpApp } from '../server/mcp-http-app.mjs';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
function fixture(t){
  const dir=mkdtempSync(join(tmpdir(),'margin-access-'));let clock=10000000;
  const access=openAccessStore(dir,{now:()=>clock});
  t.after(()=>{access.close();rmSync(dir,{recursive:true,force:true});});
  return {dir,access,now:()=>clock,advance:ms=>clock+=ms};
}
test('tokens expire, renewal replaces the secret, revocation and disable take effect immediately',t=>{
  const {access,advance,dir}=fixture(t);
  const issued=access.issue({label:'Research workstation',ttlHours:1});
  assert.equal(access.verify(issued.token),null,'default gate is disabled');
  access.updateSettings({enabled:true,allowedClientCidrs:['127.0.0.1/32']});
  assert.equal(access.verify(issued.token).role,'review');
  advance(3600000);
  assert.equal(access.verify(issued.token),null);
  assert.equal(access.grants()[0].status,'expired');
  const fresh=access.renew(issued.grant.id,24);
  assert.equal(access.verify(issued.token),null);
  assert.equal(access.verify(fresh.token).id,issued.grant.id);
  assert.throws(()=>access.renew(fresh.grant.id,0));
  assert.ok(access.verify(fresh.token),'failed renewal must leave the current grant intact');
  assert.ok(!JSON.stringify(access.grants()).includes(fresh.token));
  assert.ok(!readFileSync(join(dir,'access.sqlite')).includes(Buffer.from(fresh.token)));
  access.revoke(fresh.grant.id);
  assert.equal(access.verify(fresh.token),null);
  assert.throws(()=>access.renew(fresh.grant.id,24),/revoked/);
  assert.throws(()=>access.issue({label:'Forever',ttlHours:0}));
  assert.throws(()=>access.issue({label:'Forever',ttlHours:721}));
});
test('settings changes are shared between editor and MCP processes without restart',t=>{
  const {access,dir,now}=fixture(t),other=openAccessStore(dir,{now});
  t.after(()=>other.close());
  const {token}=access.issue({label:'Agent'});
  access.updateSettings({enabled:true,allowedClientCidrs:['192.168.0.42/32']});
  assert.ok(other.verify(token));
  other.updateSettings({enabled:false,allowedClientCidrs:['192.168.0.42/32']});
  assert.equal(access.verify(token),null);
});
test('HTTP MCP enforces role/document scope and expiration even on an established client',async t=>{
  const {access,dir,advance}=fixture(t),store=openStore(dir);t.after(()=>store.close());
  const paper=store.create({title:'Allowed',kind:'paper',content:plainDoc('A claim to review.')});
  const hidden=store.create({title:'Private',kind:'note',content:plainDoc('Secret measurement.')});
  access.updateSettings({enabled:true,allowedClientCidrs:['127.0.0.1/32']});
  const grant=access.issue({label:'Reviewer',role:'review',ttlHours:1,documentIds:[paper.id]});
  const reader=access.issue({label:'Reader',role:'read',ttlHours:1,documentIds:null});
  const scopedAuthor=access.issue({label:'Editor',role:'write',ttlHours:1,documentIds:[paper.id]});
  const reservation=createServer();await new Promise(r=>reservation.listen(0,'127.0.0.1',r));const port=reservation.address().port;await new Promise(r=>reservation.close(r));
  const app=createMcpHttpApp({store,access,allowedHosts:[`127.0.0.1:${port}`]});
  const listener=app.listen(port,'127.0.0.1');await new Promise(r=>listener.once('listening',r));
  const clients=[];
  async function connect(token){const c=new Client({name:'scope-test',version:'1'});clients.push(c);await c.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${listener.address().port}/mcp`),{requestInit:{headers:{Authorization:`Bearer ${token}`,Host:'localhost'}}}));return c;}
  try{
    const c=await connect(grant.token);
    assert.deepEqual((await c.listTools()).tools.map(t=>t.name).sort(),['add_comment','list_comments','list_documents','read_document','search_evidence']);
    const listed=await c.callTool({name:'list_documents',arguments:{}});assert.equal(JSON.parse(listed.content[0].text).length,1);
    assert.equal((await c.callTool({name:'read_document',arguments:{id:hidden.id}})).isError,true);
    const search=await c.callTool({name:'search_evidence',arguments:{query:'Secret'}});assert.deepEqual(JSON.parse(search.content[0].text),[]);
    assert.equal((await c.callTool({name:'update_document',arguments:paper})).isError,true);
    assert.ok(!(await c.callTool({name:'add_comment',arguments:{documentId:paper.id,revision:1,quote:paper.text,body:'Needs more evidence.'}})).isError);
    assert.equal((await c.callTool({name:'add_comment',arguments:{documentId:paper.id,revision:1,quote:paper.text,body:'Hidden citation',verdict:'supported',citations:[{documentId:hidden.id,revision:1,quote:hidden.text}]}})).isError,true);
    const r=await connect(reader.token);
    assert.ok(!(await r.listTools()).tools.some(t=>t.name==='add_comment'));
    assert.equal((await r.callTool({name:'add_comment',arguments:{documentId:paper.id,revision:1,body:'Forbidden'}})).isError,true);
    const a=await connect(scopedAuthor.token);
    assert.ok(!(await a.listTools()).tools.some(t=>t.name==='create_document'));
    assert.equal((await a.callTool({name:'update_document',arguments:{...hidden,title:'Forbidden'}})).isError,true);
    assert.ok(!(await a.callTool({name:'update_document',arguments:{...paper,title:'Permitted edit'}})).isError);
    advance(3600000);
    await assert.rejects(c.listTools(),/401|Unauthorized|expired/);
    assert.equal(store.get(hidden.id).title,'Private');
  }finally{await Promise.all(clients.map(c=>c.close()));await new Promise(r=>listener.close(r));}
});
