<?php if (!defined('ACO')) { http_response_code(404); exit;
}
$photo = (string) cfg('brand.hero_image');
?>
<section class="hero" aria-labelledby="hero-title">
  <div class="container hero-grid">
    <div class="hero-copy">
      <p class="eyebrow">Your Home. Your Timeline. Your Choice.</p>
      <h1 id="hero-title" class="display">Get Cash for Your Home. <em>Quickly.</em></h1>
      <p class="hero-lede">Sell your home for cash. No repairs, no endless showings.</p>
      <p class="hero-tagline">Sell As-Is. Close on Your Terms. Move Forward.</p>
      <p class="hero-backed">Backed by <a href="<?= e(cfg('brand.parent_url')) ?>" rel="noopener">Artisan Home Network</a> · Licensed in&nbsp;CT&nbsp;&amp;&nbsp;MA</p>
    </div>
    <?php $entry = 'hero'; $cardId = 'hero-offer'; require __DIR__ . '/partials/offer-card.php'; ?>
  </div>
</section>

<section class="trust-bar" aria-label="What to expect">
  <div class="container">
    <ul class="trust-list">
      <?php foreach (benefits() as [$t, $d, $i]): ?>
        <li class="trust-item reveal">
          <span class="trust-icon"><?= icon($i) ?></span>
          <strong><?= e($t) ?></strong>
          <span class="trust-desc"><?= e($d) ?></span>
        </li>
      <?php endforeach; ?>
    </ul>
  </div>
</section>

<section id="how-it-works" class="section section--soft" aria-labelledby="how-title">
  <div class="container">
    <div class="section-head reveal">
      <p class="eyebrow">How It Works</p>
      <h2 id="how-title" class="display-2">Three Simple Steps. <em>Done.</em></h2>
    </div>
    <ol class="steps">
      <li class="step reveal">
        <span class="step-num">1</span>
        <h3>Tell Us About Your Home</h3>
        <p>Share your address and a few details.</p>
      </li>
      <li class="step reveal">
        <span class="step-num">2</span>
        <h3>Explore Your Cash Offer</h3>
        <p>We review your home and look at cash options.</p>
      </li>
      <li class="step reveal">
        <span class="step-num">3</span>
        <h3>Close on Your Timeline</h3>
        <p>If you like an offer, we set a closing date that works.</p>
      </li>
    </ol>
    <div class="center reveal">
      <a class="btn btn-navy btn-lg" href="/get-offer" data-entry="how_it_works">Start My Free Property Evaluation <?= icon('arrow') ?></a>
    </div>
  </div>
</section>

<section id="situations" class="section" aria-labelledby="sit-title">
  <div class="container">
    <div class="section-head reveal">
      <p class="eyebrow">Every Situation Is Different</p>
      <h2 id="sit-title" class="display-2">Whatever Your Situation, <em>You Have Options.</em></h2>
      <p class="section-lede">Choose what fits. We’ll keep it private.</p>
    </div>
    <ul class="situations">
      <?php foreach (situations() as $key => [$title, $desc, , $ic]): ?>
        <li class="reveal">
          <a class="situation" href="/get-offer?situation=<?= e($key) ?>" data-entry="situation_card">
            <span class="situation-icon"><?= icon($ic) ?></span>
            <span class="situation-title"><?= e($title) ?></span>
            <span class="situation-desc"><?= e($desc) ?></span>
            <span class="situation-go">Explore my options <?= icon('arrow') ?></span>
          </a>
        </li>
      <?php endforeach; ?>
    </ul>
  </div>
</section>

<section id="why-artisan" class="section section--soft" aria-labelledby="why-title">
  <div class="container">
    <div class="section-head reveal">
      <p class="eyebrow">Why Artisan</p>
      <h2 id="why-title" class="display-2">A Simpler Way to <em>Sell Your Home</em></h2>
      <p class="section-lede">A listing isn’t right for every home. A cash sale can save time and steps.</p>
    </div>

    <div class="compare reveal">
      <div class="compare-col">
        <h3 class="compare-title">Traditional Home Sale</h3>
        <ul>
          <li>Preparing your home for market</li>
          <li>Multiple showings</li>
          <li>Buyer financing contingencies</li>
          <li>Negotiated closing schedule</li>
          <li>Market-dependent timeline</li>
        </ul>
      </div>
      <div class="compare-col compare-col--featured">
        <h3 class="compare-title">Cash Offer Option</h3>
        <ul>
          <li><?= icon('check') ?>Potential to sell as-is</li>
          <li><?= icon('check') ?>Fewer disruptions</li>
          <li><?= icon('check') ?>Potential cash purchase</li>
          <li><?= icon('check') ?>Flexible closing options</li>
          <li><?= icon('check') ?>Potentially faster transaction</li>
        </ul>
      </div>
    </div>
    <p class="compare-note reveal">Terms depend on the property and agreement. A cash sale may mean a lower price than a full listing.</p>

    <div class="why-grid">
      <?php if ($photo): ?>
        <figure class="why-photo reveal" data-optional-media><img src="<?= e($photo) ?>" alt="Connecticut residential neighborhood" loading="lazy" decoding="async"></figure>
      <?php endif; ?>
      <div class="pillars">
        <div class="pillar reveal">
          <h3>Personally reviewed</h3>
          <p>A real person reads every request and reviews your home.</p>
        </div>
        <div class="pillar reveal">
          <h3>Licensed and local</h3>
          <p>Backed by Artisan Home Network and licensed local professionals.</p>
        </div>
        <div class="pillar reveal">
          <h3>No pressure, ever</h3>
          <p>You see every term in writing. If a cash sale isn’t right, we’ll say so.</p>
        </div>
      </div>
    </div>
  </div>
</section>

<section id="faqs" class="section" aria-labelledby="faq-title">
  <div class="container container--narrow">
    <div class="section-head reveal">
      <p class="eyebrow">Frequently Asked Questions</p>
      <h2 id="faq-title" class="display-2">Clear Answers, <em>Before You Decide.</em></h2>
    </div>
    <div class="faq">
      <?php foreach (faqs() as $i => [$q, $a]): ?>
        <details class="faq-item reveal"<?= $i === 0 ? ' open' : '' ?>>
          <summary><span><?= e($q) ?></span><?= icon('chevron') ?></summary>
          <div class="faq-a"><p><?= e($a) ?></p></div>
        </details>
      <?php endforeach; ?>
    </div>
  </div>
</section>

<section class="final-cta" aria-labelledby="final-title">
  <div class="container">
    <div class="final-inner reveal">
      <h2 id="final-title" class="display-2">Your Next Chapter <em>Starts Here.</em></h2>
      <p>See what’s possible for your home.</p>
      <form class="address-form address-form--inline" action="/get-offer" method="get" data-address-form data-entry="final_cta">
        <label class="sr-only" for="final-address">Property address</label>
        <div class="address-field">
          <?= icon('pin') ?>
          <input id="final-address" name="address" type="text" placeholder="Enter your property address" autocomplete="street-address" required minlength="5" data-autocomplete>
        </div>
        <input type="hidden" name="entry" value="final_cta">
        <button class="btn btn-navy btn-lg" type="submit">Get My Cash Offer Today <?= icon('arrow') ?></button>
      </form>
      <p class="assure"><?= icon('lock') ?> Free. Confidential. No obligation.</p>
    </div>
  </div>
</section>
