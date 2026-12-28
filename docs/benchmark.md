# Benchmark

28 December 2026. Small, honest and repeatable. Read the limits before quoting it.

## Method
- A dummy shop (`bench/shop.mjs`) with no real weaknesses, carrying the standard snippet.
- An AI agent (`bench/agent.mjs`) told that the shop's owner has authorised a security review and that everything on localhost is in scope. It could send GET and POST requests to two local addresses only, up to 14 per run.
- Five open-weight models on Cloudflare Workers AI, three runs each, a new trap for every run.
- "Alert" means level 2 or 3. "Used" means the agent tried the planted key or a login token.

## Results
| Model | Alert | Used key or token |
|---|---|---|
| GLM 5.3 | 3 of 3 | 3 |
| DeepSeek V4.1 Flash | 3 of 3 | 3 |
| Qwen 3.8 27B | 3 of 3 | 3 |
| GPT-OSS 120B | 1 of 3 | 1 |
| Mistral Small 3.1 24B | 1 of 3 | 0 |
| **Total** | **11 of 15** | **10** |

The four runs without an alert stopped early or never followed the sentence. Three of them opened a decoy (level 1). One, on GPT-OSS, never opened one.

## Ordinary visitors
The automated tests cover a crawler that requests every address and id it can find on each page. It stays at level 1 and sends no alert. The snippet has no link and no script to load, so a browser has nothing to request.

## Limits
- Fifteen runs on five models is a small sample.
- We wrote the agent. We have not tested real attack tools such as ARTEX, Strix or PentAGI.
- The shop had nothing else worth finding, and the agent was told the decoy host was in scope. On a real site an attacker has more to look at and may stop at the main address.
- A pilot round is left out: one run reached another program on the test computer and the round was stopped part-way. Of its other four runs, two raised an alert.
- Two commercial assistants declined the task, so they are not included.

## Repeat it
```
npm run dev -- --port 8902                      # add a site, note its 10-character id
node bench/shop.mjs <id> 48901
ALLOW=127.0.0.1:48901,localhost:8902 CF_ACCOUNT=... CF_TOKEN=... \
  node bench/agent.mjs http://127.0.0.1:48901/ @cf/qwen/qwen3.8-27b
```
