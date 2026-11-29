import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';

export const dataDir = resolve(process.env.MARGIN_DATA_DIR || '.margin');
export const paragraph = text => ({ type: 'paragraph', content: text ? [{ type: 'text', text }] : [] });
export const plainDoc = text => ({ type: 'doc', content: text.split('\n').map(paragraph) });
const kinds = z.enum(['paper', 'note', 'result']);
export const documentInput = z.object({ title: z.string().trim().min(1).max(200), kind: kinds, content: z.object({ type: z.literal('doc'), content: z.array(z.any()) }) });
export const reviewInput = z.object({ documentId: z.string(), revision: z.number().int().positive(), quote: z.string().max(5000).default(''), body: z.string().trim().min(1).max(10000), author: z.string().trim().min(1).max(100).default('You'), verdict: z.enum(['comment', 'supported', 'contradicted', 'needs-evidence']).default('comment'), citations: z.array(z.object({ documentId: z.string(), revision: z.number().int().positive(), quote: z.string().min(1).max(5000) })).max(20).default([]) });
export function textOf(node) {
  if (node.type === 'text') return node.text || '';
  if (node.type === 'equation') return node.attrs?.latex || '';
  if (node.type === 'chart') return `${node.attrs?.caption || ''}\n${node.attrs?.csv || ''}`;
  if (node.type === 'image') return node.attrs?.alt || '';
  if (node.type === 'hardBreak') return '\n';
  return (node.content || []).map(textOf).join(['doc', 'bulletList', 'orderedList', 'listItem', 'blockquote'].includes(node.type) ? '\n' : '');
}
function validateContent(node, depth = 0) {
  const allowed = ['doc', 'paragraph', 'text', 'heading', 'bulletList', 'orderedList', 'listItem', 'blockquote', 'codeBlock', 'hardBreak', 'horizontalRule', 'equation', 'chart', 'image'];
  if (!node || depth > 30 || !allowed.includes(node.type)) throw new Error('Unsupported document structure');
  if (node.type === 'text' && typeof node.text !== 'string') throw new Error('Invalid text');
  if (node.type === 'image' && !/^\/assets\/local\/[a-f0-9-]+\.(png|jpg|webp|gif)$/.test(node.attrs?.src || '')) throw new Error('Images must be uploaded locally');
  for (const mark of node.marks || []) {
    if (!['bold','italic','strike','code','underline','link'].includes(mark.type)) throw new Error('Unsupported formatting');
    if (mark.type === 'link' && !/^https?:\/\//.test(mark.attrs?.href || '')) throw new Error('Only HTTP links are allowed');
  }
  for (const child of node.content || []) validateContent(child, depth + 1);
}
export function openStore(dir = dataDir) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(join(dir, 'margin.sqlite'));
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS documents(id TEXT PRIMARY KEY, title TEXT NOT NULL, kind TEXT NOT NULL, content TEXT NOT NULL, text TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 1, updated TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS reviews(id TEXT PRIMARY KEY, documentId TEXT NOT NULL, revision INTEGER NOT NULL, quote TEXT NOT NULL, body TEXT NOT NULL, author TEXT NOT NULL, verdict TEXT NOT NULL, citations TEXT NOT NULL, resolved INTEGER NOT NULL DEFAULT 0, created TEXT NOT NULL);`);
  const parse = row => row && ({ ...row, content: JSON.parse(row.content) });
  const get = id => { const doc = parse(db.prepare('SELECT * FROM documents WHERE id=?').get(id)); if (!doc) throw new Error('Document not found'); return doc; };
  const list = () => db.prepare('SELECT id,title,kind,revision,updated,substr(text,1,150) AS preview FROM documents ORDER BY updated DESC').all();
  function create(input) {
    const value = documentInput.parse(input); validateContent(value.content);
    const id = randomUUID();
    db.prepare('INSERT INTO documents VALUES(?,?,?,?,?,1,?)').run(id, value.title, value.kind, JSON.stringify(value.content), textOf(value.content), new Date().toISOString());
    return get(id);
  }
  function save(id, input) {
    const value = documentInput.extend({ revision: z.number().int().positive() }).parse(input); validateContent(value.content);
    const r = db.prepare('UPDATE documents SET title=?,kind=?,content=?,text=?,revision=revision+1,updated=? WHERE id=? AND revision=?').run(value.title, value.kind, JSON.stringify(value.content), textOf(value.content), new Date().toISOString(), id, value.revision);
    if (!r.changes) throw new Error('Document changed elsewhere. Reload before saving.');
    return get(id);
  }
  function addReview(input) {
    const v = reviewInput.parse(input), doc = get(v.documentId);
    if (doc.revision !== v.revision) throw new Error('Review is stale. Read the current document again.');
    if (v.quote && (!doc.text.includes(v.quote) || doc.text.indexOf(v.quote) !== doc.text.lastIndexOf(v.quote))) throw new Error('Quote must match exactly one passage. Include more context.');
    if (v.verdict !== 'comment' && !v.quote) throw new Error('A fact check must quote a claim.');
    if (['supported','contradicted'].includes(v.verdict) && !v.citations.length) throw new Error('This verdict requires local evidence.');
    for (const c of v.citations) {
      const evidence = get(c.documentId);
      if (evidence.kind === 'paper' || evidence.id === doc.id || evidence.revision !== c.revision || !evidence.text.includes(c.quote)) throw new Error('Citation must quote current local research evidence.');
    }
    const id = randomUUID();
    db.prepare('INSERT INTO reviews VALUES(?,?,?,?,?,?,?,?,0,?)').run(id,v.documentId,v.revision,v.quote,v.body,v.author,v.verdict,JSON.stringify(v.citations),new Date().toISOString());
    return { id, ...v };
  }
  const reviews = id => {
    const doc = get(id);
    return db.prepare('SELECT * FROM reviews WHERE documentId=? ORDER BY created DESC').all(id).map(r => {
      const citations = JSON.parse(r.citations);
      return { ...r, citations, stale: r.revision !== doc.revision, orphaned: !!r.quote && (!doc.text.includes(r.quote) || doc.text.indexOf(r.quote) !== doc.text.lastIndexOf(r.quote)), evidenceStale: citations.some(c => { try { return get(c.documentId).revision !== c.revision; } catch { return true; } }) };
    });
  };
  function search(query, limit = 8) {
    const words = [...new Set(query.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || [])].slice(0,80);
    return db.prepare("SELECT * FROM documents WHERE kind != 'paper'").all().map(parse).map(d => ({...d, score: words.reduce((n,w) => n + Number(d.text.toLowerCase().includes(w)), 0)})).filter(d => d.score > 0).sort((a,b) => b.score-a.score).slice(0,limit);
  }
  function addReviews(inputs) { db.exec('BEGIN IMMEDIATE'); try { const result = inputs.map(addReview); db.exec('COMMIT'); return result; } catch (e) { db.exec('ROLLBACK'); throw e; } }
  return { db, get, list, create, save, addReview: input => addReviews([input])[0], addReviews, reviews, search, resolve: (id, resolved) => db.prepare('UPDATE reviews SET resolved=? WHERE id=?').run(resolved ? 1 : 0, id), close: () => db.close() };
}
