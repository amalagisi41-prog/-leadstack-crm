<?php
declare(strict_types=1);

if (!defined('ACO')) { http_response_code(404); exit; }

function db(): PDO
{
    static $pdo = null;
    if ($pdo instanceof PDO) return $pdo;

    $dsn = (string) cfg('db.dsn');
    $pdo = new PDO($dsn, cfg('db.user'), cfg('db.pass'), [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES => false,
    ]);
    if (str_starts_with($dsn, 'sqlite:')) {
        $pdo->exec('PRAGMA journal_mode = WAL');
        $pdo->exec('PRAGMA busy_timeout = 5000');
        $pdo->exec('PRAGMA foreign_keys = ON');
        $file = substr($dsn, 7);
        if (is_file($file)) @chmod($file, 0640);
    }
    db_migrate($pdo);
    return $pdo;
}

function db_is_mysql(PDO $pdo): bool
{
    return $pdo->getAttribute(PDO::ATTR_DRIVER_NAME) === 'mysql';
}

/**
 * Idempotent schema. VARCHAR columns + string ISO timestamps keep the SQL
 * identical on SQLite and MySQL (Hostinger offers both).
 */
function db_migrate(PDO $pdo): void
{
    $text = db_is_mysql($pdo) ? 'TEXT' : 'TEXT';
    $engine = db_is_mysql($pdo) ? ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4' : '';

    $pdo->exec("CREATE TABLE IF NOT EXISTS leads (
        id VARCHAR(36) PRIMARY KEY,
        reference VARCHAR(32) NOT NULL UNIQUE,
        submission_key VARCHAR(64) NOT NULL UNIQUE,
        confirmation_token VARCHAR(64) NOT NULL UNIQUE,
        created_at VARCHAR(32) NOT NULL,
        updated_at VARCHAR(32) NOT NULL,
        status VARCHAR(32) NOT NULL DEFAULT 'new',
        classification VARCHAR(16) NOT NULL,
        assigned_rep VARCHAR(120) NULL,
        first_name VARCHAR(80) NOT NULL,
        last_name VARCHAR(80) NOT NULL,
        phone VARCHAR(32) NOT NULL,
        email VARCHAR(190) NOT NULL,
        preferred_contact VARCHAR(16) NOT NULL,
        street VARCHAR(190) NOT NULL,
        city VARCHAR(120) NOT NULL,
        state VARCHAR(2) NOT NULL,
        zip VARCHAR(10) NOT NULL,
        address_key VARCHAR(255) NOT NULL,
        property_type VARCHAR(40) NOT NULL,
        bedrooms VARCHAR(8) NOT NULL,
        bathrooms VARCHAR(8) NOT NULL,
        square_feet INTEGER NULL,
        occupancy VARCHAR(40) NOT NULL,
        property_condition VARCHAR(40) NOT NULL,
        timeline VARCHAR(40) NOT NULL,
        motivation VARCHAR(40) NOT NULL,
        entry_situation VARCHAR(40) NULL,
        entry_point VARCHAR(60) NULL,
        lead_source VARCHAR(190) NOT NULL,
        utm_source VARCHAR(190) NULL,
        utm_medium VARCHAR(190) NULL,
        utm_campaign VARCHAR(190) NULL,
        utm_term VARCHAR(190) NULL,
        utm_content VARCHAR(190) NULL,
        gclid VARCHAR(255) NULL,
        fbclid VARCHAR(255) NULL,
        referrer VARCHAR(500) NULL,
        landing_page VARCHAR(500) NULL,
        consent_contact INTEGER NOT NULL,
        consent_sms INTEGER NOT NULL,
        consent_version VARCHAR(32) NOT NULL,
        consent_text $text NOT NULL,
        consent_at VARCHAR(32) NOT NULL,
        consent_ip VARCHAR(64) NOT NULL,
        consent_user_agent VARCHAR(500) NULL,
        ip_hash VARCHAR(64) NOT NULL,
        duplicate_of VARCHAR(36) NULL
    )$engine");

    $pdo->exec("CREATE TABLE IF NOT EXISTS jobs (
        id VARCHAR(36) PRIMARY KEY,
        lead_id VARCHAR(36) NOT NULL,
        kind VARCHAR(32) NOT NULL,
        status VARCHAR(16) NOT NULL DEFAULT 'pending',
        attempts INTEGER NOT NULL DEFAULT 0,
        next_attempt_at VARCHAR(32) NOT NULL,
        locked_until VARCHAR(32) NULL,
        last_error VARCHAR(1000) NULL,
        result_ref VARCHAR(255) NULL,
        state_json $text NULL,
        created_at VARCHAR(32) NOT NULL,
        updated_at VARCHAR(32) NOT NULL
    )$engine");

    $pdo->exec("CREATE TABLE IF NOT EXISTS rate_events (
        bucket VARCHAR(32) NOT NULL,
        ip_hash VARCHAR(64) NOT NULL,
        created_at VARCHAR(32) NOT NULL
    )$engine");

    foreach ([
        'CREATE INDEX idx_leads_address ON leads (address_key)',
        'CREATE INDEX idx_leads_phone ON leads (phone)',
        'CREATE INDEX idx_leads_email ON leads (email)',
        'CREATE INDEX idx_leads_created ON leads (created_at)',
        'CREATE INDEX idx_jobs_due ON jobs (status, next_attempt_at)',
        'CREATE INDEX idx_rate ON rate_events (bucket, ip_hash, created_at)',
    ] as $sql) {
        try {
            $pdo->exec(db_is_mysql($pdo) ? $sql : str_replace('CREATE INDEX', 'CREATE INDEX IF NOT EXISTS', $sql));
        } catch (PDOException $e) {
            // MySQL: index already exists — fine.
        }
    }
}
