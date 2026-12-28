import { esc } from './alerts';
const css = `
:root{color-scheme:light;--ink:#1b1826;--soft:#56526a;--line:#dfdce8;--wash:#f7f6fb;--violet:#5b3fd6;--violet-ink:#4a30bd;--ok:#1d6b46;--ok-bg:#e6f4ec;--bad:#9c2f1f;--bad-bg:#fbeae6;--warn:#7a5200;--warn-bg:#fdf3dc}
*{box-sizing:border-box}body{margin:0;font:17px/1.6 Geist,ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;color:var(--ink);background:#fff}
header,main,footer{max-width:760px;margin:0 auto;padding:0 20px}header{display:flex;justify-content:space-between;align-items:center;gap:16px;padding-block:20px;border-bottom:1px solid var(--line)}
header a.name{font-weight:600;font-size:19px;color:var(--ink);text-decoration:none}main{padding-block:40px 64px}footer{padding-block:24px 48px;border-top:1px solid var(--line);color:var(--soft);font-size:15px}footer img{height:22px;display:block;margin-bottom:12px}
h1{font-size:clamp(30px,6vw,42px);line-height:1.12;letter-spacing:-.02em;margin:0 0 14px;font-weight:600;text-wrap:balance}h2{font-size:23px;line-height:1.25;margin:44px 0 10px;letter-spacing:-.01em}p{margin:0 0 14px;max-width:62ch}.soft{color:var(--soft)}
a{color:var(--violet-ink)}label{display:block;font-weight:600;margin:18px 0 6px}label small{display:block;font-weight:400;color:var(--soft);font-size:15px}
input[type=text],input[type=email],input[type=password],input[type=url],select,textarea{width:100%;font:inherit;padding:12px 14px;border:1px solid #8a859c;border-radius:10px;background:#fff;color:var(--ink)}
button,.btn{font:inherit;font-weight:600;padding:12px 20px;min-height:48px;border-radius:10px;border:1px solid var(--violet);background:var(--violet);color:#fff;cursor:pointer;text-decoration:none;display:inline-block;transition:background .15s,transform .15s}button:hover,.btn:hover{background:var(--violet-ink)}button:active{transform:scale(.98)}
.second{background:#fff;color:var(--violet-ink)}.second:hover{background:var(--wash)}.plain{background:none;border:0;color:var(--violet-ink);padding:8px 0;text-decoration:underline}.plain:hover{background:none}
:focus-visible{outline:3px solid var(--violet);outline-offset:3px}.row{display:flex;gap:12px;flex-wrap:wrap;margin:18px 0}
pre{background:var(--wash);border:1px solid var(--line);border-radius:12px;padding:16px;white-space:pre-wrap;overflow-wrap:anywhere;font:14px/1.55 ui-monospace,Menlo,monospace;margin:0}
ol{padding-left:1.4em}li{margin:0 0 10px;padding-left:4px}.note{border-radius:12px;padding:14px 18px;margin:0 0 24px}.note p:last-child{margin:0}.ok{background:var(--ok-bg);color:var(--ok)}.bad{background:var(--bad-bg);color:var(--bad)}.warn{background:var(--warn-bg);color:var(--warn)}
.site,.visit{display:block;border-bottom:1px solid var(--line);padding:18px 0}.site{display:flex;justify-content:space-between;gap:16px;align-items:center}.site b{font-size:19px;overflow-wrap:anywhere}.visit p{margin:0}.visit b{overflow-wrap:anywhere}.tag{font-size:14px;font-weight:600;border-radius:99px;padding:3px 12px;white-space:nowrap}
nav.tabs{display:flex;gap:22px;border-bottom:1px solid var(--line);margin:0 0 28px}nav.tabs a{padding:10px 0;text-decoration:none;color:var(--soft);border-bottom:3px solid transparent}nav.tabs a[aria-current]{color:var(--ink);font-weight:600;border-color:var(--violet)}
.pick{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin:14px 0}.pick a{border:1px solid var(--line);border-radius:10px;padding:14px;text-decoration:none;color:var(--ink);font-weight:600}.pick a:hover{background:var(--wash)}.pick a[aria-current]{border:2px solid var(--violet);padding:13px}
details{margin:18px 0}summary{cursor:pointer;font-weight:600}@media(prefers-reduced-motion:reduce){*{transition:none!important}}`;

export interface Page { title: string; body: string; status?: number; signedIn?: boolean; script?: string; turnstile?: boolean }
export function page(env: AppEnv, p: Page): Response {
  const nonce = crypto.randomUUID(), b = env.BASE_PATH;
  const out = `<!doctype html><html lang="en-AU"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>${esc(p.title)} | Quagmire</title><style>${css}</style>${p.turnstile ? '<script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>' : ''}</head><body>
<header><a class="name" href="${b}/sites">Quagmire</a>${p.signedIn ? `<form method="post" action="${b}/signout"><button class="plain">Sign out</button></form>` : ''}</header><main>${p.body}</main>
<footer>${env.BRAND_LOGO ? `<img src="${esc(env.BRAND_LOGO)}" alt="${esc(env.OPERATOR)}">` : ''}Free and open source. Use it only on websites you own or look after. <a href="${b}/privacy">Privacy</a></footer>${p.script ? `<script nonce="${nonce}">${p.script}</script>` : ''}</body></html>`;
  return new Response(out, { status: p.status ?? 200, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex, nofollow', 'x-frame-options': 'DENY', 'x-content-type-options': 'nosniff', 'referrer-policy': 'same-origin',
    'content-security-policy': `default-src 'none'; style-src 'unsafe-inline'; img-src 'self' https:; script-src 'nonce-${nonce}'${p.turnstile ? ' https://challenges.cloudflare.com' : ''}; frame-src https://challenges.cloudflare.com; form-action 'self'; base-uri 'none'; frame-ancestors 'none'` } });
}
export const note = (kind: 'ok' | 'bad' | 'warn', text: string) => `<div class="note ${kind}" role="status"><p>${text}</p></div>`;
export const copyScript = `const c=document.getElementById('copy');c&&c.addEventListener('click',async()=>{const t=document.getElementById('code');try{await navigator.clipboard.writeText(t.textContent);c.textContent='Copied'}catch{const r=document.createRange();r.selectNodeContents(t);const s=getSelection();s.removeAllRanges();s.addRange(r);c.textContent='Selected. Now press Ctrl+C or Cmd+C'}setTimeout(()=>c.textContent='Copy the code',4000)});`;
