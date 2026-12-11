<?php
declare(strict_types=1);

define('ACO', true);
define('ACO_ROOT', dirname(__DIR__));

require ACO_ROOT . '/app/config.php';
aco_load_env_file(ACO_ROOT . '/.env');

$GLOBALS['aco_config'] = aco_build_config(ACO_ROOT);

function cfg(string $path, mixed $default = null): mixed
{
    $node = $GLOBALS['aco_config'];
    foreach (explode('.', $path) as $part) {
        if (!is_array($node) || !array_key_exists($part, $node)) return $default;
        $node = $node[$part];
    }
    return $node ?? $default;
}

date_default_timezone_set('UTC');
error_reporting(E_ALL);
ini_set('display_errors', cfg('debug') ? '1' : '0');
ini_set('log_errors', '1');

foreach (['storage', 'storage/logs', 'storage/recovery', 'storage/sessions'] as $dir) {
    $p = ACO_ROOT . '/' . $dir;
    if (!is_dir($p)) @mkdir($p, 0750, true);
}
ini_set('error_log', ACO_ROOT . '/storage/logs/php-error.log');

require ACO_ROOT . '/app/helpers.php';
require ACO_ROOT . '/app/content.php';
require ACO_ROOT . '/app/db.php';
require ACO_ROOT . '/app/security.php';
require ACO_ROOT . '/app/validation.php';
require ACO_ROOT . '/app/leads.php';
require ACO_ROOT . '/app/mailer.php';
require ACO_ROOT . '/app/crm.php';
require ACO_ROOT . '/app/jobs.php';

/** Boot-time configuration problems the operator must fix. Never shown to visitors. */
function aco_config_problems(): array
{
    $p = [];
    $secret = (string) cfg('app_secret');
    if (strlen($secret) < 32) $p[] = 'APP_SECRET is missing or shorter than 32 characters.';
    $mode = cfg('crm.mode');
    if (in_array($mode, ['agentstack', 'both'], true) && (!cfg('crm.agentstack_base_url') || !cfg('crm.agentstack_api_key'))) {
        $p[] = 'CRM_MODE needs AGENTSTACK_BASE_URL and AGENTSTACK_API_KEY.';
    }
    if (in_array($mode, ['agentstack', 'both'], true) && cfg('crm.agentstack_create_deal')
        && !in_array(cfg('crm.agentstack_deal_stage'), ['new', 'contacted', 'qualified', 'proposal', 'won', 'lost'], true)) {
        $p[] = 'AGENTSTACK_DEAL_STAGE must be one of: new, contacted, qualified, proposal, won, lost.';
    }
    if (!in_array($mode, ['agentstack', 'both'], true)) {
        $p[] = 'AgentStack is not connected — leads are stored on this site only. Set AGENTSTACK_API_KEY (and CRM_MODE=agentstack).';
    }
    if (in_array($mode, ['webhook', 'both'], true) && !cfg('crm.webhook_url')) {
        $p[] = 'CRM_MODE needs CRM_WEBHOOK_URL.';
    }
    if (cfg('mail.transport') !== 'none' && (!cfg('mail.from') || !cfg('mail.notify_to'))) {
        $p[] = 'MAIL_TRANSPORT is set but MAIL_FROM or NOTIFY_EMAILS is missing.';
    }
    if (cfg('business_role') === 'direct_purchaser' && !cfg('purchasing_entity')) {
        $p[] = 'BUSINESS_ROLE=direct_purchaser requires PURCHASING_ENTITY (legal name of the buyer).';
    }
    if (!in_array(cfg('business_role'), ['referral', 'brokerage', 'direct_purchaser'], true)) {
        $p[] = 'BUSINESS_ROLE must be referral, brokerage or direct_purchaser.';
    }
    if (!aco_env_bool('BUSINESS_ROLE_CONFIRMED')) {
        $p[] = 'Confirm how Artisan participates in cash sales (BUSINESS_ROLE=' . cfg('business_role') . '), then set BUSINESS_ROLE_CONFIRMED=true. This drives the FAQ, footer and Terms.';
    }
    if (!aco_env_bool('LEGAL_REVIEWED')) {
        $p[] = 'Have an attorney review /privacy and /terms (drafts), then set LEGAL_REVIEWED=true.';
    }
    if (cfg('crm.mode') === 'none' && cfg('mail.transport') === 'none') {
        $p[] = 'No CRM and no email notification are configured — leads will only appear in this dashboard.';
    }
    return $p;
}
