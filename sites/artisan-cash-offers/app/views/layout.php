<?php
/** @var string $content @var array $meta */
if (!defined('ACO')) { http_response_code(404); exit; }
$focused = $meta['layout'] === 'focused';
$phone = (string) cfg('brand.phone');
$clientConfig = [
    'ga4' => cfg('analytics.ga4_id'),
    'adsId' => cfg('analytics.ads_id'),
    'adsLabel' => cfg('analytics.ads_label'),
    'metaPixel' => cfg('analytics.meta_pixel_id'),
    'mapsKey' => cfg('maps_key'),
    'turnstile' => cfg('security.turnstile_site_key'),
];
$hasAnalytics = (bool) ($clientConfig['ga4'] || $clientConfig['adsId'] || $clientConfig['metaPixel']);
?><!DOCTYPE html>
<html lang="en" data-theme="<?= e(cfg('theme')) ?>">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title><?= e($meta['title']) ?></title>
<meta name="description" content="<?= e($meta['description']) ?>">
<meta name="robots" content="<?= e(cfg('env') === 'production' ? $meta['robots'] : 'noindex, nofollow') ?>">
<link rel="canonical" href="<?= e($meta['canonical']) ?>">
<meta name="theme-color" content="<?= cfg('theme') === 'forest' ? '#16332F' : '#142A38' ?>">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Artisan Cash Offers">
<meta property="og:title" content="<?= e($meta['title']) ?>">
<meta property="og:description" content="<?= e($meta['description']) ?>">
<meta property="og:url" content="<?= e($meta['canonical']) ?>">
<meta property="og:image" content="<?= e(cfg('brand.og_image')) ?>">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="/assets/img/favicon.svg" type="image/svg+xml">
<link rel="preload" href="/assets/fonts/manrope-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/assets/fonts/cormorant-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="<?= e(asset('css/site.css')) ?>">
<?php if ($meta['schema']): ?>
<script type="application/ld+json"><?= json_encode($meta['schema'], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_HEX_TAG) ?></script>
<?php endif; ?>
<script type="application/json" id="aco-config"><?= json_encode($clientConfig, JSON_UNESCAPED_SLASHES | JSON_HEX_TAG) ?></script>
<script src="<?= e(asset('js/site.js')) ?>" defer></script>
<?php if ($hasAnalytics): ?><script src="<?= e(asset('js/consent.js')) ?>" defer></script><?php endif; ?>
</head>
<body class="<?= e($meta['body_class']) ?>">
<a class="skip-link" href="#main">Skip to content</a>

<header class="site-header<?= $focused ? ' site-header--focused' : '' ?>" data-header>
  <div class="container header-inner">
    <a class="brand" href="/" aria-label="Artisan Cash Offers — home">
      <?php if (cfg('brand.logo_url')): ?><img class="brand-img" src="<?= e(cfg('brand.logo_url')) ?>" alt="Artisan Home Network" width="180" height="44"><?php else: ?><svg class="brand-mark" viewBox="0 0 40 40" width="40" height="40" aria-hidden="true" focusable="false"><circle cx="20" cy="20" r="18.6" class="bm-ring" fill="none" stroke-width="1.2"/><path d="M11.5 28.5 20 10.5l8.5 18" class="bm-a" fill="none" stroke-width="2.2" stroke-linecap="square" stroke-linejoin="miter"/><path class="bm-bar" d="M15 22.5h10" stroke-width="1.6"/></svg><?php endif; ?>
      <span class="brand-text">
        <span class="brand-name">Artisan <em>Cash Offers</em></span>
        <span class="brand-endorse">A Division of Artisan Home Network</span>
      </span>
    </a>
    <?php if ($focused): ?>
      <div class="header-assure">
        <span class="assure-chip"><?= icon('lock') ?> Secure &amp; confidential</span>
        <a class="header-phone" href="<?= e(tel_href($phone)) ?>"><?= icon('phone') ?><span><?= e($phone) ?></span></a>
      </div>
    <?php else: ?>
      <nav class="main-nav" aria-label="Primary">
        <button class="nav-toggle" type="button" aria-expanded="false" aria-controls="nav-menu" data-nav-toggle>
          <span class="sr-only">Menu</span><span class="nav-toggle-bar"></span>
        </button>
        <ul id="nav-menu" class="nav-menu" data-nav-menu>
          <li><a href="/#how-it-works">How It Works</a></li>
          <li><a href="/#why-artisan">Why Artisan</a></li>
          <li><a href="/#faqs">FAQs</a></li>
          <li class="nav-cta-item"><a class="btn btn-navy btn-sm" href="/get-offer" data-entry="nav">Get My Cash Offer</a></li>
        </ul>
      </nav>
    <?php endif; ?>
  </div>
</header>

<main id="main" tabindex="-1">
<?= $content ?>
</main>

<footer class="site-footer">
  <div class="container">
    <?php if (!$focused): ?>
    <div class="footer-grid">
      <div class="footer-brand">
        <div class="footer-parent-brand">
          <?php include ACO_ROOT . '/app/views/partials/brand-white.php'; ?>
        </div>
        <div class="brand">
          <svg class="brand-mark" viewBox="0 0 40 40" width="40" height="40" aria-hidden="true" focusable="false"><circle cx="20" cy="20" r="18.6" class="bm-ring" fill="none" stroke-width="1.2"/><path d="M11.5 28.5 20 10.5l8.5 18" class="bm-a" fill="none" stroke-width="2.2" stroke-linecap="square" stroke-linejoin="miter"/><path class="bm-bar" d="M15 22.5h10" stroke-width="1.6"/></svg>
          <span class="brand-text">
            <span class="brand-name">Artisan <em>Cash Offers</em></span>
            <span class="brand-endorse">A Division of Artisan Home Network</span>
          </span>
        </div>
        <p class="footer-tag">A private, straightforward way to explore a cash sale for your home.</p>
        <a class="btn btn-navy btn-sm" href="/get-offer" data-entry="footer">Get My Cash Offer</a>
      </div>
      <div>
        <h2 class="footer-h">Explore</h2>
        <ul class="footer-links">
          <li><a href="/#how-it-works">How It Works</a></li>
          <li><a href="/#situations">Situations We Help With</a></li>
          <li><a href="/#faqs">FAQs</a></li>
          <?php foreach (markets() as $slug => $mk): ?>
            <li><a href="/sell-my-house-fast/<?= e($slug) ?>">Sell Fast in <?= e($mk['name']) ?></a></li>
          <?php endforeach; ?>
        </ul>
      </div>
      <div>
        <h2 class="footer-h">Company</h2>
        <ul class="footer-links">
          <li><a href="/contact">Contact</a></li>
          <li><a href="<?= e(cfg('brand.parent_url')) ?>" rel="noopener">Artisan Home Network</a></li>
          <li><a href="/privacy">Privacy Policy</a></li>
          <li><a href="/terms">Terms of Use</a></li>
          <?php if ($hasAnalytics): ?><li><button type="button" class="link-button" data-consent-open>Cookie preferences</button></li><?php endif; ?>
        </ul>
      </div>
      <div>
        <h2 class="footer-h">Contact</h2>
        <ul class="footer-links">
          <li><a href="<?= e(tel_href($phone)) ?>"><?= e($phone) ?></a></li>
          <?php if (cfg('brand.email')): ?><li><a href="mailto:<?= e(cfg('brand.email')) ?>"><?= e(cfg('brand.email')) ?></a></li><?php endif; ?>
          <?php if (cfg('brand.hours')): ?><li><?= e(cfg('brand.hours')) ?></li><?php endif; ?>
        </ul>
      </div>
    </div>
    <?php endif; ?>

    <div class="footer-legal">
      <p><?= e(role_copy()['short']) ?> Submitting a request does not create an agency relationship or an obligation to sell. Offers, terms and timelines depend on the property and the written purchase agreement.</p>
      <p>Real estate services provided by <?= e(cfg('licensing.licensee')) ?>, <?= e(cfg('licensing.licensee_title')) ?> (<?= e(cfg('licensing.licenses')) ?>), affiliated with <?= e(cfg('licensing.brokerage')) ?><?= cfg('licensing.brokerage_address') ? ', ' . e(cfg('licensing.brokerage_address')) : '' ?><?= cfg('licensing.brokerage_phone') ? ', ' . e(cfg('licensing.brokerage_phone')) : '' ?>.</p>
      <div class="footer-bottom">
        <?php if (cfg('licensing.equal_housing')): ?>
          <span class="eho"><img src="/assets/img/equal-housing.svg" alt="" width="28" height="28"> Equal Housing Opportunity</span>
        <?php endif; ?>
        <span>© <?= date('Y') ?> <?= e(cfg('legal.entity')) ?>. All rights reserved.</span>
        <span class="footer-mini-links"><a href="/privacy">Privacy</a> · <a href="/terms">Terms</a> · <a href="/contact">Contact</a></span>
      </div>
    </div>
  </div>
</footer>

<?php if (!$focused): ?>
<div class="sticky-cta" data-sticky-cta hidden>
  <a class="btn btn-navy btn-block" href="/get-offer" data-entry="sticky_mobile">Get My Cash Offer <?= icon('arrow') ?></a>
  <a class="sticky-call" href="<?= e(tel_href($phone)) ?>" aria-label="Call <?= e($phone) ?>"><?= icon('phone') ?></a>
</div>
<?php endif; ?>

<?php if ($hasAnalytics): ?>
<div class="consent" role="dialog" aria-live="polite" aria-label="Cookie preferences" data-consent hidden>
  <p>We use cookies for analytics and advertising measurement — only if you allow them. We never share your property or contact details with ad platforms. <a href="/privacy#cookies">Learn more</a></p>
  <div class="consent-actions">
    <button type="button" class="btn btn-ghost btn-sm" data-consent-choice="denied">Decline</button>
    <button type="button" class="btn btn-navy btn-sm" data-consent-choice="granted">Accept</button>
  </div>
</div>
<?php endif; ?>
</body>
</html>
