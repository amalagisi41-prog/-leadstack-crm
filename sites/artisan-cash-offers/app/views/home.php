<?php if (!defined('ACO')) { http_response_code(404); exit;
}
$photo = (string) cfg('brand.hero_image');
?>
<section class="hero" aria-labelledby="hero-title">
  <div class="container hero-grid">
    <div class="hero-copy">
      <p class="eyebrow">Your Home. Your Timeline. Your Choice.</p>
      <h1 id="hero-title" class="display">Get Cash for Your Home. <em>Quickly.</em></h1>
      <p class="hero-lede">Skip the uncertainty of traditional home selling. Explore a cash offer for your property without costly repairs, endless showings or unnecessary delays.</p>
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
      <h2 id="how-title" class="display-2">Three Simple Steps. <em>One Clear Path Forward.</em></h2>
    </div>
    <ol class="steps">
      <li class="step reveal">
        <span class="step-num">1</span>
        <h3>Tell Us About Your Home</h3>
        <p>Provide your property address and answer a few simple questions.</p>
      </li>
      <li class="step reveal">
        <span class="step-num">2</span>
        <h3>Explore Your Cash Offer</h3>
        <p>Our team evaluates your property and identifies available cash purchase opportunities.</p>
      </li>
      <li class="step reveal">
        <span class="step-num">3</span>
        <h3>Close on Your Timeline</h3>
        <p>If you accept an offer, coordinate a closing that fits your circumstances.</p>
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
      <p class="section-lede">Life doesn’t always follow a listing calendar. Choose what fits — we’ll tailor the conversation to you, privately and without pressure.</p>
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
      <p class="section-lede">A traditional listing is the right choice for many homes. When it isn’t, a cash sale can remove the steps that cost you time and certainty.</p>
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
    <p class="compare-note reveal">Actual terms depend on the property and the purchase agreement. A cash sale may result in a lower price than a fully marketed listing — we’ll help you weigh both honestly.</p>

    <div class="why-grid">
      <?php if ($photo): ?>
        <figure class="why-photo reveal" data-optional-media><img src="<?= e($photo) ?>" alt="Connecticut residential neighborhood" loading="lazy" decoding="async"></figure>
      <?php endif; ?>
      <div class="pillars">
        <div class="pillar reveal">
          <h3>Personally reviewed</h3>
          <p>Every request is read by a person, not routed by an algorithm. You’ll hear from someone who has looked at your property.</p>
        </div>
        <div class="pillar reveal">
          <h3>Licensed and local</h3>
          <p>Backed by Artisan Home Network and licensed real estate professionals who know Connecticut neighborhoods.</p>
        </div>
        <div class="pillar reveal">
          <h3>No pressure, ever</h3>
          <p>You’ll see terms in writing and decide on your schedule. If a cash sale isn’t your best path, we’ll tell you.</p>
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
      <p>Discover what options are available for your home without the pressure of a traditional sale.</p>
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
