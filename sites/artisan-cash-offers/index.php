<?php
/**
 * Artisan Cash Offers — front controller. Every request that isn't a real
 * file under /assets is routed here by .htaccess (Apache / LiteSpeed) or by
 * PHP's built-in server when run as `php -S host:port index.php`.
 */
declare(strict_types=1);

$path = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';
if (PHP_SAPI === 'cli-server') {
    $file = __DIR__ . $path;
    if (str_starts_with($path, '/assets/') && is_file($file)) return false;
}

require __DIR__ . '/app/bootstrap.php';

$path = '/' . trim(rawurldecode($path), '/');
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

try {
    route($path, $method);
} catch (Throwable $e) {
    log_event('error', 'unhandled', ['path' => $path, 'error' => get_class($e) . ': ' . $e->getMessage() . ' @' . basename($e->getFile()) . ':' . $e->getLine()]);
    if (str_starts_with($path, '/api/')) {
        json_response(['ok' => false, 'error' => 'server_error', 'message' => 'Something went wrong on our side. Please try again.'], 500);
    }
    http_response_code(500);
    send_security_headers();
    render('error', ['code' => 500], ['title' => 'Something went wrong | Artisan Cash Offers', 'robots' => 'noindex']);
}

function route(string $path, string $method): void
{
    if (str_starts_with($path, '/api/')) {
        require ACO_ROOT . '/app/api.php';
        api_route($path, $method);
        return;
    }
    if ($path === '/admin' || str_starts_with($path, '/admin/')) {
        require ACO_ROOT . '/app/admin.php';
        admin_route($path, $method);
        return;
    }
    if ($method !== 'GET' && $method !== 'HEAD') {
        http_response_code(405);
        header('Allow: GET, HEAD');
        return;
    }

    send_security_headers();
    header('X-Robots-Tag: ' . (cfg('env') === 'production' ? 'all' : 'noindex, nofollow'));

    switch ($path) {
        case '/':
            render('home', [], ['schema' => schema_home()]);
            return;
        case '/get-offer':
            header('Cache-Control: no-store');
            render('funnel', [], [
                'title' => 'Get Your Cash Offer | Free Property Evaluation | Artisan Cash Offers',
                'description' => 'Tell us about your home in a few short steps. Free, confidential and no obligation.',
                'layout' => 'focused',
                'body_class' => 'page-funnel',
            ]);
            return;
        case '/thank-you':
            header('Cache-Control: no-store');
            $lead = lead_find_by_token((string) ($_COOKIE['aco_lead'] ?? ''));
            if (!$lead) http_response_code(404);
            render('thank-you', ['lead' => $lead], [
                'title' => ($lead ? 'Request received' : 'Request not found') . ' | Artisan Cash Offers',
                'robots' => 'noindex, nofollow',
                'canonical' => url('/thank-you'),
                'layout' => 'focused',
            ]);
            return;
        case '/privacy':
            render('privacy', [], ['title' => 'Privacy Policy | Artisan Cash Offers', 'description' => 'How Artisan Cash Offers collects, uses and protects your information.']);
            return;
        case '/terms':
            render('terms', [], ['title' => 'Terms of Use | Artisan Cash Offers', 'description' => 'Terms governing use of the Artisan Cash Offers website.']);
            return;
        case '/contact':
            render('contact', [], ['title' => 'Contact | Artisan Cash Offers', 'description' => 'Contact Artisan Cash Offers, a division of Artisan Home Network.']);
            return;
        case '/sitemap.xml':
            header('Content-Type: application/xml; charset=utf-8');
            echo sitemap_xml();
            return;
        case '/robots.txt':
            header('Content-Type: text/plain; charset=utf-8');
            echo cfg('env') === 'production'
                ? "User-agent: *\nDisallow: /admin\nDisallow: /api/\nDisallow: /thank-you\n\nSitemap: " . url('/sitemap.xml') . "\n"
                : "User-agent: *\nDisallow: /\n";
            return;
    }

    if (preg_match('#^/sell-my-house-fast/([a-z0-9-]+)$#', $path, $m) && isset(markets()[$m[1]])) {
        $market = markets()[$m[1]];
        $market['slug'] = $m[1];
        render('market', ['market' => $market], [
            'title' => $market['title'],
            'description' => $market['description'],
            'schema' => schema_market($market),
        ]);
        return;
    }

    http_response_code(404);
    render('error', ['code' => 404], ['title' => 'Page not found | Artisan Cash Offers', 'robots' => 'noindex']);
}

function sitemap_xml(): string
{
    $pages = ['/' => '1.0', '/get-offer' => '0.9', '/contact' => '0.4', '/privacy' => '0.2', '/terms' => '0.2'];
    foreach (array_keys(markets()) as $slug) $pages['/sell-my-house-fast/' . $slug] = '0.8';
    $lastmod = gmdate('Y-m-d', (int) filemtime(ACO_ROOT . '/app/content.php'));
    $x = '<?xml version="1.0" encoding="UTF-8"?>' . "\n" . '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' . "\n";
    foreach ($pages as $p => $prio) {
        $x .= '  <url><loc>' . e(url($p)) . '</loc><lastmod>' . $lastmod . '</lastmod><priority>' . $prio . "</priority></url>\n";
    }
    return $x . "</urlset>\n";
}

function schema_org(): array
{
    return [
        '@type' => 'Organization',
        '@id' => url('/#organization'),
        'name' => cfg('brand.name'),
        'url' => url('/'),
        'logo' => url('/assets/img/logo-mark.svg'),
        'telephone' => '+1' . preg_replace('/\D/', '', (string) cfg('brand.phone')),
        'parentOrganization' => ['@type' => 'Organization', 'name' => cfg('brand.parent_name'), 'url' => cfg('brand.parent_url')],
    ];
}

function schema_home(): array
{
    $faq = array_map(static fn ($f) => ['@type' => 'Question', 'name' => $f[0], 'acceptedAnswer' => ['@type' => 'Answer', 'text' => $f[1]]], faqs());
    return [
        '@context' => 'https://schema.org',
        '@graph' => [
            schema_org(),
            ['@type' => 'WebSite', '@id' => url('/#website'), 'url' => url('/'), 'name' => cfg('brand.name'), 'publisher' => ['@id' => url('/#organization')]],
            ['@type' => 'Service', 'name' => 'Cash home offer evaluation', 'serviceType' => 'Cash offer for residential property',
                'provider' => ['@id' => url('/#organization')], 'areaServed' => ['@type' => 'State', 'name' => 'Connecticut']],
            ['@type' => 'FAQPage', 'mainEntity' => $faq],
        ],
    ];
}

function schema_market(array $m): array
{
    return [
        '@context' => 'https://schema.org',
        '@graph' => [
            schema_org(),
            ['@type' => 'Service', 'name' => 'Cash offer evaluation — ' . $m['name'], 'serviceType' => 'Cash offer for residential property',
                'provider' => ['@id' => url('/#organization')],
                'areaServed' => ['@type' => 'AdministrativeArea', 'name' => $m['name'] . ', ' . $m['state']]],
            ['@type' => 'BreadcrumbList', 'itemListElement' => [
                ['@type' => 'ListItem', 'position' => 1, 'name' => 'Home', 'item' => url('/')],
                ['@type' => 'ListItem', 'position' => 2, 'name' => 'Sell My House Fast — ' . $m['name'], 'item' => url('/sell-my-house-fast/' . $m['slug'])],
            ]],
        ],
    ];
}
