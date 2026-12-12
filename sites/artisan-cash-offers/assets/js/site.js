/* Artisan Cash Offers — site-wide behaviour. No dependencies. */
(function () {
  "use strict";

  var ACO = (window.ACO = window.ACO || {});
  try { ACO.config = JSON.parse(document.getElementById("aco-config").textContent || "{}"); } catch (e) { ACO.config = {}; }

  var ATTR_KEYS = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "gclid", "fbclid"];
  var PREFILL_KEYS = ["address", "situation", "entry"];

  function store(kind) { try { return window[kind]; } catch (e) { return null; } }
  var ls = store("localStorage"), ss = store("sessionStorage");
  function getJSON(s, k) { try { return JSON.parse(s.getItem(k) || "null"); } catch (e) { return null; } }
  function setJSON(s, k, v) { try { s.setItem(k, JSON.stringify(v)); } catch (e) { /* private mode */ } }
  ACO.getJSON = getJSON; ACO.setJSON = setJSON; ACO.ls = ls; ACO.ss = ss;

  /* 1. Privacy: move funnel prefill (address etc.) out of the URL before any
        analytics script can read location.href. */
  (function scrubUrl() {
    var url = new URL(window.location.href);
    var found = false, prefill = {};
    PREFILL_KEYS.forEach(function (k) {
      if (url.searchParams.has(k)) { prefill[k] = url.searchParams.get(k); url.searchParams.delete(k); found = true; }
    });
    if (!found) return;
    if (ss) setJSON(ss, "aco_prefill", prefill);
    window.history.replaceState(null, "", url.pathname + (url.search || "") + url.hash);
  })();

  /* 2. Attribution: last touch per session, first touch kept long-term. */
  (function attribution() {
    if (!ls || !ss) return;
    var p = new URLSearchParams(window.location.search);
    var hit = {}, any = false;
    ATTR_KEYS.forEach(function (k) { var v = p.get(k); if (v) { hit[k] = v.slice(0, 255); any = true; } });
    var ref = document.referrer && document.referrer.indexOf(window.location.origin) !== 0 ? document.referrer : "";
    var landing = window.location.origin + window.location.pathname + (any ? window.location.search : "");
    if (any || !getJSON(ss, "aco_attr")) {
      hit.referrer = ref; hit.landing_page = landing;
      setJSON(ss, "aco_attr", hit);
      if (!getJSON(ls, "aco_attr_first")) setJSON(ls, "aco_attr_first", hit);
    }
  })();
  ACO.attribution = function () {
    return (ss && getJSON(ss, "aco_attr")) || (ls && getJSON(ls, "aco_attr_first")) || {};
  };

  /* 3. Analytics shim — consent.js replaces this when tracking is allowed. */
  ACO.track = ACO.track || function () {};

  document.addEventListener("DOMContentLoaded", function () {
    var header = document.querySelector("[data-header]");
    var onScroll = function () { if (header) header.classList.toggle("is-scrolled", window.scrollY > 8); };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });

    /* Mobile nav */
    var toggle = document.querySelector("[data-nav-toggle]");
    var menu = document.querySelector("[data-nav-menu]");
    if (toggle && menu) {
      var close = function () { toggle.setAttribute("aria-expanded", "false"); menu.classList.remove("is-open"); };
      toggle.addEventListener("click", function () {
        var open = toggle.getAttribute("aria-expanded") !== "true";
        toggle.setAttribute("aria-expanded", String(open));
        menu.classList.toggle("is-open", open);
      });
      menu.addEventListener("click", function (e) { if (e.target.closest("a")) close(); });
      document.addEventListener("keydown", function (e) { if (e.key === "Escape") close(); });
    }

    /* Optional photography: if an image can't load, remove its frame instead of showing a broken image. */
    document.querySelectorAll("[data-optional-media] img").forEach(function (img) {
      var drop = function () {
        var fig = img.closest("[data-optional-media]");
        if (fig && fig.parentNode) { fig.parentNode.classList.add("is-media-less"); fig.remove(); }
      };
      if (img.complete && img.naturalWidth === 0 && img.getAttribute("src")) drop();
      else img.addEventListener("error", drop, { once: true });
    });

    /* Reveal on scroll — only for content below the fold, so nothing flickers. */
    var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if ("IntersectionObserver" in window && !reduce) {
      var io = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) { if (en.isIntersecting) { en.target.classList.add("is-in"); io.unobserve(en.target); } });
      }, { rootMargin: "0px 0px -8% 0px" });
      document.querySelectorAll(".reveal").forEach(function (el, i) {
        if (el.getBoundingClientRect().top > window.innerHeight) {
          el.classList.add("reveal-pending");
          el.style.transitionDelay = (i % 5) * 60 + "ms";
          io.observe(el);
        }
      });
    }

    /* Sticky mobile CTA: visible once the hero offer card scrolls away, hidden near the final CTA. */
    var sticky = document.querySelector("[data-sticky-cta]");
    var hero = document.querySelector(".hero");
    var finalCta = document.querySelector(".final-cta");
    if (sticky && hero && "IntersectionObserver" in window) {
      sticky.hidden = false;
      var heroVisible = true, finalVisible = false;
      var update = function () { sticky.classList.toggle("is-visible", !heroVisible && !finalVisible); };
      new IntersectionObserver(function (e) { heroVisible = e[0].isIntersecting; update(); }).observe(hero);
      if (finalCta) new IntersectionObserver(function (e) { finalVisible = e[0].isIntersecting; update(); }).observe(finalCta);
    }

    /* Entry-point tagging for every CTA into the funnel. */
    document.querySelectorAll("a[data-entry][href^='/get-offer']").forEach(function (a) {
      a.addEventListener("click", function () {
        var p = (ss && getJSON(ss, "aco_prefill")) || {};
        p.entry = p.entry || a.getAttribute("data-entry");
        var u = new URL(a.href, window.location.origin);
        if (u.searchParams.get("situation")) p.situation = u.searchParams.get("situation");
        if (ss) setJSON(ss, "aco_prefill", p);
        ACO.track("cta_click", { entry: a.getAttribute("data-entry") });
      });
    });

    /* Address forms: hand the address to the funnel without putting it in the URL. */
    document.querySelectorAll("[data-address-form]").forEach(function (form) {
      form.addEventListener("submit", function (e) {
        var input = form.querySelector("input[name='address']");
        if (!input || input.value.trim().length < 5) return; // let native validation speak
        e.preventDefault();
        if (ss) setJSON(ss, "aco_prefill", { address: input.value.trim(), entry: form.getAttribute("data-entry") || "address_form", place: input._acoPlace || null });
        ACO.track("address_submitted", { entry: form.getAttribute("data-entry") || "" });
        window.location.href = "/get-offer";
      });
    });

    document.querySelectorAll("input[data-autocomplete]:not([data-autocomplete='funnel'])").forEach(function (input) { ACO.attachAutocomplete(input); });
  });

  /* ---- Address autocomplete (Google Places API, New) — only when a browser key is configured. ---- */
  var mapsPromise = null;
  function loadPlaces() {
    if (!ACO.config.mapsKey) return Promise.reject(new Error("no key"));
    if (mapsPromise) return mapsPromise;
    mapsPromise = new Promise(function (resolve, reject) {
      window.__acoMapsReady = function () {
        google.maps.importLibrary("places").then(resolve, reject);
      };
      var s = document.createElement("script");
      s.src = "https://maps.googleapis.com/maps/api/js?key=" + encodeURIComponent(ACO.config.mapsKey) + "&v=weekly&loading=async&callback=__acoMapsReady";
      s.async = true;
      s.onerror = reject;
      document.head.appendChild(s);
    });
    return mapsPromise;
  }

  /** Parse Places addressComponents into our fields. */
  ACO.placeToFields = function (place) {
    var out = { street: "", city: "", state: "", zip: "" }, num = "", route = "";
    (place.addressComponents || []).forEach(function (c) {
      var t = c.types || [];
      if (t.indexOf("street_number") > -1) num = c.longText;
      else if (t.indexOf("route") > -1) route = c.shortText || c.longText;
      else if (t.indexOf("locality") > -1 || (!out.city && (t.indexOf("postal_town") > -1 || t.indexOf("sublocality") > -1))) out.city = c.longText;
      else if (t.indexOf("administrative_area_level_1") > -1) out.state = c.shortText;
      else if (t.indexOf("postal_code") > -1) out.zip = c.longText;
    });
    out.street = (num + " " + route).trim();
    return out;
  };

  ACO.attachAutocomplete = function (input, onPick) {
    if (!ACO.config.mapsKey || input._acoAc) return;
    input._acoAc = true;
    var wrap = input.parentElement;
    wrap.classList.add("ac-wrap");
    var list = document.createElement("ul");
    list.className = "ac-list"; list.hidden = true; list.setAttribute("role", "listbox");
    list.id = input.id + "-ac";
    wrap.appendChild(list);
    input.setAttribute("role", "combobox");
    input.setAttribute("aria-autocomplete", "list");
    input.setAttribute("aria-controls", list.id);
    input.setAttribute("aria-expanded", "false");

    var places = null, token = null, items = [], active = -1, timer = null, seq = 0;

    function close() { list.hidden = true; input.setAttribute("aria-expanded", "false"); active = -1; }
    function render() {
      list.innerHTML = "";
      items.forEach(function (s, i) {
        var p = s.placePrediction, li = document.createElement("li");
        li.className = "ac-item"; li.id = list.id + "-" + i; li.setAttribute("role", "option");
        li.setAttribute("aria-selected", String(i === active));
        li.textContent = p.mainText ? p.mainText.text : p.text.text;
        if (p.secondaryText) { var sm = document.createElement("small"); sm.textContent = p.secondaryText.text; li.appendChild(sm); }
        li.addEventListener("mousedown", function (e) { e.preventDefault(); pick(i); });
        list.appendChild(li);
      });
      var credit = document.createElement("li");
      credit.className = "ac-credit"; credit.setAttribute("aria-hidden", "true"); credit.textContent = "Powered by Google";
      list.appendChild(credit);
      list.hidden = items.length === 0;
      input.setAttribute("aria-expanded", String(items.length > 0));
      if (active > -1) input.setAttribute("aria-activedescendant", list.id + "-" + active); else input.removeAttribute("aria-activedescendant");
    }
    function pick(i) {
      var s = items[i]; if (!s) return;
      var place = s.placePrediction.toPlace();
      close();
      place.fetchFields({ fields: ["addressComponents", "formattedAddress"] }).then(function () {
        var fields = ACO.placeToFields(place);
        input.value = (place.formattedAddress || "").replace(/, USA$/, "");
        input._acoPlace = fields;
        token = null; // a session ends on selection
        if (onPick) onPick(fields, place);
        input.dispatchEvent(new Event("change", { bubbles: true }));
      }).catch(function () { input.value = s.placePrediction.text.text.replace(/, USA$/, ""); });
    }
    input.addEventListener("input", function () {
      input._acoPlace = null;
      clearTimeout(timer);
      var q = input.value.trim();
      if (q.length < 3) { items = []; close(); return; }
      timer = setTimeout(function () {
        var mine = ++seq;
        loadPlaces().then(function (lib) {
          places = lib;
          token = token || new places.AutocompleteSessionToken();
          return places.AutocompleteSuggestion.fetchAutocompleteSuggestions({
            input: q, sessionToken: token, includedRegionCodes: ["us"], includedPrimaryTypes: ["street_address", "premise", "subpremise"]
          });
        }).then(function (res) {
          if (mine !== seq) return;
          items = (res.suggestions || []).filter(function (s) { return s.placePrediction; }).slice(0, 5);
          active = -1; render();
        }).catch(function () { items = []; close(); });
      }, 220);
    });
    input.addEventListener("keydown", function (e) {
      if (list.hidden) return;
      if (e.key === "ArrowDown") { e.preventDefault(); active = Math.min(items.length - 1, active + 1); render(); }
      else if (e.key === "ArrowUp") { e.preventDefault(); active = Math.max(0, active - 1); render(); }
      else if (e.key === "Enter" && active > -1) { e.preventDefault(); pick(active); }
      else if (e.key === "Escape") close();
    });
    input.addEventListener("blur", function () { setTimeout(close, 120); });
  };
})();
