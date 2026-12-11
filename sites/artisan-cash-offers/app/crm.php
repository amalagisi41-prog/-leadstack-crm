<?php
/**
 * CRM delivery.
 *
 *  - AgentStack (native): Public API v1 — creates a Contact, then a follow-up
 *    Task carrying the full qualification. Every call sends an
 *    Idempotency-Key derived from the lead id, so a retry can never create a
 *    second contact or task.
 *  - Generic webhook: signed JSON POST for any other CRM / Zapier / Make / n8n.
 *
 * Credentials are read from `.env` on the server only — never sent to the browser.
 */
declare(strict_types=1);

if (!defined('ACO')) { http_response_code(404); exit; }

function crm_retryable_status(int $status): bool
{
    return $status === 0 || $status === 408 || $status === 425 || $status === 429 || $status >= 500;
}

function crm_lead_tags(array $l): array
{
    $tags = [
        'cash-offer-lead',
        'aco-' . $l['classification'],
        'timeline:' . $l['timeline'],
        'condition:' . $l['property_condition'],
        'motivation:' . $l['motivation'],
        'occupancy:' . $l['occupancy'],
        $l['consent_sms'] ? 'sms-consent' : 'no-sms-consent',
    ];
    if ($l['entry_situation']) $tags[] = 'situation:' . $l['entry_situation'];
    if ($l['duplicate_of']) $tags[] = 'repeat-submission';
    if ($l['utm_campaign']) $tags[] = 'campaign:' . mb_substr($l['utm_campaign'], 0, 60);
    return $tags;
}

function crm_task_due(string $classification): string
{
    $mins = match ($classification) { 'hot' => 15, 'warm' => 240, default => 1440 };
    return gmdate('Y-m-d\TH:i:s\Z', time() + $mins * 60);
}

function crm_deliver_agentstack(array $l, array $state): array
{
    $base = (string) cfg('crm.agentstack_base_url');
    $key = (string) cfg('crm.agentstack_api_key');
    if ($base === '' || $key === '') {
        return ['ok' => false, 'retryable' => false, 'error' => 'AgentStack is not configured (AGENTSTACK_BASE_URL / AGENTSTACK_API_KEY).', 'state' => $state];
    }
    $timeout = (int) cfg('crm.timeout');
    $auth = 'Authorization: Bearer ' . $key;

    if (empty($state['contact_id'])) {
        $body = [
            'name' => $l['first_name'] . ' ' . $l['last_name'],
            'email' => $l['email'],
            'phone' => '+1' . $l['phone'],
            'address' => $l['street'] . ', ' . $l['city'] . ', ' . $l['state'] . ' ' . $l['zip'],
            'source' => mb_substr($l['lead_source'], 0, 190),
            'tags' => crm_lead_tags($l),
        ];
        if (cfg('crm.agentstack_pipeline_stage')) $body['pipeline_stage'] = cfg('crm.agentstack_pipeline_stage');
        $res = http_post_json($base . '/api/v1/contacts', $body, [$auth, 'Idempotency-Key: aco-' . $l['id'] . '-contact'], $timeout);
        $data = json_decode($res['body'], true);
        $contactId = $data['contact']['id'] ?? null;
        if ($res['status'] < 200 || $res['status'] >= 300 || !$contactId) {
            return ['ok' => false, 'retryable' => crm_retryable_status($res['status']),
                'error' => 'contact create HTTP ' . $res['status'] . ': ' . mb_substr($data['error']['message'] ?? $res['error'] ?: $res['body'], 0, 300), 'state' => $state];
        }
        $state['contact_id'] = $contactId;
    }

    if (cfg('crm.agentstack_create_task') && empty($state['task_id'])) {
        $title = sprintf('Cash offer lead (%s) — %s %s, %s', strtoupper($l['classification']), $l['first_name'], $l['last_name'], $l['city']);
        $res = http_post_json($base . '/api/v1/tasks', [
            'title' => mb_substr($title, 0, 200),
            'notes' => mb_substr(lead_summary_text($l), 0, 5000),
            'due_at' => crm_task_due($l['classification']),
            'contact_id' => $state['contact_id'],
        ], [$auth, 'Idempotency-Key: aco-' . $l['id'] . '-task'], $timeout);
        $data = json_decode($res['body'], true);
        $taskId = $data['task']['id'] ?? null;
        if ($res['status'] < 200 || $res['status'] >= 300 || !$taskId) {
            return ['ok' => false, 'retryable' => crm_retryable_status($res['status']),
                'error' => 'task create HTTP ' . $res['status'] . ': ' . mb_substr($data['error']['message'] ?? $res['error'] ?: $res['body'], 0, 300), 'state' => $state];
        }
        $state['task_id'] = $taskId;
    }

    return ['ok' => true, 'ref' => 'contact:' . $state['contact_id'], 'state' => $state];
}

/** Payload for the generic webhook. Excludes internal hashes and tokens. */
function crm_webhook_payload(array $l, string $eventId): array
{
    $o = options();
    return [
        'event' => 'lead.created',
        'event_id' => $eventId,
        'sent_at' => now_iso(),
        'lead' => [
            'id' => $l['id'],
            'reference' => $l['reference'],
            'created_at' => $l['created_at'],
            'status' => $l['status'],
            'classification' => $l['classification'],
            'assigned_rep' => $l['assigned_rep'],
            'duplicate_of' => $l['duplicate_of'],
            'contact' => [
                'first_name' => $l['first_name'],
                'last_name' => $l['last_name'],
                'phone' => '+1' . $l['phone'],
                'email' => $l['email'],
                'preferred_contact' => $l['preferred_contact'],
            ],
            'property' => [
                'street' => $l['street'], 'city' => $l['city'], 'state' => $l['state'], 'zip' => $l['zip'],
                'type' => $l['property_type'], 'type_label' => $o['property_type'][$l['property_type']] ?? null,
                'bedrooms' => $l['bedrooms'], 'bathrooms' => $l['bathrooms'],
                'square_feet' => $l['square_feet'] !== null ? (int) $l['square_feet'] : null,
                'occupancy' => $l['occupancy'], 'condition' => $l['property_condition'],
            ],
            'selling' => [
                'timeline' => $l['timeline'], 'motivation' => $l['motivation'],
                'situation' => $l['entry_situation'], 'entry_point' => $l['entry_point'],
            ],
            'attribution' => [
                'lead_source' => $l['lead_source'],
                'utm_source' => $l['utm_source'], 'utm_medium' => $l['utm_medium'], 'utm_campaign' => $l['utm_campaign'],
                'utm_term' => $l['utm_term'], 'utm_content' => $l['utm_content'],
                'gclid' => $l['gclid'], 'fbclid' => $l['fbclid'],
                'referrer' => $l['referrer'], 'landing_page' => $l['landing_page'],
            ],
            'consent' => [
                'contact' => (bool) $l['consent_contact'],
                'sms' => (bool) $l['consent_sms'],
                'version' => $l['consent_version'],
                'text' => $l['consent_text'],
                'at' => $l['consent_at'],
                'ip' => $l['consent_ip'],
                'user_agent' => $l['consent_user_agent'],
            ],
            'tags' => crm_lead_tags($l),
            'summary' => lead_summary_text($l),
        ],
    ];
}

function crm_webhook_signature(string $secret, string $timestamp, string $body): string
{
    return 'sha256=' . hash_hmac('sha256', $timestamp . '.' . $body, $secret);
}

function crm_deliver_webhook(array $l, string $eventId): array
{
    $url = (string) cfg('crm.webhook_url');
    if ($url === '' || !preg_match('#^https?://#i', $url)) {
        return ['ok' => false, 'retryable' => false, 'error' => 'CRM_WEBHOOK_URL is not configured.'];
    }
    $payload = crm_webhook_payload($l, $eventId);
    $body = json_encode($payload, JSON_UNESCAPED_SLASHES);
    $ts = (string) time();
    $headers = [
        'Content-Type: application/json',
        'User-Agent: ArtisanCashOffers/1.0',
        'X-ACO-Event: lead.created',
        'X-ACO-Event-Id: ' . $eventId,
        'X-ACO-Timestamp: ' . $ts,
    ];
    if (cfg('crm.webhook_secret')) {
        $headers[] = 'X-ACO-Signature: ' . crm_webhook_signature((string) cfg('crm.webhook_secret'), $ts, $body);
    }
    $res = http_request('POST', $url, $headers, $body, (int) cfg('crm.timeout'));
    if ($res['status'] >= 200 && $res['status'] < 300) return ['ok' => true, 'ref' => 'webhook:' . $res['status']];
    return ['ok' => false, 'retryable' => crm_retryable_status($res['status']),
        'error' => 'webhook HTTP ' . $res['status'] . ' ' . mb_substr($res['error'] ?: $res['body'], 0, 300)];
}
