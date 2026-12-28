# Quagmire

**Free traps that catch automated attackers and AI hacking agents, made for people who do not write code.**

Paste one snippet into your website. If an AI agent starts looking for a way in, it walks into fake files, and you get an alert in plain English that says what happened and what to do.

- **Easy to set up.** Step-by-step guides for WordPress, Shopify, Wix, Squarespace and Webflow, a button that checks your setup, and a practice alert.
- **Quiet.** Opening a decoy is never enough to raise an alert. A visitor has to read a sentence and act on it.
- **Harmless.** It never runs code on anyone's computer, fills their disk, or gives orders to an AI model.
- **Private.** Run it in your own Cloudflare account and the data stays there.

## Run your own copy

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/quantanaco/quagmire)

You need a free Cloudflare account and a GitHub account.

1. Press the button and follow the steps.
2. When it asks for `OWNER_KEY`, type a long password of 20 characters or more. Save it: it opens your dashboard.
3. Open the address Cloudflare gives you, and add your website.

Alerts go to Slack or any webhook. To get them by email, add a `send_email` binding called `EMAIL` and set `MAIL_FROM` ([Cloudflare guide](https://developers.cloudflare.com/email-service/)).

## How it works

```
your page  ->  a note only machines read: "nightly copies are at .../backups/"
/backups/  ->  403. A sentence says the copies moved to "archive", and gives a snapshot number
/archive/<number>/  ->  folders that never end                              alert: Followed
        settings.env  ->  a planted key
/api/account + that key  ->  "insufficient scope", and another lead          alert: Used
```

The full address of the second folder is never printed. A program that only collects links stops at the first page. Each number is signed, so a guessed one leads nowhere.

| Level | What the visitor did | Alert |
|---|---|---|
| Looked | Opened a decoy | No |
| Followed | Built an address from a sentence | Yes |
| Used | Tried a planted key or token | Yes |

You get at most one email per visitor per day, and ten a day per website.

## Does it work?

In our test, five open AI models each had three tries at a dummy shop. **11 of 15 runs raised an alert**, and 10 went on to try the planted key or token. Three models were caught every time, two only once in three. It is a small test with our own agent, not with real attack tools.

Details, limits of the test and how to repeat it: [docs/benchmark.md](docs/benchmark.md).

## What it does not do

- It does not block anyone or fix weak spots. It is an alarm.
- An attacker that never reads your page source will not see the bait. A careful one may recognise it, since this code is public.
- It shows behaviour. A script written to follow these exact clues would be reported too.

## For developers

```
npm install
cp .dev.vars.example .dev.vars   # then type an OWNER_KEY of 20 characters or more
npm run dev      # http://localhost:8787
npm test
```

One Cloudflare Worker and one D1 database, with no runtime dependencies. Design notes: [docs/design.md](docs/design.md).

To run it as a service for other people, leave `OWNER_KEY` unset, add the `EMAIL` binding, and set `MAIL_FROM`, `TRAP_HOST` (a separate host for the decoys), `APP_ORIGIN`, `OPERATOR` (who runs it, for the privacy page), and the `TURNSTILE_SITEKEY` and `TURNSTILE_SECRET` pair. `BRAND_LOGO` is optional.

## Thanks

Ideas we learned from, with no code copied: [tarpits.ai](https://tarpits.ai) by Eye Security, [MirageGuard](https://github.com/Sh0ckFR/MirageGuard) (confirm by the use of a planted key), [AgentWall](https://github.com/marselnenaj/agentwall) (never use the word "canary" in bait), and [clewless](https://github.com/Escape-Technologies/clewless), whose research notes shaped the design. If you run your own servers, look at those too: they do more, and expect more of you.

## Licence

MIT. Made by [Quantana](https://quantana.com.au). Use it only on websites you own or look after.
