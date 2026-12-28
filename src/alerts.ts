import { hmac } from './token';
import { webhookKey, type Site, type Visit } from './store';

export const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
export const deed: Record<string, string> = {
  folders: 'worked out a hidden address and searched through fake backup folders',
  lead: 'read a note inside a fake backup and followed it to another hidden address',
  settings: 'opened a fake settings file that holds a planted key',
  account: 'tried to get into a fake account system with a login token',
};
export function story(v: Pick<Visit, 'level' | 'trap'>) {
  if (v.level >= 3) return v.trap === 'settings' ? 'took a planted key and tried to use it' : 'tried to log in to a fake account system with a token';
  return deed[v.trap] ?? 'opened a decoy';
}
export const levelName = ['', 'Looked', 'Followed', 'Used'];

/** A visitor chooses its own program name, so keep anything that mail apps would turn into a link out of the alert. */
export const plainName = (s: string) => s.replace(/[^\w .\/;()+-]/g, '').replace(/\/\/+/g, ' ').replace(/([a-z])\.(?=[a-z])/gi, '$1[.]').slice(0, 80).trim();

const when = (t: number) => new Date(t).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';

export function alertText(s: Site, v: Visit, link: string, practice = false) {
  const serious = v.level >= 3;
  const subject = `${practice ? 'Practice alert: ' : ''}Someone is testing the doors on ${s.domain}`;
  const text = `${practice ? 'This is a practice alert. Nothing happened. A real one looks like this.\n\n' : ''}WHAT HAPPENED
A visitor to ${s.domain} ${story(v)}. Ordinary visitors cannot see these decoys, so this was almost certainly an automated tool or an AI agent looking for a way in.

HOW WORRIED SHOULD YOU BE?
The visitor got nothing real: everything they found was fake. ${serious ? 'They did try to use what they found, so they mean to get in and may try your real site too.' : 'They were exploring and may try your real site too.'}

WHAT TO DO NOW
1. Turn on two-step login for your website, email and domain accounts, if it is off.
2. Install any updates waiting for your website and its plugins.
3. Ask your web host or web person to block this address: ${v.ip}
   You can forward this email to them.

Do you pay someone to test your security? This may be them. Add their address in your settings and we will ignore it.

DETAILS FOR YOUR WEB PERSON
Address: ${v.ip}
Network: ${v.network || 'unknown'} (${v.country || 'unknown country'})
Time: ${when(v.last)}
How far: level ${v.level} of 3, ${levelName[v.level]}
Program name it gave: ${plainName(v.agent) || 'none'}

See everything: ${link}

You get at most one email per visitor per day. A trap is an alarm. It does not repair weak spots in your site.`;
  return { subject, text };
}

export const isSlack = (u: string) => u.startsWith('https://hooks.slack.com/');

export async function send(env: AppEnv, s: Site, to: string, v: Visit, link: string, practice = false): Promise<{ email: boolean; webhook: boolean | null }> {
  const { subject, text } = alertText(s, v, link, practice);
  const out = { email: false, webhook: null as boolean | null };
  const mail = async () => {
    if (!env.EMAIL || !env.MAIL_FROM || !to.includes('@')) return;
    await env.EMAIL.send({ to, from: { email: env.MAIL_FROM, name: 'Quagmire' }, subject, text, html: `<div style="font:16px/1.6 system-ui,sans-serif;max-width:600px;white-space:pre-line;color:#1b1826">${esc(text).replace(/^([A-Z][A-Z ?]{8,})$/gm, '<b>$1</b>')}</div>` });
    out.email = true;
  };
  const hook = async () => {
    if (!s.webhook) return;
    out.webhook = false;
    const body = JSON.stringify(isSlack(s.webhook) ? { text: `*${subject}*\n${text}` } : { event: practice ? 'practice' : 'caught', site: s.domain, ip: v.ip, network: v.network, country: v.country, level: v.level, trap: v.trap, agent: v.agent, time: v.last, summary: `Visitor ${story(v)}.` });
    const t = Math.floor(Date.now() / 1000).toString();
    const r = await fetch(s.webhook, { method: 'POST', body, redirect: 'manual', signal: AbortSignal.timeout(8000), headers: { 'content-type': 'application/json', 'x-quagmire-time': t, 'x-quagmire-signature': await hmac(await webhookKey(env.DB, s.id), `${t}.${body}`) } });
    await r.body?.cancel();
    out.webhook = r.ok;
  };
  for (const r of await Promise.allSettled([mail(), hook()])) if (r.status === 'rejected') console.error(JSON.stringify({ event: 'alert_failed', site: s.id, error: String(r.reason).slice(0, 200) }));
  return out;
}
