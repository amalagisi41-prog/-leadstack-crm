<?php
/**
 * Central configuration. Every value can be overridden in `.env` (see
 * `.env.example`). Nothing secret has a default here — secrets live only in
 * `.env`, which is outside the public web path and denied by .htaccess.
 */
declare(strict_types=1);

if (!defined('ACO')) { http_response_code(404); exit; }

function aco_env(string $key, ?string $default = null): ?string
{
    $v = $_ENV[$key] ?? $_SERVER[$key] ?? getenv($key);
    if ($v === false || $v === null || $v === '') {
        return $default;
    }
    return is_string($v) ? trim($v) : $default;
}

function aco_env_bool(string $key, bool $default = false): bool
{
    $v = aco_env($key);
    if ($v === null) return $default;
    return in_array(strtolower($v), ['1', 'true', 'yes', 'on'], true);
}

function aco_env_int(string $key, int $default): int
{
    $v = aco_env($key);
    return ($v !== null && is_numeric($v)) ? (int) $v : $default;
}

function aco_env_list(string $key): array
{
    $v = aco_env($key);
    if ($v === null) return [];
    return array_values(array_filter(array_map('trim', explode(',', $v)), static fn ($s) => $s !== ''));
}

/** Load `.env` (simple KEY=VALUE, # comments, optional quotes). */
function aco_load_env_file(string $path): void
{
    if (!is_readable($path)) return;
    foreach (file($path, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES) ?: [] as $line) {
        $line = trim($line);
        if ($line === '' || $line[0] === '#' || !str_contains($line, '=')) continue;
        [$k, $v] = explode('=', $line, 2);
        $k = trim($k);
        $v = trim($v);
        if (strlen($v) >= 2 && ($v[0] === '"' || $v[0] === "'") && $v[-1] === $v[0]) {
            $v = substr($v, 1, -1);
        } else {
            $v = trim((string) preg_replace('/\s+#.*$/', '', $v)); // inline comment
        }
        // Real environment variables win over the file.
        if (getenv($k) === false && !isset($_ENV[$k])) {
            $_ENV[$k] = $v;
        }
    }
}

function aco_build_config(string $root): array
{
    $siteUrl = rtrim(aco_env('SITE_URL', 'https://cash.artisanhomenetwork.com'), '/');

    return [
        'root' => $root,
        'env' => aco_env('APP_ENV', 'production'),
        'debug' => aco_env_bool('APP_DEBUG', false),
        'site_url' => $siteUrl,
        'theme' => in_array(aco_env('THEME', 'navy'), ['navy', 'forest'], true) ? aco_env('THEME', 'navy') : 'navy',
        'app_secret' => aco_env('APP_SECRET'),

        'brand' => [
            'name' => 'Artisan Cash Offers',
            'endorsement' => 'A Division of Artisan Home Network',
            'parent_name' => 'Artisan Home Network',
            'parent_url' => aco_env('PARENT_URL', 'https://www.artisanhomenetwork.com/'),
            'phone' => aco_env('CONTACT_PHONE', '(978) 622-2360'),
            'email' => aco_env('CONTACT_EMAIL'),               // shown only when set
            'hours' => aco_env('CONTACT_HOURS'),               // shown only when set
            'mailing_address' => aco_env('CONTACT_ADDRESS'),   // shown only when set
            'scheduling_url' => aco_env('SCHEDULING_URL'),     // optional consultation booking link
            'logo_url' => aco_env('LOGO_URL'),   // optional: the parent brand logo file (SVG/PNG) — falls back to the built-in mark
            'hero_image' => aco_env('HERO_IMAGE_URL',
                'https://vibe.filesafe.space/1781115628772893968/assets/c73ad49d-1f78-4077-8c29-b9861161a817.png'),
            'og_image' => aco_env('OG_IMAGE_URL',
                'https://vibe.filesafe.space/1781115628772893968/assets/e08179eb-a4df-49a7-94f0-9e17e1932cf3.png'),
        ],

        // Who Artisan is in the transaction. MUST be confirmed by the owner
        // before launch — it drives the FAQ, footer and terms disclosures.
        //   referral          — introduces sellers to independent cash buyers (default; matches the parent site's referral model)
        //   brokerage         — a licensed brokerage represents the seller and markets to cash buyers
        //   direct_purchaser  — Artisan or an affiliated entity buys homes itself
        'business_role' => aco_env('BUSINESS_ROLE', 'referral'),
        'purchasing_entity' => aco_env('PURCHASING_ENTITY'),   // legal name, required when role = direct_purchaser

        'licensing' => [
            'licensee' => aco_env('LICENSEE_NAME', 'Franco Malagisi'),
            'licensee_title' => aco_env('LICENSEE_TITLE', 'Licensed Real Estate Salesperson'),
            'licenses' => aco_env('LICENSE_NUMBERS', 'CT License RES.0836613 · MA License 9631516-RE-S'),
            'brokerage' => aco_env('BROKERAGE_NAME', 'Marr & Caruso Realty Group LLC'),
            'brokerage_address' => aco_env('BROKERAGE_ADDRESS'),
            'brokerage_phone' => aco_env('BROKERAGE_PHONE'),
            'equal_housing' => aco_env_bool('SHOW_EQUAL_HOUSING', true),
        ],

        'legal' => [
            'entity' => aco_env('LEGAL_ENTITY_NAME', 'Artisan Home Network'),
            'governing_state' => aco_env('GOVERNING_STATE', 'Connecticut'),
            'effective_date' => aco_env('LEGAL_EFFECTIVE_DATE', 'December 11, 2026'),
            'privacy_email' => aco_env('PRIVACY_EMAIL', aco_env('CONTACT_EMAIL')),
        ],

        'db' => [
            'dsn' => aco_env('DB_DSN', 'sqlite:' . $root . '/storage/database.sqlite'),
            'user' => aco_env('DB_USER'),
            'pass' => aco_env('DB_PASS'),
        ],

        'crm' => [
            // agentstack | webhook | both | none
            'mode' => aco_env('CRM_MODE', aco_env('AGENTSTACK_API_KEY') ? 'agentstack' : 'none'),
            'agentstack_base_url' => rtrim((string) aco_env('AGENTSTACK_BASE_URL', ''), '/'),
            'agentstack_api_key' => aco_env('AGENTSTACK_API_KEY'),
            'agentstack_pipeline_stage' => aco_env('AGENTSTACK_PIPELINE_STAGE'),
            'agentstack_create_task' => aco_env_bool('AGENTSTACK_CREATE_TASK', true),
            'agentstack_create_deal' => aco_env_bool('AGENTSTACK_CREATE_DEAL', true),
            'agentstack_deal_stage' => aco_env('AGENTSTACK_DEAL_STAGE', 'new'),
            'agentstack_deal_value' => aco_env_int('AGENTSTACK_DEAL_VALUE', 0),
            'agentstack_custom_fields' => aco_env_bool('AGENTSTACK_CUSTOM_FIELDS', true),
            'webhook_url' => aco_env('CRM_WEBHOOK_URL'),
            'webhook_secret' => aco_env('CRM_WEBHOOK_SECRET'),
            'timeout' => aco_env_int('CRM_TIMEOUT_SECONDS', 8),
            'max_attempts' => aco_env_int('CRM_MAX_ATTEMPTS', 10),
        ],

        'mail' => [
            // resend | smtp | mail | none
            'transport' => aco_env('MAIL_TRANSPORT', 'none'),
            'from' => aco_env('MAIL_FROM'),
            'notify_to' => aco_env_list('NOTIFY_EMAILS'),
            'resend_api_key' => aco_env('RESEND_API_KEY'),
            'smtp_host' => aco_env('SMTP_HOST', 'smtp.hostinger.com'),
            'smtp_port' => aco_env_int('SMTP_PORT', 465),
            'smtp_user' => aco_env('SMTP_USER'),
            'smtp_pass' => aco_env('SMTP_PASS'),
        ],

        'security' => [
            'min_form_seconds' => aco_env_int('MIN_FORM_SECONDS', 4),
            'token_ttl' => aco_env_int('FORM_TOKEN_TTL', 86400),
            'rate_per_10min' => aco_env_int('RATE_LIMIT_10MIN', 5),
            'rate_per_day' => aco_env_int('RATE_LIMIT_DAY', 20),
            'duplicate_window_days' => aco_env_int('DUPLICATE_WINDOW_DAYS', 30),
            'turnstile_site_key' => aco_env('TURNSTILE_SITE_KEY'),
            'turnstile_secret' => aco_env('TURNSTILE_SECRET_KEY'),
            'trust_proxy' => aco_env_bool('TRUST_PROXY_HEADERS', false),
        ],

        'admin' => [
            'user' => aco_env('ADMIN_USER'),
            'password_hash' => aco_env('ADMIN_PASSWORD_HASH'),
        ],

        'leads' => [
            'default_rep' => aco_env('DEFAULT_ASSIGNED_REP'),
            'source_label' => aco_env('LEAD_SOURCE_LABEL', 'Artisan Cash Offers website'),
        ],

        'analytics' => [
            'ga4_id' => aco_env('GA4_MEASUREMENT_ID'),
            'ads_id' => aco_env('GOOGLE_ADS_ID'),
            'ads_label' => aco_env('GOOGLE_ADS_CONVERSION_LABEL'),
            'meta_pixel_id' => aco_env('META_PIXEL_ID'),
        ],

        'maps_key' => aco_env('GOOGLE_MAPS_BROWSER_KEY'),
    ];
}
