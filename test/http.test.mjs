import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {createServer} from 'node:net';

test('HTTP saves, images, and browser origin boundaries',async()=>{
  const reservation=createServer();await new Promise(r=>reservation.listen(0,'127.0.0.1',r));const port=reservation.address().port;await new Promise(r=>reservation.close(r));
  const dir=mkdtempSync(join(tmpdir(),'margin-http-'));
  const server=spawn(process.execPath,[resolve('server/index.mjs')],{env:{...process.env,PORT:String(port),MARGIN_DATA_DIR:dir,MARGIN_ORIGIN:`http://127.0.0.1:${port}`},stdio:['ignore','pipe','pipe']});
  try{
    await new Promise((resolve,reject)=>{const timeout=setTimeout(()=>reject(new Error('Server did not start')),10000);server.once('error',reject);server.once('exit',code=>reject(new Error(`Server exited ${code}`)));server.stdout.on('data',b=>{if(String(b).includes('Draftroom is ready')){clearTimeout(timeout);resolve();}});});
    const base=`http://127.0.0.1:${port}`;
    assert.equal((await fetch(`${base}/api/status`)).status,200);
    assert.equal((await fetch(`${base}/api/documents`,{headers:{Origin:'https://untrusted.example'}})).status,403);
    const list=await (await fetch(`${base}/api/documents`)).json();assert.equal(list.length,1);assert.equal(list[0].kind,'paper');
    const accessState=await (await fetch(`${base}/api/access`)).json();assert.equal(accessState.enabled,false);
    const grantResponse=await fetch(`${base}/api/access/tokens`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({label:'API test',role:'review',ttlHours:1,documentIds:[list[0].id]})});
    assert.equal(grantResponse.status,201);const issued=await grantResponse.json();assert.equal(issued.grant.role,'review');
    assert.ok(issued.grant.expiresAt-issued.grant.createdAt===3600000);
    const publicState=await (await fetch(`${base}/api/access`)).json();assert.ok(!JSON.stringify(publicState).includes(issued.token));
    const renewed=await (await fetch(`${base}/api/access/tokens/${issued.grant.id}/renew`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ttlHours:24})})).json();assert.notEqual(issued.token,renewed.token);
    assert.equal((await fetch(`${base}/api/access/tokens/${issued.grant.id}`,{method:'DELETE'})).status,200);
    const revoked=await (await fetch(`${base}/api/access`)).json();assert.equal(revoked.tokens[0].status,'revoked');
    const paper=await (await fetch(`${base}/api/documents/${list.find(d=>d.kind==='paper').id}`)).json();
    const put=await fetch(`${base}/api/documents/${paper.id}`,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({...paper,title:'Saved over HTTP'})});assert.equal(put.status,200);
    const stale=await fetch(`${base}/api/documents/${paper.id}`,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(paper)});assert.equal(stale.status,409);
    const image=await fetch(`${base}/api/images`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({data:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aX1sAAAAASUVORK5CYII='})});assert.equal(image.status,200);const {src}=await image.json();assert.equal((await fetch(base+src)).status,200);
    const fake=await fetch(`${base}/api/images`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({data:'data:image/png;base64,ZmFrZQ=='})});assert.equal(fake.status,400);
  }finally{server.kill();await new Promise(r=>server.once('close',r));rmSync(dir,{recursive:true,force:true});}
});
