<?php
// Recebe o formulário "Testar na minha igreja" e envia-o para ola@beamly.live. Não grava o conteúdo em disco.
declare(strict_types=1);

const DESTINO = 'ola@beamly.live';
const LIMITE = 5;        // envios por IP, por hora
const LIMITE_HORA = 30;  // envios no total, por hora
const LIMITE_DIA = 100;  // envios no total, por dia
const JANELA = 3600;     // segundos

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

function responder(int $estado, string $mensagem = ''): void
{
    http_response_code($estado);
    echo json_encode(['ok' => $estado === 200, 'mensagem' => $mensagem], JSON_UNESCAPED_UNICODE);
    exit;
}

// um campo de texto: sem caracteres de controlo (salvo mudanças de linha, se pedidas) e com tamanho máximo
function campo(string $nome, int $max, bool $linhas = false): string
{
    $v = $_POST[$nome] ?? '';
    if (!is_string($v) || !preg_match('//u', $v)) return '';
    $v = preg_replace($linhas ? '/[^\P{C}\n]/u' : '/\p{C}+/u', $linhas ? '' : ' ', str_replace("\r\n", "\n", $v));
    preg_match('/^.{0,' . $max . '}/su', trim($v), $m);
    return $m[0] ?? '';
}

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    header('Allow: POST');
    responder(405, 'Método não permitido.');
}
$origem = $_SERVER['HTTP_ORIGIN'] ?? '';
// só aceita envios feitos a partir do próprio site
if ($origem !== '' && preg_replace('#^https?://#', '', $origem) !== ($_SERVER['HTTP_HOST'] ?? '')) responder(403, 'Pedido recusado.');

// honeypot: campo que as pessoas não veem. Quem o preenche recebe "ok" e nada é enviado.
if (campo('hp_site', 200) !== '') responder(200);
// ninguém preenche o formulário em menos de 3 segundos
if ((int) campo('demorou', 12) < 3000) responder(429, 'Foi demasiado rápido. Espere um momento e envie de novo.');

$nome = campo('nome', 80);
$email = campo('email', 120);
$igreja = campo('igreja', 120);
$cidade = campo('cidade', 80);
$computador = campo('computador', 40);
$mensagem = campo('mensagem', 1500, true);

if ($nome === '' || $igreja === '' || $cidade === '' || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
    responder(422, 'Preencha o nome, um email válido, a igreja e a cidade.');
}
if (campo('consentimento', 3) !== 'sim') responder(422, 'Falta aceitar o uso dos dados para responder.');

// limites de envio. Do IP só fica um resumo com chave secreta, durante uma hora, fora da pasta pública.
function contar(): void
{
    $pasta = getenv('BEAMLY_PRIVATE') ?: dirname((string) $_SERVER['DOCUMENT_ROOT']) . '/beamly-private';
    if (!is_dir($pasta)) @mkdir($pasta, 0700, true);
    // sem contagem não há envio: falhar fechado
    $f = @fopen($pasta . '/contacto.json', 'c+');
    if (!$f || !flock($f, LOCK_EX)) responder(503, 'Não foi possível enviar agora. Escreva para ' . DESTINO . '.');
    $estado = json_decode((string) stream_get_contents($f), true) ?: [];
    $chave = $estado['chave'] ?? bin2hex(random_bytes(32));

    $ip = (string) ($_SERVER['REMOTE_ADDR'] ?? '');
    $bin = @inet_pton($ip);
    if ($bin !== false && strlen($bin) === 16) $ip = bin2hex(substr($bin, 0, 8)); // IPv6: conta a rede /64
    $quem = hash_hmac('sha256', $ip, $chave);

    $agora = time();
    $recentes = fn (array $tempos, int $s) => array_values(array_filter($tempos, fn ($t) => $t > $agora - $s));
    $ips = array_filter(array_map(fn ($t) => $recentes($t, JANELA), $estado['ips'] ?? []));
    $todos = $recentes($estado['todos'] ?? [], 86400);

    $recusar = count($ips[$quem] ?? []) >= LIMITE || count($todos) >= LIMITE_DIA || count($recentes($todos, JANELA)) >= LIMITE_HORA;
    if (!$recusar) {
        $ips[$quem][] = $agora;
        $todos[] = $agora;
    }
    ftruncate($f, 0);
    rewind($f);
    fwrite($f, (string) json_encode(['chave' => $chave, 'ips' => $ips, 'todos' => $todos]));
    fclose($f);
    if ($recusar) responder(429, 'Recebemos vários pedidos seguidos. Tente mais tarde ou escreva para ' . DESTINO . '.');
}
contar();
// ficheiros do limite anterior (um por endereço, na pasta temporária)
foreach (glob(sys_get_temp_dir() . '/beamly-*') ?: [] as $antigo) {
    if (is_file($antigo) && filemtime($antigo) < time() - JANELA) @unlink($antigo);
}

$corpo = "Pedido para testar o Beamly\n\nNome: $nome\nEmail: $email\nIgreja: $igreja\nCidade: $cidade\nComputador: $computador\n\nMensagem:\n$mensagem\n";
$assunto = '=?UTF-8?B?' . base64_encode("Testar o Beamly: $igreja ($cidade)") . '?=';
$cabecalhos = [
    'From' => 'Beamly <' . DESTINO . '>',
    'Reply-To' => $email,
    'MIME-Version' => '1.0',
    'Content-Type' => 'text/plain; charset=utf-8',
    'Content-Transfer-Encoding' => '8bit',
];
if (!mail(DESTINO, $assunto, $corpo, $cabecalhos, '-f' . DESTINO)) {
    responder(500, 'Não foi possível enviar. Escreva para ' . DESTINO . '.');
}
responder(200);
