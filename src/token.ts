// Signed ids: 4 bytes of time + 8 bytes of HMAC, as 24 hex characters.
// They look like ordinary database ids and need no storage to verify.
const enc = new TextEncoder();
export const hex = (b: ArrayBuffer | Uint8Array) => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');

const keys = new Map<string, Promise<CryptoKey>>();
export async function hmac(secret: string, text: string): Promise<string> {
  let k = keys.get(secret);
  if (!k) keys.set(secret, k = crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']));
  return hex(await crypto.subtle.sign('HMAC', await k, enc.encode(text)));
}
export const sha256 = async (s: string) => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));
export const random = (bytes = 32) => hex(crypto.getRandomValues(new Uint8Array(bytes)));

export function same(a: string, b: string): boolean {
  const x = enc.encode(a), y = enc.encode(b);
  return x.byteLength === y.byteLength && crypto.subtle.timingSafeEqual(x, y);
}

export type Kind = 'folder' | 'mirror' | 'key' | 'session';
const LIFE = 14 * 86400;

export async function issue(secret: string, site: string, kind: Kind, now: number): Promise<string> {
  const t = Math.floor(now / 1000).toString(16).padStart(8, '0');
  return t + (await hmac(secret, `${site}|${kind}|${t}`)).slice(0, 16);
}
export async function valid(secret: string, site: string, kind: Kind, id: string, now: number): Promise<boolean> {
  if (!/^[0-9a-f]{24}$/.test(id)) return false;
  const t = id.slice(0, 8), age = Math.floor(now / 1000) - parseInt(t, 16);
  return age >= -60 && age < LIFE && same(id.slice(8), (await hmac(secret, `${site}|${kind}|${t}`)).slice(0, 16));
}
