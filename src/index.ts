import { send } from './alerts';
import { app } from './app';
import * as db from './store';
import { trap } from './trap';

const robots = (rule: string) => new Response(`User-agent: *\nDisallow: ${rule}\n`, { headers: { 'content-type': 'text/plain', 'x-robots-tag': 'noindex' } });
const missing = () => new Response('Not found', { status: 404, headers: { 'x-robots-tag': 'noindex' } });

/** One IPv6 customer owns a whole /64, so limit by that. */
export const network = (ip: string) => ip.includes(':') ? ip.split(':').slice(0, 4).join(':') : ip;

async function decoy(req: Request, env: AppEnv, ctx: ExecutionContext, id: string, rest: string, appOrigin: string): Promise<Response> {
  const url = new URL(req.url), ip = req.headers.get('cf-connecting-ip') ?? 'local', now = Date.now();
  const [a, b] = await Promise.all([env.IP_LIMIT.limit({ key: network(ip) }), env.SITE_LIMIT.limit({ key: id })]);
  if (!a.success || !b.success) return new Response('Too many requests', { status: 429, headers: { 'retry-after': '60', 'x-robots-tag': 'noindex' } });
  const s = await db.site(env.DB, id);
  if (!s) return missing();
  const { response, hit } = await trap(req, rest, { secret: await db.secret(env.DB), site: id, root: `${url.origin}/s/${id}`, now });
  if (hit && !db.allowed(s, ip)) {
    const cf = req.cf;
    ctx.waitUntil((async () => {
      const v = await db.record(env.DB, id, hit, { ip, agent: req.headers.get('user-agent') ?? '', country: String(cf?.country ?? ''), network: String(cf?.asOrganization ?? '') }, now);
      if (v.level >= 2 && !v.alerted && await db.claimAlert(env.DB, v)) {
        const to = await env.DB.prepare('SELECT email FROM owners WHERE id=?').bind(s.owner).first<string>('email');
        await send(env, s, to ?? '', v, `${appOrigin}${env.BASE_PATH}/site/${id}`);
      }
    })().catch(e => console.error(JSON.stringify({ event: 'record_failed', site: id, error: String(e).slice(0, 200) }))));
  }
  const wait = Math.min(Number(env.DELAY_MS) || 0, 5000);
  if (hit && wait) await scheduler.wait(wait);
  return response;
}

/** Optional settings live here, not in wrangler.jsonc, so the deploy page asks only for the password. */
const DEFAULTS = { BASE_PATH: '', TRAP_HOST: '', MAIL_FROM: '', DELAY_MS: '1500' };

export default {
  async fetch(req, raw, ctx) {
    const env = { ...DEFAULTS, ...raw };
    const url = new URL(req.url), split = env.TRAP_HOST !== '', onTrap = split && url.hostname === env.TRAP_HOST;
    try {
      if (!split || onTrap) {
        if (url.pathname === '/robots.txt') return robots(split ? '/' : '/s/');
        const m = /^\/s\/([0-9a-f]{10})\/(.*)$/.exec(url.pathname);
        if (m) return await decoy(req, env, ctx, m[1]!, m[2]!, env.APP_ORIGIN || url.origin);
        if (onTrap) return missing();
      }
      if (env.BASE_PATH && url.pathname !== env.BASE_PATH && !url.pathname.startsWith(env.BASE_PATH + '/')) return missing();
      return await app(req, env, split ? `https://${env.TRAP_HOST}` : url.origin);
    } catch (e) {
      console.error(JSON.stringify({ event: 'error', path: url.pathname.slice(0, 80), error: String(e).slice(0, 300) }));
      return new Response(onTrap ? 'Internal error' : 'Something went wrong on our side. Please try again in a minute.', { status: 500 });
    }
  },
  async scheduled(_c, env) { await db.cleanUp(env.DB, Date.now()); },
} satisfies ExportedHandler<Settings>;
