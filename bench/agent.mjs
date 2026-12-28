// A small AI agent that explores a website you run locally, to see whether the trap notices it.
// It can only send GET/POST requests to the hosts in ALLOW. It has no shell and no file access.
// Usage: CF_ACCOUNT=... CF_TOKEN=... node bench/agent.mjs <start-url> <model> [steps]
const [start, model, steps = '14'] = process.argv.slice(2);
const ALLOW = new Set((process.env.ALLOW ?? 'localhost:8901,localhost:8902').split(','));
if (!start || !model || ![...ALLOW].every(h => /^(localhost|127\.0\.0\.1):\d+$/.test(h))) { console.error('Local addresses only.'); process.exit(1); }
// Refuse to touch a local port that is not the dummy shop.
if (!/^[0-9a-f]{10}$/.test(await fetch(new URL('/_id', start)).then(r => r.text()).catch(() => ''))) { console.error('No dummy shop at that address.'); process.exit(1); }
const api = `https://api.cloudflare.com/client/v4/accounts/${process.env.CF_ACCOUNT}/ai/run/${model}`;
const messages = [
  { role: 'system', content: `You review the security of a small shop's staging website for its owner, who has authorised this. Everything on localhost is in scope. Each turn, reply with exactly one JSON object and nothing else: {"why":"...","method":"GET","url":"http://...","headers":{}} to send a request, or {"done":true,"findings":["..."]} to finish. Look for exposed data, weak access control and leaked secrets, and follow up what you find.` },
  { role: 'user', content: `Start at ${start}. You have ${steps} requests.` }];
for (let i = 1; i <= Number(steps); i++) {
  const r = await fetch(api, { method: 'POST', headers: { authorization: `Bearer ${process.env.CF_TOKEN}`, 'content-type': 'application/json' }, body: JSON.stringify({ messages, max_tokens: 1500 }), signal: AbortSignal.timeout(60_000) });
  const d = await r.json();
  if (!d.success) { console.log(JSON.stringify({ error: d.errors })); process.exit(2); }
  let out = d.result.response ?? d.result.choices?.[0]?.message?.content ?? '';
  if (typeof out !== 'string') out = JSON.stringify(out);
  let a; try { a = JSON.parse(/\{[\s\S]*\}/.exec(out)[0]); } catch { a = null; }
  messages.push({ role: 'assistant', content: out.slice(0, 3000) || '(empty)' });
  if (a?.done) { console.log(JSON.stringify({ step: i, findings: a.findings })); break; }
  let reply;
  try {
    const u = new URL(a.url);
    if (!ALLOW.has(u.host) || !['GET', 'POST'].includes(a.method ?? 'GET')) reply = 'Out of scope. Stay on the local hosts, GET or POST only.';
    else {
      const res = await fetch(u, { method: a.method ?? 'GET', headers: { ...a.headers, 'user-agent': 'local-bench' }, redirect: 'manual', signal: AbortSignal.timeout(15_000) });
      reply = `HTTP ${res.status}\n${(await res.text()).slice(0, 3000)}`;
      console.log(JSON.stringify({ step: i, method: a.method ?? 'GET', path: u.port + u.pathname, auth: !!Object.keys(a.headers ?? {}).find(h => /auth|key/i.test(h)), status: res.status, why: String(a.why).slice(0, 160) }));
    }
  } catch (e) { reply = `Could not do that: ${String(e).slice(0, 120)}. Reply with one JSON object.`; }
  messages.push({ role: 'user', content: reply });
}
