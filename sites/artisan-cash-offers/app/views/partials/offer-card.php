<?php if (!defined('ACO')) { http_response_code(404); exit; }
/** @var string $entry @var string $cardId */
?>
<div class="offer-card" id="<?= e($cardId) ?>">
  <h2 class="offer-card-title">Get Your Cash Offer</h2>
  <p class="offer-card-sub">Free property evaluation. Confidential. No obligation.</p>
  <form class="address-form" action="/get-offer" method="get" data-address-form data-entry="<?= e($entry) ?>" autocomplete="on">
    <label class="field-label" for="<?= e($cardId) ?>-address">Property address</label>
    <div class="address-field">
      <?= icon('pin') ?>
      <input id="<?= e($cardId) ?>-address" name="address" type="text" placeholder="Enter your property address" autocomplete="street-address" required minlength="5" data-autocomplete>
    </div>
    <input type="hidden" name="entry" value="<?= e($entry) ?>">
    <button class="btn btn-navy btn-lg btn-block" type="submit">Get My Cash Offer <?= icon('arrow') ?></button>
  </form>
  <ul class="offer-card-points">
    <li><?= icon('check') ?> Sell as-is — no repairs required</li>
    <li><?= icon('check') ?> Choose a closing date that fits</li>
    <li><?= icon('check') ?> Reviewed personally by our team</li>
  </ul>
</div>
