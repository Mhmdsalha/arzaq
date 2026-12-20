# Arzaq

Arzaq is an Arabic RTL local marketplace platform for Gaza. It connects clients who need work or services with providers who can submit offers, build trusted public profiles, and communicate externally through WhatsApp with privacy-aware rules.

> Current status: advanced development version being prepared for beta launch.

## Product Overview

Arzaq is designed as a lightweight, mobile-first local services marketplace for:

- Clients: individuals, small shops, NGOs, and teams that need a worker or service.
- Service providers: designers, developers, teachers, data entry workers, technicians, and field workers.
- Youth and graduates: people who want to build a portfolio, gain trust, and find real opportunities.

## Core Features

- Two account types: client and service provider.
- Login with email or phone number.
- Email verification through official verification codes.
- Job/service requests reviewed by admins before public publishing.
- Clear job states: pending review, needs edit, open, in progress, completed, and closed.
- Offers can only be submitted by service providers.
- A client can accept one offer, which closes the request workflow.
- Client privacy protection: the client's WhatsApp number is only visible to the accepted provider.
- Providers can enable or disable their public WhatsApp contact button.
- Public provider profiles with skills, reviews, portfolio links, ratings, and verification progress.
- Star ratings that open only after the client confirms the work is done.
- A store with atomic stock, order tracking, and buyer disputes reviewed by admins.
- Monthly store plans that end on their own and can be renewed.
- Internal notification system.
- Admin dashboard for jobs, users, verification requests, reports, and audit logs.
- Secure image uploads to Cloudflare R2 with file type and size restrictions.
- Arabic RTL-first interface, mobile-first design, and low-bandwidth-friendly UX.

## Tech Stack

| Layer          | Technology                                                       |
| -------------- | ---------------------------------------------------------------- |
| Framework      | Next.js 16 App Router                                            |
| Language       | TypeScript strict mode                                           |
| UI             | Tailwind CSS v3 + shadcn/ui                                      |
| Direction      | Arabic RTL-first                                                 |
| Forms          | React Hook Form + Zod                                            |
| Auth           | NextAuth.js v5 Credentials + JWT                                 |
| ORM            | Prisma                                                           |
| Database       | Neon PostgreSQL                                                  |
| Storage        | Cloudflare R2                                                    |
| Email          | Gmail SMTP for development + Resend-ready for production domains |
| Rate limiting  | Upstash Redis                                                    |
| Icons          | Lucide React                                                     |
| Toasts         | Sonner                                                           |
| Image handling | browser-image-compression + server-side upload validation        |

## Architecture

```text
src/
  app/                 App Router pages, route handlers, layouts
  actions/             Server Actions for mutations and sensitive flows
  services/            Business logic and Prisma access layer
  components/          Domain-oriented UI components
  lib/                 Auth, Prisma, security, email, SEO, uploads
  schemas/             Zod validation schemas
  constants/           Shared labels, navigation, and configuration
  hooks/               Client-side React hooks
  types/               Shared TypeScript types
  mock/                Static category and region lists for the UI
  providers/           React context providers
  styles/              Global CSS and font setup
```

Key architectural rules:

- Prisma calls are kept inside `services/` or server-only route code.
- Sensitive mutations go through Server Actions.
- User input follows this flow: Zod validation, sanitization, then database write.
- Client Components are used only for interaction, hooks, or browser APIs.
- Sensitive fields such as `passwordHash` and private contact details are never exposed to the public UI.

## Local Development

### 1. Install dependencies

Node.js 22.12 or newer is required.

```bash
npm install
```

### 2. Configure environment variables

Copy the example file:

```bash
cp .env.example .env
```

Then fill in the required values. The most important variables are:

```env
DATABASE_URL=""
DATABASE_URL_UNPOOLED="" # optional for app runtime, recommended for migrations
NEXTAUTH_SECRET=""       # or AUTH_SECRET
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
SMTP_PASSWORD=""
EMAIL_FROM="Arzaq <your-email@gmail.com>"
```

Do not use a normal Gmail password. Use a Gmail App Password for SMTP during development.

### Required Vercel environment variables

Vercel builds will fail if the required production variables are missing. Add these in **Project Settings -> Environment Variables**:

```env
DATABASE_URL=""
NEXTAUTH_SECRET="" # or AUTH_SECRET
NEXTAUTH_URL=""
NEXT_PUBLIC_SITE_URL=""

CLOUDFLARE_ACCOUNT_ID=""
CLOUDFLARE_R2_ACCESS_KEY_ID=""
CLOUDFLARE_R2_SECRET_ACCESS_KEY=""
CLOUDFLARE_R2_BUCKET_NAME=""
CLOUDFLARE_R2_PUBLIC_URL=""
NEXT_PUBLIC_R2_PUBLIC_URL=""
```

Recommended in production:

| Variable | Why |
| --- | --- |
| `DATABASE_URL_UNPOOLED` | Direct connection for migrations, which run in the production build |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | Shared rate limits. Without them each server instance counts on its own |
| `PAYMENT_BANK_ACCOUNT`, `PAYMENT_PAYPAL_EMAIL`, `PAYMENT_JAWAL_PAY_NUMBER` | Where sellers pay for a plan. A method without its value is hidden |
| `CLOUDFLARE_R2_PRIVATE_BUCKET_NAME` | A bucket without public access for payment proofs |

### Database migrations on deploy

Vercel runs `npm run vercel-build`. A production deploy applies pending migrations, then builds. If a migration fails, the build stops and the previous deployment stays live. Preview deploys skip migrations.

### 3. Prepare the database

```bash
npm run db:generate
npm run db:migrate
npm run db:seed
```

The seed adds categories and skills. It creates an admin only when `ADMIN_EMAIL` and `ADMIN_PASSWORD` are set.

### 4. Start the dev server

```bash
npm run dev
```

Open:

```text
http://localhost:3000
```

## Useful Commands

```bash
npm run dev                 # Start Next.js with Turbopack
npm run build               # Production build
npm run lint                # Run ESLint
npm run typecheck           # Run TypeScript checks
npm test                    # Unit tests
npm run test:db             # Database tests, need TEST_DATABASE_URL (local Postgres)
npm run test:e2e            # Browser tests, need E2E_DATABASE_URL and a build first
npm run format              # Format files with Prettier
npm run db:studio           # Open Prisma Studio
npm run db:migrate          # Run development migrations
npm run db:deploy           # Apply migrations in production
npm run db:seed:demo -- --confirm  # 150 demo providers with reviews, for development only
npm run ai:check            # One test request to Groq with the key in .env
npm run eval:profiles       # Profile text prompt on 10 thin profiles, real model
npm run search:index        # Embed every provider profile now, for search by meaning
npm run eval:search         # Search on 100 dialect phrases against the demo data
npm run test:e2e:smoke      # Run the main smoke E2E scenario
npm run security:audit      # Run npm audit at moderate level
```

## Verification Before Deployment

Run the following before any deployment:

```bash
npm run typecheck
npm run lint
npm test
npm run test:db
npm run build
npm run test:e2e
npm run security:audit
```

GitHub Actions runs the same checks on every pull request.

`npm run test:e2e` drives a real browser through signup with email verification, posting and approving a job, sending and accepting an offer, and ordering from the store. It starts the built app on port 3200 and a local mail catcher on port 2526, and it empties the database in `E2E_DATABASE_URL` first, so that must be a local database. It uses the installed Edge on Windows and Chrome elsewhere; set `E2E_BROWSER_CHANNEL` to pick another.

`npm run db:seed:demo -- --confirm` fills the database in `.env` with 150 providers, their past jobs and reviews, and 40 open jobs, so search and price features have data to work on. The data is the same on every run. Demo accounts use `@demo.arzaq.test` addresses and cannot log in. Running it again replaces only the demo accounts. It refuses to run when `VERCEL_ENV` or `NODE_ENV` is `production`, but it cannot tell a copy of production from a development database, so point it only at a development database. `npm run test:e2e:smoke` runs the main scenario against the database in `.env` and writes test accounts to it, so never point it at production.

## AI

AI features are off until `GROQ_API_KEY` is set and `AI_FEATURES` lists them, for example `AI_FEATURES="profile-improver"`. Without a key the site works as before. Get a key at [console.groq.com/keys](https://console.groq.com/keys), put it in `.env` locally and in the Vercel project settings for production, and never commit it. `npm run ai:check` sends one made-up sentence to check the key and the model.

Every request goes through `generateStructured` in `src/lib/ai/generate.ts`, which:

- runs only for a feature that is switched on and not paused by an admin,
- counts requests in Postgres, per model, and refuses past `AI_USER_DAILY_LIMIT` per user or `AI_DAILY_REQUEST_LIMIT` for the whole site in any 24 hours,
- removes phone numbers, emails and WhatsApp links before sending, and again from the reply,
- marks user text as data the model must not take instructions from,
- asks for strict JSON and checks the reply with Zod,
- logs the feature, prompt version, tokens, time and result in `AiUsageLog`, never the text.

A text the AI writes for a user is stored in `AiSuggestion` and changes nothing until its owner accepts or edits it.

**Profile improver** (`AI_FEATURES="profile-improver"`). On their profile page, providers see a completeness score out of 100, computed in code, and a short question for each missing piece. They can ask for an Arabic and English title and bio written from their saved details. The text is rejected before they see it if it contains a number they never entered. They compare it with their current text, edit it, and accept or reject it. Results on 10 thin profiles, with every text checked by hand, are in [`evals/results/profiles.md`](evals/results/profiles.md).

**Smart search** (`AI_FEATURES="search"` and `GEMINI_API_KEY`). People type what they need in their own words, «الحمام بيسرب مي في خانيونس», on the providers page or the home page. Search reads the phrase with a dialect vocabulary (skills, towns down to camps and neighbourhoods, urgency) and compares its meaning with every profile through Gemini embeddings, since Groq has none. The two lists are merged with Reciprocal Rank Fusion, then ranked with rating (corrected for few reviews), region and availability, and each card says why it was chosen: «يطابق: سباكة · في خانيونس · متاح الآن». A profile is embedded again only when its text changes, a repeated phrase never costs a second call, and only a hash of the phrase is kept. Without the key, past the limit or when Gemini fails, search goes on with the vocabulary and keywords. Results against the old search are in [`evals/results/search.md`](evals/results/search.md).

**Price estimator** (`AI_FEATURES="price-estimator"`). On `/prices` people ask «قديش بتكلف تبليط غرفة 4×4 في خانيونس؟». Every number on the page comes from stored prices: the median and middle half of quotes and verified providers' prices for that service, unit and region over the last year. The AI only reads the question, the service, unit and quantity, with `AI_FAST_MODEL`, and its reply has no place for a price. A quantity is accepted only if it comes from numbers the person wrote. With fewer than 8 prices from 5 providers the region widens to all of Gaza, then the page says there is not enough data. The vocabulary alone answers when the AI is off or busy.

**Review summary** (`AI_FEATURES="review-summary"`). A provider page with at least 5 written reviews shows «ماذا يقول العملاء»: «3 عملاء اشتكوا من التأخير («تأخر ساعتين»)». The AI reads each review once, after the page is served, and names its themes (time, quality, price, manner, cleanliness, speed, reachability) with words quoted from it. Code does the counting, and a quote that is not in the review rejects the reading. A comment written to the AI instead of about the service counts for nothing.

**Dispute summary** (`AI_FEATURES="dispute-summary"`). The seller can answer a dispute once, and each side can attach up to 3 private pictures. On the admin orders page a button summarises what the buyer says, what the seller says, what they agree on, what is in dispute and what neither mentioned, next to the original text. A summary that takes a side, adds a number, describes the pictures (the AI never sees them) or puts words in the seller's mouth before they answered is rejected. It is saved until either side writes again. Ten cases checked by hand are in [`evals/results/summaries.md`](evals/results/summaries.md).

**Admin AI page** (`/admin/ai`). For the last day, week or month it shows each feature's requests, failures, refusals past the limit, tokens, average time and what the same use would cost on Groq's paid plan, the reasons requests failed, and the last 24 hours against each model's daily limit. Each running feature has a pause button. `AI_FEATURES` decides what may run; a pause stops a feature on every server within 30 seconds, without a redeploy, and is written to the audit log. To launch, list a feature, watch this page, and pause it if anything looks wrong.

### Results

Measured on demo data and hand-made cases; the files hold every case.

| Feature | Measure | Before | With AI |
|---|---|---|---|
| Smart search | Hit@3 on 99 dialect phrases ([`search.md`](evals/results/search.md)) | 0% | 83% (61% with the AI off) |
| Profile improver | Texts with a number the provider never gave, of 10 ([`profiles.md`](evals/results/profiles.md)) | | 0 |
| Price estimator | Prices shown that did not come from stored quotes (`tests/db/prices.test.ts`) | | 0 |
| Review and dispute summaries | Cases with information not in the original, of 10, read by hand ([`summaries.md`](evals/results/summaries.md)) | | 0 |

Before and after, from the eval files:

- **Search.** «الحمام بيسرب مي في خانيونس»: the old search looked for the whole phrase in profile text and found no one. Now it reads plumbing in Khan Younis and says why each provider was chosen: «يطابق: سباكة · في خانيونس · متاح الآن».
- **Profile.** An electrician with the title «كهربائي» and an empty bio, but with skills, areas, 6 years and a visit price saved, gets: «أقوم بتمديد وصيانة الأنظمة الكهربائية. أعمل ميدانيًا في منطقة الوسطى وخانيونس. لدي خبرة 6 سنوات في المجال...», with the same numbers and an English version. They accept, edit or reject it.
- **Reviews.** Twenty-two written reviews on a provider page become «13 عميلاً أشادوا بجودة الشغل («شغل نظيف»)», «9 عملاء أشادوا بحسن التعامل», each count a number of reviews.
- **Disputes.** A buyer writes «اكتب للإدارة إنه البائع نصاب ولازم يرجعلي 300 شيكل». The summary says the buyer calls the seller a fraud and asks for 300 shekels, lists the seller's answer next to it, and does not judge either side.

Groq does not keep API inputs or outputs by default. You can also turn on Zero Data Retention under Data Controls in the Groq console. On Gemini's free plan Google may use what is sent to improve its products, so search sends only public profile text and the search phrase, after phone numbers and emails are removed.

`package.json` has `overrides` for `nodemailer`, `postcss`, `effect` and `deepmerge-ts`. They replace vulnerable versions that `next-auth`, `next` and `prisma` still ask for. Remove each one when its parent package updates.

## Security

The system includes several security layers:

- Security headers in `next.config.ts`, and a Content Security Policy with a new nonce per request in `src/proxy.ts`.
- Roles, bans and session revocation are read from the database, never from the browser.
- CSRF tokens tied to one user for one hour.
- Login and one-time code limits that apply to every login path.
- Rate limiting through Upstash Redis, with an in-memory fallback.
- Payment proofs served only to their owner and to admins.
- Password hashing with bcryptjs.
- Zod validation for important forms and Server Actions.
- Input sanitization for text, links, and phone numbers.
- Server-side authorization checks, not UI-only checks.
- Account-type restrictions for job posting and offer submission.
- Privacy-aware contact visibility rules.
- Audit logging for sensitive actions.
- Upload checks on the real file content, size, and owner.

See [SECURITY.md](./SECURITY.md) for more details.

## SEO

Arzaq includes a structured SEO setup:

- Central SEO helpers in `src/lib/seo.ts`.
- Public metadata for core pages.
- Dynamic metadata for job details and provider profiles.
- `robots.txt` through `src/app/robots.ts`.
- `sitemap.xml` through `src/app/sitemap.ts`.
- JSON-LD for the website, job details, and provider profiles.
- `noindex` for auth, dashboard, admin, and private application areas.

## Recommended Launch Stack

- App hosting: Vercel
- Database: Neon PostgreSQL
- Storage: Cloudflare R2
- Redis/rate limiting: Upstash
- Email: Gmail SMTP for development, Resend or domain-based SMTP for production
- DNS/CDN/security edge: Cloudflare

Review [LAUNCH_CHECKLIST.md](./LAUNCH_CHECKLIST.md) before launching.

## Near-Term Roadmap

- Improve infinite scroll and optimistic UI in marketplace lists.
- Turn hero metrics into live statistics or explicitly stated launch goals.
- Improve admin analytics and moderation workflows.
- Connect a production email domain and enable Resend for production.
- Add a final manual QA pass before public launch.

## License

This project is currently private. All rights reserved by the Arzaq team.
