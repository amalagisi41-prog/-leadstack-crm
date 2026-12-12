<?php if (!defined('ACO')) { http_response_code(404); exit;
/* DRAFT — must be reviewed by the owner's attorney before launch (see README "Launch blockers"). */ }
$entity = e(cfg('legal.entity'));
$email = cfg('legal.privacy_email');
$phone = (string) cfg('brand.phone');
$contactLine = $email ? '<a href="mailto:' . e($email) . '">' . e($email) . '</a> or ' : '';
$contactLine .= '<a href="' . e(tel_href($phone)) . '">' . e($phone) . '</a>';
?>
<section class="page">
  <div class="container container--narrow prose">
    <p class="eyebrow">Legal</p>
    <h1 class="display-2">Privacy Policy</h1>
    <p class="page-meta">Effective <?= e(cfg('legal.effective_date')) ?></p>

    <p>This Privacy Policy explains how <?= $entity ?> (“Artisan,” “we,” “us”), doing business as Artisan Cash Offers, collects, uses and shares information through this website (the “Site”). It applies only to this Site.</p>

    <h2>Information we collect</h2>
    <ul>
      <li><strong>Information you provide:</strong> your name, phone number, email address and preferred contact method; your property address and details such as type, size, occupancy and condition; your selling timeline; and, if you choose to share it, the reason you are considering a sale.</li>
      <li><strong>Consent records:</strong> when you submit a request we record the consent language you agreed to, the date and time, your IP address and your browser’s user-agent, so we can demonstrate and honor your communication choices.</li>
      <li><strong>Visit information:</strong> the page you arrived on, the referring website and campaign tags in the link you followed (for example, UTM parameters or ad click identifiers). We use this to understand which channels bring homeowners to us.</li>
      <li><strong>Cookies and analytics:</strong> only if you accept cookies. See <a href="#cookies">Cookies and analytics</a>.</li>
    </ul>

    <h2>How we use information</h2>
    <ul>
      <li>To review your property, respond to your request and contact you about your options.</li>
      <li>To evaluate and present potential cash purchase opportunities for your property.</li>
      <li>To maintain records of our communications and your consent preferences.</li>
      <li>To protect the Site against spam, fraud and abuse.</li>
      <li>To measure and improve our marketing, using aggregate information.</li>
      <li>To comply with legal, licensing and regulatory obligations.</li>
    </ul>

    <h2>How we share information</h2>
    <p><strong>We do not sell your personal information.</strong> We share it only as described here:</p>
    <ul>
      <li><strong>Prospective buyers and real estate professionals.</strong> To explore a cash offer, we may share your property details with independent cash buyers, investors or licensed real estate professionals who may make or present an offer. We share your contact information with them only as needed to pursue your request.</li>
      <li><strong>Our affiliated brokerage and Artisan Home Network.</strong> Your request may be handled by licensed professionals affiliated with Artisan Home Network.</li>
      <li><strong>Service providers</strong> who host the Site, store our records (including our customer relationship management system) or send email on our behalf, under obligations to protect the information.</li>
      <li><strong>Legal reasons</strong> — to comply with law or legal process, or to protect the rights and safety of any person.</li>
    </ul>
    <p><strong>Advertising platforms never receive your name, contact information, property address or answers.</strong> If you accept cookies, those platforms may receive only an anonymous signal that a request was submitted.</p>

    <h2>Text messages</h2>
    <p>We send text messages only if you opt in. Message frequency varies, and message and data rates may apply. Reply STOP to opt out or HELP for help. Mobile numbers and text-messaging opt-in information are not shared with third parties or affiliates for their own marketing purposes.</p>

    <h2 id="cookies">Cookies and analytics</h2>
    <p>The Site works without optional cookies. If you click “Accept,” we may load Google Analytics, Google Ads conversion measurement and the Meta Pixel to understand site usage and ad performance. If you click “Decline,” or your browser sends a Global Privacy Control signal, these tools are not loaded. You can change your choice at any time using “Cookie preferences” in the footer. The Site also stores your in-progress answers in your own browser so you don’t lose them; you can clear them with “Start over” on the form.</p>

    <h2>Retention</h2>
    <p>We keep request and consent records for as long as needed to respond to you, maintain business and licensing records and meet legal obligations, then delete or de-identify them.</p>

    <h2>Security</h2>
    <p>Information is transmitted over encrypted (HTTPS) connections and stored on access-restricted systems. No method of transmission or storage is completely secure, but we work to protect your information.</p>

    <h2>Your choices and rights</h2>
    <p>You can opt out of calls, emails or texts at any time by telling us, replying STOP to a text or using the unsubscribe link in an email. Depending on where you live, including under the Connecticut Data Privacy Act where it applies, you may have rights to access, correct or delete your personal information, or to opt out of certain processing. To make a request, contact us at <?= $contactLine ?>. We will verify and respond as required by law.</p>

    <h2>Children</h2>
    <p>The Site is not directed to children under 16, and we do not knowingly collect their information.</p>

    <h2>Changes</h2>
    <p>We may update this policy. The effective date above shows when it last changed.</p>

    <h2>Contact</h2>
    <p><?= $entity ?> — <?= $contactLine ?>.</p>
  </div>
</section>
