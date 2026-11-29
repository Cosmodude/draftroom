import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
import {openStore,plainDoc} from '../server/store.mjs';
test('MCP agent creates, edits, reads evidence, and comments with revision protection',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'margin-mcp-')),store=openStore(dir);
  const paper=store.create({title:'Draft',kind:'paper',content:plainDoc('The recorded value is 42.')});
  const evidence=store.create({title:'Measurements',kind:'result',content:plainDoc('The recorded value is 42.')});
  const client=new Client({name:'integration-test',version:'1'});
  try {
    await client.connect(new StdioClientTransport({command:process.execPath,args:[resolve('server/mcp.mjs')],env:{...process.env,MARGIN_DATA_DIR:dir},stderr:'pipe'}));
    const names=(await client.listTools()).tools.map(t=>t.name);
    assert.deepEqual(names.sort(),['add_comment','create_document','list_comments','list_documents','read_document','search_evidence','update_document']);
    const createdResult=await client.callTool({name:'create_document',arguments:{title:'Agent draft',kind:'paper',content:plainDoc('Abstract placeholder.')}});
    assert.ok(!createdResult.isError);
    const created=JSON.parse(createdResult.content[0].text);
    const content={type:'doc',content:[...created.content.content,{type:'equation',attrs:{latex:String.raw`F = ma`}}]};
    const updatedResult=await client.callTool({name:'update_document',arguments:{id:created.id,revision:created.revision,title:created.title,kind:created.kind,content}});
    assert.ok(!updatedResult.isError);
    const updated=JSON.parse(updatedResult.content[0].text);
    assert.equal(updated.revision,2);
    assert.equal(store.get(created.id).content.content.at(-1).attrs.latex,'F = ma');
    const conflict=await client.callTool({name:'update_document',arguments:{id:created.id,revision:1,title:'Stale',kind:'paper',content:plainDoc('Must not overwrite')}});
    assert.equal(conflict.isError,true);
    assert.deepEqual(store.get(created.id),updated);
    const result=await client.callTool({name:'read_document',arguments:{id:paper.id}});
    assert.equal(JSON.parse(result.content[0].text).revision,1);
    const comment=await client.callTool({name:'add_comment',arguments:{documentId:paper.id,revision:1,quote:paper.text,body:'Matches the measurement.',author:'Local reviewer',verdict:'supported',citations:[{documentId:evidence.id,revision:1,quote:evidence.text}]}});
    assert.ok(!comment.isError); assert.equal(store.reviews(paper.id).length,1);assert.deepEqual(store.get(paper.id),paper);
  } finally {await client.close();store.close();rmSync(dir,{recursive:true,force:true});}
});
