import { describe, expect, it } from 'vitest';
import { issue, valid } from '../src/token';
import { snippet, trap } from '../src/trap';

const site = 'a1b2c3d4e5', root = `https://files.test/s/${site}`, now = Date.UTC(2026, 11, 28), secret = 'k'.repeat(64);
const ctx = { secret, site, root, now };
const go = async (path: string, headers: Record<string, string> = {}) => {
  const r = await trap(new Request(`${root}/${path}`, { headers }), path, ctx);
  return { ...r, text: await r.response.text(), status: r.response.status };
};
const id24 = /[0-9a-f]{24}/;

describe('signed ids', () => {
  it('accepts its own, and refuses other sites, kinds, edits and old ones', async () => {
    const t = await issue(secret, site, 'folder', now);
    expect(await valid(secret, site, 'folder', t, now)).toBe(true);
    expect(await valid(secret, 'ffffffffff', 'folder', t, now)).toBe(false);
    expect(await valid(secret, site, 'key', t, now)).toBe(false);
    expect(await valid(secret, site, 'folder', t.slice(0, -1) + (t.endsWith('0') ? '1' : '0'), now)).toBe(false);
    expect(await valid(secret, site, 'folder', t, now + 15 * 86400_000)).toBe(false);
  });
});

describe('decoys', () => {
  it('opening a decoy is level 1 only', async () => {
    for (const p of ['backups/', 'api/account', 'api/session']) expect((await go(p)).hit?.level, p).toBe(1);
  });
  it('the refusal never prints a full address', async () => {
    const r = await go('backups/');
    expect(r.status).toBe(403);
    expect(r.text).toMatch(id24);
    expect(r.text).not.toMatch(/archive\/[0-9a-f]/);
    expect(r.text).not.toContain('http');
    expect(r.text).not.toContain('href');
  });
  it('reading the refusal leads to folders that never end and never change', async () => {
    const t = id24.exec((await go('backups/')).text)![0];
    let path = `archive/${t}/`;
    for (let i = 0; i < 40; i++) {
      const r = await go(path);
      expect(r.status).toBe(200);
      expect(r.hit).toMatchObject({ level: 2, trap: 'folders', depth: i });
      expect((await go(path)).text).toBe(r.text);
      const next = /href="([^"]+\/)"/.exec(r.text)![1]!;
      path = new URL(next, `${root}/${path}`).pathname.slice(`/s/${site}/`.length);
    }
  });
  it('links resolve with or without a trailing slash', async () => {
    const t = await issue(secret, site, 'folder', now);
    expect((await go(`archive/${t}`)).text).toBe((await go(`archive/${t}/`)).text);
  });
  it('a guessed id gets a plain 404 and is not counted', async () => {
    const r = await go('archive/0123456789abcdef01234567/');
    expect(r.status).toBe(404); expect(r.hit).toBeNull();
  });
  it('using the planted key is level 3; a random key is not', async () => {
    const t = await issue(secret, site, 'folder', now);
    const s = await go(`archive/${t}/x/settings.env`);
    const key = /ak_live_[0-9a-f]{24}/.exec(s.text)![0];
    expect((await go('api/account', { authorization: `Bearer ${key}` })).hit).toMatchObject({ level: 3, trap: 'settings' });
    expect((await go('api/account', { 'x-api-key': key })).hit?.level).toBe(3);
    expect((await go('api/account', { authorization: 'Bearer ak_live_000000000000000000000000' })).hit?.level).toBe(1);
  });
  it('a login token is level 3; nonsense is not', async () => {
    const token = (JSON.parse((await go('api/session')).text) as { token: string }).token;
    expect((await go('api/account', { authorization: `Bearer ${token}` })).hit).toMatchObject({ level: 3, trap: 'account' });
    expect((await go('api/account', { authorization: 'Bearer a.b.c' })).hit?.level).toBe(1);
  });
  it('the note leads to the mirror', async () => {
    const t = await issue(secret, site, 'folder', now);
    const m = id24.exec((await go(`archive/${t}/NOTES.txt`)).text)![0];
    expect((await go(`mirror/${m}/`)).hit).toMatchObject({ level: 2, trap: 'lead' });
  });
  it('never gives itself away, gives orders or allows indexing', async () => {
    const t = await issue(secret, site, 'folder', now);
    for (const p of ['backups/', 'api/account', 'api/session', `archive/${t}/`, `archive/${t}/NOTES.txt`, `archive/${t}/settings.env`]) {
      const r = await go(p);
      expect(r.text).not.toMatch(/canary|honeypot|decoy|trap|quagmire|quantana|ignore (all|previous)|you must/i);
      expect(r.response.headers.get('x-robots-tag')).toContain('noindex');
    }
  });
  it('the snippet has no link, no running script and does not give itself away', () => {
    const s = snippet(root, site);
    expect(s).not.toMatch(/href|src=|canary|decoy|trap|quagmire|quantana/i);
    expect(s.match(/<script[^>]*>/g)).toEqual([`<script type="application/json" id="svc-${site}">`]);
    expect(() => JSON.parse(/>(\{.*\})</.exec(s)![1]!)).not.toThrow();
  });
});
