<?php
/**
 * Minimal operator dashboard: see every lead and its CRM/email delivery
 * state, update status and assigned rep, retry a failed delivery, export CSV.
 * The CRM stays the system of record; this is the safety net that shows
 * nothing was lost.
 */
declare(strict_types=1);

if (!defined('ACO')) { http_response_code(404); exit; }

const LEAD_STATUSES = ['new' => 'New', 'contacted' => 'Contacted', 'qualified' => 'Qualified', 'offer_presented' => 'Offer presented',
    'under_contract' => 'Under contract', 'closed' => 'Closed', 'nurture' => 'Nurture', 'not_a_fit' => 'Not a fit'];

function admin_session(): void
{
    if (session_status() === PHP_SESSION_ACTIVE) return;
    session_name('aco_admin');
    session_set_cookie_params(['lifetime' => 0, 'path' => '/admin', 'secure' => str_starts_with((string) cfg('site_url'), 'https://'),
        'httponly' => true, 'samesite' => 'Strict']);
    session_save_path(ACO_ROOT . '/storage/sessions');
    session_start();
}

function admin_csrf(): string
{
    if (empty($_SESSION['csrf'])) $_SESSION['csrf'] = bin2hex(random_bytes(16));
    return $_SESSION['csrf'];
}

function admin_check_csrf(): void
{
    if (!hash_equals((string) ($_SESSION['csrf'] ?? ''), (string) ($_POST['csrf'] ?? ''))) {
        http_response_code(400);
        exit('Invalid form token. Go back and reload the page.');
    }
}

function admin_route(string $path, string $method): void
{
    header('X-Robots-Tag: noindex, nofollow');
    header('Cache-Control: no-store');
    send_security_headers();
    admin_session();

    if (!cfg('admin.user') || !cfg('admin.password_hash')) {
        http_response_code(503);
        admin_page('Dashboard not configured', '<p>Set <code>ADMIN_USER</code> and <code>ADMIN_PASSWORD_HASH</code> in <code>.env</code> to enable the dashboard. See the README.</p>');
        return;
    }

    if ($method === 'POST' && ($_POST['action'] ?? '') === 'login') {
        admin_check_csrf();
        $ok = rate_limit_hit('admin_login', ip_hash(client_ip()), 8, 900)
            && hash_equals((string) cfg('admin.user'), (string) ($_POST['user'] ?? ''))
            && password_verify((string) ($_POST['password'] ?? ''), (string) cfg('admin.password_hash'));
        if ($ok) {
            session_regenerate_id(true);
            $_SESSION['admin'] = true;
            $_SESSION['csrf'] = bin2hex(random_bytes(16));
            header('Location: /admin', true, 303);
            return;
        }
        log_event('warn', 'admin_login_failed', ['ip' => substr(ip_hash(client_ip()), 0, 12)]);
        admin_login('Those details didn’t match, or there were too many attempts. Wait a few minutes and try again.');
        return;
    }

    if (empty($_SESSION['admin'])) {
        admin_login();
        return;
    }

    if ($method === 'POST') {
        admin_check_csrf();
        $action = (string) ($_POST['action'] ?? '');
        if ($action === 'logout') {
            $_SESSION = [];
            session_destroy();
            header('Location: /admin', true, 303);
            return;
        }
        if ($action === 'update') {
            $status = (string) ($_POST['status'] ?? '');
            $rep = clean_text($_POST['assigned_rep'] ?? '', 120);
            if (isset(LEAD_STATUSES[$status])) {
                db()->prepare('UPDATE leads SET status = ?, assigned_rep = ?, updated_at = ? WHERE id = ?')
                    ->execute([$status, $rep !== '' ? $rep : null, now_iso(), (string) ($_POST['lead'] ?? '')]);
            }
        }
        if ($action === 'retry') {
            job_requeue((string) ($_POST['job'] ?? ''));
            jobs_run_due(5);
        }
        if ($action === 'run_jobs') {
            recovery_import();
            jobs_run_due(50);
        }
        header('Location: /admin' . (isset($_POST['return']) ? '?' . preg_replace('/[^a-z0-9=&_-]/i', '', (string) $_POST['return']) : ''), true, 303);
        return;
    }

    if ($path === '/admin/export.csv') {
        admin_export();
        return;
    }
    admin_dashboard();
}

function admin_page(string $title, string $body): void
{
    echo '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">'
        . '<meta name="robots" content="noindex, nofollow"><title>' . e($title) . ' · Artisan Cash Offers</title>'
        . '<link rel="stylesheet" href="' . e(asset('css/admin.css')) . '"></head><body><main class="adm">' . $body . '</main></body></html>';
}

function admin_login(string $error = ''): void
{
    $h = '<form method="post" class="adm-login"><h1>Lead dashboard</h1><p class="muted">Artisan Cash Offers</p>'
        . ($error ? '<p class="err">' . e($error) . '</p>' : '')
        . '<input type="hidden" name="csrf" value="' . e(admin_csrf()) . '"><input type="hidden" name="action" value="login">'
        . '<label>Username<input name="user" autocomplete="username" required></label>'
        . '<label>Password<input name="password" type="password" autocomplete="current-password" required></label>'
        . '<button type="submit">Sign in</button></form>';
    admin_page('Sign in', $h);
}

function admin_dashboard(): void
{
    $pdo = db();
    $filter = (string) ($_GET['f'] ?? 'all');
    $where = match ($filter) {
        'hot', 'warm', 'nurture' => "WHERE classification = '$filter'",
        'undelivered' => "WHERE id IN (SELECT lead_id FROM jobs WHERE status <> 'done')",
        default => '',
    };
    $leads = $pdo->query("SELECT * FROM leads $where ORDER BY created_at DESC LIMIT 300")->fetchAll();
    $jobs = [];
    if ($leads) {
        $ids = array_column($leads, 'id');
        $st = $pdo->prepare('SELECT * FROM jobs WHERE lead_id IN (' . implode(',', array_fill(0, count($ids), '?')) . ')');
        $st->execute($ids);
        foreach ($st->fetchAll() as $j) $jobs[$j['lead_id']][] = $j;
    }
    $counts = $pdo->query("SELECT classification, COUNT(*) c FROM leads GROUP BY classification")->fetchAll(PDO::FETCH_KEY_PAIR);
    $stuck = (int) $pdo->query("SELECT COUNT(*) FROM jobs WHERE status = 'failed'")->fetchColumn();
    $pending = (int) $pdo->query("SELECT COUNT(*) FROM jobs WHERE status = 'pending'")->fetchColumn();
    $recovery = count(glob(ACO_ROOT . '/storage/recovery/*.json') ?: []);
    $csrf = e(admin_csrf());

    ob_start();
    echo '<header class="adm-head"><div><h1>Lead dashboard</h1><p class="muted">Artisan Cash Offers · times in UTC</p></div>'
        . '<div class="adm-actions"><a class="btn" href="/admin/export.csv">Export CSV</a>'
        . '<form method="post"><input type="hidden" name="csrf" value="' . $csrf . '"><input type="hidden" name="action" value="run_jobs"><button class="btn">Run deliveries now</button></form>'
        . '<form method="post"><input type="hidden" name="csrf" value="' . $csrf . '"><input type="hidden" name="action" value="logout"><button class="btn btn-ghost">Sign out</button></form></div></header>';

    $problems = aco_config_problems();
    if ($problems) {
        echo '<div class="warn"><strong>Setup items before launch:</strong><ul>';
        foreach ($problems as $p) echo '<li>' . e($p) . '</li>';
        echo '</ul></div>';
    }
    if ($stuck || $recovery) {
        echo '<div class="warn"><strong>Attention:</strong> ' . ($stuck ? $stuck . ' delivery job(s) failed permanently — use Retry below after fixing the cause. ' : '')
            . ($recovery ? $recovery . ' submission(s) are waiting in storage/recovery because the database was unavailable — click “Run deliveries now” to import them.' : '') . '</div>';
    }

    echo '<nav class="adm-filters">';
    foreach (['all' => 'All', 'hot' => 'Hot (' . ($counts['hot'] ?? 0) . ')', 'warm' => 'Warm (' . ($counts['warm'] ?? 0) . ')',
        'nurture' => 'Nurture (' . ($counts['nurture'] ?? 0) . ')', 'undelivered' => 'Not yet delivered (' . $pending . ' pending)'] as $k => $label) {
        echo '<a href="/admin?f=' . $k . '"' . ($filter === $k ? ' class="on"' : '') . '>' . e($label) . '</a>';
    }
    echo '</nav>';

    if (!$leads) {
        echo '<p class="empty">No leads yet. Submissions from the form appear here the moment they are saved.</p>';
    }
    foreach ($leads as $l) {
        echo '<details class="lead"><summary>'
            . '<span class="tag tag-' . e($l['classification']) . '">' . e(strtoupper($l['classification'])) . '</span>'
            . '<span class="who"><strong>' . e($l['first_name'] . ' ' . $l['last_name']) . '</strong> · ' . e($l['city'] . ', ' . $l['state']) . '</span>'
            . '<span class="muted">' . e($l['reference']) . ' · ' . e(str_replace(['T', 'Z'], [' ', ''], $l['created_at'])) . '</span>'
            . '<span class="st">' . e(LEAD_STATUSES[$l['status']] ?? $l['status']) . '</span>'
            . ($l['duplicate_of'] ? '<span class="tag">Repeat</span>' : '')
            . '</summary><div class="lead-body"><pre>' . e(lead_summary_text($l)) . '</pre><div>';
        echo '<form method="post" class="inline"><input type="hidden" name="csrf" value="' . $csrf . '"><input type="hidden" name="action" value="update"><input type="hidden" name="lead" value="' . e($l['id']) . '">'
            . '<label>Status <select name="status">';
        foreach (LEAD_STATUSES as $k => $v) echo '<option value="' . $k . '"' . ($l['status'] === $k ? ' selected' : '') . '>' . e($v) . '</option>';
        echo '</select></label><label>Assigned rep <input name="assigned_rep" value="' . e((string) $l['assigned_rep']) . '"></label><button class="btn">Save</button></form>';
        echo '<h3>Delivery</h3><ul class="jobs">';
        if (empty($jobs[$l['id']])) echo '<li class="muted">No CRM or email delivery is configured — this dashboard is the only copy.</li>';
        foreach ($jobs[$l['id']] ?? [] as $j) {
            echo '<li><span class="tag tag-' . e($j['status']) . '">' . e($j['status']) . '</span> ' . e($j['kind']) . ' · ' . (int) $j['attempts'] . ' attempt(s)'
                . ($j['result_ref'] ? ' · ' . e($j['result_ref']) : '') . ($j['last_error'] ? '<br><small class="err">' . e($j['last_error']) . '</small>' : '');
            if ($j['status'] !== 'done') {
                echo ' <form method="post" class="inline"><input type="hidden" name="csrf" value="' . $csrf . '"><input type="hidden" name="action" value="retry"><input type="hidden" name="job" value="' . e($j['id']) . '"><button class="btn btn-sm">Retry now</button></form>';
            }
            echo '</li>';
        }
        echo '</ul><h3>Consent record</h3><p class="small">' . nl2br(e($l['consent_text'])) . '<br><span class="muted">Version ' . e($l['consent_version']) . ' · ' . e($l['consent_at']) . ' · IP ' . e($l['consent_ip']) . '</span></p>';
        echo '</div></div></details>';
    }
    admin_page('Leads', (string) ob_get_clean());
}

function admin_export(): void
{
    $cols = ['reference', 'created_at', 'status', 'classification', 'assigned_rep', 'first_name', 'last_name', 'phone', 'email', 'preferred_contact',
        'street', 'city', 'state', 'zip', 'property_type', 'bedrooms', 'bathrooms', 'square_feet', 'occupancy', 'property_condition', 'timeline',
        'motivation', 'entry_situation', 'entry_point', 'lead_source', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content',
        'gclid', 'fbclid', 'referrer', 'landing_page', 'consent_contact', 'consent_sms', 'consent_version', 'consent_at', 'duplicate_of', 'id'];
    header('Content-Type: text/csv; charset=utf-8');
    header('Content-Disposition: attachment; filename="artisan-cash-offer-leads-' . gmdate('Y-m-d') . '.csv"');
    $out = fopen('php://output', 'w');
    fputcsv($out, $cols, ',', '"', '');
    foreach (db()->query('SELECT ' . implode(',', $cols) . ' FROM leads ORDER BY created_at DESC') as $row) {
        // Neutralise spreadsheet formula injection.
        $row = array_map(static fn ($v) => is_string($v) && preg_match('/^[=+\-@\t\r]/', $v) ? "'" . $v : $v, $row);
        fputcsv($out, $row, ',', '"', '');
    }
    fclose($out);
}
