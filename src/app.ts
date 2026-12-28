import { alertText, esc, isSlack, levelName, send, story } from './alerts';
import { checkSite, cleanDomain } from './check';
import { guides } from './guides';
import * as db from './store';
import type { Site, Visit } from './store';
import { random, same } from './token';
import { snippet } from './trap';
import { copyScript, note, page } from './ui';

const COOKIE = 'quagmire';
/** Printed in an early version of this repo, so never accepted as a password. */
const EXAMPLE_KEY = 'choose-a-long-password-of-20-or-more-characters';
const redirect = (to: string, cookie?: string) => new Response(null, { status: 303, headers: { location: to, 'cache-control': 'no-store', ...(cookie ? { 'set-cookie': cookie } : {}) } });
const emailOk = (e: string) => e.length <= 254 && /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]{2,}$/.test(e);

const checks: Record<string, string> = {
  found: note('ok', 'Your trap is on. We found the code on your home page. You are done.'),
  missing: note('warn', 'We opened your home page but the code is not there yet. Check that you saved and published. If you just did, wait two minutes and try again: many sites keep an old copy for a short time.'),
  unreachable: note('bad', 'We could not open your website. Check that the address is right and the site is published, then try again.'),
  refused: note('warn', 'Your website turned our check away, which some security settings do. The trap may still be working. Open your home page, right-click, choose View Page Source and search for "svc-".'),
  sent: note('ok', 'Practice alert sent. Look in your inbox, and in spam if it is not there in a minute.'),
  notsent: note('bad', 'We could not send the practice alert. If you added a webhook, check its address in Settings.'),
  saved: note('ok', 'Settings saved.'),
  badhook: note('bad', 'That webhook address did not look right. It must start with https:// and be a public address. Nothing was changed.'),
};

function webhookOk(u: string): boolean {
  if (!u) return true;
  try { const x = new URL(u); return x.protocol === 'https:' && !x.port && !x.username && u.length < 500 && cleanDomain(x.hostname) === x.hostname; } catch { return false; }
}

function siteHead(b: string, s: Site, tab: string, msg: string) {
  const t = (id: string, name: string) => `<a href="${b}/site/${s.id}${id}"${tab === id ? ' aria-current="page"' : ''}>${name}</a>`;
  return `<h1>${esc(s.domain)}</h1><nav class="tabs" aria-label="Site">${t('', 'Visitors')}${t('/setup', 'Setup')}${t('/settings', 'Settings')}</nav>${Object.hasOwn(checks, msg) ? checks[msg] : ''}`;
}

function visitRow(v: Visit) {
  const kind = v.level >= 3 ? 'bad' : v.level === 2 ? 'warn' : 'ok';
  const said = v.level < 2 ? 'opened a decoy and left. Often a harmless scanner, so we did not email you' : story(v);
  return `<div class="visit"><p><b>${esc(v.ip)}</b> <span class="tag ${kind}">${levelName[v.level]}</span></p><p>This visitor ${said}.</p><p class="soft">${new Date(v.last).toISOString().slice(0, 16).replace('T', ' ')} UTC. ${esc(v.network || 'Unknown network')}${v.country ? `, ${esc(v.country)}` : ''}. ${v.requests} request${v.requests === 1 ? '' : 's'}${v.depth ? `, ${v.depth} folders deep` : ''}.</p></div>`;
}

export async function app(req: Request, env: AppEnv, trapOrigin: string, now = Date.now()): Promise<Response> {
  const url = new URL(req.url), b = env.BASE_PATH, path = url.pathname.slice(b.length) || '/', post = req.method === 'POST';
  if (!post && req.method !== 'GET' && req.method !== 'HEAD') return new Response(null, { status: 405 });
  if (post && req.headers.get('origin') !== url.origin) return new Response('Please go back and try again from the page itself.', { status: 403 });
  const solo = !!env.OWNER_KEY || !env.EMAIL, // no key and no email: ask for the key, never open up
     form = post ? await req.formData() : new FormData();
  const field = (k: string) => { const v = form.get(k); return typeof v === 'string' ? v.trim().slice(0, 2000) : ''; };
  const cookie = (t: string, age: number) => `${COOKIE}=${t}; Path=${b || '/'}; HttpOnly; SameSite=Lax; Max-Age=${age}${url.protocol === 'https:' ? '; Secure' : ''}`;
  const limited = async (key: string) => !(await env.SIGNIN_LIMIT.limit({ key })).success;
  const ip = req.headers.get('cf-connecting-ip') ?? 'local';

  if (path === '/privacy') return page(env, { title: 'Privacy', body: privacy(solo, env.OPERATOR) });

  const token = /(?:^|;\s*)quagmire=([0-9a-f]{64})/.exec(req.headers.get('cookie') ?? '')?.[1];
  const me = token ? await db.session(env.DB, token, now) : null;

  if (path === '/' || path === '/start') {
    if (me && !post) return redirect(`${b}/sites`);
    const say = (msg = '', status = 200) => page(env, { title: 'Set up your trap', status, turnstile: !solo && !!env.TURNSTILE_SITEKEY, body: solo
      ? `<h1>Open your dashboard</h1>${msg}<form method="post" action="${b}/start"><label for="key">Your owner key<small>The password you chose when you installed Quagmire.</small></label><input id="key" name="key" type="password" autocomplete="current-password" required><div class="row"><button>Open</button></div></form>`
      : `<h1>Catch AI agents that attack your website</h1><p>Enter your email. We send you a link, and setup takes about five minutes. No password, no cost, no coding.</p>${msg}<form method="post" action="${b}/start"><label for="email">Your email<small>Alerts go here too.</small></label><input id="email" name="email" type="email" autocomplete="email" required>${env.TURNSTILE_SITEKEY ? `<div class="cf-turnstile" data-sitekey="${esc(env.TURNSTILE_SITEKEY)}" style="margin-top:18px"></div>` : ''}<div class="row"><button>Send me the link</button></div></form>` });
    if (!post) return say();
    if (await limited(`ip:${ip}`)) return say(note('bad', 'Too many tries. Please wait a minute.'), 429);
    if (solo) {
      if ((env.OWNER_KEY ?? '').length < 20 || env.OWNER_KEY === EXAMPLE_KEY) return say(note('bad', 'Your OWNER_KEY is missing, too short or the published example. Choose your own, 20 characters or more, in your Cloudflare settings.'), 500);
      if (!same(field('key'), env.OWNER_KEY!)) return say(note('bad', 'That key is not right.'), 401);
      return redirect(`${b}/sites`, cookie(await db.startSession(env.DB, await db.ownerFor(env.DB, 'owner', now), now), 30 * 86400));
    }
    const email = field('email').toLowerCase();
    if (!emailOk(email)) return say(note('bad', 'That email address does not look right. Please check it.'), 400);
    if (env.TURNSTILE_SITEKEY && !await human(env, field('cf-turnstile-response'), ip)) return say(note('bad', 'The "are you human" check did not pass. Please try again.'), 400);
    if (!env.EMAIL || !env.MAIL_FROM) return say(note('bad', 'Email is not set up on this server yet.'), 503);
    if (await limited(`email:${email}`)) return say(note('bad', 'We have just sent you a link. Please check your inbox.'), 429);
    const link = `${url.origin}${b}/open?t=${await db.startSignin(env.DB, email, now)}`;
    try {
      await env.EMAIL.send({ to: email, from: { email: env.MAIL_FROM, name: 'Quagmire' }, subject: 'Your link to Quagmire', text: `Open this link to continue:\n${link}\n\nIt works once and for one hour. If you did not ask for it, ignore this email.`, html: `<div style="font:16px/1.6 system-ui,sans-serif"><p><a href="${link}">Continue to Quagmire</a></p><p>The link works once and for one hour. If you did not ask for it, ignore this email.</p></div>` });
    } catch (e) { console.error(JSON.stringify({ event: 'signin_mail_failed', error: String(e).slice(0, 200) })); return say(note('bad', 'We could not send the email. Please try again in a few minutes.'), 502); }
    return page(env, { title: 'Check your email', body: `<h1>Check your email</h1><p>We sent a link to <b>${esc(email)}</b>. Open it to continue.</p><p class="soft">Nothing after two minutes? Look in spam, or <a href="${b}/start">try again</a>.</p>` });
  }

  if (path === '/open' && !solo) {
    const t = post ? field('t') : url.searchParams.get('t') ?? '';
    if (!/^[0-9a-f]{64}$/.test(t)) return redirect(`${b}/start`);
    // A button, because some mail scanners open every link and would use it up.
    if (!post) return page(env, { title: 'Continue', body: `<h1>Welcome</h1><p>Press the button to open your dashboard.</p><form method="post" action="${b}/open"><input type="hidden" name="t" value="${t}"><div class="row"><button>Continue</button></div></form>` });
    const email = await db.finishSignin(env.DB, t, now);
    if (!email) return page(env, { title: 'Link expired', status: 400, body: `<h1>That link has been used or has expired</h1><p><a class="btn" href="${b}/start">Send me a new one</a></p>` });
    return redirect(`${b}/sites`, cookie(await db.startSession(env.DB, await db.ownerFor(env.DB, email, now), now), 30 * 86400));
  }

  if (!me) return redirect(`${b}/start`);
  const show = (title: string, body: string, more: { status?: number; script?: string } = {}) => page(env, { title, body, signedIn: true, ...more });

  if (path === '/signout' && post) {
    await env.DB.prepare('DELETE FROM sessions WHERE owner=?').bind(me.id).run();
    return redirect(`${b}/start`, cookie('', 0));
  }

  if (path === '/delete-account' && post) {
    if (field('confirm') !== 'yes') return redirect(`${b}/sites`);
    await env.DB.prepare('DELETE FROM owners WHERE id=?').bind(me.id).run();
    return redirect(`${b}/start`, cookie('', 0));
  }

  if (path === '/sites') {
    const list = await db.sites(env.DB, me.id);
    let msg = '';
    if (post) {
      const domain = cleanDomain(field('domain'));
      const builder = Object.hasOwn(guides, field('builder')) ? field('builder') : 'other';
      const have = list.find(s => s.domain === domain);
      if (have) return redirect(`${b}/site/${have.id}/setup`);
      if (!domain) msg = note('bad', 'That website address does not look right. Try something like myshop.com.au.');
      else if (list.length >= 25) msg = note('bad', 'You have reached 25 websites on one account.');
      else {
        const id = random(5);
        await env.DB.prepare('INSERT INTO sites (id,owner,domain,builder,created) VALUES (?,?,?,?,?)').bind(id, me.id, domain, builder, now).run();
        return redirect(`${b}/site/${id}/setup`);
      }
    }
    const add = `<form method="post" action="${b}/sites"><label for="domain">Your website address</label><input id="domain" name="domain" type="text" inputmode="url" autocapitalize="none" placeholder="myshop.com.au" required><label for="builder">What was it built with?</label><select id="builder" name="builder">${Object.entries(guides).map(([k, g]) => `<option value="${k}"${k === 'other' ? ' selected' : ''}>${k === 'other' ? 'Something else, or not sure' : g.name}</option>`).join('')}</select><div class="row"><button>Continue</button></div></form>`;
    return show('Your websites', list.length
      ? `<h1>Your websites</h1>${msg}${list.map(s => `<div class="site"><div><b><a href="${b}/site/${s.id}">${esc(s.domain)}</a></b></div>${s.checked ? '<span class="tag ok">Trap is on</span>' : `<a class="btn second" href="${b}/site/${s.id}/setup">Finish setup</a>`}</div>`).join('')}<details${msg ? ' open' : ''}><summary>Add another website</summary>${add}</details>${account(b)}`
      : `<h1>Which website should we protect?</h1><p>Add one you own or look after.</p>${msg}${add}`, { status: msg ? 400 : 200 });
  }

  const m = /^\/site\/([0-9a-f]{10})(\/[a-z]+)?$/.exec(path);
  const s = m ? await db.ownedSite(env.DB, m[1]!, me.id) : null;
  if (!s) return show('Not found', `<h1>We could not find that page</h1><p><a href="${b}/sites">Go to your websites</a></p>`, { status: 404 });
  const at = `${b}/site/${s.id}`, tab = m![2] ?? '', msg = url.searchParams.get('m') ?? '';
  const root = `${trapOrigin}/s/${s.id}`;

  if (post) {
    if (await limited(`act:${me.id}`)) return show('Please wait', '<h1>Please wait a minute</h1><p>That was a lot of tries in a short time.</p>', { status: 429 });
    if (tab === '/check') {
      const r = await checkSite(s.domain, s.id);
      if (r === 'found') await env.DB.prepare('UPDATE sites SET checked=? WHERE id=?').bind(now, s.id).run();
      return redirect(`${at}/setup?m=${r}`);
    }
    if (tab === '/practice') {
      const v: Visit = { site: s.id, ip: '203.0.113.7', day: '', level: 3, trap: 'settings', requests: 14, depth: 3, agent: 'python-httpx/0.27', country: 'NL', network: 'Example Hosting', first: now, last: now, alerted: 1 };
      const r = await send(env, s, me.email, v, `${url.origin}${at}`, true);
      if (!env.EMAIL && r.webhook === null) return show('Practice alert', `${siteHead(b, s, '/setup', '')}<h2>This is what an alert says</h2><p>Email is not set up on this server, so here it is on screen. Add a Slack or webhook address in Settings to receive alerts.</p><pre>${esc(alertText(s, v, `${url.origin}${at}`, true).text)}</pre>`);
      return redirect(`${at}/setup?m=${(r.email || r.webhook) && r.webhook !== false ? 'sent' : 'notsent'}`);
    }
    if (tab === '/builder') {
      if (Object.hasOwn(guides, field('builder'))) await env.DB.prepare('UPDATE sites SET builder=? WHERE id=?').bind(field('builder'), s.id).run();
      return redirect(`${at}/setup`);
    }
    if (tab === '/settings') {
      const hook = field('webhook');
      if (!webhookOk(hook)) return redirect(`${at}/settings?m=badhook`);
      const ips = field('allow').split(/[\s,]+/).filter(x => /^[0-9a-f.:]{3,45}$/i.test(x)).slice(0, 50).join('\n').toLowerCase();
      await env.DB.prepare('UPDATE sites SET webhook=?, allow=? WHERE id=?').bind(hook, ips, s.id).run();
      return redirect(`${at}/settings?m=saved`);
    }
    if (tab === '/remove' && field('confirm') === 'yes') {
      await env.DB.prepare('DELETE FROM sites WHERE id=?').bind(s.id).run();
      return redirect(`${b}/sites`);
    }
    return redirect(at);
  }

  if (tab === '/setup') {
    const pick = url.searchParams.get('with') ?? s.builder, key = Object.hasOwn(guides, pick) ? pick : 'other', g = guides[key]!, code = snippet(root, s.id);
    const mail = `Hi,\n\nCould you please add this code to every page of ${s.domain}, just before </body>?\n\n${code}\n\nIt shows nothing to visitors and runs no script. It is a decoy that warns me when an automated attacker looks around. Nothing on the site needs to change.\n\nThank you`;
    return show('Setup', `${siteHead(b, s, '/setup', msg)}
<h2>1. Copy this code</h2><p>Visitors never see it. It adds no links and runs nothing on your site.</p><pre id="code">${esc(code)}</pre><div class="row"><button id="copy" type="button">Copy the code</button></div>
<h2>2. Paste it into your website</h2><div class="pick">${Object.entries(guides).map(([k, x]) => `<a href="${at}/setup?with=${k}#steps"${k === key ? ' aria-current="true"' : ''}>${x.name}</a>`).join('')}</div>
<ol id="steps">${g.steps.map(x => `<li>${esc(x)}</li>`).join('')}</ol>${g.note ? `<p class="soft">${esc(g.note)}</p>` : ''}${g.help ? `<p><a href="${g.help}" target="_blank" rel="noreferrer">${g.name} help page for this step</a></p>` : ''}
<p>Rather have someone else do it?</p><div class="row"><a class="btn second" href="mailto:?subject=${encodeURIComponent(`A small addition to ${s.domain}`)}&amp;body=${encodeURIComponent(mail)}">Send this to my web person</a></div>
<h2>3. Check that it works</h2><p>We open your home page and look for the code.</p><form method="post" action="${at}/check"><div class="row"><button>Check my setup</button></div></form>
<h2>4. See what an alert looks like</h2><p>Better to see one now than for the first time on a bad day.</p><form method="post" action="${at}/practice"><div class="row"><button class="second">Send me a practice alert</button></div></form>`, { script: copyScript });
  }
  if (tab === '/settings') return show('Settings', `${siteHead(b, s, '/settings', msg)}
<form method="post" action="${at}/settings"><label for="webhook">Slack or webhook address<small>Optional. In Slack, create an "incoming webhook" and paste its address here.</small></label><input id="webhook" name="webhook" type="url" value="${esc(s.webhook)}" placeholder="https://hooks.slack.com/services/...">
<label for="allow">Addresses to ignore<small>Do you pay someone to test your security? Put their IP addresses here, one per line.</small></label><textarea id="allow" name="allow" rows="4">${esc(s.allow)}</textarea><div class="row"><button>Save</button></div></form>
${s.webhook && !isSlack(s.webhook) ? `<details><summary>For developers: check that a webhook came from us</summary><p>We sign "time.body" with HMAC-SHA256 using the key below. Compare it with the x-quagmire-signature header. The time is in x-quagmire-time.</p><pre>${await db.webhookKey(env.DB, s.id)}</pre></details>` : ''}
<h2>Remove this website</h2><p>This deletes its history. Take the code off your website too.</p><form method="post" action="${at}/remove"><label><input type="checkbox" name="confirm" value="yes" required> Yes, remove ${esc(s.domain)}</label><div class="row"><button class="second">Remove</button></div></form>`);
  if (tab) return redirect(at);

  const list = await db.visits(env.DB, s.id), caught = list.filter(v => v.level > 1), looked = list.filter(v => v.level < 2);
  return show(s.domain, `${siteHead(b, s, '', msg)}${s.checked ? '' : note('warn', `Your trap is not confirmed yet. <a href="${at}/setup">Finish setup</a>`)}
${caught.length ? `<h2>Caught in the last 30 days</h2>${caught.map(visitRow).join('')}` : `<h2>Nobody caught yet</h2><p>That is good news. We email you if it changes. No alarm does not prove your site is safe, so keep up with updates and two-step login.</p>`}
${looked.length ? `<details><summary>${looked.length} that only looked</summary>${looked.map(visitRow).join('')}</details>` : ''}`);
}

const account = (b: string) => `<details><summary>Delete my account</summary><form method="post" action="${b}/delete-account"><label><input type="checkbox" name="confirm" value="yes" required> Yes, delete my account, my websites and their history</label><div class="row"><button class="second">Delete</button></div></form></details>`;

async function human(env: AppEnv, token: string, ip: string): Promise<boolean> {
  if (!env.TURNSTILE_SECRET || !token) return false;
  try {
    const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: token, remoteip: ip }) });
    return (await r.json<{ success: boolean }>()).success === true;
  } catch { return false; }
}

const privacy = (solo: boolean, operator = 'the owner of this website') => `<h1>Privacy</h1><p>${solo ? 'This copy of Quagmire is run by the person who installed it. The data stays in their own Cloudflare account.' : `This service is run by ${esc(operator)}. We collect as little as the alarm needs.`}</p>
<h2>If you own a website</h2><p>We keep your ${solo ? '' : 'email address, '}website address and settings until you delete them. You can delete a website or your account at any time from your dashboard. One cookie keeps you signed in. There is no tracking and no advertising.</p>
<h2>If you visited a decoy</h2><p>We record your IP address, its network and country, the program name you sent, the time, and which decoys you opened. We never store what you typed or sent. We share this with the owner of the website and delete it after ${db.KEEP_DAYS} days.</p>
<h2>Ordinary visitors</h2><p>The code on a protected website loads nothing and sends us nothing. If you never open a decoy address, we never learn that you visited.</p>`;
