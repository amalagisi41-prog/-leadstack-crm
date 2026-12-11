import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { authMiddleware } from "next-firebase-auth-edge/lib/next/middleware";
import { isCustomDomainHost, normalizeHost } from "@/lib/domains/app-hosts";

const PUBLIC_PATHS = [
  "/",
  "/login",
  "/signup",
  "/subscribe",
  // Public Solo offer linked from navigation, sitemap, and homepage schema.
  "/pricing",
  "/terms",
  "/privacy",
  "/data-deletion",
  // AgentStack's own licensing policy — linked from the public footer.
  "/licensing",
  // Public contact + support pages (show the contact address).
  "/contact",
  "/support",
  "/about",
  "/security",
  "/help",
  "/availability",
  "/integrations",
  "/status",
  "/playbook",
  "/thank-you",
  // Public docs (e.g. /docs/updating — the "keeping your app up to date"
  // guide linked from /thank-you and shareable as a stable URL).
  "/docs",
  "/f",
  "/api/forms",
  "/api/auth/signup",
  "/api/marketing",
  "/api/auth/oauth-provision",
  // Real self-serve billing claim flow — a stranger lands here straight
  // from Stripe with no session yet. Token-gated inside the route, not by
  // auth. See "Real self-serve billing".
  "/welcome",
  "/api/auth/claim-subscription",
  // Workflow Builder step worker — QStash callback, signature-verified inside
  // the route.
  "/api/workflows/step",
  "/api/broadcasts/email/step",
  // Direct Mail per-piece send — QStash callback, signature-verified inside.
  "/api/direct-mail/step",
  "/api/onboarding/lifecycle/step",
  "/api/checkout",
  "/api/cron/gitpage-heartbeat",
  "/api/cron/market-meter-refresh",
  // Daily sweep for the public API's TTL'd collections (apiRequestLogs,
  // apiIdempotency, webhookEvents). Replaces native Firestore TTL so the
  // buyer doesn't need to click into the Firebase console — QStash is
  // already part of their onboarding. Signature-verified inside the route.
  "/api/cron/api-cleanup",
  // IDX Listings sync — the every-6-hours QStash schedule fan-out trigger,
  // plus (via the "/api/idx" prefix) the per-sub-account step worker it
  // calls AND the public listing-detail "request a showing" inquire route.
  // All signature-verified or otherwise self-gated inside the route. See
  // "IDX Listings (IDX Broker) v1".
  "/api/cron/idx-listing-sync",
  "/api/idx",
  // Published Website Studio health monitor — scheduled fan-out and signed
  // worker. Both verify QStash signatures inside their route handlers.
  "/api/cron/website-release-monitor",
  "/api/agent-site/monitor",
  // Smart Workflows time-based triggers — daily fan-out + its per-sub-account
  // step worker. Both signature-verified inside the route.
  "/api/cron/workflow-time-triggers",
  // Daily Briefing email — hourly fan-out (each sub-account only actually
  // sends once, at ~7am local) + its per-sub-account step worker. Both
  // signature-verified inside the route.
  "/api/cron/daily-briefing",
  // Weekly Digest email — weekly fan-out + its per-sub-account step worker.
  // Both signature-verified inside the route.
  "/api/cron/weekly-digest",
  // Meta (Facebook/Instagram) token auto-refresh — weekly fan-out + its
  // per-sub-account step worker. Both signature-verified inside the route.
  // Keeps every connected sub-account's token from silently expiring instead
  // of the operator having to notice and manually reconnect.
  "/api/cron/meta-token-refresh",
  // Public listings-page sync — weekly fan-out + its per-sub-account step
  // worker. Both signature-verified inside the route. Scrapes a sub-account's
  // own public listings page into the Listings inventory (see
  // lib/marketing/listings-source-sync.ts).
  "/api/cron/listings-source-sync",
  "/api/listings-source-sync/step",
  "/api/landing/metrics",
  "/api/landing/recent-purchases",
  // Live-visitors heartbeat ping for the agency dashboard's world map.
  // Public POST from every landing-page browser every ~5s. Validation
  // + best-effort failure handling inside the route — never breaks
  // the landing experience.
  "/api/landing/heartbeat",
  "/api/webhooks/twilio",
  "/api/webhooks/stripe",
  // Meta (Facebook Messenger + Instagram DM) webhook — preview. Public from the
  // Meta cloud: GET is the verify-token handshake, POST carries message events.
  // Security: X-Hub-Signature-256 (HMAC of the raw body with the app secret)
  // verified inside the route; per-sub-account routing by Page / IG id.
  "/api/webhooks/meta",
  // Post-payment GitHub-invite endpoint. Public POST from the buyer's
  // browser on the /thank-you page. Security: 256-bit claim token in
  // the request body must hash-match the value stored on
  // purchases/{sessionId} by the Stripe webhook; 3-attempt permanent
  // lock per session on top.
  "/api/github",
  // Vapi voice-agent webhooks — public from the Vapi cloud. Security:
  //   - Authorization: Bearer ${VAPI_WEBHOOK_SECRET} header check inside
  //     each route (custom header configured per-assistant in the Vapi
  //     dashboard / via our provisioning code).
  //   - Routes scoped by [subAccountId] path param so a leaked secret
  //     can only impersonate one sub-account at worst.
  "/api/webhooks/vapi",
  // Lob delivery-event webhooks for Direct Mail. Each workspace creates the
  // webhook in its own Lob dashboard; the route verifies Lob-Signature with
  // that workspace's own signing secret.
  "/api/webhooks/lob",
  // Web Chat widget — public from-the-browser API. Security:
  //  - Origin header validated against per-sub-account allowedDomains
  //  - In-memory per-IP + per-session rate limits
  //  - Anonymous sessions; identity only captured via [[capture …]] marker
  "/api/web-chat",
  // Embed pages — the chat widget iframe target. Public; the bot
  // can't send messages without passing the /api/web-chat/* origin check.
  "/embed",
  // Widget loader JS — public static file served from /public.
  "/widget.js",
  "/u",
  // Direct Mail QR redirect: /dm/<signed piece token> logs the scan, then
  // redirects to the workspace's own landing page. HMAC token = credential.
  "/dm",
  "/api/u",
  // Public quote pages — recipient-facing /q/[token] view (server-rendered)
  // and the accept/decline endpoint. Both gated by HMAC-signed token
  // verification inside the route; no session needed.
  "/q",
  "/api/quotes",
  // Public booking pages — /b/[saId]/[slug] hosted slot picker, plus the
  // availability + book POST endpoints. Security:
  //  - Page reads only return slots when `status === "published"`
  //  - Per-IP rate limit on availability + book POSTs
  //  - Server-side transactional re-verify at book time so a stale
  //    visitor can't double-book a slot
  "/b",
  "/api/booking",
  // Public IDX Listings search + detail pages — /idx/[subAccountId] and
  // /idx/[subAccountId]/[listingId]. Server-rendered via the Admin SDK;
  // 404s when the agency gate is off or IDX Broker isn't connected. No
  // session needed.
  "/idx",
  // Published agent websites — /agent/[subAccountId]/[slug]. Server-rendered
  // from the site doc via the Admin SDK; only renders when status ===
  // "published". Public marketing pages, no session needed.
  "/agent",
  // Published sales funnels — /l/[subAccountId]/[slug] (server-rendered,
  // published-only) + the /api/l/[saId]/[slug]/submit lead-capture POST.
  // Public: the submit route creates a contact via the Admin SDK and
  // validates the funnel is published; no session needed.
  "/l",
  "/api/l",
  // Public event-management page (/e/[token]) + cancel/reschedule
  // endpoints. All gated by HMAC-token + hash match against the stored
  // `event.publicTokenHash`. Reschedule rotates the token so any
  // previously-mailed link invalidates cleanly.
  "/e",
  // Booking reminder + payment-auto-expire QStash callbacks. Security:
  // Upstash-Signature header verification inside the route.
  "/api/events/reminder",
  "/api/events/payment",
  // NOTE: the former /api/dev-only/danger-wipe-everything route was removed
  // from the codebase entirely; never re-add a wipe endpoint to a public path.
  "/setup.html",
  // SEO conventions — Next.js serves these as virtual routes from
  // src/app/robots.ts and src/app/sitemap.ts respectively. Both must
  // reach crawlers unauthenticated.
  "/robots.txt",
  "/sitemap.xml",
  // PWA installability — the browser fetches these unauthenticated while
  // deciding whether to offer "Add to Home Screen"; a login redirect here
  // would make the site permanently uninstallable. /sw.js is also served
  // from /public but .js isn't in the middleware matcher's static-asset
  // exclusion list (unlike images), so it still needs an explicit entry.
  "/manifest.webmanifest",
  // Deploy-complete signal: a public text file whose content changes with
  // each release, so a live check can tell a new build is serving.
  "/build-marker.txt",
  "/sw.js",
  // Zack's onboarding videos (also excluded from the matcher by extension;
  // listed here too so a matcher change can never re-gate them).
  "/onboarding-videos",
  // Install instructions and the offline fallback. Both have to resolve
  // without a session: /download doubles as the marketing site's "get the
  // app" destination and is usually opened on a second device that has not
  // signed in yet, and /offline is precached by the service worker on first
  // visit, before anyone has authenticated at all. A login redirect on either
  // would cache a redirect as the offline page.
  "/download",
  "/offline",
  // Affiliate program — own session model (magic-link HMAC cookie), not
  // Firebase Auth. Auth checks happen inside each route/page.
  "/affiliate",
  "/api/affiliate",
  // Community + Courses (Skool-style) member surface — own session model
  // (magic-link HMAC cookie scoped to the sub-account), NOT Firebase Auth.
  // The agency gate + member-session checks happen inside each route/page;
  // a member session can never resolve into the staff `/sa/*` surface.
  "/c",
  "/api/community",
  // Public REST API (v1+). Auth happens INSIDE each route via Bearer-token
  // verification (lib/api/auth.ts), not via session cookie. Sub-account-
  // scoped keys; tenancy enforced in code (Admin SDK writes bypass
  // Firestore rules). Adding the prefix here means the Firebase-edge
  // middleware doesn't try to redirect API-key callers to /login.
  "/api/v1",
  // MCP remote clients authenticate with OAuth bearer tokens; the MCP route
  // validates those tokens itself and must not be redirected to /login.
  "/api/mcp",
  "/.well-known",
  // Outbound-webhook delivery worker. QStash callback only — signature-
  // verified inside the route via `verifyQStashSignature`. Mirrors the
  // existing /api/broadcasts/email/step + /api/workflows/step paths.
  "/api/webhooks-out",
];

/**
 * Dynamic public paths — patterns that contain a path param. These are
 * QStash-callback / webhook endpoints whose security comes from signature
 * verification inside the route, not from session auth.
 */
const PUBLIC_PATH_PATTERNS: RegExp[] = [
  // Bulk outbound-call step — QStash callback, signature-verified inside
  // the route (same security model as /api/broadcasts/email/step).
  /^\/api\/comms\/voice\/campaign\/step$/,
  // 3-day post-purchase Gitpage bonus reminder — QStash callback,
  // signature-verified inside the route.
  /^\/api\/gitpage-reminder\/step$/,
  // gitpage build poll: /api/sub-accounts/{id}/website/{siteId}/poll
  /^\/api\/sub-accounts\/[^/]+\/website\/[^/]+\/poll$/,
  // Social Planner publish callback — QStash callback, signature-verified
  // inside the route (same security model as /api/workflows/step).
  /^\/api\/social\/publish\/step$/,
  // Review Requests delayed send — QStash callback, signature-verified.
  /^\/api\/reviews\/requests\/step$/,
  // WhatsApp template approval poll: /api/sub-accounts/{id}/whatsapp-templates/poll
  // QStash callback, signature-verified inside the route.
  /^\/api\/sub-accounts\/[^/]+\/whatsapp-templates\/poll$/,
  // Knowledge Base source ingestion: /api/sub-accounts/{id}/knowledge-base/sources/{sourceId}/ingest-step
  // QStash callback, signature-verified inside the route.
  /^\/api\/sub-accounts\/[^/]+\/knowledge-base\/sources\/[^/]+\/ingest-step$/,
  // Calendar subscription feed: /api/sub-accounts/{id}/calendar.ics
  // Token-gated inside the route via verifyCalendarFeedToken — Google /
  // Apple / Outlook pollers are unauthenticated, so session-cookie auth
  // would block them. The HMAC token in `?t=` is the credential.
  /^\/api\/sub-accounts\/[^/]+\/calendar\.ics$/,
  // Public competitor comparison pages (SEO landing pages, e.g.
  // /agentstack-vs-gohighlevel). Slug is path-suffixed with a hyphen
  // rather than a slash so the PUBLIC_PATHS prefix-match logic can't
  // see it — regex is the only option here. Read-only public content;
  // no auth required. Each competitor has its own static route under
  // src/app/agentstack-vs-{slug}/page.tsx; this regex catches them all.
  /^\/agentstack-vs-[a-z0-9-]+$/,
  // Public comparison routes under /compare/{slug}. Static, read-only
  // marketing content with no auth requirement.
  /^\/compare\/[a-z0-9-]+$/,
];

function isPublicPath(pathname: string): boolean {
  if (
    PUBLIC_PATHS.some(
      (path) => pathname === path || pathname.startsWith(`${path}/`)
    )
  ) {
    return true;
  }
  return PUBLIC_PATH_PATTERNS.some((re) => re.test(pathname));
}

export default function middleware(request: NextRequest) {
  // ---- Custom domains -----------------------------------------------------
  // A request arriving on a host that is not ours belongs to a customer who
  // connected their own domain. Serve their published website instead of the
  // app, by rewriting to the by-domain resolver.
  //
  // This runs FIRST and returns immediately: a visitor to an agent's public
  // website is not signing into anything, and must never be handed a login
  // redirect or have a session cookie touched.
  //
  // The classification is deliberately conservative (see lib/domains/
  // app-hosts.ts). Anything not positively identifiable as a customer domain —
  // including the case where this deployment has no NEXT_PUBLIC_APP_URL and so
  // cannot name itself — is treated as ours and left alone. Failing that way
  // means custom domains don't route; failing the other way would rewrite the
  // dashboard into the public site renderer and take the whole app down.
  const host = request.headers.get("host");
  if (isCustomDomainHost(host)) {
    // API routes still belong to the app even on a custom host: the published
    // site's own forms, chat widget and IDX calls post to /api/*, and those
    // must reach the real handlers rather than the site renderer.
    if (!request.nextUrl.pathname.startsWith("/api/")) {
      const url = request.nextUrl.clone();
      url.pathname = `/agent/by-domain/${encodeURIComponent(
        normalizeHost(host),
      )}`;
      return NextResponse.rewrite(url);
    }
  }

  // Firebase's same-origin helpers establish the session and must be
  // reachable before Firebase edge auth checks the session cookie.
  if (
    normalizeHost(host) === "agentstackcrm.app" &&
    /^\/__\/auth\/(handler(?:\.js)?|iframe(?:\.js)?|experiments\.js)$/.test(
      request.nextUrl.pathname,
    )
  ) {
    return NextResponse.next();
  }

  // OAuth authorization must pass through Firebase edge auth so the route
  // receives the verified x-user-uid header. Other MCP endpoints authenticate
  // themselves with discovery metadata, registration, or bearer tokens.
  const isMcpAuthorization = request.nextUrl.pathname === "/api/mcp/authorize";

  // Skip auth middleware if Firebase is not configured
  if (
    !isMcpAuthorization &&
    (!process.env.NEXT_PUBLIC_FIREBASE_API_KEY ||
      !process.env.FIREBASE_ADMIN_PROJECT_ID)
  ) {
    return NextResponse.next();
  }

  return authMiddleware(request, {
    loginPath: "/api/login",
    logoutPath: "/api/logout",
    apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY ?? "",
    cookieName: "__session",
    cookieSignatureKeys: [
      process.env.COOKIE_SECRET_CURRENT ?? "",
      process.env.COOKIE_SECRET_PREVIOUS ?? "",
    ],
    cookieSerializeOptions: {
      path: "/",
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 12 * 60 * 60 * 24, // 12 days
    },
    serviceAccount: {
      projectId: process.env.FIREBASE_ADMIN_PROJECT_ID ?? "",
      clientEmail: process.env.FIREBASE_ADMIN_CLIENT_EMAIL ?? "",
      privateKey: (process.env.FIREBASE_ADMIN_PRIVATE_KEY ?? "").replace(
        /\\n/g,
        "\n"
      ),
    },
    handleValidToken: async ({ decodedToken }, headers) => {
      // Allow authenticated users through
      // Attach user info to headers for downstream use
      headers.set("x-user-uid", decodedToken.uid);
      headers.set("x-user-email", decodedToken.email ?? "");

      // Solo routing: "New unverified user → Verify email once". Only
      // accounts created after this shipped carry requiresEmailVerification
      // (see lib/auth/provision-agency.ts) — every pre-existing account
      // never gets stamped with it, so this can't retroactively lock
      // anyone out. API routes and public paths are exempt so marketing
      // pages, auth endpoints, and the verify page itself never loop.
      const pathname = request.nextUrl.pathname;
      const requiresVerification =
        decodedToken.requiresEmailVerification === true;
      const isVerified = decodedToken.email_verified === true;
      const billingRequired = decodedToken.billingRequired === true;
      if (
        billingRequired &&
        pathname !== "/subscribe" &&
        !pathname.startsWith("/subscribe/") &&
        !pathname.startsWith("/api/") &&
        !isPublicPath(pathname)
      ) {
        const url = request.nextUrl.clone();
        url.pathname = "/subscribe";
        return NextResponse.redirect(url);
      }
      if (
        requiresVerification &&
        !isVerified &&
        pathname !== "/verify-email" &&
        !pathname.startsWith("/api/") &&
        !isPublicPath(pathname)
      ) {
        const url = request.nextUrl.clone();
        url.pathname = "/verify-email";
        return NextResponse.redirect(url);
      }

      return NextResponse.next({ request: { headers } });
    },
    handleInvalidToken: async () => {
      const pathname = request.nextUrl.pathname;

      // Allow public paths without authentication
      if (isPublicPath(pathname)) {
        return NextResponse.next();
      }

      // Redirect unauthenticated users to login for protected paths
      const url = request.nextUrl.clone();
      url.pathname = "/login";
      url.searchParams.set("redirect", pathname);
      return NextResponse.redirect(url);
    },
    handleError: async () => {
      const pathname = request.nextUrl.pathname;

      // On error, allow public paths and redirect protected paths
      if (isPublicPath(pathname)) {
        return NextResponse.next();
      }

      const url = request.nextUrl.clone();
      url.pathname = "/login";
      url.searchParams.set("redirect", pathname);
      return NextResponse.redirect(url);
    },
  });
}

export const config = {
  matcher: [
    // Static media from /public skips auth entirely. Videos used to run
    // through it: a new user who still owed email verification or billing got
    // the onboarding .mp4 requests redirected to an HTML page, so every Zack
    // video sat on a black "--:--" spinner forever.
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|mp4|webm|vtt)$).*)",
    "/api/login",
    "/api/logout",
  ],
};
