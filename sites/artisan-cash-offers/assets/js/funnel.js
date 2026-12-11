/* Artisan Cash Offers — multi-step seller funnel.
 * Answers persist in localStorage, so a refresh, a back-button or a dropped
 * connection never loses them. Every submit carries a stable
 * submission_key, so the server treats retries as the same request. */
(function () {
  "use strict";
  var ACO = window.ACO || {};
  var ls = ACO.ls, ss = ACO.ss;
  var STORE = "aco_funnel_v1", PENDING = "aco_pending_v1", MAX_AGE = 30 * 864e5;
  var TOTAL = 6;
  var AUTO_ADVANCE = { 3: "property_condition", 4: "timeline", 5: "motivation" };
  var FIELD_STEP = {
    street: 1, city: 1, state: 1, zip: 1,
    property_type: 2, bedrooms: 2, bathrooms: 2, square_feet: 2, occupancy: 2,
    property_condition: 3, timeline: 4, motivation: 5,
    first_name: 6, last_name: 6, phone: 6, email: 6, preferred_contact: 6, consent_contact: 6, consent_sms: 6
  };
  var MSG = {
    street: "Enter the street address, including the house number.", city: "Enter the city or town.", state: "Choose a state.",
    zip: "Enter a 5-digit ZIP code.", property_type: "Choose the property type.", bedrooms: "Choose the number of bedrooms.",
    bathrooms: "Choose the number of bathrooms.", occupancy: "Tell us who lives in the property.",
    square_feet: "Enter an approximate size between 200 and 30,000 sq ft, or leave it blank.",
    property_condition: "Choose the option closest to the property’s condition.", timeline: "Choose your selling timeline.",
    motivation: "Choose an option, or “Prefer not to disclose”.", first_name: "Enter your first name.", last_name: "Enter your last name.",
    phone: "Enter a valid 10-digit US phone number.", email: "Enter a valid email address.",
    preferred_contact: "Choose how you’d like us to reach you.", consent_contact: "Please agree so we can respond to your request.",
    consent_sms: "To be contacted by text, check the text-message consent box — or choose another contact method."
  };

  var form = document.querySelector("[data-funnel]");
  if (!form) return;
  var panels = Array.prototype.slice.call(form.querySelectorAll("[data-step]"));
  var btnBack = form.querySelector("[data-back]"), btnNext = form.querySelector("[data-next]"), btnSubmit = form.querySelector("[data-submit]");
  var alertBox = form.querySelector("[data-form-alert]");
  var progLabel = document.querySelector("[data-progress-label]"), progName = document.querySelector("[data-progress-name]");
  var progFill = document.querySelector("[data-progress-fill]"), progBar = document.querySelector("[data-progress-bar]");
  var situationMap = {};
  try { situationMap = JSON.parse(document.getElementById("aco-situations").textContent); } catch (e) { /* none */ }

  var state = { step: 1, key: newKey() };
  var formToken = null, tokenAt = 0, turnstileToken = null, submitting = false;

  function newKey() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    var b = new Uint8Array(16); crypto.getRandomValues(b);
    return Array.prototype.map.call(b, function (x) { return ("0" + x.toString(16)).slice(-2); }).join("");
  }

  /* ---------- data in/out ---------- */
  function read() {
    var d = {};
    Array.prototype.forEach.call(form.elements, function (el) {
      if (!el.name || el.name === "website") return;
      if (el.type === "radio") { if (el.checked) d[el.name] = el.value; else if (!(el.name in d)) d[el.name] = ""; }
      else if (el.type === "checkbox") d[el.name] = el.checked;
      else d[el.name] = el.value.trim();
    });
    return d;
  }
  function write(d) {
    Object.keys(d || {}).forEach(function (k) {
      var els = form.querySelectorAll("[name='" + k + "']");
      Array.prototype.forEach.call(els, function (el) {
        if (el.type === "radio") el.checked = el.value === d[k];
        else if (el.type === "checkbox") el.checked = !!d[k];
        else if (d[k] != null) el.value = d[k];
      });
    });
  }
  function save() {
    if (!ls) return;
    ACO.setJSON(ls, STORE, { data: read(), step: state.step, key: state.key, savedAt: Date.now() });
  }
  function clearSaved() { if (ls) { ls.removeItem(STORE); ls.removeItem(PENDING); } }

  /** "123 Main St, Stamford, CT 06902" → fields (best effort; user confirms). */
  function parseAddress(s) {
    var out = { street: s, city: "", state: "", zip: "" };
    var m = s.replace(/,?\s*(USA|United States)$/i, "").match(/^(.+?),\s*([^,]+?),\s*([A-Za-z]{2})\.?\s*(\d{5}(?:-\d{4})?)?\s*$/);
    if (m) { out.street = m[1].trim(); out.city = m[2].trim(); out.state = m[3].toUpperCase(); out.zip = m[4] || ""; }
    return out;
  }

  /* ---------- steps ---------- */
  function show(step, focus) {
    state.step = Math.max(1, Math.min(TOTAL, step));
    panels.forEach(function (p) { p.hidden = Number(p.getAttribute("data-step")) !== state.step; });
    var panel = currentPanel();
    btnBack.hidden = state.step === 1;
    btnNext.hidden = state.step === TOTAL;
    btnSubmit.hidden = state.step !== TOTAL;
    progLabel.textContent = "Step " + state.step + " of " + TOTAL;
    progName.textContent = panel.getAttribute("data-name");
    progFill.style.width = (state.step / TOTAL * 100) + "%";
    progBar.setAttribute("aria-valuenow", String(state.step));
    hideAlert();
    if (state.step === TOTAL) loadTurnstile();
    if (focus) {
      var card = form.closest(".funnel-card");
      var top = card.getBoundingClientRect().top + window.scrollY - 100;
      if (window.scrollY > top) window.scrollTo({ top: top, behavior: "smooth" });
      var legend = panel.querySelector(".step-title");
      if (legend) legend.focus({ preventScroll: true });
    }
    save();
  }
  function currentPanel() { return panels[state.step - 1]; }

  /* ---------- validation (mirrors the server; the server is the authority) ---------- */
  function phoneDigits(v) { var d = String(v || "").replace(/\D/g, ""); if (d.length === 11 && d[0] === "1") d = d.slice(1); return d; }
  function validField(name, d) {
    var v = d[name];
    switch (name) {
      case "street": return v.length >= 4 && /\d/.test(v) && /[A-Za-z]/.test(v);
      case "city": return v.length >= 2;
      case "state": return /^[A-Z]{2}$/.test(v);
      case "zip": return /^\d{5}(-\d{4})?$/.test(v);
      case "square_feet": var n = String(v).replace(/,/g, ""); return n === "" || (/^\d+$/.test(n) && +n >= 200 && +n <= 30000);
      case "first_name": case "last_name": return /^[\p{L}][\p{L} .'’-]*$/u.test(v);
      case "phone": var p = phoneDigits(v); return p.length === 10 && /^[2-9]\d{2}[2-9]/.test(p);
      case "email": return /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(v);
      case "consent_contact": return v === true;
      case "consent_sms": return !(d.preferred_contact === "text" && v !== true);
      default: return v !== "" && v != null;
    }
  }
  function fieldsFor(step) { return Object.keys(FIELD_STEP).filter(function (f) { return FIELD_STEP[f] === step; }); }
  function setError(name, msg) {
    var p = form.querySelector("[data-error-for='" + name + "']");
    if (p) p.textContent = msg || "";
    form.querySelectorAll("[name='" + name + "']").forEach(function (el) {
      if (msg) { el.setAttribute("aria-invalid", "true"); if (p) { p.id = p.id || "err-" + name; el.setAttribute("aria-describedby", p.id); } }
      else el.removeAttribute("aria-invalid");
    });
  }
  function validateStep(step) {
    var d = read(), first = null;
    fieldsFor(step).forEach(function (f) {
      var ok = validField(f, d);
      setError(f, ok ? "" : MSG[f]);
      if (!ok && !first) first = f;
    });
    if (first) {
      var el = form.querySelector("[name='" + first + "']");
      if (el) el.focus();
      ACO.track("funnel_validation_error", { step: step });
    }
    return !first;
  }

  /* ---------- navigation ---------- */
  btnNext.addEventListener("click", function () {
    if (!validateStep(state.step)) return;
    ACO.track("funnel_step", { step: state.step + 1, step_name: panels[state.step].getAttribute("data-name") });
    show(state.step + 1, true);
  });
  btnBack.addEventListener("click", function () { show(state.step - 1, true); });

  form.addEventListener("change", function (e) {
    var t = e.target;
    if (t.name) setError(t.name, "");
    if (t.name === "preferred_contact" || t.name === "consent_sms") setError("consent_sms", "");
    save();
    var auto = AUTO_ADVANCE[state.step];
    if (auto && t.name === auto && t.type === "radio") {
      setTimeout(function () { if (state.step < TOTAL && validateStep(state.step)) show(state.step + 1, true); }, 260);
    }
  });
  form.addEventListener("input", function (e) { if (e.target.name) save(); });
  form.addEventListener("keydown", function (e) {
    if (e.key === "Enter" && e.target.tagName === "INPUT" && e.target.type !== "checkbox" && state.step < TOTAL) {
      e.preventDefault(); btnNext.click();
    }
  });

  /* Phone formatting as you type */
  var phone = form.querySelector("[name='phone']");
  phone.addEventListener("input", function () {
    var d = phoneDigits(phone.value).slice(0, 10);
    if (phone.value.replace(/\D/g, "").length > 11) return;
    var f = d.length > 6 ? "(" + d.slice(0, 3) + ") " + d.slice(3, 6) + "-" + d.slice(6) : d.length > 3 ? "(" + d.slice(0, 3) + ") " + d.slice(3) : d;
    if (phone.value !== f && document.activeElement === phone && d.length >= 4) phone.value = f;
  });

  /* ---------- token + verification ---------- */
  function getToken(force) {
    if (!force && formToken && Date.now() - tokenAt < 20 * 3600e3) return Promise.resolve(formToken);
    return fetch("/api/form-token", { credentials: "same-origin", cache: "no-store" })
      .then(function (r) { return r.json(); })
      .then(function (j) { formToken = j.token; tokenAt = Date.now(); return formToken; });
  }
  function loadTurnstile() {
    var box = form.querySelector("[data-turnstile-container]");
    if (!box || box._loaded || !ACO.config.turnstile) return;
    box._loaded = true;
    window.__acoTurnstile = function () {
      window.turnstile.render(box, { sitekey: ACO.config.turnstile, callback: function (t) { turnstileToken = t; }, "expired-callback": function () { turnstileToken = null; } });
    };
    var s = document.createElement("script");
    s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=__acoTurnstile";
    s.async = true; document.head.appendChild(s);
  }

  /* ---------- submit ---------- */
  function showAlert(html) { alertBox.innerHTML = html; alertBox.hidden = false; }
  function hideAlert() { alertBox.hidden = true; alertBox.innerHTML = ""; }
  function busy(on) {
    submitting = on;
    btnSubmit.disabled = on; btnBack.disabled = on;
    btnSubmit.querySelector("[data-submit-label]").textContent = on ? "Sending securely…" : "Request My Cash Offer";
  }
  function phoneLink() {
    var a = document.querySelector(".aside-call a, .header-phone");
    return a ? ' or call <a href="' + a.getAttribute("href") + '">' + a.textContent.trim() + "</a>" : "";
  }

  function payload() {
    var d = read();
    d.submission_key = state.key;
    d.form_token = formToken;
    d.website = form.querySelector("[name='website']").value;
    d.attribution = ACO.attribution ? ACO.attribution() : {};
    if (turnstileToken) d.turnstile = turnstileToken;
    return d;
  }

  function send(attempt) {
    attempt = attempt || 0;
    busy(true); hideAlert();
    return getToken(attempt > 0 && attempt < 3).then(function () {
      var body = payload();
      if (ls) ACO.setJSON(ls, PENDING, { key: state.key, at: Date.now() });
      return fetch("/api/lead", {
        method: "POST", credentials: "same-origin",
        headers: { "Content-Type": "application/json", "Accept": "application/json" },
        body: JSON.stringify(body)
      });
    }).then(function (r) {
      return r.json().catch(function () { return { ok: false, error: "server_error" }; }).then(function (j) { j._status = r.status; return j; });
    }).then(function (j) {
      if (j.ok && j.redirect) {
        ACO.track("lead_submitted", {});
        clearSaved();
        window.location.assign(j.redirect);
        return;
      }
      busy(false);
      if (j.error === "validation" && j.fields) {
        var firstStep = TOTAL;
        Object.keys(j.fields).forEach(function (f) { setError(f, j.fields[f]); if (FIELD_STEP[f] && FIELD_STEP[f] < firstStep) firstStep = FIELD_STEP[f]; });
        if (firstStep !== state.step) show(firstStep, true);
        Object.keys(j.fields).forEach(function (f) { setError(f, j.fields[f]); });
        showAlert("Please review the highlighted fields.");
        return;
      }
      if ((j.error === "token" || j.error === "too_fast") && attempt < 2) {
        return new Promise(function (res) { setTimeout(res, j.error === "too_fast" ? 3500 : 0); }).then(function () { return send(attempt + 1); });
      }
      if (j.error === "verification") { showAlert("Please complete the verification below, then submit again."); return; }
      showAlert((j.message || "We couldn’t send your request.") + " Your answers are saved — <button type='button' class='link-button' data-retry>try again</button>" + phoneLink() + ".");
    }).catch(function () {
      busy(false);
      showAlert("We couldn’t reach our server — please check your connection. Your answers are saved here. <button type='button' class='link-button' data-retry>Try again</button>" + phoneLink() + ".");
    });
  }

  form.addEventListener("submit", function (e) {
    e.preventDefault();
    if (submitting) return;
    for (var s = 1; s <= TOTAL; s++) {
      if (!validateStep(s)) { if (s !== state.step) { show(s, true); validateStep(s); } return; }
    }
    send(0);
  });
  alertBox.addEventListener("click", function (e) { if (e.target.closest("[data-retry]")) { e.preventDefault(); if (!submitting) send(0); } });

  /* ---------- boot ---------- */
  var saved = ls ? ACO.getJSON(ls, STORE) : null;
  if (saved && Date.now() - (saved.savedAt || 0) > MAX_AGE) { clearSaved(); saved = null; }
  var prefill = ss ? ACO.getJSON(ss, "aco_prefill") : null;
  if (ss) ss.removeItem("aco_prefill");

  var data = {};
  if (prefill && prefill.address) {
    // A new address from the landing page starts a new request.
    state.key = newKey();
    var a = prefill.place && prefill.place.street ? prefill.place : parseAddress(prefill.address);
    data = { street: a.street, city: a.city, state: a.state || "CT", zip: a.zip };
  } else if (saved && saved.data) {
    data = saved.data;
    state.key = saved.key || state.key;
    var restoreStep = saved.step || 1;
    document.querySelector("[data-restore-notice]").hidden = !(restoreStep > 1 || data.street);
  }
  if (prefill && prefill.situation && situationMap[prefill.situation]) {
    data.entry_situation = prefill.situation;
    if (!data.motivation) data.motivation = situationMap[prefill.situation];
  }
  if (prefill && prefill.entry) data.entry_point = String(prefill.entry).slice(0, 60);
  write(data);

  var pending = ls ? ACO.getJSON(ls, PENDING) : null;
  if (pending && saved && pending.key === saved.key && !(prefill && prefill.address)) {
    var pn = document.querySelector("[data-pending-notice]");
    pn.hidden = false;
    document.querySelector("[data-restore-notice]").hidden = true;
    pn.querySelector("[data-send-pending]").addEventListener("click", function () { pn.hidden = true; show(TOTAL, true); form.requestSubmit ? form.requestSubmit(btnSubmit) : send(0); });
  }

  document.querySelector("[data-reset]").addEventListener("click", function () {
    clearSaved(); state.key = newKey(); form.reset(); write({ state: "CT" });
    document.querySelector("[data-restore-notice]").hidden = true;
    Object.keys(FIELD_STEP).forEach(function (f) { setError(f, ""); });
    show(1, true);
  });

  // Resume where they left off, but only if the earlier steps are complete.
  var start = 1;
  if (saved && saved.step && !(prefill && prefill.address)) {
    var d = read();
    for (start = 1; start < saved.step; start++) {
      if (!fieldsFor(start).every(function (f) { return validField(f, d); })) break;
    }
  }
  // A prefilled address still opens on step 1 so the homeowner confirms the parsed fields.
  show(start, false);

  var street = form.querySelector("[name='street']");
  if (ACO.attachAutocomplete) {
    ACO.attachAutocomplete(street, function (f) {
      write({ street: f.street || street.value, city: f.city, state: f.state, zip: f.zip });
      ["street", "city", "state", "zip"].forEach(function (k) { setError(k, ""); });
      save();
    });
  }
  getToken(false).catch(function () { /* retried on submit */ });
  ACO.track("funnel_view", { entry: data.entry_point || "direct" });
})();
