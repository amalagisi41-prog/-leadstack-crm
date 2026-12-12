<?php
declare(strict_types=1);

if (!defined('ACO')) { http_response_code(404); exit; }

function notify_new_lead(array $l): array
{
    $to = cfg('mail.notify_to');
    if (!$to) return ['ok' => false, 'retryable' => false, 'error' => 'NOTIFY_EMAILS is empty.'];
    $subject = sprintf('[%s] New cash offer lead — %s, %s (%s)',
        strtoupper($l['classification']), $l['city'], $l['state'], $l['reference']);
    if ($l['duplicate_of']) $subject .= ' · repeat';
    $text = lead_summary_text($l) . "\n\nOpen the lead dashboard: " . url('/admin') . "\n";
    $html = '<div style="font-family:Arial,sans-serif;font-size:14px;color:#252525">'
        . '<p style="font-size:16px;margin:0 0 12px"><strong>New cash offer lead</strong></p>'
        . '<pre style="font-family:Menlo,Consolas,monospace;font-size:13px;line-height:1.5;background:#F8F6F1;padding:16px;border-radius:8px;white-space:pre-wrap">'
        . e(lead_summary_text($l)) . '</pre>'
        . '<p><a href="' . e(url('/admin')) . '" style="color:#142A38">Open the lead dashboard</a></p></div>';
    return mail_send($to, $subject, $text, $html, $l['email']);
}

/** @param string[] $to */
function mail_send(array $to, string $subject, string $text, string $html, ?string $replyTo = null): array
{
    $from = (string) cfg('mail.from');
    $subject = str_replace(["\r", "\n"], ' ', $subject);
    switch (cfg('mail.transport')) {
        case 'resend':
            $payload = ['from' => $from, 'to' => $to, 'subject' => $subject, 'text' => $text, 'html' => $html];
            if ($replyTo) $payload['reply_to'] = $replyTo;
            $res = http_post_json('https://api.resend.com/emails', $payload, ['Authorization: Bearer ' . cfg('mail.resend_api_key')], 10);
            if ($res['status'] >= 200 && $res['status'] < 300) {
                return ['ok' => true, 'ref' => 'resend:' . (json_decode($res['body'], true)['id'] ?? '')];
            }
            return ['ok' => false, 'retryable' => crm_retryable_status($res['status']), 'error' => 'resend HTTP ' . $res['status'] . ' ' . mb_substr($res['body'], 0, 200)];
        case 'smtp':
            return smtp_send($to, $subject, $text, $html, $replyTo);
        case 'mail':
            $boundary = 'b' . bin2hex(random_bytes(8));
            $headers = "From: $from\r\nMIME-Version: 1.0\r\nContent-Type: multipart/alternative; boundary=\"$boundary\"\r\n";
            if ($replyTo) $headers .= 'Reply-To: ' . str_replace(["\r", "\n"], '', $replyTo) . "\r\n";
            $ok = @mail(implode(',', $to), $subject, mime_body($boundary, $text, $html), $headers);
            return $ok ? ['ok' => true, 'ref' => 'mail()'] : ['ok' => false, 'retryable' => true, 'error' => 'mail() returned false'];
        default:
            return ['ok' => false, 'retryable' => false, 'error' => 'MAIL_TRANSPORT is none'];
    }
}

function mime_body(string $boundary, string $text, string $html): string
{
    return "--$boundary\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n"
        . chunk_split(base64_encode($text))
        . "--$boundary\r\nContent-Type: text/html; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n"
        . chunk_split(base64_encode($html)) . "--$boundary--\r\n";
}

/** Minimal authenticated SMTP client: port 465 = implicit TLS, otherwise STARTTLS. */
function smtp_send(array $to, string $subject, string $text, string $html, ?string $replyTo): array
{
    $host = (string) cfg('mail.smtp_host');
    $port = (int) cfg('mail.smtp_port');
    $from = (string) cfg('mail.from');
    $fromAddr = preg_match('/<([^>]+)>/', $from, $m) ? $m[1] : $from;
    $target = ($port === 465 ? 'ssl://' : 'tcp://') . $host . ':' . $port;
    $fp = @stream_socket_client($target, $errno, $errstr, 10, STREAM_CLIENT_CONNECT,
        stream_context_create(['ssl' => ['verify_peer' => true, 'verify_peer_name' => true]]));
    if (!$fp) return ['ok' => false, 'retryable' => true, 'error' => "smtp connect failed: $errstr"];
    stream_set_timeout($fp, 15);

    $read = static function () use ($fp): string {
        $out = '';
        while (($line = fgets($fp, 515)) !== false) {
            $out .= $line;
            if (strlen($line) < 4 || $line[3] === ' ') break;
        }
        return $out;
    };
    $cmd = static function (string $c, array $expect) use ($fp, $read): string {
        fwrite($fp, $c . "\r\n");
        $r = $read();
        if (!in_array((int) substr($r, 0, 3), $expect, true)) {
            throw new RuntimeException('SMTP ' . preg_replace('/\s+/', ' ', substr($c, 0, 10)) . ' → ' . trim($r));
        }
        return $r;
    };

    try {
        $read();
        $ehlo = 'EHLO ' . (parse_url((string) cfg('site_url'), PHP_URL_HOST) ?: 'localhost');
        $cmd($ehlo, [250]);
        if ($port !== 465) {
            $cmd('STARTTLS', [220]);
            if (!stream_socket_enable_crypto($fp, true, STREAM_CRYPTO_METHOD_TLS_CLIENT)) throw new RuntimeException('STARTTLS failed');
            $cmd($ehlo, [250]);
        }
        $cmd('AUTH LOGIN', [334]);
        $cmd(base64_encode((string) cfg('mail.smtp_user')), [334]);
        $cmd(base64_encode((string) cfg('mail.smtp_pass')), [235]);
        $cmd('MAIL FROM:<' . $fromAddr . '>', [250]);
        foreach ($to as $rcpt) $cmd('RCPT TO:<' . trim($rcpt) . '>', [250, 251]);
        $cmd('DATA', [354]);
        $boundary = 'b' . bin2hex(random_bytes(8));
        $headers = 'From: ' . $from . "\r\nTo: " . implode(', ', $to) . "\r\nSubject: =?UTF-8?B?" . base64_encode($subject) . "?=\r\n"
            . 'Date: ' . date('r') . "\r\nMessage-ID: <" . bin2hex(random_bytes(12)) . '@' . (explode('@', $fromAddr)[1] ?? 'localhost') . ">\r\n"
            . ($replyTo ? 'Reply-To: ' . str_replace(["\r", "\n"], '', $replyTo) . "\r\n" : '')
            . "MIME-Version: 1.0\r\nContent-Type: multipart/alternative; boundary=\"$boundary\"\r\n\r\n";
        $data = $headers . mime_body($boundary, $text, $html);
        $data = preg_replace('/^\./m', '..', $data);
        $cmd($data . "\r\n.", [250]);
        $cmd('QUIT', [221]);
        fclose($fp);
        return ['ok' => true, 'ref' => 'smtp'];
    } catch (Throwable $e) {
        @fclose($fp);
        return ['ok' => false, 'retryable' => true, 'error' => $e->getMessage()];
    }
}
