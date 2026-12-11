<?php if (!defined('ACO')) { http_response_code(404); exit; }
$o = options();
$texts = consent_texts();
$phone = (string) cfg('brand.phone');
$tiles = static function (string $name, array $list, string $cols = '') : void {
    echo '<div class="tiles ' . e($cols) . '">';
    foreach ($list as $value => $label) {
        $title = is_array($label) ? $label[0] : $label;
        $desc = is_array($label) ? $label[1] : '';
        $id = $name . '-' . preg_replace('/[^a-z0-9]/i', '', (string) $value);
        echo '<label class="tile" for="' . e($id) . '"><input type="radio" id="' . e($id) . '" name="' . e($name) . '" value="' . e($value) . '">'
            . '<span class="tile-body"><span class="tile-title">' . e($title) . '</span>'
            . ($desc ? '<span class="tile-desc">' . e($desc) . '</span>' : '') . '</span><span class="tile-check" aria-hidden="true"></span></label>';
    }
    echo '</div>';
};
?>
<section class="funnel-wrap">
  <div class="container funnel-grid">
    <div class="funnel-card">
      <noscript>
        <div class="notice notice--warn">This form needs JavaScript. You can also call us at <a href="<?= e(tel_href($phone)) ?>"><?= e($phone) ?></a>.</div>
      </noscript>

      <div class="progress" data-progress>
        <div class="progress-meta"><span data-progress-label>Step 1 of 6</span><span data-progress-name>Property address</span></div>
        <div class="progress-track" role="progressbar" aria-valuemin="1" aria-valuemax="6" aria-valuenow="1" aria-label="Form progress" data-progress-bar>
          <span class="progress-fill" data-progress-fill></span>
        </div>
      </div>

      <div class="notice notice--info" data-restore-notice hidden>
        <span>Welcome back — we saved your answers.</span>
        <button type="button" class="link-button" data-reset>Start over</button>
      </div>
      <div class="notice notice--warn" data-pending-notice hidden>
        <span>Your request from your last visit hasn’t been sent yet.</span>
        <button type="button" class="btn btn-navy btn-sm" data-send-pending>Send it now</button>
      </div>

      <form class="funnel" data-funnel novalidate>
        <input type="hidden" name="entry_situation" value="">
        <input type="hidden" name="entry_point" value="">

        <fieldset class="step-panel" data-step="1" data-name="Property address">
          <legend class="step-title" tabindex="-1">Where is the property?</legend>
          <p class="step-sub">We’ll use this to review the home and the local market.</p>
          <div class="field">
            <label for="f-street">Street address</label>
            <input id="f-street" name="street" type="text" autocomplete="address-line1" required maxlength="190" data-autocomplete="funnel" placeholder="123 Main Street">
            <p class="field-error" data-error-for="street" role="alert"></p>
          </div>
          <div class="field-row field-row--3">
            <div class="field">
              <label for="f-city">City</label>
              <input id="f-city" name="city" type="text" autocomplete="address-level2" required maxlength="120">
              <p class="field-error" data-error-for="city" role="alert"></p>
            </div>
            <div class="field">
              <label for="f-state">State</label>
              <select id="f-state" name="state" autocomplete="address-level1" required>
                <option value="">Select</option>
                <?php foreach (US_STATES as $s): ?><option value="<?= $s ?>"<?= $s === 'CT' ? ' selected' : '' ?>><?= $s ?></option><?php endforeach; ?>
              </select>
              <p class="field-error" data-error-for="state" role="alert"></p>
            </div>
            <div class="field">
              <label for="f-zip">ZIP code</label>
              <input id="f-zip" name="zip" type="text" inputmode="numeric" autocomplete="postal-code" required maxlength="10" pattern="\d{5}(-\d{4})?">
              <p class="field-error" data-error-for="zip" role="alert"></p>
            </div>
          </div>
        </fieldset>

        <fieldset class="step-panel" data-step="2" data-name="Property details" hidden>
          <legend class="step-title" tabindex="-1">Tell us about the home</legend>
          <div class="field">
            <span class="field-label" id="lbl-type">Property type</span>
            <div role="radiogroup" aria-labelledby="lbl-type"><?php $tiles('property_type', $o['property_type'], 'tiles--3'); ?></div>
            <p class="field-error" data-error-for="property_type" role="alert"></p>
          </div>
          <div class="field-row field-row--3">
            <div class="field">
              <label for="f-beds">Bedrooms</label>
              <select id="f-beds" name="bedrooms" required>
                <option value="">Select</option>
                <?php foreach ($o['bedrooms'] as $v => $l): ?><option value="<?= e($v) ?>"><?= e($l) ?></option><?php endforeach; ?>
              </select>
              <p class="field-error" data-error-for="bedrooms" role="alert"></p>
            </div>
            <div class="field">
              <label for="f-baths">Bathrooms</label>
              <select id="f-baths" name="bathrooms" required>
                <option value="">Select</option>
                <?php foreach ($o['bathrooms'] as $v => $l): ?><option value="<?= e($v) ?>"><?= e($l) ?></option><?php endforeach; ?>
              </select>
              <p class="field-error" data-error-for="bathrooms" role="alert"></p>
            </div>
            <div class="field">
              <label for="f-sqft">Approx. square feet <span class="optional">(optional)</span></label>
              <input id="f-sqft" name="square_feet" type="text" inputmode="numeric" maxlength="6" placeholder="e.g. 1,800">
              <p class="field-error" data-error-for="square_feet" role="alert"></p>
            </div>
          </div>
          <div class="field">
            <span class="field-label" id="lbl-occ">Who lives there now?</span>
            <div role="radiogroup" aria-labelledby="lbl-occ"><?php $tiles('occupancy', $o['occupancy'], 'tiles--2'); ?></div>
            <p class="field-error" data-error-for="occupancy" role="alert"></p>
          </div>
        </fieldset>

        <fieldset class="step-panel" data-step="3" data-name="Property condition" hidden>
          <legend class="step-title" tabindex="-1">How would you describe its condition?</legend>
          <p class="step-sub">There are no wrong answers — many homes sell as-is.</p>
          <div role="radiogroup" aria-label="Property condition"><?php $tiles('property_condition', $o['condition'], 'tiles--1'); ?></div>
          <p class="field-error" data-error-for="property_condition" role="alert"></p>
        </fieldset>

        <fieldset class="step-panel" data-step="4" data-name="Selling timeline" hidden>
          <legend class="step-title" tabindex="-1">When would you like to sell?</legend>
          <div role="radiogroup" aria-label="Selling timeline"><?php $tiles('timeline', $o['timeline'], 'tiles--1'); ?></div>
          <p class="field-error" data-error-for="timeline" role="alert"></p>
        </fieldset>

        <fieldset class="step-panel" data-step="5" data-name="Your situation" hidden>
          <legend class="step-title" tabindex="-1">What’s prompting the sale?</legend>
          <p class="step-sub">This helps us tailor your options. It stays confidential.</p>
          <div role="radiogroup" aria-label="Selling motivation"><?php $tiles('motivation', $o['motivation'], 'tiles--2'); ?></div>
          <p class="field-error" data-error-for="motivation" role="alert"></p>
        </fieldset>

        <fieldset class="step-panel" data-step="6" data-name="Contact information" hidden>
          <legend class="step-title" tabindex="-1">Where should we send your options?</legend>
          <p class="step-sub">A member of our team will review your property and reach out personally.</p>
          <div class="field-row field-row--2">
            <div class="field">
              <label for="f-first">First name</label>
              <input id="f-first" name="first_name" type="text" autocomplete="given-name" required maxlength="80">
              <p class="field-error" data-error-for="first_name" role="alert"></p>
            </div>
            <div class="field">
              <label for="f-last">Last name</label>
              <input id="f-last" name="last_name" type="text" autocomplete="family-name" required maxlength="80">
              <p class="field-error" data-error-for="last_name" role="alert"></p>
            </div>
          </div>
          <div class="field-row field-row--2">
            <div class="field">
              <label for="f-phone">Phone number</label>
              <input id="f-phone" name="phone" type="tel" autocomplete="tel-national" inputmode="tel" required maxlength="20" placeholder="(203) 555-0100">
              <p class="field-error" data-error-for="phone" role="alert"></p>
            </div>
            <div class="field">
              <label for="f-email">Email address</label>
              <input id="f-email" name="email" type="email" autocomplete="email" required maxlength="190">
              <p class="field-error" data-error-for="email" role="alert"></p>
            </div>
          </div>
          <div class="field">
            <span class="field-label" id="lbl-pref">Preferred contact method</span>
            <div role="radiogroup" aria-labelledby="lbl-pref"><?php $tiles('preferred_contact', $o['preferred_contact'], 'tiles--3 tiles--compact'); ?></div>
            <p class="field-error" data-error-for="preferred_contact" role="alert"></p>
          </div>

          <div class="hp" aria-hidden="true">
            <label for="f-website">Website</label>
            <input id="f-website" name="website" type="text" tabindex="-1" autocomplete="off">
          </div>

          <div class="consents">
            <label class="check">
              <input type="checkbox" name="consent_contact" value="1" required>
              <span>I agree to the <a href="/terms" target="_blank" rel="noopener">Terms of Use</a> and <a href="/privacy" target="_blank" rel="noopener">Privacy Policy</a>, and I agree that <?= e(cfg('legal.entity')) ?> may contact me by phone or email about my property inquiry. I can opt out at any time.</span>
            </label>
            <p class="field-error" data-error-for="consent_contact" role="alert"></p>
            <label class="check">
              <input type="checkbox" name="consent_sms" value="1">
              <span><?= e($texts['sms']) ?></span>
            </label>
            <p class="field-error" data-error-for="consent_sms" role="alert"></p>
          </div>
          <?php if (cfg('security.turnstile_site_key')): ?>
            <div class="turnstile" data-turnstile-container></div>
          <?php endif; ?>
        </fieldset>

        <div class="form-alert" data-form-alert role="alert" hidden></div>

        <div class="funnel-nav">
          <button type="button" class="btn btn-ghost" data-back hidden><?= icon('back') ?> Back</button>
          <button type="button" class="btn btn-navy btn-lg" data-next>Continue <?= icon('arrow') ?></button>
          <button type="submit" class="btn btn-gold btn-lg" data-submit hidden>
            <span data-submit-label>Request My Cash Offer</span> <?= icon('arrow') ?>
          </button>
        </div>
        <p class="funnel-foot"><?= icon('lock') ?> Free. Confidential. No obligation. No account required.</p>
      </form>
    </div>

    <aside class="funnel-aside" aria-label="What to expect">
      <h2 class="aside-title">What happens next</h2>
      <ol class="aside-steps">
        <li><strong>We review your home.</strong> A person — not an algorithm — looks at the details you share.</li>
        <li><strong>We reach out.</strong> We contact you the way you prefer to discuss options and answer questions.</li>
        <li><strong>You decide.</strong> Any offer is in writing. Accept, compare or walk away — no obligation.</li>
      </ol>
      <div class="aside-call">
        <span>Prefer to talk?</span>
        <a href="<?= e(tel_href($phone)) ?>"><?= icon('phone') ?> <?= e($phone) ?></a>
      </div>
    </aside>
  </div>
</section>
<script type="application/json" id="aco-situations"><?= json_encode(array_map(static fn ($s) => $s[2], situations()), JSON_HEX_TAG) ?></script>
<script src="<?= e(asset('js/funnel.js')) ?>" defer></script>
