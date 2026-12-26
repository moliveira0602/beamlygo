<?php
// Entrega os instaladores, que ficam FORA de public_html. Só a quem tem sessão e acesso ativo:
// o próprio Supabase decide (RLS), ao aceitar ou recusar o registo do download.
declare(strict_types=1);

$cfg = require __DIR__ . '/supabase.php';
$dir = getenv('BEAMLY_DOWNLOADS') ?: dirname($_SERVER['DOCUMENT_ROOT']) . '/beamly-downloads';

function fail(int $code, string $text): never {
    http_response_code($code);
    header('Content-Type: text/plain; charset=utf-8');
    exit($text);
}

function supabase(array $cfg, string $token, string $path, ?array $body = null, ?string &$reply = null): int {
    $ch = curl_init($cfg['url'] . $path);
    $headers = ['apikey: ' . $cfg['key'], 'Authorization: Bearer ' . $token, 'Content-Type: application/json', 'Prefer: return=minimal'];
    curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_HTTPHEADER => $headers, CURLOPT_TIMEOUT => 15]);
    if ($body !== null) curl_setopt($ch, CURLOPT_POSTFIELDS, json_encode($body));
    $reply = (string) curl_exec($ch);
    return (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
}

/** Administrador, ou cliente ativo (a RLS só mostra a cada um a sua própria linha). */
function hasAccess(array $cfg, string $token): bool {
    foreach (['/rest/v1/admins?select=user_id&limit=1', '/rest/v1/clients?select=active&active=eq.true&limit=1'] as $path) {
        if (supabase($cfg, $token, $path, null, $reply) === 200 && !empty(json_decode((string) $reply, true))) return true;
    }
    return false;
}

/** A versão mais recente de cada sistema. */
function latest(string $dir): array {
    $found = [];
    foreach (glob($dir . '/Beamly-*') ?: [] as $path) {
        if (!preg_match('/^Beamly-(\d+\.\d+\.\d+)-(x64\.exe|arm64\.dmg)$/', basename($path), $m)) continue;
        $os = $m[2] === 'x64.exe' ? 'windows' : 'mac';
        if (!isset($found[$os]) || version_compare($m[1], $found[$os]['version'], '>')) {
            // o publish-installers.sh grava o SHA-256 ao lado; a app confirma-o antes de instalar
            $sum = trim((string) @file_get_contents($path . '.sha256'));
            $found[$os] = ['os' => $os, 'version' => $m[1], 'file' => basename($path), 'size' => filesize($path), 'sha256' => preg_match('/^[0-9a-f]{64}$/', $sum) ? $sum : null];
        }
    }
    return array_values($found);
}

function deliver(string $dir, string $file): never {
    @set_time_limit(0);
    while (ob_get_level()) ob_end_clean();
    header('Content-Type: application/octet-stream');
    header('Content-Disposition: attachment; filename="' . $file . '"');
    header('Content-Length: ' . filesize($dir . '/' . $file));
    if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'HEAD') readfile($dir . '/' . $file);
    exit;
}

header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');
// Download público, a partir da página inicial (?os=windows ou ?os=mac): a app só projeta depois de ativada.
$method = $_SERVER['REQUEST_METHOD'] ?? '';
if ($method === 'GET' || $method === 'HEAD') {
    if (isset($_GET['latest'])) { // a app pergunta se há versão nova
        header('Content-Type: application/json');
        exit(json_encode(latest($dir)));
    }
    foreach (latest($dir) as $build) if ($build['os'] === ($_GET['os'] ?? '')) deliver($dir, $build['file']);
    fail(404, 'Ficheiro indisponível. Escreva para ola@beamly.live.');
}
if ($method !== 'POST') fail(405, 'Método não permitido.');
$token = (string) ($_POST['token'] ?? '');
if (!preg_match('/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/', $token)) fail(401, 'Inicie sessão de novo.');

$file = (string) ($_POST['file'] ?? '');
if ($file === '') {
    if (supabase($cfg, $token, '/auth/v1/user') !== 200) fail(401, 'Inicie sessão de novo.');
    if (!hasAccess($cfg, $token)) fail(403, 'A sua conta não tem acesso a downloads.');
    header('Content-Type: application/json');
    exit(json_encode(latest($dir)));
}
if (!in_array($file, array_column(latest($dir), 'file'), true)) fail(404, 'Ficheiro indisponível.');
$status = supabase($cfg, $token, '/rest/v1/downloads', ['file' => $file], $reply);
if ($status === 401) fail(401, 'A sessão expirou. Volte à página e entre de novo.');
if (str_contains((string) $reply, 'too_many_downloads')) fail(429, 'Fez muitos downloads seguidos. Tente daqui a uma hora.');
if ($status !== 201) fail(403, 'A sua conta não tem acesso a downloads. Escreva para ola@beamly.live.');

deliver($dir, $file);
