<?php
/**
 * Delivery worker — run from Hostinger hPanel → Advanced → Cron Jobs, every 5 minutes:
 *   /usr/bin/php /home/<user>/domains/<domain>/public_html/<folder>/cron/retry.php
 * Imports any submissions saved to storage/recovery while the database was
 * down, then retries due CRM / email deliveries with exponential backoff.
 */
declare(strict_types=1);

if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }

require dirname(__DIR__) . '/app/bootstrap.php';

$imported = recovery_import();
$stats = jobs_run_due(100);
$line = sprintf('[%s] recovered=%d processed=%d ok=%d failed=%d', now_iso(), $imported, $stats['processed'], $stats['ok'], $stats['failed']);
echo $line, PHP_EOL;
if ($imported || $stats['processed']) log_event('info', 'cron', ['recovered' => $imported] + $stats);
