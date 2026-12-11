<?php
declare(strict_types=1);

if (!defined('ACO')) { http_response_code(404); exit; }

function lead_reference(): string
{
    // ACO-YYMMDD-XXXXX — readable over the phone, no ambiguous characters.
    $alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
    $s = '';
    for ($i = 0; $i < 5; $i++) $s .= $alphabet[random_int(0, strlen($alphabet) - 1)];
    return 'ACO-' . gmdate('ymd') . '-' . $s;
}

function lead_source_label(array $c): string
{
    $base = (string) cfg('leads.source_label');
    if (!empty($c['utm_source'])) return $base . ' / ' . $c['utm_source'] . (!empty($c['utm_medium']) ? ' / ' . $c['utm_medium'] : '');
    if (!empty($c['gclid'])) return $base . ' / google / cpc';
    if (!empty($c['fbclid'])) return $base . ' / facebook / paid';
    if (!empty($c['referrer'])) {
        $h = parse_url($c['referrer'], PHP_URL_HOST);
        $own = parse_url((string) cfg('site_url'), PHP_URL_HOST);
        if ($h && $h !== $own) return $base . ' / referral / ' . $h;
    }
    return $base . ' / direct';
}

function lead_find_by_submission_key(string $key): ?array
{
    $st = db()->prepare('SELECT * FROM leads WHERE submission_key = ?');
    $st->execute([$key]);
    return $st->fetch() ?: null;
}

function lead_find_by_token(string $token): ?array
{
    if (!preg_match('/^[a-f0-9]{48}$/', $token)) return null;
    $st = db()->prepare('SELECT * FROM leads WHERE confirmation_token = ?');
    $st->execute([$token]);
    return $st->fetch() ?: null;
}

function lead_find(string $id): ?array
{
    $st = db()->prepare('SELECT * FROM leads WHERE id = ?');
    $st->execute([$id]);
    return $st->fetch() ?: null;
}

/** Earlier lead for the same property or the same person inside the window. */
function lead_find_duplicate(array $c): ?string
{
    $since = gmdate('Y-m-d\TH:i:s\Z', time() - 86400 * (int) cfg('security.duplicate_window_days'));
    $st = db()->prepare('SELECT id FROM leads WHERE created_at >= ? AND duplicate_of IS NULL
        AND (address_key = ? OR phone = ? OR email = ?) ORDER BY created_at ASC LIMIT 1');
    $st->execute([$since, $c['address_key'], $c['phone'], $c['email']]);
    $id = $st->fetchColumn();
    return $id === false ? null : (string) $id;
}

/**
 * Persist a validated lead plus its delivery jobs in one transaction.
 * Idempotent on submission_key: a retried submit returns the stored lead.
 * @return array{lead: array, created: bool}
 */
function lead_create(array $c, string $submissionKey): array
{
    $pdo = db();
    $existing = lead_find_by_submission_key($submissionKey);
    if ($existing) return ['lead' => $existing, 'created' => false];

    $now = now_iso();
    $ip = client_ip();
    $texts = consent_texts();
    $consentText = $texts['contact'] . ($c['consent_sms'] ? "\n" . $texts['sms'] : '');

    $c['address_key'] = address_key($c['street'], $c['zip']);
    $row = [
        'id' => uuid4(),
        'reference' => lead_reference(),
        'submission_key' => $submissionKey,
        'confirmation_token' => bin2hex(random_bytes(24)),
        'created_at' => $now,
        'updated_at' => $now,
        'status' => 'new',
        'classification' => classify_timeline($c['timeline']),
        'assigned_rep' => cfg('leads.default_rep'),
        'first_name' => $c['first_name'],
        'last_name' => $c['last_name'],
        'phone' => $c['phone'],
        'email' => $c['email'],
        'preferred_contact' => $c['preferred_contact'],
        'street' => $c['street'],
        'city' => $c['city'],
        'state' => $c['state'],
        'zip' => $c['zip'],
        'address_key' => $c['address_key'],
        'property_type' => $c['property_type'],
        'bedrooms' => $c['bedrooms'],
        'bathrooms' => $c['bathrooms'],
        'square_feet' => $c['square_feet'],
        'occupancy' => $c['occupancy'],
        'property_condition' => $c['property_condition'],
        'timeline' => $c['timeline'],
        'motivation' => $c['motivation'],
        'entry_situation' => $c['entry_situation'],
        'entry_point' => $c['entry_point'],
        'lead_source' => lead_source_label($c),
        'utm_source' => $c['utm_source'],
        'utm_medium' => $c['utm_medium'],
        'utm_campaign' => $c['utm_campaign'],
        'utm_term' => $c['utm_term'],
        'utm_content' => $c['utm_content'],
        'gclid' => $c['gclid'],
        'fbclid' => $c['fbclid'],
        'referrer' => $c['referrer'],
        'landing_page' => $c['landing_page'],
        'consent_contact' => $c['consent_contact'],
        'consent_sms' => $c['consent_sms'],
        'consent_version' => ACO_CONSENT_VERSION,
        'consent_text' => $consentText,
        'consent_at' => $now,
        'consent_ip' => $ip,
        'consent_user_agent' => mb_substr((string) ($_SERVER['HTTP_USER_AGENT'] ?? ''), 0, 500) ?: null,
        'ip_hash' => ip_hash($ip),
        'duplicate_of' => lead_find_duplicate($c),
    ];

    $pdo->beginTransaction();
    try {
        $cols = array_keys($row);
        $sql = 'INSERT INTO leads (' . implode(',', $cols) . ') VALUES (' . implode(',', array_fill(0, count($cols), '?')) . ')';
        $pdo->prepare($sql)->execute(array_values($row));
        foreach (jobs_for_new_lead() as $kind) job_enqueue($row['id'], $kind);
        $pdo->commit();
    } catch (Throwable $e) {
        $pdo->rollBack();
        // A concurrent retry with the same key may have won the race.
        $again = lead_find_by_submission_key($submissionKey);
        if ($again) return ['lead' => $again, 'created' => false];
        throw $e;
    }
    log_event('info', 'lead_created', ['lead' => $row['id'], 'ref' => $row['reference'], 'class' => $row['classification'], 'dup' => $row['duplicate_of']]);
    return ['lead' => $row, 'created' => true];
}

/**
 * Last-resort recovery: if the database is unreachable, keep the payload on
 * disk (outside the web root, 0600) so `cron/retry.php` can import it. The
 * homeowner is still told the submission did NOT go through.
 */
function lead_write_recovery(array $payload, string $submissionKey): bool
{
    $safe = preg_replace('/[^A-Za-z0-9_-]/', '', $submissionKey);
    $file = ACO_ROOT . '/storage/recovery/' . $safe . '.json';
    $payload['_received_at'] = now_iso();
    $payload['_ip'] = client_ip();
    $payload['_ua'] = mb_substr((string) ($_SERVER['HTTP_USER_AGENT'] ?? ''), 0, 500);
    $ok = @file_put_contents($file, json_encode($payload), LOCK_EX) !== false;
    if ($ok) @chmod($file, 0600);
    return $ok;
}

function lead_label(string $listKey, ?string $value): string
{
    if ($value === null || $value === '') return '—';
    $v = options()[$listKey][$value] ?? $value;
    return is_array($v) ? $v[0] : $v;
}

/** Plain-text summary used by notification emails and CRM task notes. */
function lead_summary_text(array $l): string
{
    $sit = $l['entry_situation'] ? (situations()[$l['entry_situation']][0] ?? $l['entry_situation']) : '—';
    $lines = [
        'Reference: ' . $l['reference'],
        'Classification: ' . strtoupper($l['classification']) . ($l['duplicate_of'] ? '  (repeat submission — see earlier lead)' : ''),
        '',
        'Homeowner: ' . $l['first_name'] . ' ' . $l['last_name'],
        'Phone: ' . format_phone_display($l['phone']),
        'Email: ' . $l['email'],
        'Prefers: ' . lead_label('preferred_contact', $l['preferred_contact']) . ' · SMS consent: ' . ($l['consent_sms'] ? 'YES' : 'no'),
        '',
        'Property: ' . $l['street'] . ', ' . $l['city'] . ', ' . $l['state'] . ' ' . $l['zip'],
        'Type: ' . lead_label('property_type', $l['property_type']) . ' · ' . $l['bedrooms'] . ' bd / ' . $l['bathrooms'] . ' ba'
            . ($l['square_feet'] ? ' · ~' . number_format((int) $l['square_feet']) . ' sq ft' : ''),
        'Occupancy: ' . lead_label('occupancy', $l['occupancy']),
        'Condition: ' . lead_label('condition', $l['property_condition']),
        'Timeline: ' . lead_label('timeline', $l['timeline']),
        'Motivation: ' . lead_label('motivation', $l['motivation']) . ' · Situation selected: ' . $sit,
        '',
        'Source: ' . $l['lead_source'] . ($l['utm_campaign'] ? ' · campaign ' . $l['utm_campaign'] : ''),
        'Submitted: ' . $l['created_at'] . ' UTC',
    ];
    return implode("\n", $lines);
}
