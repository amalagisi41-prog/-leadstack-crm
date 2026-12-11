<?php
declare(strict_types=1);

if (!defined('ACO')) { http_response_code(404); exit; }

function api_route(string $path, string $method): void
{
    header('X-Robots-Tag: noindex');
    if ($path === '/api/form-token' && $method === 'GET') {
        json_response(['ok' => true, 'token' => form_token_issue()]);
    }
    if ($path === '/api/lead') {
        if ($method !== 'POST') {
            header('Allow: POST');
            json_response(['ok' => false, 'error' => 'method_not_allowed'], 405);
        }
        api_submit_lead();
    }
    json_response(['ok' => false, 'error' => 'not_found'], 404);
}

function api_fail(string $code, string $message, int $status, array $extra = []): never
{
    json_response(['ok' => false, 'error' => $code, 'message' => $message] + $extra, $status);
}

function api_submit_lead(): never
{
    if (strlen((string) cfg('app_secret')) < 32) {
        log_event('error', 'misconfigured', ['problems' => aco_config_problems()]);
        api_fail('unavailable', 'Online requests are temporarily unavailable. Please call us.', 503);
    }
    if (!same_origin_request()) api_fail('forbidden', 'This request could not be verified.', 403);

    $ctype = strtolower((string) ($_SERVER['CONTENT_TYPE'] ?? ''));
    if (!str_starts_with($ctype, 'application/json')) api_fail('bad_request', 'Unsupported request format.', 415);
    $raw = file_get_contents('php://input', false, null, 0, 32768);
    $in = json_decode((string) $raw, true);
    if (!is_array($in)) api_fail('bad_request', 'The request could not be read.', 400);

    $key = (string) ($in['submission_key'] ?? '');
    if (!preg_match('/^[A-Za-z0-9-]{16,64}$/', $key)) api_fail('bad_request', 'The request could not be read.', 400);

    $ipHash = ip_hash(client_ip());

    // Idempotent replay: a retry of a submission we already saved succeeds
    // without counting against the rate limit or re-running checks.
    try {
        $existing = lead_find_by_submission_key($key);
    } catch (Throwable $e) {
        $existing = null;
    }
    if ($existing) {
        set_confirmation_cookie($existing['confirmation_token']);
        json_response(['ok' => true, 'reference' => $existing['reference'], 'redirect' => '/thank-you', 'replayed' => true]);
    }

    // Spam defences: honeypot, signed token with minimum time-on-form, optional Turnstile.
    if (trim((string) ($in['website'] ?? '')) !== '') {
        log_event('notice', 'spam_honeypot', ['ip' => substr($ipHash, 0, 12)]);
        api_fail('rejected', 'This request could not be processed.', 422);
    }
    $tokErr = form_token_check((string) ($in['form_token'] ?? ''));
    if ($tokErr === 'token_too_fast') api_fail('too_fast', 'That was quick — please review your answers and submit again.', 422, ['retry' => true]);
    if ($tokErr !== null) api_fail('token', 'Your session expired. Please submit again.', 422, ['retry' => true, 'refresh_token' => true]);
    if (!turnstile_verify(isset($in['turnstile']) ? (string) $in['turnstile'] : null)) {
        api_fail('verification', 'Please complete the verification and submit again.', 422, ['retry' => true]);
    }

    [$clean, $errors] = validate_lead($in);
    if ($errors) api_fail('validation', 'Please review the highlighted fields.', 422, ['fields' => $errors]);

    try {
        if (!rate_limit_hit('lead_10m', $ipHash, (int) cfg('security.rate_per_10min'), 600)
            || rate_limit_count('lead_10m', $ipHash, 86400) > (int) cfg('security.rate_per_day')) {
            header('Retry-After: 600');
            api_fail('rate_limited', 'We’ve received several requests from your connection. Please wait a few minutes, or call us directly.', 429);
        }
        $result = lead_create($clean, $key);
    } catch (Throwable $e) {
        log_event('error', 'lead_save_failed', ['error' => get_class($e) . ': ' . $e->getMessage()]);
        $saved = lead_write_recovery($in + ['submission_key' => $key], $key);
        log_event('error', $saved ? 'lead_recovery_written' : 'lead_recovery_failed', ['key' => substr($key, 0, 12)]);
        // Never report success for a lead we could not confirm is in the database.
        api_fail('save_failed', 'We couldn’t save your request just now. Your answers are still here — please try again in a moment, or call us.', 503, ['retry' => true]);
    }

    $lead = $result['lead'];
    $body = ['ok' => true, 'reference' => $lead['reference'], 'redirect' => '/thank-you'];
    set_confirmation_cookie($lead['confirmation_token']);

    // Respond first, then deliver to CRM / email in the same process.
    http_response_code(201);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo json_encode($body, JSON_UNESCAPED_SLASHES);
    finish_request_early();
    try {
        jobs_run_due(10, $lead['id']);
        jobs_run_due(5); // opportunistically retry anything else that's due
    } catch (Throwable $e) {
        log_event('error', 'post_submit_jobs', ['error' => $e->getMessage()]);
    }
    exit;
}

/**
 * The confirmation page reads the lead through this HttpOnly cookie instead
 * of a URL token, so nothing identifying ever appears in a URL that
 * analytics, ad pixels or browser history could capture.
 */
function set_confirmation_cookie(string $token): void
{
    setcookie('aco_lead', $token, [
        'expires' => time() + 7 * 86400,
        'path' => '/thank-you',
        'secure' => str_starts_with((string) cfg('site_url'), 'https://'),
        'httponly' => true,
        'samesite' => 'Lax',
    ]);
}
