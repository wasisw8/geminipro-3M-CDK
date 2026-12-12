<?php
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store, max-age=0');

$method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
if ($method === 'OPTIONS') {
    http_response_code(204);
    exit;
}

$allowedPaths = ['/status', '/key', '/tasks', '/key/replace', '/key/batch-replace'];
$path = isset($_GET['path']) ? (string)$_GET['path'] : '';

if (!in_array($path, $allowedPaths, true)) {
    http_response_code(400);
    echo json_encode(['error' => 'Invalid API path', 'code' => 'invalid_path']);
    exit;
}

if (!in_array($method, ['GET', 'POST'], true)) {
    http_response_code(405);
    echo json_encode(['error' => 'Method not allowed', 'code' => 'method_not_allowed']);
    exit;
}

if (!function_exists('curl_init')) {
    http_response_code(500);
    echo json_encode(['error' => 'PHP cURL extension is required', 'code' => 'curl_missing']);
    exit;
}

$incomingHeaders = [];
if (function_exists('getallheaders')) {
    $raw = getallheaders();
    if (is_array($raw)) {
        foreach ($raw as $k => $v) {
            $incomingHeaders[strtolower((string)$k)] = (string)$v;
        }
    }
} elseif (function_exists('apache_request_headers')) {
    $raw = apache_request_headers();
    if (is_array($raw)) {
        foreach ($raw as $k => $v) {
            $incomingHeaders[strtolower((string)$k)] = (string)$v;
        }
    }
}

$serverMap = [
    'x-access-key' => 'HTTP_X_ACCESS_KEY',
    'idempotency-key' => 'HTTP_IDEMPOTENCY_KEY',
    'x-replacement-password' => 'HTTP_X_REPLACEMENT_PASSWORD',
    'content-type' => 'CONTENT_TYPE',
];

foreach ($serverMap as $lowerName => $serverKey) {
    if (!isset($incomingHeaders[$lowerName]) || $incomingHeaders[$lowerName] === '') {
        if (!empty($_SERVER[$serverKey])) {
            $incomingHeaders[$lowerName] = (string)$_SERVER[$serverKey];
        } elseif (!empty($_SERVER['REDIRECT_' . $serverKey])) {
            $incomingHeaders[$lowerName] = (string)$_SERVER['REDIRECT_' . $serverKey];
        }
    }
}

$forwardHeaders = [
    'Accept: application/json',
    'User-Agent: Mozilla/5.0 (compatible; G3M-Portal-Proxy/1.0)',
];

$canonicalNames = [
    'x-access-key' => 'X-Access-Key',
    'idempotency-key' => 'Idempotency-Key',
    'x-replacement-password' => 'X-Replacement-Password',
    'content-type' => 'Content-Type',
];

foreach ($canonicalNames as $lowerName => $headerName) {
    if (!empty($incomingHeaders[$lowerName])) {
        $val = str_replace(["\r", "\n"], '', $incomingHeaders[$lowerName]);
        $forwardHeaders[] = $headerName . ': ' . $val;
    }
}

$query = '';
if ($path === '/tasks' && isset($_GET['view']) && $_GET['view'] === 'stored') {
    $query = '?view=stored';
}

$upstreamUrl = 'https://get-gemini.lemonycoconut.chatgpt.site/api' . $path . $query;
$ch = curl_init($upstreamUrl);

curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
curl_setopt($ch, CURLOPT_FOLLOWLOCATION, true);
curl_setopt($ch, CURLOPT_TIMEOUT, 30);
curl_setopt($ch, CURLOPT_CUSTOMREQUEST, $method);
curl_setopt($ch, CURLOPT_HTTPHEADER, $forwardHeaders);

if ($method === 'POST') {
    $rawBody = file_get_contents('php://input');
    curl_setopt($ch, CURLOPT_POSTFIELDS, $rawBody !== false ? $rawBody : '');
}

$response = curl_exec($ch);
$curlErr = curl_error($ch);
$statusCode = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
curl_close($ch);

if ($response === false || $statusCode === 0) {
    http_response_code(502);
    echo json_encode(['error' => 'Upstream request failed: ' . $curlErr, 'code' => 'upstream_unavailable']);
    exit;
}

$trimmed = ltrim((string)$response);
json_decode($trimmed, true);
if (json_last_error() !== JSON_ERROR_NONE) {
    http_response_code($statusCode >= 400 ? $statusCode : 502);
    echo json_encode([
        'error' => 'Upstream returned non-JSON response (HTTP ' . $statusCode . ')',
        'code' => 'upstream_non_json',
    ]);
    exit;
}

http_response_code($statusCode);
echo $response;
