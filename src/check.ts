/** Accepts what people type ("https://www.Shop.com/about") and returns a public host name, or null. */
export function cleanDomain(raw: string): string | null {
  let host: string;
  try { host = new URL(/^https?:\/\//i.test(raw.trim()) ? raw.trim() : `https://${raw.trim()}`).hostname.toLowerCase().replace(/\.$/, ''); } catch { return null; }
  if (host.length > 253 || !/^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+([a-z]{2,63}|xn--[a-z0-9-]{2,59})$/.test(host)) return null;
  return /\.(local|localhost|internal|lan|home|corp|test|invalid|example|onion|arpa)$/.test(host) ? null : host;
}

export type Check = 'found' | 'missing' | 'unreachable' | 'refused';
const MAX = 3_000_000;

export async function checkSite(domain: string, id: string, get: typeof fetch = fetch): Promise<Check> {
  try {
    let url = `https://${domain}/`;
    for (let hop = 0; hop < 5; hop++) {
      const r = await get(url, { redirect: 'manual', signal: AbortSignal.timeout(10_000), headers: { 'user-agent': 'Mozilla/5.0 (compatible; QuagmireCheck/1.0)', accept: 'text/html', 'cache-control': 'no-cache' } });
      const to = r.headers.get('location');
      if (r.status >= 300 && r.status < 400 && to) {
        await r.body?.cancel();
        const next = new URL(to, url);
        if (!cleanDomain(next.hostname) || next.port || !/^https?:$/.test(next.protocol)) return 'unreachable';
        url = next.href; continue;
      }
      if ([401, 403, 429, 503].includes(r.status)) { await r.body?.cancel(); return 'refused'; }
      if (!r.ok || !r.body) { await r.body?.cancel(); return 'unreachable'; }
      // Read in pieces and stop as soon as the id appears.
      const dec = new TextDecoder(); let tail = '', size = 0;
      for await (const part of r.body) {
        const text = tail + dec.decode(part, { stream: true });
        if (text.includes(`/s/${id}/`) || text.includes(`svc-${id}`)) return 'found';
        tail = text.slice(-64); size += part.byteLength;
        if (size > MAX) break;
      }
      return 'missing';
    }
    return 'unreachable';
  } catch { return 'unreachable'; }
}
