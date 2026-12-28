import { describe, expect, it } from 'vitest';
import { checkSite, cleanDomain } from '../src/check';
const fake = (pages: Record<string, Response>) => (async (u: string) => pages[u]?.clone() ?? new Response('', { status: 404 })) as unknown as typeof fetch;
describe('cleanDomain', () => {
  it('accepts what people type', () => { expect(cleanDomain(' https://www.Shop.com.au/about?x=1 ')).toBe('www.shop.com.au'); expect(cleanDomain('myshop.com')).toBe('myshop.com'); });
  it('refuses private and odd addresses', () => { for (const x of ['', 'localhost', '127.0.0.1', '10.0.0.1', '[::1]', '2130706433', 'nas.local', 'db.internal', 'a b.com', 'javascript:alert(1)', 'http://169.254.169.254/']) expect(cleanDomain(x), x).toBeNull(); });
});
describe('checkSite', () => {
  const id = 'a1b2c3d4e5';
  it('finds the code, also after a redirect', async () => {
    expect(await checkSite('a.com', id, fake({ 'https://a.com/': new Response(null, { status: 301, headers: { location: 'https://www.a.com/' } }), 'https://www.a.com/': new Response(`<p>hi</p><script id="svc-${id}">`) }))).toBe('found');
  });
  it('finds it across two pieces of the page', async () => {
    const e = new TextEncoder(), body = new ReadableStream({ start(c) { c.enqueue(e.encode('<script id="svc-a1b2')); c.enqueue(e.encode('c3d4e5">')); c.close(); } });
    expect(await checkSite('a.com', id, (async () => new Response(body)) as unknown as typeof fetch)).toBe('found');
  });
  it('says what went wrong', async () => {
    expect(await checkSite('a.com', id, fake({ 'https://a.com/': new Response('<p>hi</p>') }))).toBe('missing');
    expect(await checkSite('a.com', id, fake({ 'https://a.com/': new Response('', { status: 403 }) }))).toBe('refused');
    expect(await checkSite('a.com', id, fake({}))).toBe('unreachable');
    expect(await checkSite('a.com', id, fake({ 'https://a.com/': new Response(null, { status: 302, headers: { location: 'http://127.0.0.1/' } }) }))).toBe('unreachable');
  });
});
