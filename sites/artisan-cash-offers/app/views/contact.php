<?php if (!defined('ACO')) { http_response_code(404); exit; }
$phone = (string) cfg('brand.phone');
?>
<section class="page">
  <div class="container container--narrow">
    <p class="eyebrow">Contact</p>
    <h1 class="display-2">Talk With <em>Artisan Cash Offers</em></h1>
    <p class="page-lede">Questions about your property or the process? Reach out directly — every inquiry is reviewed personally.</p>
    <div class="contact-cards">
      <a class="contact-card" href="<?= e(tel_href($phone)) ?>"><?= icon('phone') ?><span><strong>Call</strong><?= e($phone) ?></span></a>
      <?php if (cfg('brand.email')): ?>
        <a class="contact-card" href="mailto:<?= e(cfg('brand.email')) ?>"><?= icon('lock') ?><span><strong>Email</strong><?= e(cfg('brand.email')) ?></span></a>
      <?php endif; ?>
      <a class="contact-card" href="/get-offer" data-entry="contact_page"><?= icon('home') ?><span><strong>Request an evaluation</strong>Start online in a few minutes</span></a>
    </div>
    <?php if (cfg('brand.hours') || cfg('brand.mailing_address')): ?>
      <div class="prose">
        <?php if (cfg('brand.hours')): ?><p><strong>Hours:</strong> <?= e(cfg('brand.hours')) ?></p><?php endif; ?>
        <?php if (cfg('brand.mailing_address')): ?><p><strong>Mailing address:</strong> <?= e(cfg('brand.mailing_address')) ?></p><?php endif; ?>
      </div>
    <?php endif; ?>
    <div class="prose">
      <p>Artisan Cash Offers is a division of <a href="<?= e(cfg('brand.parent_url')) ?>" rel="noopener">Artisan Home Network</a>. <?= e(role_copy()['short']) ?></p>
    </div>
  </div>
</section>
