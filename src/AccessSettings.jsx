import React,{useState,useEffect} from 'react';
import {Shield,KeyRound,Copy,Check} from 'lucide-react';

async function request(path='',method='GET',value) {
  const response=await fetch(`/api/access${path}`,{method,headers:{'Content-Type':'application/json'},body:value===undefined?undefined:JSON.stringify(value)});
  const data=await response.json();if(!response.ok)throw new Error(data.error || 'Access settings request failed');return data;
}
const roles={read:'Read only',review:'Read & comment',write:'Author (create & edit)'};
const durations=[[1,'1 hour'],[8,'8 hours'],[24,'24 hours'],[168,'7 days'],[720,'30 days']];
export default function AccessSettings({documents}) {
  const [data,setData]=useState(null),[enabled,setEnabled]=useState(false),[networks,setNetworks]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
  const [label,setLabel]=useState(''),[role,setRole]=useState('review'),[ttlHours,setTtlHours]=useState(24),[scope,setScope]=useState('selected'),[selected,setSelected]=useState([]),[issued,setIssued]=useState(null),[copied,setCopied]=useState(false);
  useEffect(()=>{let live=true;request().then(d=>{if(!live)return;setData(d);setEnabled(d.enabled);setNetworks(d.allowedClientCidrs.join('\n'));}).catch(e=>live&&setError(e.message));const timer=setInterval(()=>request().then(d=>live&&setData(d)).catch(()=>{}),30000);return()=>{live=false;clearInterval(timer);};},[]);
  async function action(fn){setBusy(true);setError('');setMessage('');try{await fn();setData(await request());}catch(e){setError(e.message);}finally{setBusy(false);}}
  function showToken(result){setIssued(result);setCopied(false);}
  return <section className="access-settings" aria-label="Remote agent access">
    <h3><Shield size={17}/>Remote agent access</h3>
    <p>Control which agents can reach your papers. The editor and these settings stay local.</p>
    {error&&<p role="alert" className="access-error">{error}</p>}
    {message&&<p role="status" className="access-message">{message}</p>}
    {!data?<p>Loading access settings…</p>:<>
      <div className="access-state"><strong>{data.enabled?'Remote requests allowed':'Remote requests blocked'}</strong><span>This is an access gate, not listener status.</span></div>
      <label className="access-checkbox"><input type="checkbox" checked={enabled} onChange={e=>setEnabled(e.target.checked)}/>Allow remote agent requests</label>
      <p className="muted">Only takes effect when the separate HTTPS MCP service is running. Disabling this blocks new remote requests immediately.</p>
      <label className="field-label">Allowed computers or networks<textarea aria-label="Allowed computers or networks" value={networks} onChange={e=>setNetworks(e.target.value)} placeholder="192.168.0.42/32" rows={3}/></label>
      <p className="muted">One IP/CIDR per line. Use /32 for one IPv4 computer, /24 for a subnet. The token is also required.</p>
      <button className="secondary" disabled={busy} onClick={()=>action(async()=>{await request('','PUT',{enabled,allowedClientCidrs:networks.split('\n').map(s=>s.trim()).filter(Boolean)});setMessage('Access settings saved.');})}>Save access settings</button>
      {data.configured?<div className="endpoint"><code>{data.endpoint}</code><a href="/api/access/certificate" download>Download public certificate</a></div>:<p className="muted">HTTPS listener not configured. Run <code>npm run mcp:setup</code> first.</p>}
      <h3><KeyRound size={17}/>Expiring agent tokens</h3>
      <p>Tokens expire after the chosen lifetime. Renewal must happen here on this computer; it creates a new secret and invalidates the old one. No permanent refresh token is issued.</p>
      <div className="token-form">
        <label className="field-label">Agent name<input aria-label="Agent name" value={label} onChange={e=>setLabel(e.target.value)} placeholder="Lab workstation" maxLength={80}/></label>
        <div className="access-columns"><label className="field-label">Permissions<select aria-label="Token permissions" value={role} onChange={e=>setRole(e.target.value)}>{Object.entries(roles).map(([value,name])=><option key={value} value={value}>{name}</option>)}</select></label><label className="field-label">Valid for<select aria-label="Token lifetime" value={ttlHours} onChange={e=>setTtlHours(Number(e.target.value))}>{durations.map(([v,name])=><option key={v} value={v}>{name}</option>)}</select></label></div>
        <label className="field-label">Document access<select aria-label="Document access" value={scope} onChange={e=>setScope(e.target.value)}><option value="selected">Selected documents only</option><option value="all">All current and future documents</option></select></label>
        {scope==='selected'&&<div className="document-permissions">{documents.map(doc=><label className="access-checkbox" key={doc.id}><input type="checkbox" checked={selected.includes(doc.id)} onChange={e=>setSelected(ids=>e.target.checked?[...ids,doc.id]:ids.filter(id=>id!==doc.id))}/><span>{doc.title}<small>{doc.kind}</small></span></label>)}</div>}
        <p className="muted">The agent accesses research notes through its own tools. Author access can edit selected documents; creating new ones requires all-document access. Existing comments belong to their paper; restricted citation links are omitted.</p>
        <button className="secondary" disabled={busy||!label.trim()||(scope==='selected'&&!selected.length)} onClick={()=>action(async()=>{showToken(await request('/tokens','POST',{label,role,ttlHours,documentIds:scope==='all'?null:selected}));setLabel('');})}>Create expiring token</button>
      </div>
      {issued&&<div className="issued-token" role="status"><strong>Save this token now</strong><p>It is shown only until you close these settings. Expires {new Date(issued.grant.expiresAt).toLocaleString()}.</p><input type="password" aria-label="New access token" readOnly value={issued.token}/><button className="secondary" onClick={async()=>{try{await navigator.clipboard.writeText(issued.token);setCopied(true);}catch{setError('Copy failed. Select the token field and copy it manually.');}}}>{copied?<Check size={14}/>:<Copy size={14}/>} {copied?'Copied':'Copy token'}</button><button onClick={()=>setIssued(null)}>Dismiss secret</button></div>}
      <div className="grant-list">{data.tokens.length===0?<p className="muted">No agent tokens yet.</p>:data.tokens.map(grant=><article className="grant-card" key={grant.id}><header><strong>{grant.label}</strong><span className={`grant-status ${grant.status}`}>{grant.status}</span></header><p>{roles[grant.role]} · {grant.documentIds===null?'All documents':`${grant.documentIds.length} selected documents`}</p><p>Expires {new Date(grant.expiresAt).toLocaleString()}</p>{grant.status!=='revoked'&&<div className="grant-actions"><button className="secondary" disabled={busy} onClick={()=>action(async()=>showToken(await request(`/tokens/${grant.id}/renew`,'POST',{ttlHours})))}>Renew for {durations.find(([v])=>v===ttlHours)[1]}</button><button className="revoke" disabled={busy} onClick={()=>action(async()=>{await request(`/tokens/${grant.id}`,'DELETE');if(issued?.grant.id===grant.id)setIssued(null);setMessage('Token revoked.');})}>Revoke</button></div>}</article>)}</div>
      <p className="muted">Restrictions apply to remote HTTPS MCP. Locally launched stdio agents retain local authoring access. Requests already executing may finish after revocation or expiry.</p>
    </>}
  </section>;
}
