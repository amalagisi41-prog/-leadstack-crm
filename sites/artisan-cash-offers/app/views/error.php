<?php if (!defined('ACO')) { http_response_code(404); exit; } /** @var int $code */ ?>
<section class="page">
  <div class="container container--narrow center">
    <p class="eyebrow"><?= $code === 404 ? 'Page not found' : 'Something went wrong' ?></p>
    <h1 class="display-2"><?= $code === 404 ? 'This page has <em>moved on.</em>' : 'We hit an <em>unexpected snag.</em>' ?></h1>
    <p class="page-lede"><?= $code === 404 ? 'The page you’re looking for doesn’t exist.' : 'Please try again in a moment.' ?> You can return home or start your free property evaluation.</p>
    <div class="thanks-actions thanks-actions--center">
      <a class="btn btn-navy" href="/">Return home</a>
      <a class="btn btn-gold" href="/get-offer">Get My Cash Offer</a>
    </div>
  </div>
</section>
