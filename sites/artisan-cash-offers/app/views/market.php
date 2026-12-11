<?php if (!defined('ACO')) { http_response_code(404); exit; }
/** @var array $market */
$entry = 'market_' . $market['slug'];
?>
<section class="hero" aria-labelledby="mk-title">
  <div class="container hero-grid">
    <div class="hero-copy">
      <nav class="crumbs" aria-label="Breadcrumb"><a href="/">Home</a> <span aria-hidden="true">/</span> <span><?= e($market['name']) ?></span></nav>
      <p class="eyebrow">Cash Offer Options · <?= e($market['name']) ?>, <?= e($market['state']) ?></p>
      <h1 id="mk-title" class="display"><?= e($market['headline']) ?></h1>
      <p class="hero-lede"><?= e($market['intro']) ?></p>
      <p class="hero-backed">Backed by <a href="<?= e(cfg('brand.parent_url')) ?>" rel="noopener">Artisan Home Network</a> · Licensed in&nbsp;CT&nbsp;&amp;&nbsp;MA</p>
    </div>
    <?php $cardId = 'mk-offer'; require __DIR__ . '/partials/offer-card.php'; ?>
  </div>
</section>

<section class="section section--soft">
  <div class="container">
    <div class="section-head reveal">
      <p class="eyebrow">How It Works in <?= e($market['name']) ?></p>
      <h2 class="display-2">Three Simple Steps. <em>One Clear Path Forward.</em></h2>
    </div>
    <ol class="steps">
      <li class="step reveal"><span class="step-num">1</span><h3>Tell Us About Your Home</h3><p>Share your <?= e($market['name']) ?> property address and a few details.</p></li>
      <li class="step reveal"><span class="step-num">2</span><h3>Explore Your Cash Offer</h3><p>We review the home and the local market and identify available cash purchase opportunities.</p></li>
      <li class="step reveal"><span class="step-num">3</span><h3>Close on Your Timeline</h3><p>If you accept an offer, coordinate a closing that fits your circumstances.</p></li>
    </ol>
  </div>
</section>

<?php if (!empty($market['areas'])): ?>
<section class="section">
  <div class="container">
    <div class="section-head reveal">
      <p class="eyebrow">Areas We Serve</p>
      <h2 class="display-2">Throughout <em><?= e($market['name']) ?></em></h2>
    </div>
    <ul class="areas reveal">
      <?php foreach ($market['areas'] as $a): ?><li><?= icon('pin') ?><?= e($a) ?></li><?php endforeach; ?>
    </ul>
  </div>
</section>
<?php endif; ?>

<section class="section section--soft">
  <div class="container">
    <div class="section-head reveal">
      <p class="eyebrow">Whatever Your Situation</p>
      <h2 class="display-2">You Have <em>Options.</em></h2>
    </div>
    <ul class="situations situations--compact">
      <?php foreach (situations() as $key => [$title, , , $ic]): ?>
        <li class="reveal"><a class="situation" href="/get-offer?situation=<?= e($key) ?>&amp;entry=<?= e($entry) ?>" data-entry="<?= e($entry) ?>">
          <span class="situation-icon"><?= icon($ic) ?></span><span class="situation-title"><?= e($title) ?></span>
        </a></li>
      <?php endforeach; ?>
    </ul>
  </div>
</section>

<section class="final-cta">
  <div class="container"><div class="final-inner reveal">
    <h2 class="display-2">Your Next Chapter <em>Starts Here.</em></h2>
    <p>Discover what options are available for your <?= e($market['name']) ?> home without the pressure of a traditional sale.</p>
    <a class="btn btn-navy btn-lg" href="/get-offer?entry=<?= e($entry) ?>" data-entry="<?= e($entry) ?>">Get My Cash Offer Today <?= icon('arrow') ?></a>
    <p class="assure"><?= icon('lock') ?> Free. Confidential. No obligation.</p>
  </div></div>
</section>
