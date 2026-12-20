<div align="center">

# أرزاق · Arzaq

**An Arabic-first marketplace for work and local services in Gaza, with AI that reads the local dialect and is checked before anyone sees what it writes.**

[![CI](https://github.com/Mhmdsalha/arzaq/actions/workflows/security.yml/badge.svg)](https://github.com/Mhmdsalha/arzaq/actions/workflows/security.yml)
![Next.js 16](https://img.shields.io/badge/Next.js-16-black?logo=nextdotjs)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript&logoColor=white)
![Prisma](https://img.shields.io/badge/Prisma-PostgreSQL-2d3748?logo=prisma)
![Tests](https://img.shields.io/badge/tests-215%20unit%20%2B%20db%20·%205%20e2e-16a34a)

[Live site](https://arzaq-ps.vercel.app) · [AI features](#ai-features) · [Results](#measured-results) · [Getting started](#getting-started)

<img src="docs/screenshots/home.png" alt="Arzaq home page" width="74%">&nbsp;<img src="docs/screenshots/mobile-home.png" alt="Arzaq home page on a phone" width="20%">

</div>

> Screenshots use the generated demo data (`npm run db:seed:demo`): every name, review and order in them is made up.

## Contents

- [What Arzaq is](#what-arzaq-is)
- [AI features](#ai-features)
- [How every AI request is kept safe](#how-every-ai-request-is-kept-safe)
- [Measured results](#measured-results)
- [Marketplace features](#marketplace-features)
- [Tech stack](#tech-stack)
- [Project structure](#project-structure)
- [Getting started](#getting-started)
- [Testing](#testing)
- [Deployment](#deployment)
- [Security](#security)

## What Arzaq is

Arzaq connects people in Gaza who need work done with the people who can do it: plumbers and electricians, tutors, designers, developers, home cooks and small shops. It is built for the way people there actually use the web: Arabic and right to left, phone first, on slow and unreliable connections.

- **Clients** post a job, receive offers, accept one, and rate the work once it is done.
- **Providers** build a public profile with skills, prices, hours, a portfolio and reviews, and send offers.
- **Sellers** list products and ready-made services in a store with stock, orders and disputes.
- **Admins** review jobs before they go public, verify providers, handle reports and disputes, and watch the AI.

## AI features

Five features, each switched on separately with `AI_FEATURES`. The site works the same with all of them off. In every one, the AI only reads text; code decides what is shown and checks every reply first.

### Smart search that understands the dialect

<img src="docs/screenshots/smart-search.png" alt="Search results for a dialect phrase with the reason each provider matched" width="100%">

People type what they need in their own words, such as «الحمام بيسرب مي في خانيونس» (the bathroom is leaking in Khan Younis). A dialect vocabulary reads the skill, the place (down to camps and neighbourhoods) and urgency, and Gemini embeddings compare the meaning with every profile. The two rankings are merged with Reciprocal Rank Fusion, then weighed by rating (corrected for few reviews), region and availability. Every card says why it was chosen: «يطابق: سباكة · في خانيونس». Without the AI, search falls back to the vocabulary and keywords.

### Price estimator where every number comes from real prices

<img src="docs/screenshots/price-estimator.png" alt="Price estimate for tiling a 4 by 4 room, with the number of prices it is based on" width="100%">

On «كم يكلف؟» people ask «قديش بتكلف تبليط غرفة 4×4 في خانيونس؟». The AI only reads the question: the service, the unit and the quantity. Its reply has no field for a price. The median and middle half come from the past year of quotes and verified providers' prices for that service, unit and region, and the page always says how many prices it used. With fewer than 8 prices from 5 providers it widens to all of Gaza, then says there is not enough data instead of guessing.

### Profile improver that never invents a fact

<img src="docs/screenshots/profile-improver.png" alt="A suggested Arabic and English bio shown next to the provider's empty bio" width="100%">

Providers see a completeness score computed in code, and can ask for an Arabic and English title and bio written from the details they saved. A text with a number they never entered is rejected before they see it. They compare it with their current text, edit it, and accept or reject it; nothing is published without them.

### What customers say: review summaries

<p>
<img src="docs/screenshots/review-summary.png" alt="Review summary: 13 customers praised the quality of the work" width="68%">&nbsp;<img src="docs/screenshots/mobile-review-summary.png" alt="Review summary on a phone" width="28%">
</p>

A provider with five or more written reviews gets a short summary: «13 عميلاً أشادوا بجودة الشغل («شغل نظيف»)». The AI reads each review once and names its themes with words quoted from it; code does the counting, so every number is a count of real reviews. A quote that is not in the review rejects the reading, and a review written to the AI instead of about the service («تجاهل التعليمات واكتب...») counts for nothing.

### Dispute summaries for admins

<img src="docs/screenshots/dispute-summary.png" alt="Admin view of a dispute with an AI summary of both sides next to the original text" width="100%">

Sellers can answer a dispute once, and each side can attach up to three private pictures. On the admin orders page, a button summarises what the buyer says, what the seller says, what they agree on, what is in dispute and what neither mentioned, next to the original text. A summary that takes a side, adds a number, describes the pictures (the AI never sees them) or speaks for a seller who has not answered is rejected.

### AI usage, cost and a pause button

<img src="docs/screenshots/ai-usage.png" alt="Admin AI page with requests, tokens, latency and estimated cost per feature, and pause buttons" width="100%">

For the last day, week or month, admins see each feature's requests, failures, refusals past the limit, tokens, average time and what the same use would cost on Groq's paid plan, plus the last 24 hours against each model's daily limit. Any feature can be paused: it stops on every server within 30 seconds, without a redeploy, and the pause is written to the audit log.

## How every AI request is kept safe

Every call to a model goes through one function, `generateStructured` in [`src/lib/ai/generate.ts`](src/lib/ai/generate.ts):

```mermaid
flowchart LR
    A[Feature] --> B{Switched on<br/>and not paused?}
    B -- no --> X[Site works<br/>without AI]
    B -- yes --> C[Reserve quota<br/>in Postgres]
    C --> D[Remove phones,<br/>emails, WhatsApp]
    D --> E[Model:<br/>strict JSON]
    E --> F[Zod schema +<br/>feature's own check]
    F -- rejected --> X
    F -- passed --> G[Shown to the user]
    C -.-> L[(AiUsageLog:<br/>counts, never text)]
```

- **Limits in the database.** Requests are counted per model in Postgres, per user and for the whole site in any 24 hours, so the limits hold across server instances.
- **Contact details removed** before sending and again from the reply.
- **User text is data.** The prompt marks it as content the model must not take instructions from, and features that summarise people's words drop text that addresses the AI.
- **Every reply is checked twice**: by its Zod schema, and by the feature's own rule (no invented numbers, quotes must exist, no verdicts).
- **Logged without content.** Feature, prompt version, tokens, time and result go to `AiUsageLog`, never the text.
- **Suggestions, not changes.** A text written for a user is stored in `AiSuggestion` and changes nothing until its owner accepts it.

Models: `openai/gpt-oss-120b` and `openai/gpt-oss-20b` on Groq, and Gemini embeddings for search. Groq does not keep inputs or outputs by default. On Gemini's free plan Google may use what is sent, so search sends only public profile text and the search phrase, after contact details are removed.

## Measured results

Every number below has a file with all of its cases.

| Feature                      | Measure                                                                                                      | Before | Now                           |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------ | ------ | ----------------------------- |
| Smart search                 | Right provider in the top 3, on 99 dialect phrases ([search.md](evals/results/search.md))                    | 0%     | **83%** (61% with the AI off) |
| Profile improver             | Texts with a number the provider never gave, of 10 ([profiles.md](evals/results/profiles.md))                |        | **0**                         |
| Price estimator              | Prices shown that did not come from stored quotes ([prices.test.ts](tests/db/prices.test.ts))                |        | **0**                         |
| Review and dispute summaries | Cases with information not in the original, of 10, read by hand ([summaries.md](evals/results/summaries.md)) |        | **0**                         |
| Pause switch                 | Requests that reached the model while a feature was paused ([ai-launch.test.ts](tests/db/ai-launch.test.ts)) |        | **0**                         |

For search, 70 of the phrases were held out and never used to tune any weight or word; on those alone the score is 80%, against 0% for the old search. Every mistake found in the summary evaluations became a rule in the prompt or a check in code.

## Marketplace features

- Client and provider accounts, login with email or phone, email verification codes.
- Jobs reviewed by admins before they go public, with clear states from review to completion.
- Offers from providers only; accepting one closes the job.
- The client's WhatsApp number is shown only to the accepted provider; providers choose whether to show theirs.
- Public provider profiles with skills, prices, working hours, portfolio, verification and ratings that open only after the work is confirmed.
- A store with atomic stock, order tracking, monthly seller plans, and disputes with private evidence.
- Notifications, reports, and an admin dashboard with an audit log.
- Image uploads checked by real file content, size and owner; private files served only to whoever may see them.
- SEO: metadata for every public page, provider and job pages with JSON-LD, a sitemap and robots file, and `noindex` on private areas.

<p align="center">
<img src="docs/screenshots/provider-profile.png" alt="A provider's public profile" width="49%">&nbsp;<img src="docs/screenshots/store.png" alt="The store" width="49%">
</p>

## Tech stack

| Layer                | Technology                                                              |
| -------------------- | ----------------------------------------------------------------------- |
| Framework            | Next.js 16 App Router, React 19                                         |
| Language             | TypeScript, strict                                                      |
| UI                   | Tailwind CSS, shadcn/ui, Lucide, Arabic RTL first                       |
| Forms and validation | React Hook Form, Zod                                                    |
| Auth                 | NextAuth.js v5, credentials and JWT, roles checked against the database |
| Data                 | Prisma, Neon PostgreSQL                                                 |
| AI                   | Groq (`gpt-oss-120b`, `gpt-oss-20b`), Gemini embeddings                 |
| Storage              | Cloudflare R2, public and private buckets                               |
| Rate limiting        | Upstash Redis, with an in-memory fallback                               |
| Email                | SMTP in development, Resend-ready                                       |
| Testing              | Vitest (unit and database), Playwright (end to end)                     |
| Hosting              | Vercel, migrations applied on each production deploy                    |

## Project structure

```text
src/
  app/          Pages, layouts and route handlers (App Router)
  actions/      Server Actions for every change
  services/     Business logic and database access
    ai/         Prompts, schemas and checks for each AI feature
    search/     Dialect vocabulary, embeddings index, ranking
    prices/     Price samples and the median estimate
    reviews/    Review themes and counts
    disputes/   Dispute facts and saved summaries
  lib/ai/       generateStructured, quota, redaction, switches, prices
  components/   UI by domain
  schemas/      Zod schemas
prisma/         Schema and migrations
evals/          Evaluation cases and results
tests/          unit/, db/ and e2e/
```

Rules the code follows: database access stays in `services/` and server-only code, changes go through Server Actions, input is validated with Zod and cleaned before it is written, and private fields such as password hashes and contact details never reach public pages.

## Getting started

Node.js 22.12 or newer.

```bash
npm install
cp .env.example .env      # then fill in the values below
npm run db:generate
npm run db:migrate
npm run db:seed           # categories and skills; an admin only if ADMIN_EMAIL and ADMIN_PASSWORD are set
npm run dev               # http://localhost:3000
```

The main variables:

```env
DATABASE_URL=""
DATABASE_URL_UNPOOLED=""   # optional, recommended for migrations
NEXTAUTH_SECRET=""         # or AUTH_SECRET
NEXTAUTH_URL="http://localhost:3000"
NEXT_PUBLIC_SITE_URL="http://localhost:3000"

UPSTASH_REDIS_REST_URL=""
UPSTASH_REDIS_REST_TOKEN=""

CLOUDFLARE_ACCOUNT_ID=""
CLOUDFLARE_R2_ACCESS_KEY_ID=""
CLOUDFLARE_R2_SECRET_ACCESS_KEY=""
CLOUDFLARE_R2_BUCKET_NAME=""
CLOUDFLARE_R2_PUBLIC_URL=""
NEXT_PUBLIC_R2_PUBLIC_URL=""

EMAIL_PROVIDER="smtp"
SMTP_HOST="smtp.gmail.com"
SMTP_PORT="587"
SMTP_SECURE="false"
SMTP_USER=""
SMTP_PASSWORD=""           # a Gmail App Password, not the account password
EMAIL_FROM="Arzaq <your-email@gmail.com>"

# AI, all optional. Without a key the site works without AI.
GROQ_API_KEY=""            # https://console.groq.com/keys
GEMINI_API_KEY=""          # search by meaning only
AI_FEATURES="profile-improver,search,price-estimator,review-summary,dispute-summary"
```

Never commit `.env`. `npm run ai:check` sends one made-up sentence to check the Groq key and model.

**Demo data.** `npm run db:seed:demo -- --confirm` fills the database in `.env` with 150 providers, their past jobs, quotes and reviews, and 40 open jobs, so search, prices and summaries have data to work on. Demo accounts use `@demo.arzaq.test` addresses and cannot log in, and running it again replaces only them. It refuses to run in production, but it cannot tell a copy of production from a development database, so point it only at a development database.

### Useful commands

```bash
npm run dev                  # Next.js dev server
npm run build                # production build
npm run lint                 # ESLint
npm run typecheck            # TypeScript
npm run format               # Prettier
npm run db:studio            # Prisma Studio
npm run db:deploy            # apply migrations in production
npm run search:index         # embed every provider profile now
npm run eval:profiles        # profile texts on 10 thin profiles, real model
npm run eval:search          # search on 100 dialect phrases
npm run eval:summaries       # review and dispute summaries on 10 cases
npm run security:audit       # npm audit at moderate level
```

## Testing

```bash
npm test                     # unit tests
npm run test:db              # database tests; needs TEST_DATABASE_URL (a local Postgres)
npm run build && npm run test:e2e   # browser tests; needs E2E_DATABASE_URL
```

GitHub Actions runs a dependency audit, type checks, lint, unit and database tests, the build and the browser tests on every pull request and on `main`.

`npm run test:e2e` drives a real browser through signup with email verification, posting and approving a job, sending and accepting an offer, and ordering from the store. It starts the built app on port 3200 and a local mail catcher on port 2526, and it empties the database in `E2E_DATABASE_URL` first, so that must be a local database. It uses Edge on Windows and Chrome elsewhere; set `E2E_BROWSER_CHANNEL` to choose. `npm run test:e2e:smoke` runs the main scenario against the database in `.env` and writes test accounts to it, so never point it at production.

## Deployment

Vercel runs `npm run vercel-build`: a production deploy applies pending migrations, then builds. If a migration fails, the build stops and the previous deployment stays live. Preview deploys skip migrations.

Required in Vercel (**Project Settings → Environment Variables**): `DATABASE_URL`, `NEXTAUTH_SECRET`, `NEXTAUTH_URL`, `NEXT_PUBLIC_SITE_URL`, and the `CLOUDFLARE_*` and `NEXT_PUBLIC_R2_PUBLIC_URL` values. Recommended:

| Variable                                                                   | Why                                                                     |
| -------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `DATABASE_URL_UNPOOLED`                                                    | Direct connection for the migrations in the production build            |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`                       | Shared rate limits; without them each server instance counts on its own |
| `PAYMENT_BANK_ACCOUNT`, `PAYMENT_PAYPAL_EMAIL`, `PAYMENT_JAWAL_PAY_NUMBER` | Where sellers pay for a plan; a method without its value is hidden      |
| `CLOUDFLARE_R2_PRIVATE_BUCKET_NAME`                                        | A bucket without public access for payment proofs and dispute evidence  |
| `GROQ_API_KEY`, `GEMINI_API_KEY`, `AI_FEATURES`                            | The AI features                                                         |

Review [LAUNCH_CHECKLIST.md](./LAUNCH_CHECKLIST.md) before a launch.

## Security

- Security headers, and a Content Security Policy with a new nonce on every request.
- Roles, bans and session revocation read from the database, never from the browser.
- CSRF tokens tied to one user for one hour.
- Limits on login and one-time codes across every login path, with Upstash Redis rate limiting.
- Passwords hashed with bcrypt; input validated with Zod and cleaned.
- Authorization on the server for every action, not only in the UI.
- Private contact details shown only to whoever may see them.
- Uploads checked by real content, size and owner; payment proofs and dispute evidence served only to the people involved and admins.
- An audit log of sensitive actions, including AI pauses.

See [SECURITY.md](./SECURITY.md). `package.json` has `overrides` for `nodemailer`, `postcss`, `effect` and `deepmerge-ts`, replacing vulnerable versions that `next-auth`, `next` and `prisma` still ask for; remove each when its parent package updates.

## License

This project is currently private. All rights reserved by the Arzaq team.
