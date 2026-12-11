<?php
declare(strict_types=1);

if (!defined('ACO')) { http_response_code(404); exit; }

function e(mixed $v): string
{
    return htmlspecialchars((string) $v, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}

function url(string $path = '/'): string
{
    return cfg('site_url') . '/' . ltrim($path, '/');
}

/** Cache-busted asset path. */
function asset(string $path): string
{
    $file = ACO_ROOT . '/assets/' . ltrim($path, '/');
    $v = is_file($file) ? substr((string) filemtime($file), -6) : '1';
    return '/assets/' . ltrim($path, '/') . '?v=' . $v;
}

function now_iso(): string
{
    return gmdate('Y-m-d\TH:i:s\Z');
}

function uuid4(): string
{
    $b = random_bytes(16);
    $b[6] = chr((ord($b[6]) & 0x0f) | 0x40);
    $b[8] = chr((ord($b[8]) & 0x3f) | 0x80);
    return vsprintf('%s%s-%s-%s-%s-%s%s%s', str_split(bin2hex($b), 4));
}

function log_event(string $level, string $message, array $context = []): void
{
    // Context must never contain homeowner PII — lead ids and codes only.
    $line = sprintf("[%s] %s %s %s\n", now_iso(), strtoupper($level), $message,
        $context ? json_encode($context, JSON_UNESCAPED_SLASHES) : '');
    @file_put_contents(ACO_ROOT . '/storage/logs/app.log', $line, FILE_APPEND | LOCK_EX);
}

function json_response(array $data, int $status = 200): never
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo json_encode($data, JSON_UNESCAPED_SLASHES);
    exit;
}

function client_ip(): string
{
    if (cfg('security.trust_proxy')) {
        foreach (['HTTP_CF_CONNECTING_IP', 'HTTP_X_FORWARDED_FOR'] as $h) {
            if (!empty($_SERVER[$h])) {
                $ip = trim(explode(',', (string) $_SERVER[$h])[0]);
                if (filter_var($ip, FILTER_VALIDATE_IP)) return $ip;
            }
        }
    }
    return (string) ($_SERVER['REMOTE_ADDR'] ?? '0.0.0.0');
}

function ip_hash(string $ip): string
{
    return hash_hmac('sha256', $ip, (string) cfg('app_secret'));
}

/** Render a view inside the shared layout. */
function render(string $view, array $vars = [], array $meta = []): void
{
    $meta += [
        'title' => 'Sell Your House Fast for Cash in Connecticut | Artisan Cash Offers',
        'description' => 'Explore a cash offer for your home — sell as-is, skip the showings and choose your closing timeline. Free, confidential and no obligation. A division of Artisan Home Network.',
        'canonical' => url($_SERVER['REQUEST_URI'] === '/' ? '/' : strtok((string) $_SERVER['REQUEST_URI'], '?')),
        'robots' => 'index, follow',
        'layout' => 'full',          // full | focused
        'schema' => [],
        'body_class' => '',
    ];
    extract($vars, EXTR_SKIP);
    ob_start();
    require ACO_ROOT . '/app/views/' . $view . '.php';
    $content = ob_get_clean();
    require ACO_ROOT . '/app/views/layout.php';
}

function send_security_headers(): void
{
    $imgHosts = [];
    foreach ([cfg('brand.hero_image'), cfg('brand.og_image')] as $u) {
        $h = parse_url((string) $u, PHP_URL_HOST);
        if ($h) $imgHosts[] = 'https://' . $h;
    }
    $script = ["'self'"];
    $connect = ["'self'"];
    $frame = [];
    $img = array_merge(["'self'", 'data:'], $imgHosts);
    if (cfg('analytics.ga4_id') || cfg('analytics.ads_id')) {
        $script[] = 'https://www.googletagmanager.com';
        $connect = array_merge($connect, ['https://*.google-analytics.com', 'https://*.analytics.google.com', 'https://www.googletagmanager.com', 'https://*.googleadservices.com', 'https://*.doubleclick.net', 'https://*.google.com']);
        $img = array_merge($img, ['https://*.google-analytics.com', 'https://*.googletagmanager.com', 'https://*.google.com', 'https://*.doubleclick.net', 'https://*.googleadservices.com']);
        $frame[] = 'https://*.doubleclick.net';
        $frame[] = 'https://www.googletagmanager.com';
    }
    if (cfg('analytics.meta_pixel_id')) {
        $script[] = 'https://connect.facebook.net';
        $connect[] = 'https://*.facebook.com';
        $img[] = 'https://www.facebook.com';
    }
    if (cfg('brand.logo_url')) {
        $logoOrigin = parse_url((string) cfg('brand.logo_url'), PHP_URL_SCHEME) . '://' . parse_url((string) cfg('brand.logo_url'), PHP_URL_HOST);
        if (str_starts_with((string) cfg('brand.logo_url'), 'https://')) $img[] = $logoOrigin;
    }
    if (cfg('maps_key')) {
        $script = array_merge($script, ['https://maps.googleapis.com', 'https://maps.gstatic.com']);
        $connect = array_merge($connect, ['https://maps.googleapis.com', 'https://places.googleapis.com']);
        $img = array_merge($img, ['https://maps.gstatic.com', 'https://maps.googleapis.com']);
    }
    if (cfg('security.turnstile_site_key')) {
        $script[] = 'https://challenges.cloudflare.com';
        $frame[] = 'https://challenges.cloudflare.com';
    }
    $csp = implode('; ', array_filter([
        "default-src 'self'",
        'script-src ' . implode(' ', array_unique($script)),
        "style-src 'self' 'unsafe-inline'",
        'img-src ' . implode(' ', array_unique($img)),
        "font-src 'self'",
        'connect-src ' . implode(' ', array_unique($connect)),
        $frame ? 'frame-src ' . implode(' ', array_unique($frame)) : "frame-src 'none'",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
        "frame-ancestors 'self'",
    ]));
    header('Content-Security-Policy: ' . $csp);
    header('X-Content-Type-Options: nosniff');
    header('Referrer-Policy: strict-origin-when-cross-origin');
    header('X-Frame-Options: SAMEORIGIN');
    header('Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()');
    if (str_starts_with(cfg('site_url'), 'https://')) {
        header('Strict-Transport-Security: max-age=31536000; includeSubDomains');
    }
}

function format_phone_display(string $digits): string
{
    $d = preg_replace('/\D/', '', $digits);
    if (strlen($d) === 11 && $d[0] === '1') $d = substr($d, 1);
    if (strlen($d) !== 10) return $digits;
    return sprintf('(%s) %s-%s', substr($d, 0, 3), substr($d, 3, 3), substr($d, 6));
}

function tel_href(string $phone): string
{
    $d = preg_replace('/\D/', '', $phone);
    if (strlen($d) === 10) $d = '1' . $d;
    return 'tel:+' . $d;
}
