<?php if (!defined('ACO')) { http_response_code(404); exit;
/* DRAFT — must be reviewed by the owner's attorney before launch (see README "Launch blockers"). */ }
$entity = e(cfg('legal.entity'));
$phone = (string) cfg('brand.phone');
$role = role_copy();
?>
<section class="page">
  <div class="container container--narrow prose">
    <p class="eyebrow">Legal</p>
    <h1 class="display-2">Terms of Use</h1>
    <p class="page-meta">Effective <?= e(cfg('legal.effective_date')) ?></p>

    <p>These Terms of Use govern your use of this website (the “Site”), operated by <?= $entity ?> (“Artisan,” “we,” “us”) under the name Artisan Cash Offers. By using the Site, you agree to these Terms.</p>

    <h2>What this Site does</h2>
    <p>The Site lets homeowners request a free, no-obligation evaluation of cash sale options for their property. <?= e($role['short']) ?></p>
    <p><?= e($role['who_buys']) ?></p>

    <h2>No offer, guarantee or obligation</h2>
    <p>Nothing on the Site is an offer to purchase any property or a guarantee that an offer will be made. Any offer, price, closing date or other term exists only in a written agreement signed by the parties. Submitting a request does not obligate you to sell, and it does not create a client, agency or fiduciary relationship with us unless we agree to one in writing. Statements about speed, flexibility or selling as-is describe what may be possible and depend on the property, title, the buyer and the agreement.</p>

    <h2>Not legal, tax or financial advice</h2>
    <p>Information on the Site is general. It is not legal, tax, financial or appraisal advice. Before selling, especially in a foreclosure, probate, divorce or tax-sensitive situation, consult an attorney or other qualified professional.</p>

    <h2>Your information and communications</h2>
    <p>You agree to provide accurate information and to submit requests only for property you own or are authorized to sell or represent. You agree that we may contact you as described in the consent you give on the form. Our <a href="/privacy">Privacy Policy</a> explains how we handle your information.</p>

    <h2>Acceptable use</h2>
    <p>Do not misuse the Site, including by submitting false or automated requests, attempting to access non-public areas, or interfering with its operation.</p>

    <h2>Intellectual property</h2>
    <p>The Site’s content, design and marks belong to Artisan or its licensors and may not be copied or reused without permission.</p>

    <h2>Third-party links</h2>
    <p>The Site may link to websites we do not control. We are not responsible for their content or practices.</p>

    <h2>Disclaimers and limitation of liability</h2>
    <p>The Site is provided “as is” and “as available.” To the fullest extent permitted by law, we disclaim all warranties, express or implied, and we are not liable for indirect, incidental, special or consequential damages arising from your use of the Site.</p>

    <h2>Fair housing</h2>
    <p>We are committed to the Fair Housing Act and equal housing opportunity. We do not discriminate on the basis of race, color, religion, sex, disability, familial status, national origin or any other characteristic protected by federal, state or local law.</p>

    <h2>Governing law and changes</h2>
    <p>These Terms are governed by the laws of the State of <?= e(cfg('legal.governing_state')) ?>. We may update them, and the effective date above shows when they last changed.</p>

    <h2>Contact</h2>
    <p>Questions? Call <a href="<?= e(tel_href($phone)) ?>"><?= e($phone) ?></a><?php if (cfg('brand.email')): ?> or email <a href="mailto:<?= e(cfg('brand.email')) ?>"><?= e(cfg('brand.email')) ?></a><?php endif; ?>.</p>
  </div>
</section>
