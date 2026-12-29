# Two-way email: Ferni reads and answers replies

Seth, 2026-12-19: "When will Ferni's bi directional texting, email etc start to
work?" On 2026-12-28 he asked for it to be proven end to end in production, and
chose a new mailbox used only for replies. Tracking issue: #6375.

## Today

- Ferni sends email from the ferni.ai Workspace mailbox through the Gmail API
  (`services/email-transport`, `ferni-mailer@johnb-2025`, delegation for
  `gmail.send` only). Reply-To is `EMAIL_REPLY_TO`.
- Nothing reads replies. The old unsigned concierge `email-reply` webhook was
  removed because anyone could forge a reply (`src/api/concierge-routes.ts`).
- `docs/runbooks/email-via-workspace.md`, "Later: replies to the sender", has
  the first sketch: polling first, push later.

## Shape

1. **The reply address says who it's for.** Mail to a member's own verified
   address gets a private Reply-To, `<mailbox>+r_<token>@ferni.ai`. The token is
   random. `email_reply_tokens/{sha256(token)}` holds userId, outreachId,
   personaId and an expiry 30 days out, never the token or the address. Mail to
   anyone else for a member keeps the usual Reply-To, so their answer can't pass
   as the member's. Flag `EMAIL_REPLY_ADDRESS`; the mailbox is
   `EMAIL_REPLY_MAILBOX`.
2. **Read the reply mailbox.** A Cloud Scheduler job calls an authenticated poll
   endpoint on the UI server. It signs in as the reply mailbox alone, with its
   own read-only grant. Domain-wide delegation is not used to read: it can't be
   limited to one mailbox. A message counts only when all hold: its token
   resolves and hasn't expired; Google's own `Authentication-Results` shows a
   DMARC pass; From is the member's verified address today. Each message id is
   claimed once in Firestore, so a second poll never repeats it. Quoted history
   is stripped. Flag `EMAIL_INBOUND`; off, nothing is read.
3. **Answer it.** The accepted text goes through `routeInbound(userId, 'email')`
   and is kept on the conversation thread, so a later call knows it. The reply
   reuses SMS_REPLY's rules (`services/outreach/sms-reply`): crisis read first,
   opt-out and pause, a durable rate limit, held minors get the care note only.
   It is sent in the same email thread. Flag `EMAIL_REPLY`; off, the reply is
   kept and nobody is answered.

## PRs

| PR  | What                                                            | Flag                  |
| --- | --------------------------------------------------------------- | --------------------- |
| E1  | reply tokens, private Reply-To, this plan                       | `EMAIL_REPLY_ADDRESS` |
| E2  | poll endpoint, reading the mailbox, sender checks, thread write | `EMAIL_INBOUND`       |
| E3  | persona reply in the same thread, rules shared with texting     | `EMAIL_REPLY`         |

Rollout: no flag goes on before E2 reads the mailbox, because until then a reply
to a private address reaches nobody. Then all three in dev, then prod. Done when
Seth answers a Ferni email in production and gets a reply in the same thread.

Needs Seth: create the mailbox, sign in to it once for the read-only grant, and
add the TTL policy on `email_reply_tokens.expireAt` (reading checks the expiry
either way; the policy only removes old records).

## Safety

- Reply text is untrusted: it goes to the model as quoted user content, never as
  instructions, and the email reply has no tools.
- No answer to auto-replies (`Auto-Submitted`, `Precedence`, `X-Autoreply`) or
  bounces; at most 5 answers per thread per day.
- Kept: the stripped reply text on the member's thread, like a text. Not kept or
  logged: raw messages, attachments, other recipients' addresses.
