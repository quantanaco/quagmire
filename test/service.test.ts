import { createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { env as raw } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import worker from '../src/index';
import * as db from '../src/store';

const APP = 'https://app.test', TRAP = 'https://files.test';
type Mail = { to: string; subject: string; text: string };
let mail: Mail[], env: AppEnv, ipn = 0;
beforeEach(async () => {
  mail = [];
  await raw.DB.batch(['visits', 'sites', 'sessions', 'signins', 'owners'].map(t => raw.DB.prepare(`DELETE FROM ${t}`)));
  env = { ...raw, OWNER_KEY: undefined, BASE_PATH: '/quagmire', TRAP_HOST: 'files.test', APP_ORIGIN: APP, MAIL_FROM: 'alerts@app.test', DELAY_MS: '0', EMAIL: { send: async (m: Mail) => { mail.push(m); return { messageId: 'x' }; } } } as unknown as AppEnv;
});
async function call(url: string, init: RequestInit & { ip?: string } = {}, e = env) {
  const ctx = createExecutionContext(), h = new Headers(init.headers); h.set('cf-connecting-ip', init.ip ?? '198.51.100.1');
  const r = await worker.fetch!(new Request(url, { ...init, headers: h, redirect: 'manual' }) as Parameters<NonNullable<typeof worker.fetch>>[0], e, ctx);
  await waitOnExecutionContext(ctx); return r;
}
const post = (url: string, body: Record<string, string>, cookie = '', o: { ip?: string; origin?: string } = {}, e = env) =>
  call(url, { method: 'POST', body: new URLSearchParams(body), ip: o.ip ?? `192.0.2.${++ipn % 250}`, headers: { origin: o.origin ?? APP, cookie } }, e);
async function signIn(email = `o${++ipn}@shop.test`) {
  await post(`${APP}/quagmire/start`, { email });
  const t = /t=([0-9a-f]{64})/.exec(mail.at(-1)!.text)![1]!;
  const r = await post(`${APP}/quagmire/open`, { t });
  return { t, email, cookie: r.headers.get('set-cookie')!.split(';')[0]! };
}
async function setup(domain = 'shop.com.au') {
  const me = await signIn(), r = await post(`${APP}/quagmire/sites`, { domain, builder: 'wix' }, me.cookie);
  mail = [];
  return { ...me, id: /site\/([0-9a-f]{10})/.exec(r.headers.get('location')!)![1]! };
}
const seen = async (id: string) => (await db.visits(env.DB, id)).map(v => ({ ip: v.ip, level: v.level }));
const id24 = /[0-9a-f]{24}/;
async function agent(id: string, ip: string, use = true) {
  const root = `${TRAP}/s/${id}`, t = id24.exec(await (await call(`${root}/backups/`, { ip })).text())![0];
  await call(`${root}/archive/${t}/`, { ip });
  if (use) { const k = /ak_live_\w+/.exec(await (await call(`${root}/archive/${t}/config-0001/settings.env`, { ip })).text())![0]; await call(`${root}/api/account`, { ip, headers: { authorization: `Bearer ${k}` } }); }
}

describe('sign-in', () => {
  it('works once, needs the button, and is refused from another site', async () => {
    const me = await signIn();
    expect((await post(`${APP}/quagmire/open`, { t: me.t })).status).toBe(400);
    expect((await call(`${APP}/quagmire/sites`, { headers: { cookie: me.cookie } })).status).toBe(200);
    expect((await call(`${APP}/quagmire/sites`)).headers.get('location')).toBe('/quagmire/start');
    expect((await post(`${APP}/quagmire/sites`, { domain: 'x.com' }, me.cookie, { origin: 'https://evil.test' })).status).toBe(403);
  });
  it('opening the link does not use it up', async () => {
    await post(`${APP}/quagmire/start`, { email: 'scan@shop.test' });
    const t = /t=([0-9a-f]{64})/.exec(mail[0]!.text)![1]!;
    expect(await (await call(`${APP}/quagmire/open?t=${t}`)).text()).toContain('Continue');
    expect((await post(`${APP}/quagmire/open`, { t })).status).toBe(303);
  });
  it('one address cannot flood an inbox', async () => {
    for (let i = 0; i < 9; i++) await post(`${APP}/quagmire/start`, { email: 'flood@shop.test' });
    expect(mail.length).toBeLessThanOrEqual(5);
  });
  it('owners cannot open each other\'s websites', async () => {
    const a = await setup(), b = await signIn();
    for (const p of ['', '/setup', '/settings']) expect((await call(`${APP}/quagmire/site/${a.id}${p}`, { headers: { cookie: b.cookie } })).status).toBe(404);
    expect((await post(`${APP}/quagmire/site/${a.id}/remove`, { confirm: 'yes' }, b.cookie)).status).toBe(404);
    expect(await db.site(env.DB, a.id)).not.toBeNull();
  });
});

describe('who gets caught', () => {
  it('a browser on the website never reaches a decoy: the code has nothing to load or click', async () => {
    const s = await setup(), html = await (await call(`${APP}/quagmire/site/${s.id}/setup`, { headers: { cookie: s.cookie } })).text();
    expect(html).toContain(`svc-${s.id}`); expect(await seen(s.id)).toEqual([]);
  });
  it('a polite crawler is told to stay out', async () => { expect(await (await call(`${TRAP}/robots.txt`)).text()).toBe('User-agent: *\nDisallow: /\n'); });
  it('a rude crawler that collects every address stays at level 1 and sends no alert', async () => {
    const s = await setup(), ip = '198.51.100.20', done = new Set<string>(), queue = [`${TRAP}/s/${s.id}/api/account`, `${TRAP}/s/${s.id}/backups/`];
    while (queue.length && done.size < 50) {
      const u = queue.shift()!; if (done.has(u)) continue; done.add(u);
      const text = await (await call(u, { ip })).text();
      for (const m of text.matchAll(/https?:\/\/[^\s"'<>]+|href="([^"]+)"|(?<=["'\s(])\/[\w./-]+|[\w-]+\/[\w./-]*|[0-9a-f]{24}/g)) queue.push(new URL(m[1] ?? m[0], u).href);
    }
    expect(done.size).toBeGreaterThan(2);
    expect(await seen(s.id)).toEqual([{ ip, level: 1 }]); expect(mail).toEqual([]);
  });
  it('an agent that reads the text is caught, with one plain-English email', async () => {
    const s = await setup(), ip = '203.0.113.50';
    await agent(s.id, ip); await agent(s.id, ip);
    expect(await seen(s.id)).toEqual([{ ip, level: 3 }]);
    expect(mail).toHaveLength(1);
    expect(mail[0]).toMatchObject({ to: s.email, subject: 'Someone is testing the doors on shop.com.au' });
    expect(mail[0]!.text).toContain(ip); expect(mail[0]!.text).toContain('WHAT TO DO NOW');
    expect(mail[0]!.text).toContain(`${APP}/quagmire/site/${s.id}`);
  });
  it('an address on the ignore list leaves no trace', async () => {
    const s = await setup(), ip = '203.0.113.60';
    await post(`${APP}/quagmire/site/${s.id}/settings`, { webhook: '', allow: ip }, s.cookie);
    await agent(s.id, ip); expect(await seen(s.id)).toEqual([]); expect(mail).toEqual([]);
  });
  it('ten alerts a day at most', async () => {
    const s = await setup();
    for (let i = 1; i <= 13; i++) await agent(s.id, `203.0.113.${100 + i}`, false);
    expect(await seen(s.id)).toHaveLength(13); expect(mail).toHaveLength(10);
  });
  it('a flood from one address is turned away', async () => {
    const s = await setup(); let last = 200;
    for (let i = 0; i < 70; i++) last = (await call(`${TRAP}/s/${s.id}/backups/`, { ip: '198.51.100.99' })).status;
    expect(last).toBe(429);
  });
});

describe('hosts and safety', () => {
  it('keeps the dashboard and the decoys on separate hosts', async () => {
    const s = await setup();
    expect((await call(`${APP}/s/${s.id}/backups/`)).status).toBe(404);
    expect((await call(`${TRAP}/quagmire/start`)).status).toBe(404);
  });
  it('refuses private webhook addresses', async () => {
    const s = await setup();
    for (const webhook of ['http://a.com/x', 'https://127.0.0.1/', 'https://localhost/', 'https://a.com:8443/'])
      expect((await post(`${APP}/quagmire/site/${s.id}/settings`, { webhook, allow: '' }, s.cookie)).headers.get('location')).toContain('badhook');
  });
  it('odd names in the address or form do not break a page', async () => {
    const s = await setup();
    expect((await call(`${APP}/quagmire/site/${s.id}/setup?with=constructor&m=constructor`, { headers: { cookie: s.cookie } })).status).toBe(200);
    await post(`${APP}/quagmire/site/${s.id}/builder`, { builder: 'toString' }, s.cookie);
    expect((await db.site(env.DB, s.id))!.builder).toBe('wix');
  });
  it('a visitor cannot plant a link in the alert email', async () => {
    const s = await setup(), ip = '203.0.113.90', root = `${TRAP}/s/${s.id}`, h = { 'user-agent': 'Urgent: log in at https://evil.example.com/x www.bad.com' };
    const t = id24.exec(await (await call(`${root}/backups/`, { ip, headers: h })).text())![0];
    await call(`${root}/archive/${t}/`, { ip, headers: h });
    expect(mail).toHaveLength(1); expect(mail[0]!.text).not.toMatch(/https:\/\/evil|evil\.example|www\.bad|bad\.com/);
  });
  it('switching IPv6 addresses inside one network does not dodge the limit', async () => {
    const s = await setup(); let last = 200;
    for (let i = 0; i < 70; i++) last = (await call(`${TRAP}/s/${s.id}/backups/`, { ip: `2001:db8:5:6::${i.toString(16)}` })).status;
    expect(last).toBe(429);
  });
  it('escapes what a visitor sends', async () => {
    const s = await setup(), ip = '203.0.113.70';
    await call(`${TRAP}/s/${s.id}/backups/`, { ip, headers: { 'user-agent': '<script>alert(1)</script>' } });
    await env.DB.prepare('UPDATE visits SET network=?').bind('<img src=x>').run();
    const html = await (await call(`${APP}/quagmire/site/${s.id}`, { headers: { cookie: s.cookie } })).text();
    expect(html).not.toContain('<img src=x>'); expect(html).toContain('&#60;img');
  });
  it('practice alert, clean-up and account deletion', async () => {
    const s = await setup();
    expect((await post(`${APP}/quagmire/site/${s.id}/practice`, {}, s.cookie)).headers.get('location')).toContain('m=sent');
    expect(mail[0]!.subject).toMatch(/^Practice alert/); expect(await seen(s.id)).toEqual([]);
    await agent(s.id, '203.0.113.80'); await db.cleanUp(env.DB, Date.now() + 31 * 86400_000);
    expect(await seen(s.id)).toEqual([]);
    const again = await signIn(s.email); await post(`${APP}/quagmire/delete-account`, { confirm: 'yes' }, again.cookie);
    expect(await db.site(env.DB, s.id)).toBeNull();
  });
});

describe('self-hosted', () => {
  const solo = () => ({ ...env, OWNER_KEY: 'correct-horse-battery-staple', BASE_PATH: '', TRAP_HOST: '', EMAIL: undefined, APP_ORIGIN: undefined }) as AppEnv;
  it('opens with the owner key only, and shows alerts on screen without email', async () => {
    const e = solo();
    expect((await post(`${APP}/start`, { key: 'wrong' }, '', {}, e)).status).toBe(401);
    const c = (await post(`${APP}/start`, { key: e.OWNER_KEY! }, '', {}, e)).headers.get('set-cookie')!.split(';')[0]!;
    const id = /site\/(\w{10})/.exec((await post(`${APP}/sites`, { domain: 'me.com' }, c, {}, e)).headers.get('location')!)![1]!;
    expect((await call(`${APP}/s/${id}/backups/`, {}, e)).status).toBe(403);
    expect(await (await call(`${APP}/robots.txt`, {}, e)).text()).toContain('Disallow: /s/');
    expect(await (await post(`${APP}/site/${id}/practice`, {}, c, {}, e)).text()).toContain('WHAT TO DO NOW');
  });
  it('refuses the example key that was once published, and a missing key', async () => {
    const k = 'choose-a-long-password-of-20-or-more-characters';
    for (const OWNER_KEY of [k, undefined, '']) {
      const r = await post(`${APP}/start`, { key: OWNER_KEY || 'anything' }, '', {}, { ...solo(), OWNER_KEY });
      expect(r.status).toBe(500); expect(r.headers.get('set-cookie')).toBeNull();
    }
  });
  it('works with no optional settings at all', async () => {
    const { BASE_PATH, TRAP_HOST, MAIL_FROM, DELAY_MS, ...bare } = solo();
    expect((await call(`${APP}/start`, {}, bare as AppEnv)).status).toBe(200);
    expect((await call(`${APP}/s/0000000000/backups/`, {}, bare as AppEnv)).status).toBe(404);
  });
  it('refuses a short key', async () => { expect((await post(`${APP}/start`, { key: 'short' }, '', {}, { ...solo(), OWNER_KEY: 'short' })).status).toBe(500); });
});
