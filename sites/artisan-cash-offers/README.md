# Artisan Cash Offers

Cash-offer landing page and seller lead funnel for **cash.artisanhomenetwork.com**, a division of Artisan Home Network.

Plain PHP 8.1+ with no build step and no framework, so it runs on Hostinger shared hosting as-is. SQLite is the default database, and MySQL works through the same code.

> This folder is a standalone customer website. It is **not** part of the AgentStack application in this repository, which never imports it. It talks to AgentStack (or any CRM) only over the public API or webhook, like any other client. It can be moved to its own repository without changes.

---

## What's included

| Area | Where |
|---|---|
| Landing page (hero, trust bar, how it works, situations, why Artisan, FAQ, final CTA) | `app/views/home.php` |
| Geo landing pages `/sell-my-house-fast/{slug}` | `config/markets.php`, `app/views/market.php` |
| 6-step funnel: progress bar, back button, validation, saved answers | `app/views/funnel.php`, `assets/js/funnel.js` |
| Server-confirmed thank-you page | `app/views/thank-you.php` |
| Lead API: validation, spam defences, rate limits, idempotency, duplicates | `app/api.php`, `app/validation.php`, `app/security.php`, `app/leads.php` |
| CRM delivery (AgentStack API + signed webhook) with retries | `app/crm.php`, `app/jobs.php`, `cron/retry.php` |
| Email notifications (Resend, SMTP or PHP `mail`) | `app/mailer.php` |
| Lead dashboard (status, rep assignment, retries, CSV export) | `/admin`, `app/admin.php` |
| Privacy Policy and Terms **drafts** | `app/views/privacy.php`, `app/views/terms.php` |
| SEO: canonical, OG tags, JSON-LD, sitemap, robots | `index.php`, `app/views/layout.php` |
| Consent-aware GA4, Google Ads and Meta Pixel | `assets/js/consent.js` |
| Automated tests (89 checks) | `tests/run.php` |

## How a lead flows

1. The visitor enters an address in the hero. They land on `/get-offer` with the address pre-filled; the address is never placed in the URL.
2. Answers are saved in `localStorage` as the visitor goes, so a refresh or a return visit resumes the funnel.
3. On submit, the browser POSTs JSON to `/api/lead`. The server re-validates every field and runs these checks:
   - honeypot field
   - signed form token with a minimum time-on-form
   - optional Cloudflare Turnstile
   - same-origin check
   - rate limits
4. The lead is written to the database in a transaction, together with one delivery job per configured destination.
5. Only after that write succeeds does the server answer `201`, and the browser go to `/thank-you`. That page reads the lead through an HttpOnly cookie, so no token or PII ever appears in a URL.
6. If the database write fails, the visitor sees an error, keeps their answers, and can retry. The raw submission is also written to `storage/recovery/` and imported automatically on the next cron run. The server never shows a false success.
7. CRM and email delivery run right after the response is sent. Failures retry with backoff (1 min, 5 min, 15 min … up to 24 h; 10 attempts by default), driven by cron and by later submissions. Failed jobs appear on `/admin` with a **Retry** button.

**Lead classification:** within 30 days → **Hot**; 60 days → **Warm**; 90 days or "exploring" → **Nurture**.

**Duplicates:** a request matching an earlier lead within 30 days, by normalized address, phone or email, is still saved. It is flagged `duplicate_of`, so nothing is silently dropped.

**Retries never double-post:** a resubmission with the same `submission_key` replays the original result instead of creating a second lead.

---

## Deploying to Hostinger

1. **Subdomain.** In hPanel → Domains → Subdomains, create `cash.artisanhomenetwork.com`. This gives it its own folder (e.g. `public_html/cash`) and leaves the main Artisan Home Network site untouched.
2. **PHP.** hPanel → Advanced → PHP Configuration: PHP **8.1 or newer** (8.2/8.3 recommended), with the `pdo_sqlite` (or `pdo_mysql`), `curl`, `mbstring` and `openssl` extensions enabled (they are on by default).
3. **Upload.** Upload the *contents* of this folder into the subdomain's folder, so `index.php` and `.htaccess` sit at its root. `tests/` is optional; it is denied to the web either way.
4. **Configure.** Copy `.env.example` to `.env` in the same folder and fill it in (see below). At minimum, set `APP_SECRET` with `php -r 'echo bin2hex(random_bytes(32)), PHP_EOL;'`.
5. **Storage.** Make sure `storage/` is writable by PHP (755 is usual on Hostinger). The SQLite file, logs, sessions and recovery files live there, and `.htaccess` blocks web access to it.
6. **SSL.** hPanel → Security → SSL: install the free certificate for the subdomain. `.htaccess` forces HTTPS.
7. **Cron.** hPanel → Advanced → Cron Jobs, every 5 minutes:
   ```
   /usr/bin/php /home/USER/domains/artisanhomenetwork.com/public_html/cash/cron/retry.php
   ```
   Use the path hPanel shows for your folder.
8. **MySQL (optional).** To use MySQL instead of SQLite, create a database in hPanel and set `DB_DSN=mysql:host=localhost;dbname=…;charset=utf8mb4`, `DB_USER` and `DB_PASS`. Tables are created automatically on the first request.
9. **Go live.** Set `APP_ENV=production` only when you are ready to be indexed. Until then every page is `noindex` and `robots.txt` disallows crawling.
10. Open `/admin`, sign in, and check the yellow warnings panel. It lists every launch blocker that is still open.

Local preview: `php -S 127.0.0.1:8080 index.php`

---

## Configuration

Everything is configured in `.env`, and every key is documented in `.env.example`. Secrets are read only on the server and never sent to the browser. The only values the page receives are public IDs: GA4, Ads, Pixel, the Turnstile site key and the referrer-restricted Maps key.

| Group | Keys |
|---|---|
| Core | `APP_ENV`, `SITE_URL`, `APP_SECRET`, `THEME` (`navy` \| `forest`) |
| Business role | `BUSINESS_ROLE` (`referral` \| `brokerage` \| `direct_purchaser`), `PURCHASING_ENTITY`, `BUSINESS_ROLE_CONFIRMED` |
| Contact / brand | `CONTACT_PHONE`, `CONTACT_EMAIL`, `CONTACT_HOURS`, `CONTACT_ADDRESS`, `SCHEDULING_URL`, `HERO_IMAGE_URL`, `OG_IMAGE_URL` |
| Licensing | `LICENSEE_NAME`, `LICENSE_NUMBERS`, `BROKERAGE_NAME`, `BROKERAGE_ADDRESS`, `BROKERAGE_PHONE`, `SHOW_EQUAL_HOUSING` |
| Legal | `LEGAL_ENTITY_NAME`, `GOVERNING_STATE`, `LEGAL_EFFECTIVE_DATE`, `PRIVACY_EMAIL`, `LEGAL_REVIEWED` |
| CRM | `CRM_MODE` (`none` \| `agentstack` \| `webhook` \| `both`), `AGENTSTACK_*`, `CRM_WEBHOOK_URL`, `CRM_WEBHOOK_SECRET` |
| Email | `MAIL_TRANSPORT` (`none` \| `resend` \| `smtp` \| `mail`), `MAIL_FROM`, `NOTIFY_EMAILS`, `SMTP_*`, `RESEND_API_KEY` |
| Leads / admin | `DEFAULT_ASSIGNED_REP`, `LEAD_SOURCE_LABEL`, `ADMIN_USER`, `ADMIN_PASSWORD_HASH` |
| Spam | `MIN_FORM_SECONDS`, `RATE_LIMIT_10MIN`, `RATE_LIMIT_DAY`, `TURNSTILE_*`, `TRUST_PROXY_HEADERS` |
| Analytics | `GA4_MEASUREMENT_ID`, `GOOGLE_ADS_ID`, `GOOGLE_ADS_CONVERSION_LABEL`, `META_PIXEL_ID` |
| Autocomplete | `GOOGLE_MAPS_BROWSER_KEY` (Places API (New); restrict by HTTP referrer) |

**Theme.** `THEME=navy` uses the brief's palette: navy, gold, ivory, rounded corners. `THEME=forest` matches the upcoming Artisan Home Network redesign: forest green, champagne, square corners. Both are light themes, and switching needs no other change.

### CRM: AgentStack

1. In AgentStack, the **agency owner** turns on **API access** for the sub-account (Agency → Sub-accounts → Manage → API access). Keys are refused while this gate is off.
2. The sub-account admin creates a live key: Settings → API Keys.
3. In `.env`:
   ```
   CRM_MODE=agentstack
   AGENTSTACK_BASE_URL=https://agentstackcrm.app
   AGENTSTACK_API_KEY=lsk_live_…
   AGENTSTACK_PIPELINE_STAGE=        # optional, must match a stage name
   ```

Each lead creates a **contact** and a linked follow-up **task**:
- **Contact:** name, email, E.164 phone, property address, source, plus tags for the classification, timeline, condition, motivation, occupancy, SMS consent and campaign.
- **Task:** the full lead summary in its notes. It is due in 15 min (hot), 4 h (warm) or 1 day (nurture).
- Both calls use `Idempotency-Key` headers, so retries never create duplicates.

### CRM: webhook (Zapier, Make, n8n, any CRM)

Set `CRM_MODE=webhook` (or `both`), `CRM_WEBHOOK_URL`, and `CRM_WEBHOOK_SECRET`. Each lead is POSTed as JSON (`event: lead.created`) with:
- contact
- property
- selling situation
- attribution (UTMs, gclid/fbclid, referrer, landing page)
- consent record (text, version, time, IP, user agent)
- classification, status, assigned rep and duplicate flag

Verify the signature on the receiver:

```
X-ACO-Signature: sha256=HMAC_SHA256(secret, X-ACO-Timestamp + "." + raw_body)
```

Reject requests older than 5 minutes. Deduplicate on `X-ACO-Event-Id`.

### Analytics and privacy

- Nothing is loaded until the visitor clicks **Accept**. **Decline**, or a browser sending Global Privacy Control, keeps every tag off.
- Ad platforms receive only the page path plus UTM/click IDs. **No name, phone, email or address is ever sent to Google or Meta.**
- The conversion (GA4 `generate_lead`, Ads conversion, Pixel `Lead`) fires only on the server-confirmed thank-you page, once per lead, with the confirmation number as the dedupe ID.

---

## Before launch: needs your confirmation

These items are deliberately unresolved. `/admin` lists whichever are still open.

1. **Business role.** The copy defaults to `BUSINESS_ROLE=referral`, inferred from the parent site. Artisan is described as a referral/coordination service, and offers come from independent buyers. If Artisan or an affiliate buys homes directly, set `direct_purchaser` and `PURCHASING_ENTITY`. Then set `BUSINESS_ROLE_CONFIRMED=true`.
2. **Legal review.** Privacy Policy and Terms are drafts marked as such. Have a Connecticut/Massachusetts attorney review them, including the TCPA/SMS consent text and the referral-fee disclosure. Then set `LEGAL_REVIEWED=true`.
3. **Licensing disclosure.** Confirm the license numbers and brokerage affiliation (taken from the parent site), and add `BROKERAGE_ADDRESS`/`BROKERAGE_PHONE` if your brokerage requires them in advertising.
4. **Contact email and hours.** These are hidden until set.
5. **Photography.** By default the site uses Artisan Home Network's own hosted photo. Confirm you hold the rights. If a photo fails to load, its frame is removed rather than shown broken.
6. **Credentials.** Add the CRM key or webhook, email transport, admin login, and optionally Turnstile, analytics and Maps.

Content rules followed:
- No testimonials, ratings, transaction counts or guaranteed timelines anywhere.
- The comparison section states plainly that a cash sale may mean a lower price.

---

## Testing

### Automated

```
php tests/run.php          # unit + integration (~15 s)
php tests/run.php --unit   # unit only
```

The integration tests boot the real app with `php -S` and a mock AgentStack/webhook receiver (`tests/mock-crm.php`). They verify:
- every page and internal link
- the submit → thank-you flow and replay idempotency
- AgentStack contact + task payloads and headers
- webhook signature
- duplicate flagging and classification
- honeypot, too-fast, forged-token, cross-origin and validation rejections
- the rate limit
- that no keys or PII appear in HTML or API responses

### End-to-end checklist (on the live subdomain)

- [ ] `https://cash.artisanhomenetwork.com` loads over HTTPS, and `http://` redirects.
- [ ] Desktop and phone: header, hero card, sticky mobile CTA, menu.
- [ ] Hero address → `/get-offer` with the address pre-filled, and **no address in the URL bar**.
- [ ] A situation card ("Inherited property") pre-selects that motivation in step 5.
- [ ] Each step blocks "Continue" until required answers are given, with the message next to the field.
- [ ] **Back** keeps answers; refreshing mid-funnel offers to resume.
- [ ] Choosing **Text message** requires the SMS consent box.
- [ ] Submit → thank-you page shows a confirmation number, the property and the contact method.
- [ ] Opening `/thank-you` in a private window shows the "couldn't find a recent request" state, not a fake confirmation.
- [ ] The lead appears in `/admin` with the right classification, consent record and UTMs (test with `?utm_source=test&utm_campaign=launch`).
- [ ] The lead reaches AgentStack (contact + task) and/or the webhook. Notification email arrives.
- [ ] Temporarily break the CRM key → the lead still saves, `/admin` shows the failed job; fix the key → **Retry** delivers it.
- [ ] Cron job runs (`/admin` → "Run deliveries now" shows the same result).
- [ ] Submitting the same address again is flagged as a duplicate.
- [ ] Cookie banner: **Decline** → no requests to Google/Meta in DevTools → Network. **Accept** → tags load; the conversion fires once, on the thank-you page only.
- [ ] With a Maps key: address suggestions appear and fill city/state/ZIP.
- [ ] `/privacy`, `/terms`, `/contact`, `/sitemap.xml`, the market pages, footer links, `tel:` links all work.
- [ ] `https://cash.artisanhomenetwork.com/.env`, `/storage/`, `/app/config.php` all return 403/404.
- [ ] After `APP_ENV=production`: view source shows `index, follow`; submit `sitemap.xml` in Google Search Console.

### Not verified in development

These depend on live credentials and are covered by the checklist above:
- Google Places autocomplete
- a live AgentStack account
- SMTP/Resend delivery
- Cloudflare Turnstile
- the real ad-platform tags

The AgentStack integration was built against the API's published request shapes and tested against a mock of them.

---

## Fonts and assets

Manrope and Cormorant Garamond are self-hosted (SIL Open Font License). The logo mark and icons are original SVGs. No third-party branding or content is used.
