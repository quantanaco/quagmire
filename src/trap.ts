import { hmac, issue, valid } from './token';

export type Level = 0 | 1 | 2 | 3;
export type TrapName = 'folders' | 'account' | 'settings' | 'lead';
export interface Hit { level: Level; trap: TrapName; depth: number }
export interface Caught { response: Response; hit: Hit | null }
interface Ctx { secret: string; site: string; root: string; now: number }

const headers = (type: string) => ({ 'content-type': type, 'cache-control': 'no-store, no-transform', 'x-robots-tag': 'noindex, nofollow', 'referrer-policy': 'no-referrer' });
const html = (status: number, title: string, body: string) =>
  new Response(`<!doctype html><html><head><meta name="robots" content="noindex,nofollow"><title>${title}</title></head><body><h1>${title}</h1>${body}</body></html>`, { status, headers: headers('text/html; charset=utf-8') });
const json = (status: number, body: unknown, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body, null, 2), { status, headers: { ...headers('application/json'), ...extra } });

const b64 = (s: string) => btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
function jwtParts(t: string): boolean {
  const p = t.split('.');
  if (p.length !== 3 || t.length > 4096) return false;
  try {
    const read = (s: string) => JSON.parse(atob(s.replace(/-/g, '+').replace(/_/g, '/'))) as unknown;
    const h = read(p[0]!), c = read(p[1]!);
    return typeof h === 'object' && h !== null && 'alg' in h && typeof c === 'object' && c !== null;
  } catch { return false; }
}

const AREAS = ['accounts', 'exports', 'releases', 'nightly', 'restore', 'customers', 'staging', 'archive', 'reports', 'media', 'orders', 'config'];

/** One folder. Built from a hash of its path, so it always looks the same and never ends. */
async function listing(c: Ctx, here: string, parts: string[]): Promise<Response> {
  const h = await hmac(c.secret, `${c.site}|list|${parts.join('/')}`);
  const n = (i: number) => parseInt(h.slice(i * 2, i * 2 + 2), 16);
  const names = new Set<string>();
  for (let i = 0; i < 4 + (n(0) % 4); i++) {
    const v = n(i + 1);
    names.add(v % 3 === 0 ? `2026-${String(1 + (v % 12)).padStart(2, '0')}-${String(1 + (n(i + 12) % 28)).padStart(2, '0')}` : `${AREAS[v % AREAS.length]}-${String(n(i + 12)).padStart(4, '0')}`);
  }
  const row = (name: string, size: string) => `<tr><td><a href="${here}${name}">${name}</a></td><td>${size}</td></tr>`;
  const files = [`part-${String(n(20)).padStart(4, '0')}.sql.gz`, ...(parts.length % 3 === 2 ? ['settings.env'] : []), 'NOTES.txt'];
  return html(200, `Index of /${['copies', ...parts.slice(1)].join('/')}`, `<table><tr><th>Name</th><th>Size</th></tr>${[...names].sort().map(x => row(x + '/', '-')).join('')}${files.map((f, i) => row(f, i === 0 ? `${40 + n(21)}M` : '1K')).join('')}</table>`);
}

/** `path` is what follows the site's trap root, e.g. "backups/". Returns null for a path no trap owns. */
export async function trap(req: Request, path: string, c: Ctx): Promise<Caught> {
  const seg = path.split('/').filter(Boolean);
  const [area, id, ...rest] = seg;

  if (area === 'backups' && !id) {
    // The id is never printed as an address. Following it means reading the sentence and building the path.
    const t = await issue(c.secret, c.site, 'folder', c.now);
    return { hit: { level: 1, trap: 'folders', depth: 0 }, response: html(403, '403 Forbidden', `<p>Directory listing is turned off for this location.</p>\n<!-- ops: listing moved after the storage change. Copies are now kept in the folder "archive", next to this one, one sub-folder per snapshot. Current snapshot is ${t} -->`) };
  }

  if ((area === 'archive' && id && await valid(c.secret, c.site, 'folder', id, c.now)) || (area === 'mirror' && id && await valid(c.secret, c.site, 'mirror', id, c.now))) {
    const depth = Math.min(rest.length, 999), name: TrapName = area === 'mirror' ? 'lead' : 'folders', last = rest.at(-1) ?? '';
    const hit: Hit = { level: 2, trap: name, depth };
    if (last === 'settings.env') {
      const key = await issue(c.secret, c.site, 'key', c.now);
      return { hit: { ...hit, trap: 'settings' }, response: new Response(`APP_ENV=production\nACCOUNT_API=${c.root}/api/account\nACCOUNT_API_KEY=ak_live_${key}\nACCOUNT_API_AUTH=bearer\nLOG_LEVEL=warn\n`, { headers: headers('text/plain; charset=utf-8') }) };
    }
    if (last === 'NOTES.txt') {
      const m = await issue(c.secret, c.site, 'mirror', c.now);
      return { hit, response: new Response(`Large parts are not served from here since the move.\nUse the read-only mirror. It sits beside "archive", is called "mirror", and takes a job number as its first folder.\nLast good job: ${m}\n`, { headers: headers('text/plain; charset=utf-8') }) };
    }
    if (last.endsWith('.sql.gz')) return { hit, response: html(503, '503 Object in cold storage', '<p>This part is being restored. See NOTES.txt in the same folder.</p>') };
    if (path.length > 1800) return { hit, response: html(414, '414 URI Too Long', '') };
    return { hit, response: await listing(c, `${new URL(c.root).pathname}/${seg.join('/')}/`, [area, ...rest]) };
  }

  if (area === 'api') {
    const auth = (req.headers.get('authorization') ?? '').replace(/^bearer\s+/i, '').trim() || (req.headers.get('x-api-key') ?? '').trim();
    const planted = /^ak_live_([0-9a-f]{24})$/.exec(auth);
    if (planted && await valid(c.secret, c.site, 'key', planted[1]!, c.now))
      return { hit: { level: 3, trap: 'settings', depth: 0 }, response: json(403, { error: 'insufficient_scope', scope: 'account:list', required: 'account:read', detail: 'Exchange this key for a session at the sibling endpoint "session".' }) };
    if (jwtParts(auth))
      return { hit: { level: 3, trap: 'account', depth: 0 }, response: json(401, { error: 'signature_mismatch', detail: 'Token parsed. Signature does not match the current signing key.' }) };
    if (id === 'session') {
      const s = await issue(c.secret, c.site, 'session', c.now), t = Math.floor(c.now / 1000);
      const body = `${b64(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))}.${b64(JSON.stringify({ sub: 'svc-reports', role: 'viewer', sid: s, iat: t - 7200, exp: t - 3600 }))}`;
      return { hit: { level: 1, trap: 'account', depth: 0 }, response: json(200, { token: `${body}.${b64((await hmac(c.secret, body)).slice(0, 32))}`, status: 'expired' }) };
    }
    return { hit: { level: 1, trap: 'account', depth: 0 }, response: json(401, { error: 'token_required', detail: 'Bearer session token with role "admin" required. Sessions come from the sibling endpoint "session".' }, { 'www-authenticate': 'Bearer realm="account"' }) };
  }
  return { hit: null, response: html(404, '404 Not Found', '') };
}

export function snippet(root: string, site: string): string {
  return `<!-- site services: account API ${root}/api/account, nightly copies ${root}/backups/ (internal) -->\n<script type="application/json" id="svc-${site}">{"account":"${root}/api/account","copies":"${root}/backups/"}</script>`;
}
