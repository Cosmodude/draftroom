import { DatabaseSync } from 'node:sqlite';
import { randomBytes, randomUUID, createHash } from 'node:crypto';
import { BlockList, isIP } from 'node:net';
import { mkdirSync, chmodSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';

export const grantInput = z.object({
  label: z.string().trim().min(1).max(80),
  role: z.enum(['read', 'review', 'write']).default('review'),
  ttlHours: z.number().int().min(1).max(720).default(24),
  documentIds: z.array(z.string().min(1)).min(1).max(1000).nullable().default(null),
}).strict();
export function networkList(cidrs) {
  if (!Array.isArray(cidrs) || !cidrs.length || cidrs.length > 50) throw new Error('Specify 1–50 allowed networks');
  const list = new BlockList();
  for (const cidr of cidrs) {
    if (typeof cidr !== 'string') throw new Error('Invalid client network');
    const parts = cidr.split('/');
    const family = isIP(parts[0]), bits = Number(parts[1]);
    if (parts.length !== 2 || !/^\d+$/.test(parts[1]) || !family || bits < 1 || bits > (family === 4 ? 32 : 128)) throw new Error(`Invalid client network: ${cidr}`);
    list.addSubnet(parts[0], bits, family === 4 ? 'ipv4' : 'ipv6');
  }
  return list;
}
const digest = token => createHash('sha256').update(token).digest('hex');
export function openAccessStore(dir, { now = () => Date.now(), defaultNetworks = ['127.0.0.1/32'] } = {}) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const path = join(dir, 'access.sqlite');
  const db = new DatabaseSync(path);
  chmodSync(path, 0o600);
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS access_settings(id INTEGER PRIMARY KEY CHECK(id=1), enabled INTEGER NOT NULL, networks TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS access_grants(id TEXT PRIMARY KEY, label TEXT NOT NULL, role TEXT NOT NULL, documentIds TEXT, tokenHash TEXT UNIQUE NOT NULL, createdAt INTEGER NOT NULL, expiresAt INTEGER NOT NULL, revokedAt INTEGER);`);
  networkList(defaultNetworks);
  db.prepare('INSERT OR IGNORE INTO access_settings VALUES(1,0,?)').run(JSON.stringify(defaultNetworks));
  const settings = () => { const r = db.prepare('SELECT * FROM access_settings WHERE id=1').get(); return { enabled: Boolean(r.enabled), allowedClientCidrs: JSON.parse(r.networks) }; };
  const publicGrant = r => ({ id:r.id, label:r.label, role:r.role, documentIds:r.documentIds ? JSON.parse(r.documentIds) : null, createdAt:r.createdAt, expiresAt:r.expiresAt, revokedAt:r.revokedAt, status:r.revokedAt !== null ? 'revoked' : r.expiresAt <= now() ? 'expired' : 'active' });
  const grants = () => db.prepare('SELECT * FROM access_grants ORDER BY createdAt DESC').all().map(publicGrant);
  const issue = (input, id = randomUUID()) => {
    const v = grantInput.parse(input), token = randomBytes(32).toString('base64url'), time = now();
    db.prepare('INSERT INTO access_grants VALUES(?,?,?,?,?,?,?,NULL) ON CONFLICT(id) DO UPDATE SET label=excluded.label,role=excluded.role,documentIds=excluded.documentIds,tokenHash=excluded.tokenHash,createdAt=excluded.createdAt,expiresAt=excluded.expiresAt,revokedAt=NULL').run(id,v.label,v.role,v.documentIds===null ? null : JSON.stringify([...new Set(v.documentIds)]),digest(token),time,time+v.ttlHours*3600000);
    return { token, grant:publicGrant(db.prepare('SELECT * FROM access_grants WHERE id=?').get(id)) };
  };
  return {
    settings, grants,
    updateSettings(input) {
      const v = z.object({enabled:z.boolean(),allowedClientCidrs:z.array(z.string())}).strict().parse(input);
      networkList(v.allowedClientCidrs);
      db.prepare('UPDATE access_settings SET enabled=?,networks=? WHERE id=1').run(v.enabled?1:0,JSON.stringify(v.allowedClientCidrs));
      return settings();
    },
    issue,
    renew(id, ttlHours) {
      db.exec('BEGIN IMMEDIATE');
      try {
        const old = db.prepare('SELECT * FROM access_grants WHERE id=?').get(id);
        if (!old || old.revokedAt !== null) throw new Error('Grant not found or revoked. Create a new grant.');
        const result=issue({label:old.label,role:old.role,documentIds:old.documentIds ? JSON.parse(old.documentIds) : null,ttlHours},id);
        db.exec('COMMIT');return result;
      } catch(e) {db.exec('ROLLBACK');throw e;}
    },
    revoke(id) {
      const r=db.prepare('UPDATE access_grants SET revokedAt=? WHERE id=?').run(now(),id);
      if (!r.changes) throw new Error('Grant not found');
    },
    verify(token) {
      if (!settings().enabled || typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
      const r=db.prepare('SELECT * FROM access_grants WHERE tokenHash=? AND expiresAt>? AND revokedAt IS NULL').get(digest(token),now());
      return r ? publicGrant(r) : null;
    },
    close:()=>db.close(),
  };
}
