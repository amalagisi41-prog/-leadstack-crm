<?php if (!defined('ACO')) { http_response_code(404); exit; }
/** @var array|null $lead */
$phone = (string) cfg('brand.phone');
?>
<section class="thanks">
  <div class="container container--narrow">
    <?php if (!$lead): ?>
      <div class="thanks-card">
        <h1 class="display-2">We couldn’t find that request.</h1>
        <p>We couldn’t find a recent request from this browser. If you just submitted your property, please call us at <a href="<?= e(tel_href($phone)) ?>"><?= e($phone) ?></a> so we can confirm we received it — or submit it again.</p>
        <div class="thanks-actions">
          <a class="btn btn-navy" href="/get-offer">Start a new request</a>
          <a class="btn btn-ghost" href="<?= e(tel_href($phone)) ?>"><?= icon('phone') ?> Call <?= e($phone) ?></a>
        </div>
      </div>
    <?php else: ?>
      <div class="thanks-card" data-conversion data-conversion-id="<?= e($lead['reference']) ?>">
        <span class="thanks-badge" aria-hidden="true"><?= icon('check') ?></span>
        <p class="eyebrow">Request received</p>
        <h1 class="display-2">You’re One Step Closer to <em>Your Next Chapter.</em></h1>
        <p class="thanks-lede">Thank you, <?= e($lead['first_name']) ?>. We’ve received your property information. An Artisan representative will review your details and contact you to discuss available options.</p>

        <dl class="thanks-summary">
          <div><dt>Confirmation number</dt><dd><strong><?= e($lead['reference']) ?></strong></dd></div>
          <div><dt>Property</dt><dd><?= e($lead['street']) ?>, <?= e($lead['city']) ?>, <?= e($lead['state']) ?></dd></div>
          <div><dt>We’ll reach you by</dt><dd><?= e(lead_label('preferred_contact', $lead['preferred_contact'])) ?></dd></div>
        </dl>

        <h2 class="thanks-h">What happens next</h2>
        <ol class="aside-steps">
          <li><strong>Review.</strong> A member of our team reviews your property details and the local market.</li>
          <li><strong>Conversation.</strong> We contact you to confirm details and answer your questions.</li>
          <li><strong>Your options, in writing.</strong> If a cash offer is available, you’ll see the terms clearly — and decide on your own schedule.</li>
        </ol>

        <div class="thanks-actions">
          <?php if (cfg('brand.scheduling_url')): ?>
            <a class="btn btn-gold btn-lg" href="<?= e(cfg('brand.scheduling_url')) ?>" rel="noopener">Schedule a consultation <?= icon('arrow') ?></a>
          <?php endif; ?>
          <a class="btn btn-navy" href="<?= e(tel_href($phone)) ?>"><?= icon('phone') ?> Call <?= e($phone) ?></a>
          <?php if (cfg('brand.email')): ?><a class="btn btn-ghost" href="mailto:<?= e(cfg('brand.email')) ?>"><?= e(cfg('brand.email')) ?></a><?php endif; ?>
        </div>
        <p class="thanks-fine">Please keep your confirmation number for reference. Requesting an evaluation does not obligate you to sell.</p>
      </div>
    <?php endif; ?>
  </div>
</section>
