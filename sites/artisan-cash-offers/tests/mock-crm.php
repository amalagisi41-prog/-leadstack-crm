<?php
/**
 * Test double for the AgentStack Public API and a webhook receiver.
 * Router for `php -S 127.0.0.1:PORT tests/mock-crm.php`. Every request is
 * appended (JSON line) to the file named by MOCK_LOG.
 */
declare(strict_types=1);

$path = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);
$headers = [];
foreach ($_SERVER as $k => $v) {
    if (str_starts_with($k, 'HTTP_')) $headers[strtolower(str_replace('_', '-', substr($k, 5)))] = $v;
}
$body = file_get_contents('php://input');
file_put_contents((string) getenv('MOCK_LOG'), json_encode([
    'method' => $_SERVER['REQUEST_METHOD'], 'path' => $path, 'headers' => $headers, 'body' => $body,
]) . "\n", FILE_APPEND | LOCK_EX);

header('Content-Type: application/json');
switch ($path) {
    case '/api/v1/contacts':
        $in = json_decode((string) $body, true) ?: [];
        if (isset($in['custom_fields']) && str_starts_with((string) ($in['email'] ?? ''), 'cfreject')) {
            http_response_code(400);
            echo json_encode(['error' => ['message' => '"Square feet" must be a number.']]);
            break;
        }
        http_response_code(201);
        echo json_encode(['contact' => ['id' => 'ct_test_1']]);
        break;
    case '/api/v1/deals':
        http_response_code(201);
        echo json_encode(['deal' => ['id' => 'dl_test_1']]);
        break;
    case '/api/v1/tasks':
        http_response_code(201);
        echo json_encode(['task' => ['id' => 'tk_test_1']]);
        break;
    case '/webhook':
        echo json_encode(['ok' => true]);
        break;
    default:
        http_response_code(503);
        echo json_encode(['error' => ['message' => 'unavailable']]);
}
