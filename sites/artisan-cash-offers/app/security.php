<?php
declare(strict_types=1);

if (!defined('ACO')) { http_response_code(404); exit; }

/**
 * Form token: "<issuedAtUnix>.<random>.<hmac>". Proves the submission came
 * through our page and lets us enforce a minimum time-on-form (bots post
 * instantly). Stateless, so it works behind page caching.
 */
function form_token_issue(): string
{
    $ts = (string) time();
    $nonce = bin2hex(random_bytes(8));
    $sig = hash_hmac('sha256', "form|$ts|$nonce", (string) cfg('app_secret'));
    return "$ts.$nonce.$sig";
}

/** @return string|null error code, or null when valid */
function form_token_check(string $token): ?string
{
    $parts = explode('.', $token);
    if (count($parts) !== 3) return 'token_invalid';
    [$ts, $nonce, $sig] = $parts;
    if (!ctype_digit($ts) || !ctype_xdigit($nonce)) return 'token_invalid';
    $expected = hash_hmac('sha256', "form|$ts|$nonce", (string) cfg('app_secret'));
    if (!hash_equals($expected, $sig)) return 'token_invalid';
    $age = time() - (int) $ts;
    if ($age < (int) cfg('security.min_form_seconds')) return 'token_too_fast';
    if ($age > (int) cfg('security.token_ttl')) return 'token_expired';
    return null;
}

/**
 * Sliding-window limiter backed by the database (works across PHP workers).
 * @return bool true when the request is allowed (and records it)
 */
function rate_limit_hit(string $bucket, string $ipHash, int $max, int $windowSeconds): bool
{
    $pdo = db();
    $since = gmdate('Y-m-d\TH:i:s\Z', time() - $windowSeconds);
    $st = $pdo->prepare('SELECT COUNT(*) FROM rate_events WHERE bucket = ? AND ip_hash = ? AND created_at >= ?');
    $st->execute([$bucket, $ipHash, $since]);
    if ((int) $st->fetchColumn() >= $max) return false;
    $pdo->prepare('INSERT INTO rate_events (bucket, ip_hash, created_at) VALUES (?, ?, ?)')
        ->execute([$bucket, $ipHash, now_iso()]);
    if (random_int(1, 50) === 1) {
        $pdo->prepare('DELETE FROM rate_events WHERE created_at < ?')
            ->execute([gmdate('Y-m-d\TH:i:s\Z', time() - 2 * 86400)]);
    }
    return true;
}

function rate_limit_count(string $bucket, string $ipHash, int $windowSeconds): int
{
    $st = db()->prepare('SELECT COUNT(*) FROM rate_events WHERE bucket = ? AND ip_hash = ? AND created_at >= ?');
    $st->execute([$bucket, $ipHash, gmdate('Y-m-d\TH:i:s\Z', time() - $windowSeconds)]);
    return (int) $st->fetchColumn();
}

/** Reject cross-site posts: Origin/Referer must match our host when present. */
function same_origin_request(): bool
{
    $allowed = parse_url((string) cfg('site_url'), PHP_URL_HOST);
    $hostHeader = strtolower(explode(':', (string) ($_SERVER['HTTP_HOST'] ?? ''))[0]);
    $origin = $_SERVER['HTTP_ORIGIN'] ?? $_SERVER['HTTP_REFERER'] ?? null;
    if ($origin === null || $origin === '') return true; // some privacy browsers strip both
    $h = strtolower((string) parse_url($origin, PHP_URL_HOST));
    return $h !== '' && ($h === strtolower((string) $allowed) || $h === $hostHeader);
}

/** Cloudflare Turnstile — only enforced when both keys are configured. */
function turnstile_verify(?string $responseToken): bool
{
    $secret = cfg('security.turnstile_secret');
    if (!$secret || !cfg('security.turnstile_site_key')) return true;
    if (!$responseToken) return false;
    $res = http_post_form('https://challenges.cloudflare.com/turnstile/v0/siteverify', [
        'secret' => $secret,
        'response' => $responseToken,
        'remoteip' => client_ip(),
    ], 6);
    if ($res['status'] !== 200) {
        log_event('warn', 'turnstile_unavailable', ['status' => $res['status']]);
        return false;
    }
    $data = json_decode($res['body'], true);
    return is_array($data) && !empty($data['success']);
}

/** Minimal HTTP client (cURL when available, streams otherwise). */
function http_request(string $method, string $url, array $headers, ?string $body, int $timeout): array
{
    if (function_exists('curl_init')) {
        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_CUSTOMREQUEST => $method,
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT => $timeout,
            CURLOPT_CONNECTTIMEOUT => min(5, $timeout),
            CURLOPT_HTTPHEADER => $headers,
            CURLOPT_FOLLOWLOCATION => false,
            CURLOPT_PROTOCOLS => CURLPROTO_HTTPS | CURLPROTO_HTTP,
        ]);
        if ($body !== null) curl_setopt($ch, CURLOPT_POSTFIELDS, $body);
        $resp = curl_exec($ch);
        $status = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
        $err = curl_error($ch);
        curl_close($ch);
        return ['status' => $resp === false ? 0 : $status, 'body' => $resp === false ? '' : (string) $resp, 'error' => $err];
    }
    $ctx = stream_context_create(['http' => [
        'method' => $method,
        'header' => implode("\r\n", $headers),
        'content' => $body ?? '',
        'timeout' => $timeout,
        'ignore_errors' => true,
        'follow_location' => 0,
    ]]);
    $resp = @file_get_contents($url, false, $ctx);
    $status = 0;
    foreach ($http_response_header ?? [] as $h) {
        if (preg_match('#^HTTP/\S+\s+(\d{3})#', $h, $m)) $status = (int) $m[1];
    }
    return ['status' => $resp === false ? 0 : $status, 'body' => $resp === false ? '' : $resp, 'error' => $resp === false ? 'request failed' : ''];
}

function http_post_form(string $url, array $fields, int $timeout): array
{
    return http_request('POST', $url, ['Content-Type: application/x-www-form-urlencoded'], http_build_query($fields), $timeout);
}

function http_post_json(string $url, array $payload, array $headers, int $timeout): array
{
    $headers[] = 'Content-Type: application/json';
    $headers[] = 'Accept: application/json';
    $headers[] = 'User-Agent: ArtisanCashOffers/1.0';
    return http_request('POST', $url, $headers, json_encode($payload, JSON_UNESCAPED_SLASHES), $timeout);
}
