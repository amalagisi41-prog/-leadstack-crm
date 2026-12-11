/* Consent-aware analytics. Nothing loads until the visitor clicks Accept.
 * A Global Privacy Control signal is treated as Decline.
 * Only anonymous events are sent — never names, contact details, addresses
 * or answers — and page URLs are stripped of everything except campaign tags. */
(function () {
  "use strict";
  var ACO = window.ACO || {};
  var cfg = ACO.config || {};
  var KEY = "aco_consent_v1";
  var ls = ACO.ls;
  var loaded = false;

  function choice() { var c = ls ? ACO.getJSON(ls, KEY) : null; return c && c.v; }
  function remember(v) { if (ls) ACO.setJSON(ls, KEY, { v: v, at: new Date().toISOString() }); }

  function safeLocation() {
    var u = new URL(window.location.href), keep = new URLSearchParams();
    ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "gclid", "fbclid"].forEach(function (k) {
      if (u.searchParams.get(k)) keep.set(k, u.searchParams.get(k));
    });
    var q = keep.toString();
    return u.origin + u.pathname + (q ? "?" + q : "");
  }

  function addScript(src) { var s = document.createElement("script"); s.async = true; s.src = src; document.head.appendChild(s); }

  function load() {
    if (loaded) return; loaded = true;
    var gid = cfg.ga4 || cfg.adsId;
    if (gid) {
      window.dataLayer = window.dataLayer || [];
      window.gtag = function () { window.dataLayer.push(arguments); };
      gtag("consent", "default", { ad_storage: "granted", analytics_storage: "granted", ad_user_data: "granted", ad_personalization: "denied" });
      gtag("js", new Date());
      if (cfg.ga4) gtag("config", cfg.ga4, { page_location: safeLocation(), page_referrer: document.referrer ? new URL(document.referrer).origin : "", allow_google_signals: false });
      if (cfg.adsId) gtag("config", cfg.adsId, { page_location: safeLocation() });
      addScript("https://www.googletagmanager.com/gtag/js?id=" + encodeURIComponent(gid));
    }
    if (cfg.metaPixel) {
      var n = window.fbq = function () { n.callMethod ? n.callMethod.apply(n, arguments) : n.queue.push(arguments); };
      if (!window._fbq) window._fbq = n;
      n.push = n; n.loaded = true; n.version = "2.0"; n.queue = [];
      addScript("https://connect.facebook.net/en_US/fbevents.js");
      fbq("init", cfg.metaPixel);
      fbq("track", "PageView");
    }
    ACO.track = function (name, params) {
      var p = {};
      Object.keys(params || {}).forEach(function (k) { if (typeof params[k] !== "object") p[k] = String(params[k]).slice(0, 100); });
      if (window.gtag && cfg.ga4) gtag("event", name, p);
    };
    fireConversion();
  }

  /* Conversion fires once per confirmation, only on the server-confirmed thank-you page. */
  function fireConversion() {
    var el = document.querySelector("[data-conversion]");
    if (!el) return;
    var ref = el.getAttribute("data-conversion-id");
    var done = ACO.ss && ACO.ss.getItem("aco_conv_" + ref);
    if (done) return;
    if (ACO.ss) ACO.ss.setItem("aco_conv_" + ref, "1");
    if (window.gtag && cfg.ga4) gtag("event", "generate_lead", {});
    if (window.gtag && cfg.adsId && cfg.adsLabel) gtag("event", "conversion", { send_to: cfg.adsId + "/" + cfg.adsLabel, transaction_id: ref });
    if (window.fbq) fbq("track", "Lead", {}, { eventID: ref });
  }

  function banner() { return document.querySelector("[data-consent]"); }
  function decide(v) {
    remember(v);
    var b = banner(); if (b) b.hidden = true;
    if (v === "granted") load();
    else if (loaded) window.location.reload(); // stop already-running tags
  }

  document.addEventListener("DOMContentLoaded", function () {
    var b = banner();
    var c = choice();
    if (!c && navigator.globalPrivacyControl) { remember("denied"); c = "denied"; }
    if (c === "granted") load();
    else if (!c && b) b.hidden = false;
    document.addEventListener("click", function (e) {
      var btn = e.target.closest("[data-consent-choice]");
      if (btn) decide(btn.getAttribute("data-consent-choice"));
      if (e.target.closest("[data-consent-open]") && b) { b.hidden = false; var f = b.querySelector("button"); if (f) f.focus(); }
    });
  });
})();
