<?php
/**
 * Artisan Cash Offers — automated test suite.
 *
 *   php tests/run.php            # unit + integration
 *   php tests/run.php --unit     # unit only (no servers)
 *
 * Integration tests boot the real app with `php -S` plus a mock CRM /
 * webhook receiver (tests/mock-crm.php), then drive the public API exactly
 * as the browser does. Uses reserved example domains only.
 */
declare(strict_types=1);

if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }

$ROOT = dirname(__DIR__);
$TMP = sys_get_temp_dir() . '/aco-tests-' . bin2hex(random_bytes(4));
mkdir($TMP, 0700, true);

$SECRET = str_repeat('t3st-secret-', 4);
$APP_PORT = 8000 + random_int(100, 899);
$MOCK_PORT = $APP_PORT + 1;
$MOCK_LOG = "$TMP/mock.log";
touch($MOCK_LOG);

$pass = 0; $fail = 0;
function check(string $name, bool $ok, string $detail = ''): void
{
    global $pass, $fail;
    if ($ok) { $pass++; echo "  \033[32m✓\033[0m $name\n"; }
    else { $fail++; echo "  \033[31m✗ $name\033[0m" . ($detail !== '' ? "\n      $detail" : '') . "\n"; }
}
function section(string $t): void { echo "\n\033[1m$t\033[0m\n"; }

function valid_payload(array $over = []): array
{
    return array_replace_recursive([
        'street' => '12 Oak Street', 'city' => 'Stamford', 'state' => 'CT', 'zip' => '06902',
        'property_type' => 'single_family', 'bedrooms' => '3', 'bathrooms' => '2', 'square_feet' => '1,850',
        'occupancy' => 'owner', 'property_condition' => 'minor_repairs',
        'timeline' => '30_days', 'motivation' => 'relocation',
        'first_name' => 'Test', 'last_name' => 'Seller', 'phone' => '(860) 412-7788',
        'email' => 'seller@example.com', 'preferred_contact' => 'phone',
        'consent_contact' => true, 'consent_sms' => false,
        'entry_situation' => 'relocating', 'entry_point' => 'hero',
        'attribution' => ['utm_source' => 'google', 'utm_medium' => 'cpc', 'utm_campaign' => 'ct-cash',
            'landing_page' => 'https://cash.example.test/?utm_source=google'],
    ], $over);
}

// ───────────────────────────── Unit ─────────────────────────────
section('Unit');

$unitEnv = [
    'APP_ENV' => 'test', 'APP_SECRET' => $SECRET, 'DB_DSN' => "sqlite:$TMP/unit.sqlite",
    'SITE_URL' => 'https://cash.example.test', 'MIN_FORM_SECONDS' => '4', 'CRM_MODE' => 'none',
    'MAIL_TRANSPORT' => 'none',
];
foreach ($unitEnv as $k => $v) { putenv("$k=$v"); $_ENV[$k] = $v; }
require $ROOT . '/app/bootstrap.php';

check('phone normalizes formatted input', normalize_phone('(860) 412-7788') === '8604127788');
check('phone accepts +1 prefix', normalize_phone('+1 860.412.7788') === '8604127788');
check('phone rejects fictional 555-01xx', normalize_phone('860-555-0123') === null);
check('phone rejects short input', normalize_phone('412-7788') === null);
check('address_key normalizes suffix/case/zip+4',
    address_key('12 Oak Street', '06902') === address_key('12 oak st.', '06902-1234'));
check('address_key differs by house number', address_key('12 Oak St', '06902') !== address_key('14 Oak St', '06902'));

check('timeline immediately → hot', classify_timeline('immediately') === 'hot');
check('timeline 30 days → hot', classify_timeline('30_days') === 'hot');
check('timeline 60 days → warm', classify_timeline('60_days') === 'warm');
check('timeline 90 days → nurture', classify_timeline('90_days') === 'nurture');
check('timeline exploring → nurture', classify_timeline('exploring') === 'nurture');

[$c, $e] = validate_lead(valid_payload());
check('valid payload passes validation', $e === [], json_encode($e));
check('square feet parsed with comma', ($c['square_feet'] ?? null) === 1850);
check('attribution kept', ($c['utm_campaign'] ?? null) === 'ct-cash');
[, $e] = validate_lead(valid_payload(['consent_contact' => false]));
check('contact consent required', isset($e['consent_contact']));
[, $e] = validate_lead(valid_payload(['preferred_contact' => 'text']));
check('text preference requires SMS consent', isset($e['consent_sms']));
[, $e] = validate_lead(valid_payload(['preferred_contact' => 'text', 'consent_sms' => true]));
check('text preference with SMS consent passes', $e === []);
[, $e] = validate_lead(valid_payload(['zip' => '6902', 'state' => 'ZZ', 'street' => 'Oak', 'email' => 'nope']));
check('bad zip/state/street/email rejected', isset($e['zip'], $e['state'], $e['street'], $e['email']));
[, $e] = validate_lead(valid_payload(['timeline' => 'tomorrow', 'property_type' => 'castle']));
check('unknown option values rejected', isset($e['timeline'], $e['property_type']));
[$c] = validate_lead(valid_payload(['attribution' => ['referrer' => 'javascript:alert(1)']]));
check('non-http referrer dropped', $c['referrer'] === null);
[$c] = validate_lead(valid_payload(['entry_situation' => 'made_up']));
check('unknown situation dropped', $c['entry_situation'] === null);

$tok = form_token_issue();
check('fresh token is too fast', form_token_check($tok) === 'token_too_fast');
$ts = (string) (time() - 10); $n = bin2hex(random_bytes(8));
$aged = "$ts.$n." . hash_hmac('sha256', "form|$ts|$n", $SECRET);
check('aged token accepted', form_token_check($aged) === null);
check('tampered token rejected', form_token_check("$ts.$n." . str_repeat('0', 64)) === 'token_invalid');
$ts = (string) (time() - 90000);
$old = "$ts.$n." . hash_hmac('sha256', "form|$ts|$n", $SECRET);
check('expired token rejected', form_token_check($old) === 'token_expired');

check('webhook signature is HMAC(ts.body)',
    crm_webhook_signature('k', '1700000000', '{"a":1}') === 'sha256=' . hash_hmac('sha256', '1700000000.{"a":1}', 'k'));

[$clean] = validate_lead(valid_payload());
$r1 = lead_create($clean, 'unit-key-0000000001');
$l1 = $r1['lead'];
check('lead reference format', (bool) preg_match('/^ACO-\d{6}-[A-Z0-9]{5}$/', $l1['reference']), $l1['reference']);
check('lead classified hot', $l1['classification'] === 'hot');
check('lead stores consent text + version', $l1['consent_version'] === ACO_CONSENT_VERSION && $l1['consent_text'] !== '');
check('lead default status new', $l1['status'] === 'new');
$r1b = lead_create($clean, 'unit-key-0000000001');
check('same submission key is idempotent', $r1b['lead']['id'] === $l1['id']);
$r2 = lead_create(array_merge($clean, ['email' => 'other@example.com']), 'unit-key-0000000002');
check('duplicate detected by phone/address', $r2['lead']['duplicate_of'] === $l1['id']);
check('lead count is 2', (int) db()->query('SELECT COUNT(*) FROM leads')->fetchColumn() === 2);
check('token lookup works', lead_find_by_token($l1['confirmation_token'])['id'] === $l1['id']);
check('bad token lookup returns null', lead_find_by_token('nope') === null);

$tags = crm_lead_tags($l1);
check('CRM tags within API limits', count($tags) <= 50 && max(array_map('mb_strlen', $tags)) <= 80, implode(',', $tags));
$payload = crm_webhook_payload($l1, 'evt');
$flat = json_encode($payload);
check('webhook payload omits tokens and IP hash',
    !str_contains($flat, $l1['confirmation_token']) && !str_contains($flat, (string) $l1['ip_hash']));
check('summary is plain text under 5000 chars', mb_strlen(lead_summary_text($l1)) < 5000);
check('market config loads', isset(markets()['connecticut']));

if (in_array('--unit', $argv, true)) {
    echo "\n$pass passed, $fail failed\n";
    exit($fail ? 1 : 0);
}

// ─────────────────────────── Integration ───────────────────────────
section("Integration (app :$APP_PORT, mock CRM :$MOCK_PORT)");

$base = "http://127.0.0.1:$APP_PORT";
$mock = "http://127.0.0.1:$MOCK_PORT";
$appEnv = [
    'APP_ENV' => 'test', 'APP_SECRET' => $SECRET, 'DB_DSN' => "sqlite:$TMP/app.sqlite",
    'SITE_URL' => $base, 'MIN_FORM_SECONDS' => '1', 'RATE_LIMIT_10MIN' => '3',
    'CRM_MODE' => 'both', 'AGENTSTACK_BASE_URL' => $mock, 'AGENTSTACK_API_KEY' => 'lsk_test_example',
    'CRM_WEBHOOK_URL' => "$mock/webhook", 'CRM_WEBHOOK_SECRET' => 'whsec-example',
    'MAIL_TRANSPORT' => 'none', 'PATH' => getenv('PATH'),
];
$procs = [];
$spawn = static function (array $cmd, array $env) use (&$procs, $TMP): void {
    $procs[] = proc_open($cmd, [0 => ['file', '/dev/null', 'r'], 1 => ['file', "$TMP/srv.out", 'a'], 2 => ['file', "$TMP/srv.out", 'a']], $p, null, $env);
};
$spawn([PHP_BINARY, '-S', "127.0.0.1:$MOCK_PORT", "$ROOT/tests/mock-crm.php"], ['MOCK_LOG' => $MOCK_LOG, 'PATH' => getenv('PATH')]);
$spawn([PHP_BINARY, '-S', "127.0.0.1:$APP_PORT", '-t', $ROOT, "$ROOT/index.php"], $appEnv);
register_shutdown_function(static function () use (&$procs, $TMP): void {
    foreach ($procs as $p) { proc_terminate($p); proc_close($p); }
    exec('rm -rf ' . escapeshellarg($TMP));
});

function http(string $method, string $url, ?array $json = null, array $cookies = [], array $headers = []): array
{
    $ch = curl_init($url);
    $h = $headers;
    if ($json !== null) $h[] = 'Content-Type: application/json';
    if ($cookies) $h[] = 'Cookie: ' . implode('; ', array_map(fn ($k, $v) => "$k=$v", array_keys($cookies), $cookies));
    curl_setopt_array($ch, [CURLOPT_CUSTOMREQUEST => $method, CURLOPT_RETURNTRANSFER => true, CURLOPT_HEADER => true,
        CURLOPT_HTTPHEADER => $h, CURLOPT_TIMEOUT => 20, CURLOPT_PROXY => '', CURLOPT_NOPROXY => '*']);
    if ($json !== null) curl_setopt($ch, CURLOPT_POSTFIELDS, json_encode($json));
    $raw = (string) curl_exec($ch);
    $status = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    $hs = (int) curl_getinfo($ch, CURLINFO_HEADER_SIZE);
    curl_close($ch);
    $head = substr($raw, 0, $hs); $body = substr($raw, $hs);
    preg_match_all('/^Set-Cookie:\s*([^=]+)=([^;]*)(.*)$/mi', $head, $m, PREG_SET_ORDER);
    $set = []; $attrs = [];
    foreach ($m as $c) { $set[$c[1]] = $c[2]; $attrs[$c[1]] = $c[3]; }
    return ['status' => $status, 'head' => $head, 'body' => $body, 'json' => json_decode($body, true), 'cookies' => $set, 'cookie_attrs' => $attrs];
}

$up = false;
for ($i = 0; $i < 50 && !$up; $i++) {
    usleep(100000);
    $up = @file_get_contents("$base/robots.txt") !== false && @fsockopen('127.0.0.1', $MOCK_PORT) !== false;
}
check('servers started', $up, @file_get_contents("$TMP/srv.out") ?: '');
if (!$up) { echo "\n$pass passed, $fail failed\n"; exit(1); }

// Pages + links
foreach (['/', '/get-offer', '/privacy', '/terms', '/contact', '/sitemap.xml', '/robots.txt',
          '/sell-my-house-fast/connecticut', '/sell-my-house-fast/fairfield-county-ct'] as $p) {
    $r = http('GET', $base . $p);
    check("GET $p → 200", $r['status'] === 200, (string) $r['status']);
}
check('unknown page → 404', http('GET', "$base/no-such-page")['status'] === 404);
check('unknown market → 404', http('GET', "$base/sell-my-house-fast/atlantis")['status'] === 404);
$home = http('GET', "$base/");
check('security headers present', stripos($home['head'], 'Content-Security-Policy:') !== false
    && stripos($home['head'], 'X-Content-Type-Options: nosniff') !== false);
check('non-production pages are noindex', str_contains($home['body'], 'noindex'));
check('JSON-LD present', str_contains($home['body'], 'application/ld+json'));
check('no API keys in HTML', !str_contains($home['body'], 'lsk_test_example') && !str_contains($home['body'], 'whsec-example'));
check('no fabricated testimonials/ratings markup', !preg_match('/aggregateRating|Review"|testimonial/i', $home['body']));

$links = [];
foreach (['/', '/get-offer', '/sell-my-house-fast/connecticut', '/privacy', '/terms', '/contact'] as $p) {
    preg_match_all('/(?:href|src)="(\/[^"#?]*)(?:\?[^"]*)?"/', http('GET', $base . $p)['body'], $m);
    foreach ($m[1] as $l) if (!str_starts_with($l, '//')) $links[$l] = true;
}
$broken = [];
foreach (array_keys($links) as $l) {
    $s = http('GET', $base . $l)['status'];
    if ($s !== 200) $broken[] = "$l ($s)";
}
check('all internal links/assets resolve (' . count($links) . ')', $broken === [], implode(', ', $broken));
check('internal files are not served', http('GET', "$base/app/config.php")['status'] !== 200
    || !str_contains(http('GET', "$base/app/config.php")['body'], 'aco_env'));

// Thank-you without a saved lead
$r = http('GET', "$base/thank-you");
check('thank-you without a lead shows not-found state', str_contains($r['body'], 'find a recent request') && !str_contains($r['body'], 'data-conversion-id'));

// Submit flow
$token = http('GET', "$base/api/form-token")['json']['token'] ?? '';
check('form token issued', $token !== '');
sleep(2);

$r = http('POST', "$base/api/lead", valid_payload(['submission_key' => 'int-key-00000000001', 'form_token' => $token]));
check('valid lead → 201', $r['status'] === 201, $r['body']);
$ref = $r['json']['reference'] ?? '';
$cookie = $r['cookies']['aco_lead'] ?? '';
check('confirmation cookie set (HttpOnly)', $cookie !== '' && stripos($r['cookie_attrs']['aco_lead'] ?? '', 'httponly') !== false);
check('response contains no PII', !str_contains($r['body'], 'seller@example.com') && !str_contains($r['body'], 'Oak'));

$ty = http('GET', "$base/thank-you", null, ['aco_lead' => $cookie]);
check('thank-you shows the saved reference', $ty['status'] === 200 && str_contains($ty['body'], $ref));
check('thank-you carries conversion marker', str_contains($ty['body'], 'data-conversion-id="' . $ref . '"'));
check('thank-you is no-store', stripos($ty['head'], 'no-store') !== false);

$r = http('POST', "$base/api/lead", valid_payload(['submission_key' => 'int-key-00000000001', 'form_token' => $token]));
check('retry with same key replays (no duplicate lead)', $r['status'] === 200 && ($r['json']['reference'] ?? '') === $ref && !empty($r['json']['replayed']));

// CRM + webhook delivery (runs after the response in the same request)
$events = [];
for ($i = 0; $i < 40; $i++) {
    $events = array_map(fn ($l) => json_decode($l, true), array_filter(explode("\n", (string) file_get_contents($MOCK_LOG))));
    if (count($events) >= 4) break;
    usleep(150000);
}
$byPath = [];
foreach ($events as $ev) $byPath[$ev['path']][] = $ev;
$contact = $byPath['/api/v1/contacts'][0] ?? null;
$task = $byPath['/api/v1/tasks'][0] ?? null;
$hook = $byPath['/webhook'][0] ?? null;
check('AgentStack contact created', $contact !== null);
check('AgentStack auth + idempotency headers', $contact && $contact['headers']['authorization'] === 'Bearer lsk_test_example'
    && preg_match('/^[A-Za-z0-9_\-:.]+$/', $contact['headers']['idempotency-key'] ?? ''));
$cb = json_decode($contact['body'] ?? '{}', true);
check('contact body has name/email/E.164 phone/address/tags',
    ($cb['email'] ?? '') === 'seller@example.com' && ($cb['phone'] ?? '') === '+18604127788'
    && str_contains($cb['address'] ?? '', 'Stamford') && in_array('cash-offer-lead', $cb['tags'] ?? [], true), $contact['body'] ?? '');
check('contact carries funnel answers as custom fields', ($cb['custom_fields']['lead_reference'] ?? '') === $ref
    && ($cb['custom_fields']['property_condition'] ?? '') === 'Needs minor repairs' && ($cb['custom_fields']['square_feet'] ?? null) === 1850
    && ($cb['custom_fields']['sms_consent'] ?? null) === false);
check('no SMS consent → contact sent with sms_opted_out', ($cb['sms_opted_out'] ?? null) === true);
$deal = $byPath['/api/v1/deals'][0] ?? null;
$db_ = json_decode($deal['body'] ?? '{}', true);
check('AgentStack pipeline deal created (stage new, high priority, linked)', ($db_['contact_id'] ?? '') === 'ct_test_1'
    && ($db_['stage'] ?? '') === 'new' && ($db_['priority'] ?? '') === 'high' && ($db_['currency'] ?? '') === 'USD'
    && str_contains($db_['title'] ?? '', '12 Oak Street') && ($deal['headers']['idempotency-key'] ?? '') !== ($contact['headers']['idempotency-key'] ?? ''), $deal['body'] ?? 'no deal');
$tb = json_decode($task['body'] ?? '{}', true);
check('AgentStack follow-up task linked to contact', ($tb['contact_id'] ?? '') === 'ct_test_1' && str_contains($tb['title'] ?? '', 'HOT'));
check('webhook delivered', $hook !== null);
if ($hook) {
    $sig = 'sha256=' . hash_hmac('sha256', $hook['headers']['x-aco-timestamp'] . '.' . $hook['body'], 'whsec-example');
    check('webhook signature verifies', hash_equals($sig, $hook['headers']['x-aco-signature'] ?? ''));
    $hb = json_decode($hook['body'], true);
    check('webhook carries reference, consent, UTM, classification',
        ($hb['lead']['reference'] ?? '') === $ref && ($hb['lead']['consent']['contact'] ?? false) === true
        && ($hb['lead']['attribution']['utm_campaign'] ?? '') === 'ct-cash' && ($hb['lead']['classification'] ?? '') === 'hot');
}
$pdo = new PDO("sqlite:$TMP/app.sqlite");
$jobs = $pdo->query("SELECT kind, status FROM jobs")->fetchAll(PDO::FETCH_KEY_PAIR);
check('job records contact, deal and task ids', str_contains((string) $pdo->query("SELECT result_ref FROM jobs WHERE kind='crm_agentstack'")->fetchColumn(), 'deal:dl_test_1'));
check('delivery jobs marked done', ($jobs['crm_agentstack'] ?? '') === 'done' && ($jobs['crm_webhook'] ?? '') === 'done', json_encode($jobs));

// Rejections
$r = http('POST', "$base/api/lead", valid_payload(['submission_key' => 'int-key-00000000002', 'form_token' => $token, 'website' => 'http://spam.example']));
check('honeypot rejected', $r['status'] === 422 && ($r['json']['error'] ?? '') === 'rejected');
$fresh = http('GET', "$base/api/form-token")['json']['token'];
$r = http('POST', "$base/api/lead", valid_payload(['submission_key' => 'int-key-00000000003', 'form_token' => $fresh]));
check('instant submit → too_fast with retry', $r['status'] === 422 && ($r['json']['error'] ?? '') === 'too_fast' && !empty($r['json']['retry']));
$r = http('POST', "$base/api/lead", valid_payload(['submission_key' => 'int-key-00000000004', 'form_token' => 'x.y.z']));
check('forged token rejected', $r['status'] === 422 && ($r['json']['error'] ?? '') === 'token');
$r = http('POST', "$base/api/lead", valid_payload(['submission_key' => 'int-key-00000000005', 'form_token' => $token, 'zip' => 'abc', 'consent_contact' => false]));
check('server validation returns field errors', $r['status'] === 422 && isset($r['json']['fields']['zip'], $r['json']['fields']['consent_contact']));
$r = http('POST', "$base/api/lead", valid_payload(['submission_key' => 'int-key-00000000006', 'form_token' => $token]), [], ['Origin: https://evil.example']);
check('cross-origin post rejected', $r['status'] === 403);
check('GET /api/lead → 405', http('GET', "$base/api/lead")['status'] === 405);
$ch = curl_init("$base/api/lead");
curl_setopt_array($ch, [CURLOPT_POST => true, CURLOPT_POSTFIELDS => 'a=1', CURLOPT_RETURNTRANSFER => true, CURLOPT_PROXY => '']);
curl_exec($ch);
check('non-JSON post → 415', curl_getinfo($ch, CURLINFO_RESPONSE_CODE) === 415);

// Duplicate + rate limit (limit set to 3 per 10 minutes for this run)
$r = http('POST', "$base/api/lead", valid_payload(['submission_key' => 'int-key-00000000007', 'form_token' => $token, 'email' => 'second@example.com']));
check('second request for same property saved', $r['status'] === 201);
$dup = $pdo->query("SELECT duplicate_of FROM leads WHERE email = 'second@example.com'")->fetchColumn();
check('second request flagged as duplicate', is_string($dup) && $dup !== '');
$r = http('POST', "$base/api/lead", valid_payload(['submission_key' => 'int-key-00000000008', 'form_token' => $token,
    'street' => '9 Elm Avenue', 'phone' => '(203) 410-2233', 'email' => 'cfreject-third@example.com', 'timeline' => 'exploring']));
check('third lead saved', $r['status'] === 201);
check('exploring lead classified nurture', $pdo->query("SELECT classification FROM leads WHERE email = 'cfreject-third@example.com'")->fetchColumn() === 'nurture');
$tries = []; for ($i = 0; $i < 40; $i++) {
    $tries = array_values(array_filter(array_map(fn ($x) => json_decode($x, true), array_filter(explode("\n", (string) file_get_contents($MOCK_LOG)))),
        fn ($e) => $e['path'] === '/api/v1/contacts' && str_contains($e['body'], 'cfreject')));
    if (count($tries) >= 2) break; usleep(150000);
}
check('custom-field rejection falls back to a basic contact', count($tries) === 2
    && str_contains($tries[0]['body'], 'custom_fields') && !str_contains($tries[1]['body'], 'custom_fields'));
$r = http('POST', "$base/api/lead", valid_payload(['submission_key' => 'int-key-00000000009', 'form_token' => $token, 'email' => 'fourth@example.com']));
check('fourth request in window → 429', $r['status'] === 429 && stripos($r['head'], 'Retry-After') !== false);
check('rejected requests saved nothing', (int) $pdo->query('SELECT COUNT(*) FROM leads')->fetchColumn() === 3);

// Admin is closed when not configured
$r = http('GET', "$base/admin");
check('admin locked when credentials are not configured', $r['status'] !== 200 || !str_contains($r['body'], 'seller@example.com'));

echo "\n$pass passed, $fail failed\n";
exit($fail ? 1 : 0);
