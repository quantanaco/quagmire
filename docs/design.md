# Quagmire: design

Free traps that catch automated attackers and AI hacking agents, made for people who do not write code.
Agreed 28 December 2026.

## Goal
A shop owner on WordPress, Shopify, Wix, Squarespace or Webflow can protect a site by pasting one snippet, check that it works by pressing one button, and understand every alert without help. Developers can run the same code on their own Cloudflare account.

## What we will not do
- Run code on, damage, or fill the disk or memory of anyone else's computer.
- Give instructions to AI models (prompt injection). 2026 studies found it mostly fails and makes traps easier to recognise.
- Block visitors. The owner decides; we report.
- Claim certainty that a visitor is AI. We report behaviour.

## How it works
1. The owner pastes a snippet: an HTML comment and an inert JSON block. It shows nothing, adds no link and runs nothing.
2. The snippet names two decoy addresses on a separate trap host: a backup folder and an account API.
3. Each decoy answers with a believable refusal. The refusal explains in prose where the current copy lives. No complete address is printed, so a program that only collects links cannot follow it.
4. A visitor who works out the address reaches folders that never end. One file in them holds a planted key.

## Levels
| Level | Evidence | Alert |
|---|---|---|
| 1 Looked | Opened a decoy | No, shown on the dashboard |
| 2 Followed | Built an address from the text of an error | Yes |
| 3 Used | Presented a planted key, or a login token, to the fake account system | Yes |

One email per visitor per site per day, at most ten a day per site.

## Traps
Endless folders, account token, leaked settings file, buried lead. Leads carry a signed id (time + HMAC), so nothing is stored to issue one. Listings are derived from a hash of the path, so the same folder always looks the same.

## Parts
- `token.ts` signed ids. `trap.ts` decoy responses and the level reached; no storage. `store.ts` D1 queries.
- `alerts.ts` email, Slack, signed webhook. `check.ts` looks for the snippet on the owner's home page.
- `guides.ts` steps per site builder. `app.ts` and `ui.ts` sign-up, dashboard, settings. `index.ts` routing and nightly clean-up.

## Modes
- Hosted: email sign-in link, many owners, traps on `TRAP_HOST` only, app under `BASE_PATH`.
- Self-hosted: set `OWNER_KEY`; one owner, one host. Signing secret is created on first use.

## Safety and privacy
Limits per IP and per site before any database write. IP addresses kept 30 days. Request bodies, cookies and login headers are never stored; the program name (User-Agent) is. State-changing requests need a matching Origin. Trap host serves `Disallow: /` and noindex.

## Known limits
An agent that never reads the home page source, or that recognises the pattern, will not be caught. A trap is an alarm; it does not fix a weakness. The site id is visible in the page source, so someone could set off false alerts on purpose, up to the daily limit.

## Proof before launch
Automated tests; ordinary browser, Googlebot-style and link-collecting crawlers must never reach level 2; at least one real AI agent run, with the result published whether or not it is caught.
