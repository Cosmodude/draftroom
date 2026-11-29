import { Router } from 'express';
import { readFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { z } from 'zod';
import { openAccessStore, grantInput } from './remote-access.mjs';

export function accessRoutes(store, dataDir) {
  const configPath=resolve(process.env.MARGIN_MCP_CONFIG || join(dataDir,'remote/config.json'));
  const config=()=>existsSync(configPath)?JSON.parse(readFileSync(configPath,'utf8')):null;
  const access=openAccessStore(dataDir,{defaultNetworks:config()?.allowedClientCidrs});
  const router=Router();
  router.use((req,res,next)=>{
    const ip=(req.socket.remoteAddress || '').replace(/^::ffff:/,'');
    if(!['127.0.0.1','::1'].includes(ip))return res.status(403).json({error:'Access settings are available only on the local host'});
    res.set('Cache-Control','no-store');next();
  });
  const view=()=>({...access.settings(),tokens:access.grants(),configured:!!config(),endpoint:config()?.url || null});
  router.get('/',(req,res)=>res.json(view()));
  router.put('/',(req,res)=>{access.updateSettings(req.body);res.json(view());});
  router.post('/tokens',(req,res)=>{
    const input=grantInput.parse(req.body);
    for(const id of input.documentIds || [])store.get(id);
    res.status(201).json(access.issue(input));
  });
  router.post('/tokens/:id/renew',(req,res)=>{
    const {ttlHours}=z.object({ttlHours:z.number().int().min(1).max(720)}).strict().parse(req.body);
    res.json(access.renew(req.params.id,ttlHours));
  });
  router.delete('/tokens/:id',(req,res)=>{access.revoke(req.params.id);res.json(view());});
  router.get('/certificate',(req,res)=>{
    if(!config())throw new Error('Run npm run mcp:setup first');
    res.type('application/x-pem-file').attachment('margin-server-cert.pem').send(readFileSync(config().tlsCert));
  });
  return router;
}
