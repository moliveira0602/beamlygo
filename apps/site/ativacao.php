<?php
// Avisa ola@beamly.live de um pedido de ativação. A app chama-o depois de registar o pedido no Supabase.
// Os dados vêm da base (nunca de quem chama), e cada pedido só gera um email.
declare(strict_types=1);

const DESTINO = 'ola@beamly.live';
$cfg = require __DIR__ . '/supabase.php';

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

function responder(int $estado): never
{
    http_response_code($estado);
    exit(json_encode(['ok' => $estado === 200]));
}

/** Chama activation_notice(); devolve [estado HTTP, resposta]. */
function aviso(array $cfg, string $id, string $segredo, bool $enviado): array
{
    $ch = curl_init($cfg['url'] . '/rest/v1/rpc/activation_notice');
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 15,
        CURLOPT_HTTPHEADER => ['apikey: ' . $cfg['key'], 'Content-Type: application/json'],
        CURLOPT_POSTFIELDS => json_encode(['p_id' => $id, 'p_secret' => $segredo, 'p_sent' => $enviado]),
    ]);
    $corpo = (string) curl_exec($ch);
    return [(int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE), json_decode($corpo, true)];
}

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') responder(405);
$pedido = json_decode((string) file_get_contents('php://input', false, null, 0, 2000), true);
$id = is_array($pedido) ? ($pedido['id'] ?? '') : '';
$segredo = is_array($pedido) ? ($pedido['secret'] ?? '') : '';
if (!is_string($id) || !is_string($segredo) || !preg_match('/^[0-9a-f-]{36}$/D', $id) || !preg_match('/^[0-9a-f]{64}$/D', $segredo)) responder(400);

[$estado, $dados] = aviso($cfg, $id, $segredo, false);
if ($estado !== 200) responder($estado >= 400 && $estado < 500 ? 403 : 502);
if (!is_array($dados)) responder(200); // já avisado ou já decidido

$sistema = ['win32' => 'Windows', 'darwin' => 'Mac'][$dados['platform'] ?? ''] ?? '-';
$igreja = (string) ($dados['church'] ?? '');
$corpo = "Uma igreja pediu para ativar o Beamly.\n\nIgreja: $igreja\nCidade: {$dados['city']}\nResponsável: {$dados['contact']}\nSistema: $sistema\n\n"
    . "Aceitar ou negar no painel:\nhttps://beamly.live/admin/#pedidos\n";
$ok = mail(DESTINO, '=?UTF-8?B?' . base64_encode("Pedido de ativação: $igreja") . '?=', $corpo, [
    'From' => 'Beamly <' . DESTINO . '>',
    'MIME-Version' => '1.0',
    'Content-Type' => 'text/plain; charset=utf-8',
    'Content-Transfer-Encoding' => '8bit',
], '-f' . DESTINO);
if (!$ok) responder(500);
aviso($cfg, $id, $segredo, true);
responder(200);
