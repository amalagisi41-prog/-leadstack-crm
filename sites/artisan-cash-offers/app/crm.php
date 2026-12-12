<?php
/**
 * CRM delivery.
 *
 *  - AgentStack (native): Public API v1 — creates a Contact (standard fields,
 *    tags and every funnel answer as custom fields), a pipeline Deal and a
 *    follow-up Task carrying the full qualification + consent record. Each
 *    step is saved as it succeeds and sends an Idempotency-Key derived from
 *    the lead id, so a retry resumes where it stopped and never duplicates.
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

/**
 * Every funnel answer as an AgentStack custom field. AgentStack ignores keys
 * with no matching definition, so these land on the contact as soon as the
 * workspace defines them (Settings → Custom Fields; keys in README).
 */
function crm_custom_fields(array $l): array
{
    return array_filter([
        'lead_reference' => $l['reference'],
        'lead_classification' => ucfirst((string) $l['classification']),
        'property_type' => lead_label('property_type', $l['property_type']),
        'bedrooms' => lead_label('bedrooms', $l['bedrooms']),
        'bathrooms' => lead_label('bathrooms', $l['bathrooms']),
        'square_feet' => $l['square_feet'] !== null ? (int) $l['square_feet'] : null,
        'occupancy' => lead_label('occupancy', $l['occupancy']),
        'property_condition' => lead_label('condition', $l['property_condition']),
        'selling_timeline' => lead_label('timeline', $l['timeline']),
        'motivation' => lead_label('motivation', $l['motivation']),
        'preferred_contact' => lead_label('preferred_contact', $l['preferred_contact']),
        'sms_consent' => (bool) $l['consent_sms'],
        'utm_source' => $l['utm_source'],
        'utm_medium' => $l['utm_medium'],
        'utm_campaign' => $l['utm_campaign'],
    ], static fn ($v) => $v !== null && $v !== '');
}

function crm_deal_priority(string $classification): string
{
    return match ($classification) { 'hot' => 'high', 'warm' => 'medium', default => 'low' };
}

/** One AgentStack POST; returns [id|null, errorResult|null]. */
function crm_agentstack_post(string $path, array $body, string $idemKey, string $object, array $state): array
{
    $res = http_post_json(rtrim((string) cfg('crm.agentstack_base_url'), '/') . $path, $body,
        ['Authorization: Bearer ' . cfg('crm.agentstack_api_key'), 'Idempotency-Key: ' . $idemKey], (int) cfg('crm.timeout'));
    $data = json_decode($res['body'], true);
    $id = $data[$object]['id'] ?? null;
    if ($res['status'] >= 200 && $res['status'] < 300 && $id) return [$id, null, $res['status']];
    $msg = is_array($data) ? ($data['error']['message'] ?? '') : '';
    return [null, ['ok' => false, 'retryable' => crm_retryable_status($res['status']),
        'error' => "$object create HTTP {$res['status']}: " . mb_substr($msg ?: ($res['error'] ?: $res['body']), 0, 300),
        'state' => $state], $res['status']];
}

function crm_deliver_agentstack(array $l, array $state): array
{
    if ((string) cfg('crm.agentstack_base_url') === '' || (string) cfg('crm.agentstack_api_key') === '') {
        return ['ok' => false, 'retryable' => false, 'error' => 'AgentStack is not configured (AGENTSTACK_BASE_URL / AGENTSTACK_API_KEY).', 'state' => $state];
    }
    $idem = 'aco-' . $l['id'];

    // 1. Contact
    if (empty($state['contact_id'])) {
        $body = [
            'name' => $l['first_name'] . ' ' . $l['last_name'],
            'email' => $l['email'],
            'phone' => '+1' . $l['phone'],
            'address' => $l['street'] . ', ' . $l['city'] . ', ' . $l['state'] . ' ' . $l['zip'],
            'source' => mb_substr($l['lead_source'], 0, 190),
            'tags' => crm_lead_tags($l),
            // No SMS consent → opted out of texts, so AgentStack Workflows and
            // broadcasts never text this person. Email is the channel they
            // asked us to reply on (contact consent is required to submit).
            'sms_opted_out' => !$l['consent_sms'],
        ];
        if (cfg('crm.agentstack_pipeline_stage')) $body['pipeline_stage'] = cfg('crm.agentstack_pipeline_stage');
        $withCf = cfg('crm.agentstack_custom_fields') && empty($state['custom_fields_rejected']);
        [$id, $err, $status] = crm_agentstack_post('/api/v1/contacts', $withCf ? $body + ['custom_fields' => crm_custom_fields($l)] : $body,
            $idem . ($withCf ? '-contact' : '-contact-basic'), 'contact', $state);
        if (!$id && $withCf && $status === 400) {
            // A workspace field defined with an incompatible type (or a required
            // field we don't collect) rejects the whole contact. Keep the lead
            // flowing without custom fields; the task notes still carry everything.
            $state['custom_fields_rejected'] = mb_substr((string) $err['error'], 0, 300);
            log_event('warning', 'agentstack_custom_fields_rejected', ['lead' => $l['id'], 'error' => $state['custom_fields_rejected']]);
            [$id, $err] = crm_agentstack_post('/api/v1/contacts', $body, $idem . '-contact-basic', 'contact', $state);
        }
        if (!$id) return $err;
        $state['contact_id'] = $id;
    }

    // 2. Pipeline deal
    if (cfg('crm.agentstack_create_deal') && empty($state['deal_id'])) {
        $street = $l['street'] . ', ' . $l['city'];
        [$id, $err] = crm_agentstack_post('/api/v1/deals', [
            'title' => mb_substr('Cash offer — ' . $street, 0, 200),
            'value' => max(0, (int) cfg('crm.agentstack_deal_value')),
            'currency' => 'USD',
            'contact_id' => $state['contact_id'],
            'stage' => (string) cfg('crm.agentstack_deal_stage', 'new'),
            'priority' => crm_deal_priority((string) $l['classification']),
        ], $idem . '-deal', 'deal', $state);
        if (!$id) return $err;
        $state['deal_id'] = $id;
    }

    // 3. Follow-up task with the full qualification + consent record
    if (cfg('crm.agentstack_create_task') && empty($state['task_id'])) {
        $title = sprintf('Cash offer lead (%s) — %s %s, %s', strtoupper((string) $l['classification']), $l['first_name'], $l['last_name'], $l['city']);
        [$id, $err] = crm_agentstack_post('/api/v1/tasks', [
            'title' => mb_substr($title, 0, 200),
            'notes' => mb_substr(lead_summary_text($l), 0, 5000),
            'due_at' => crm_task_due((string) $l['classification']),
            'contact_id' => $state['contact_id'],
        ], $idem . '-task', 'task', $state);
        if (!$id) return $err;
        $state['task_id'] = $id;
    }

    $ref = 'contact:' . $state['contact_id'] . (!empty($state['deal_id']) ? ' deal:' . $state['deal_id'] : '') . (!empty($state['task_id']) ? ' task:' . $state['task_id'] : '');
    return ['ok' => true, 'ref' => $ref, 'state' => $state];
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
