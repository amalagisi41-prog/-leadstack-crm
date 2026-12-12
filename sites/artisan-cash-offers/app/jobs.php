<?php
/**
 * Outbox: every side effect of a lead (CRM delivery, notification email) is
 * a durable job row written in the same transaction as the lead. Jobs run
 * right after the response is sent, again on later submissions, and from
 * `cron/retry.php` — with exponential backoff — until they succeed.
 */
declare(strict_types=1);

if (!defined('ACO')) { http_response_code(404); exit; }

const JOB_BACKOFF = [60, 300, 900, 3600, 10800, 21600, 43200, 86400];

function jobs_for_new_lead(): array
{
    $kinds = [];
    $mode = cfg('crm.mode');
    if (in_array($mode, ['agentstack', 'both'], true)) $kinds[] = 'crm_agentstack';
    if (in_array($mode, ['webhook', 'both'], true)) $kinds[] = 'crm_webhook';
    if (cfg('mail.transport') !== 'none' && cfg('mail.notify_to')) $kinds[] = 'notify_email';
    return $kinds;
}

function job_enqueue(string $leadId, string $kind): string
{
    $id = uuid4();
    $now = now_iso();
    db()->prepare('INSERT INTO jobs (id, lead_id, kind, status, attempts, next_attempt_at, created_at, updated_at) VALUES (?, ?, ?, ?, 0, ?, ?, ?)')
        ->execute([$id, $leadId, $kind, 'pending', $now, $now, $now]);
    return $id;
}

/** Claim a job atomically so two workers never run it at once. */
function job_claim(string $id): bool
{
    $now = now_iso();
    $st = db()->prepare("UPDATE jobs SET locked_until = ? WHERE id = ? AND status = 'pending' AND (locked_until IS NULL OR locked_until < ?)");
    $st->execute([gmdate('Y-m-d\TH:i:s\Z', time() + 120), $id, $now]);
    return $st->rowCount() === 1;
}

/** @return array{processed:int, ok:int, failed:int} */
function jobs_run_due(int $limit = 20, ?string $onlyLeadId = null): array
{
    $sql = "SELECT * FROM jobs WHERE status = 'pending' AND next_attempt_at <= ?" . ($onlyLeadId ? ' AND lead_id = ?' : '') . ' ORDER BY next_attempt_at ASC LIMIT ' . (int) $limit;
    $st = db()->prepare($sql);
    $st->execute($onlyLeadId ? [now_iso(), $onlyLeadId] : [now_iso()]);
    $stats = ['processed' => 0, 'ok' => 0, 'failed' => 0];
    foreach ($st->fetchAll() as $job) {
        if (!job_claim($job['id'])) continue;
        $stats['processed']++;
        job_run($job) ? $stats['ok']++ : $stats['failed']++;
    }
    return $stats;
}

function job_run(array $job): bool
{
    $lead = lead_find($job['lead_id']);
    $state = $job['state_json'] ? (json_decode($job['state_json'], true) ?: []) : [];
    if (!$lead) {
        job_finish($job, ['ok' => false, 'retryable' => false, 'error' => 'lead not found', 'state' => $state]);
        return false;
    }
    try {
        $result = match ($job['kind']) {
            'crm_agentstack' => crm_deliver_agentstack($lead, $state),
            'crm_webhook' => crm_deliver_webhook($lead, $job['id']),
            'notify_email' => notify_new_lead($lead),
            default => ['ok' => false, 'retryable' => false, 'error' => 'unknown job kind'],
        };
    } catch (Throwable $e) {
        $result = ['ok' => false, 'retryable' => true, 'error' => get_class($e) . ': ' . $e->getMessage(), 'state' => $state];
    }
    $result['state'] = $result['state'] ?? $state;
    job_finish($job, $result);
    return (bool) $result['ok'];
}

function job_finish(array $job, array $r): void
{
    $attempts = (int) $job['attempts'] + 1;
    $now = now_iso();
    $max = (int) cfg('crm.max_attempts');
    if ($r['ok']) {
        $status = 'done';
        $next = $job['next_attempt_at'];
    } elseif (!($r['retryable'] ?? true) || $attempts >= $max) {
        $status = 'failed';
        $next = $job['next_attempt_at'];
    } else {
        $status = 'pending';
        $delay = JOB_BACKOFF[min($attempts - 1, count(JOB_BACKOFF) - 1)];
        $next = gmdate('Y-m-d\TH:i:s\Z', time() + $delay);
    }
    db()->prepare('UPDATE jobs SET status = ?, attempts = ?, next_attempt_at = ?, locked_until = NULL, last_error = ?, result_ref = COALESCE(?, result_ref), state_json = ?, updated_at = ? WHERE id = ?')
        ->execute([$status, $attempts, $next, $r['ok'] ? null : mb_substr((string) ($r['error'] ?? ''), 0, 1000),
            $r['ref'] ?? null, json_encode($r['state'] ?? []), $now, $job['id']]);
    log_event($r['ok'] ? 'info' : 'warn', 'job_' . $status, ['job' => $job['id'], 'kind' => $job['kind'], 'lead' => $job['lead_id'], 'attempt' => $attempts,
        'error' => $r['ok'] ? null : mb_substr((string) ($r['error'] ?? ''), 0, 200)]);
}

/** Admin "retry now": put a failed job back in the queue. */
function job_requeue(string $id): void
{
    db()->prepare("UPDATE jobs SET status = 'pending', next_attempt_at = ?, locked_until = NULL, updated_at = ? WHERE id = ? AND status IN ('failed', 'pending')")
        ->execute([now_iso(), now_iso(), $id]);
}

/** Import leads saved to storage/recovery while the database was down. */
function recovery_import(): int
{
    $n = 0;
    foreach (glob(ACO_ROOT . '/storage/recovery/*.json') ?: [] as $file) {
        $payload = json_decode((string) file_get_contents($file), true);
        if (!is_array($payload)) continue;
        [$clean, $errors] = validate_lead($payload);
        $key = (string) ($payload['submission_key'] ?? basename($file, '.json'));
        if ($errors) {
            log_event('error', 'recovery_invalid', ['file' => basename($file)]);
            @rename($file, $file . '.invalid');
            continue;
        }
        $_SERVER['REMOTE_ADDR'] = $payload['_ip'] ?? '0.0.0.0';
        $_SERVER['HTTP_USER_AGENT'] = $payload['_ua'] ?? '';
        lead_create($clean, $key);
        @unlink($file);
        $n++;
    }
    return $n;
}

/** Send the HTTP response now and keep working (PHP-FPM / LiteSpeed). */
function finish_request_early(): void
{
    if (function_exists('fastcgi_finish_request')) {
        fastcgi_finish_request();
    } elseif (function_exists('litespeed_finish_request')) {
        litespeed_finish_request();
    } else {
        @ob_end_flush();
        @flush();
    }
    ignore_user_abort(true);
    @set_time_limit(60);
}
