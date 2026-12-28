import type { Hit } from './trap';
import { hmac, random, sha256 } from './token';

export interface Site { id: string; owner: string; domain: string; builder: string; webhook: string; allow: string; checked: number | null; created: number }
export interface Visit { site: string; ip: string; day: string; level: number; trap: string; requests: number; depth: number; agent: string; country: string; network: string; first: number; last: number; alerted: number }
export const KEEP_DAYS = 30, ALERTS_PER_DAY = 10;
const DAY = 86400_000;

// The signing secret never changes after it is created, so it is safe to keep between requests.
let cached: string | undefined;
export async function secret(db: D1Database): Promise<string> {
  if (cached) return cached;
  await db.prepare("INSERT OR IGNORE INTO meta VALUES ('secret', ?)").bind(random()).run();
  return cached = (await db.prepare("SELECT value FROM meta WHERE key='secret'").first<string>('value'))!;
}

export const site = (db: D1Database, id: string) => db.prepare('SELECT * FROM sites WHERE id=?').bind(id).first<Site>();
export const ownedSite = (db: D1Database, id: string, owner: string) => db.prepare('SELECT * FROM sites WHERE id=? AND owner=?').bind(id, owner).first<Site>();
export const sites = async (db: D1Database, owner: string) => (await db.prepare('SELECT * FROM sites WHERE owner=? ORDER BY created').bind(owner).all<Site>()).results;
export const visits = async (db: D1Database, id: string) => (await db.prepare('SELECT * FROM visits WHERE site=? ORDER BY last DESC LIMIT 100').bind(id).all<Visit>()).results;
export const allowed = (s: Site, ip: string) => s.allow.split(/[\s,]+/).includes(ip);

export async function record(db: D1Database, id: string, hit: Hit, who: { ip: string; agent: string; country: string; network: string }, now: number): Promise<Visit> {
  const day = new Date(now).toISOString().slice(0, 10);
  return (await db.prepare(`INSERT INTO visits (site,ip,day,level,trap,depth,agent,country,network,first,last) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?10)
    ON CONFLICT (site,ip,day) DO UPDATE SET requests=requests+1, last=?10, depth=max(depth,?6), trap=CASE WHEN ?4>=level THEN ?5 ELSE trap END, level=max(level,?4) RETURNING *`)
    .bind(id, who.ip, day, hit.level, hit.trap, hit.depth, who.agent.slice(0, 200), who.country, who.network.slice(0, 120), now).first<Visit>())!;
}

/** True once per visitor per day, and only while the site is under its daily limit. */
export async function claimAlert(db: D1Database, v: Visit): Promise<boolean> {
  const r = await db.prepare(`UPDATE visits SET alerted=1 WHERE site=?1 AND ip=?2 AND day=?3 AND alerted=0 AND level>=2
    AND (SELECT count(*) FROM visits WHERE site=?1 AND day=?3 AND alerted=1) < ?4`).bind(v.site, v.ip, v.day, ALERTS_PER_DAY).run();
  return r.meta.changes === 1;
}

export async function ownerFor(db: D1Database, email: string, now: number): Promise<string> {
  await db.prepare('INSERT OR IGNORE INTO owners VALUES (?,?,?)').bind(random(12), email, now).run();
  return (await db.prepare('SELECT id FROM owners WHERE email=?').bind(email).first<string>('id'))!;
}
export async function startSignin(db: D1Database, email: string, now: number): Promise<string> {
  const t = random();
  await db.prepare('INSERT INTO signins VALUES (?,?,?)').bind(await sha256(t), email, now + 3600_000).run();
  return t;
}
/** Single use: the row is deleted as it is read. */
export async function finishSignin(db: D1Database, t: string, now: number): Promise<string | null> {
  return db.prepare('DELETE FROM signins WHERE hash=? AND expires>? RETURNING email').bind(await sha256(t), now).first<string>('email');
}
export async function startSession(db: D1Database, owner: string, now: number): Promise<string> {
  const t = random();
  await db.prepare('INSERT INTO sessions VALUES (?,?,?)').bind(await sha256(t), owner, now + 30 * DAY).run();
  return t;
}
export async function session(db: D1Database, t: string, now: number) {
  return db.prepare('SELECT o.id, o.email FROM sessions s JOIN owners o ON o.id=s.owner WHERE s.hash=? AND s.expires>?').bind(await sha256(t), now).first<{ id: string; email: string }>();
}
export async function cleanUp(db: D1Database, now: number) {
  await db.batch([
    db.prepare('DELETE FROM visits WHERE last<?').bind(now - KEEP_DAYS * DAY),
    db.prepare('DELETE FROM signins WHERE expires<?').bind(now),
    db.prepare('DELETE FROM sessions WHERE expires<?').bind(now),
  ]);
}
export const webhookKey = async (db: D1Database, id: string) => hmac(await secret(db), `webhook|${id}`);
