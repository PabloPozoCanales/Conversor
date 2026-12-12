<?php
/*
 * API de indicadores para el conversor.
 *
 *   indicadores.php?accion=hoy                    → dólar, euro, UF, UTM y yuan más recientes
 *   indicadores.php?accion=fecha&f=2025-03-14     → valores vigentes en esa fecha
 *   indicadores.php?accion=serie&ind=dolar        → últimos 30 valores (dolar|euro|uf|utm|cny)
 *
 * Orden de fuentes: caché vigente → mindicador.cl → API del Banco Central → última caché guardada.
 * Yuan (CNY): serie del Banco Central si hay token; si no, cruce con el dólar observado usando
 * el tipo de cambio yuan/dólar del Banco Central Europeo (vía frankfurter.dev).
 * Todos los valores son pesos chilenos por 1 unidad.
 */
declare(strict_types=1);

const INDICADORES = ['dolar', 'euro', 'uf', 'utm'];

const SERIES_BCCH = [
    'dolar' => 'F073.TCO.PRE.Z.D',
    'euro'  => 'F072.CLP.EUR.N.O.D',
    'uf'    => 'F073.UFF.PRE.Z.D',
    'utm'   => 'F073.UTR.PRE.Z.M',
];
const SERIES_VALIDAS = ['dolar', 'euro', 'uf', 'utm', 'cny'];

$cfgFile = __DIR__ . '/config.php';
$CFG = array_merge([
    'bcentral_token' => '', 'bcentral_user' => '', 'bcentral_pass' => '',
    'cache_minutos' => 30, 'timeout' => 6, 'origenes_permitidos' => ['*'],
    'bcentral_serie_cny' => 'F072.CLP.CNY.N.O.D',
], is_file($cfgFile) ? (array) require $cfgFile : []);

$MIND = rtrim(getenv('MINDICADOR_URL') ?: 'https://mindicador.cl/api', '/');
$BCCH = getenv('BCCH_URL') ?: 'https://si3.bcentral.cl/SieteRestWS/SieteRestWS.ashx';
$FRANK = rtrim(getenv('FRANKFURTER_URL') ?: 'https://api.frankfurter.dev/v1', '/');
$CACHE_DIR = __DIR__ . '/cache';
date_default_timezone_set('America/Santiago');

/* ---------- Cabeceras ---------- */

header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');
$origen = $_SERVER['HTTP_ORIGIN'] ?? '';
$permitidos = (array) $CFG['origenes_permitidos'];
if (in_array('*', $permitidos, true)) {
    header('Access-Control-Allow-Origin: *');
} elseif ($origen !== '' && in_array($origen, $permitidos, true)) {
    header('Access-Control-Allow-Origin: ' . $origen);
    header('Vary: Origin');
}

/* ---------- Utilidades ---------- */

function responder(array $data, int $status = 200, int $maxAge = 300): void {
    http_response_code($status);
    header('Cache-Control: public, max-age=' . $maxAge);
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function obtenerJson(string $url): ?array {
    global $CFG;
    $t = (int) $CFG['timeout'];
    $body = false;
    if (function_exists('curl_init')) {
        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT => $t,
            CURLOPT_CONNECTTIMEOUT => $t,
            CURLOPT_FOLLOWLOCATION => true,
            CURLOPT_USERAGENT => 'ConversorCL/1.0',
            CURLOPT_HTTPHEADER => ['Accept: application/json'],
        ]);
        $body = curl_exec($ch);
        $code = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);
        if ($code < 200 || $code >= 300) $body = false;
    } else {
        $ctx = stream_context_create(['http' => ['timeout' => $t, 'header' => "Accept: application/json\r\nUser-Agent: ConversorCL/1.0\r\n"]]);
        $body = @file_get_contents($url, false, $ctx);
    }
    if ($body === false || $body === '') return null;
    $json = json_decode($body, true);
    return is_array($json) ? $json : null;
}

function cacheLeer(string $clave, ?int $maxSeg): ?array {
    global $CACHE_DIR;
    $f = "$CACHE_DIR/$clave.json";
    if (!is_file($f)) return null;
    if ($maxSeg !== null && (time() - filemtime($f)) > $maxSeg) return null;
    $d = json_decode((string) file_get_contents($f), true);
    return is_array($d) ? $d : null;
}

function cacheGuardar(string $clave, array $data): void {
    global $CACHE_DIR;
    if (!is_dir($CACHE_DIR)) @mkdir($CACHE_DIR, 0755, true);
    @file_put_contents("$CACHE_DIR/$clave.json", json_encode($data, JSON_UNESCAPED_UNICODE), LOCK_EX);
}

function soloFecha(string $iso): string {
    return substr($iso, 0, 10);
}

function valido($v): bool {
    return is_numeric($v) && (float) $v > 0;
}

/* ---------- Fuente 1: mindicador.cl ---------- */

function mindHoy(): ?array {
    global $MIND;
    $d = obtenerJson($MIND);
    if (!$d) return null;
    $out = [];
    foreach (INDICADORES as $i) {
        if (!isset($d[$i]['valor']) || !valido($d[$i]['valor'])) return null;
        $out[$i] = ['valor' => (float) $d[$i]['valor'], 'fecha' => soloFecha((string) $d[$i]['fecha'])];
    }
    return $out;
}

function mindFecha(string $fecha): ?array {
    global $MIND;
    $out = [];
    foreach (['dolar', 'euro', 'uf'] as $i) {
        // Dólar y euro no se publican fines de semana ni feriados: retrocede hasta 10 días.
        $ts = strtotime($fecha);
        for ($k = 0; $k <= 10; $k++) {
            $d = obtenerJson("$MIND/$i/" . date('d-m-Y', $ts - $k * 86400));
            if ($d === null) return null;
            $s = $d['serie'][0] ?? null;
            if ($s && valido($s['valor'])) {
                $out[$i] = ['valor' => (float) $s['valor'], 'fecha' => soloFecha((string) $s['fecha'])];
                break;
            }
        }
        if (!isset($out[$i])) return null;
    }
    // UTM es mensual: busca en el año el último valor publicado hasta esa fecha.
    $anio = (int) substr($fecha, 0, 4);
    foreach ([$anio, $anio - 1] as $a) {
        $d = obtenerJson("$MIND/utm/$a");
        foreach (($d['serie'] ?? []) as $s) {
            $f = soloFecha((string) $s['fecha']);
            if ($f <= $fecha && valido($s['valor']) && (!isset($out['utm']) || $f > $out['utm']['fecha'])) {
                $out['utm'] = ['valor' => (float) $s['valor'], 'fecha' => $f];
            }
        }
        if (isset($out['utm'])) break;
    }
    return isset($out['utm']) ? $out : null;
}

function mindSerie(string $ind): ?array {
    global $MIND;
    $d = obtenerJson("$MIND/$ind");
    if (!$d || empty($d['serie'])) return null;
    $serie = [];
    foreach ($d['serie'] as $s) {
        if (valido($s['valor'])) $serie[] = ['fecha' => soloFecha((string) $s['fecha']), 'valor' => (float) $s['valor']];
    }
    usort($serie, fn($a, $b) => strcmp($a['fecha'], $b['fecha']));
    return $serie ? array_slice($serie, -30) : null;
}

/* ---------- Fuente 2: API BDE del Banco Central ---------- */

function bcchDisponible(): bool {
    global $CFG;
    return $CFG['bcentral_token'] !== '' || ($CFG['bcentral_user'] !== '' && $CFG['bcentral_pass'] !== '');
}

function bcchObs(string $ind, string $desde, string $hasta): ?array {
    global $CFG, $BCCH;
    $codigo = $ind === 'cny' ? (string) $CFG['bcentral_serie_cny'] : SERIES_BCCH[$ind];
    $q = ['function' => 'GetSeries', 'timeseries' => $codigo, 'firstdate' => $desde, 'lastdate' => $hasta];
    if ($CFG['bcentral_token'] !== '') $q['token'] = $CFG['bcentral_token'];
    else { $q['user'] = $CFG['bcentral_user']; $q['pass'] = $CFG['bcentral_pass']; }
    $d = obtenerJson($BCCH . '?' . http_build_query($q));
    if (!$d || (int) ($d['Codigo'] ?? -1) !== 0) return null;
    $obs = [];
    foreach (($d['Series']['Obs'] ?? []) as $o) {
        if (($o['statusCode'] ?? '') !== 'OK' || !valido($o['value'] ?? null)) continue;
        [$dd, $mm, $yy] = explode('-', (string) $o['indexDateString']);
        $obs[] = ['fecha' => "$yy-$mm-$dd", 'valor' => (float) $o['value']];
    }
    usort($obs, fn($a, $b) => strcmp($a['fecha'], $b['fecha']));
    return $obs ?: null;
}

function bcchFecha(string $fecha): ?array {
    if (!bcchDisponible()) return null;
    $out = [];
    foreach (INDICADORES as $i) {
        $dias = $i === 'utm' ? 45 : 12;
        $obs = bcchObs($i, date('Y-m-d', strtotime("$fecha -$dias days")), $fecha);
        if (!$obs) return null;
        $out[$i] = end($obs);
    }
    return $out;
}

function bcchSerie(string $ind): ?array {
    if (!bcchDisponible()) return null;
    if ($ind === 'cny') return null; // el yuan tiene su propia cadena de fuentes
    $dias = $ind === 'utm' ? 950 : 50;
    $obs = bcchObs($ind, date('Y-m-d', strtotime("-$dias days")), date('Y-m-d'));
    return $obs ? array_slice($obs, -30) : null;
}

/* ---------- Yuan chino (CNY) ---------- */

// Yuanes por 1 dólar según el BCE. $fecha null = último disponible.
function frankUsdCny(?string $fecha): ?array {
    global $FRANK;
    $d = obtenerJson($FRANK . '/' . ($fecha ?? 'latest') . '?base=USD&symbols=CNY');
    $r = $d['rates']['CNY'] ?? null;
    return valido($r) ? ['tasa' => (float) $r, 'fecha' => (string) $d['date']] : null;
}

// Agrega 'cny' a un conjunto de valores que ya trae el dólar. Si no se logra, lo deja fuera.
function conCny(array $v, ?string $fecha): array {
    $f = $fecha ?? date('Y-m-d');
    if (bcchDisponible()) {
        $obs = bcchObs('cny', date('Y-m-d', strtotime("$f -12 days")), $f);
        if ($obs) { $v['cny'] = end($obs) + ['origen' => 'Banco Central de Chile']; return $v; }
    }
    $x = frankUsdCny($fecha);
    if ($x && isset($v['dolar']['valor'])) {
        $v['cny'] = [
            'valor'  => round($v['dolar']['valor'] / $x['tasa'], 4),
            'fecha'  => $x['fecha'],
            'origen' => 'Dólar observado ÷ yuanes por dólar (BCE)',
        ];
    }
    return $v;
}

function serieCny(): ?array {
    global $FRANK;
    if (bcchDisponible()) {
        $obs = bcchObs('cny', date('Y-m-d', strtotime('-50 days')), date('Y-m-d'));
        if ($obs) return array_slice($obs, -30);
    }
    $dolar = mindSerie('dolar') ?? (bcchDisponible() ? bcchSerie('dolar') : null);
    if (!$dolar) return null;
    $d = obtenerJson($FRANK . '/' . date('Y-m-d', strtotime($dolar[0]['fecha'] . ' -10 days')) . '..?base=USD&symbols=CNY');
    $tasas = [];
    foreach (($d['rates'] ?? []) as $f => $r) if (valido($r['CNY'] ?? null)) $tasas[$f] = (float) $r['CNY'];
    if (!$tasas) return null;
    ksort($tasas);
    $serie = [];
    foreach ($dolar as $p) {
        $ultima = null;
        foreach ($tasas as $f => $t) { if ($f <= $p['fecha']) $ultima = $t; else break; }
        if ($ultima) $serie[] = ['fecha' => $p['fecha'], 'valor' => round($p['valor'] / $ultima, 4)];
    }
    return $serie ?: null;
}

/* ---------- Encadenar fuentes ---------- */

function resolver(string $clave, ?int $ttl, array $fuentes): void {
    $fresca = cacheLeer($clave, $ttl);
    if ($fresca) responder($fresca + ['desde_cache' => true]);

    foreach ($fuentes as $nombre => $fn) {
        $datos = $fn();
        if ($datos) {
            $resp = ['ok' => true, 'fuente' => $nombre, 'actualizado' => date('c')] + $datos;
            cacheGuardar($clave, $resp);
            responder($resp);
        }
    }

    $vieja = cacheLeer($clave, null);
    if ($vieja) responder($vieja + ['desde_cache' => true, 'desactualizado' => true], 200, 60);

    responder(['ok' => false, 'error' => 'No se pudo obtener información de ninguna fuente.'], 503, 0);
}

/* ---------- Rutas ---------- */

$accion = $_GET['accion'] ?? 'hoy';
$ttl = max(1, (int) $CFG['cache_minutos']) * 60;

switch ($accion) {
    case 'hoy':
        resolver('hoy', $ttl, [
            'mindicador.cl'  => fn() => ($v = mindHoy()) ? ['valores' => conCny($v, null)] : null,
            'Banco Central'  => fn() => ($v = bcchFecha(date('Y-m-d'))) ? ['valores' => conCny($v, null)] : null,
        ]);
        break;

    case 'fecha':
        $f = (string) ($_GET['f'] ?? '');
        $dt = DateTime::createFromFormat('!Y-m-d', $f);
        if (!$dt || $dt->format('Y-m-d') !== $f || $f < '2000-01-01' || $f > date('Y-m-d')) {
            responder(['ok' => false, 'error' => 'Fecha no válida. Usa AAAA-MM-DD, desde 2000 hasta hoy.'], 400, 0);
        }
        // Una fecha pasada no cambia: su caché no vence (salvo hoy).
        resolver("fecha-$f", $f === date('Y-m-d') ? $ttl : null, [
            'mindicador.cl' => fn() => ($v = mindFecha($f)) ? ['fecha' => $f, 'valores' => conCny($v, $f)] : null,
            'Banco Central' => fn() => ($v = bcchFecha($f)) ? ['fecha' => $f, 'valores' => conCny($v, $f)] : null,
        ]);
        break;

    case 'serie':
        $ind = (string) ($_GET['ind'] ?? '');
        if (!in_array($ind, SERIES_VALIDAS, true)) {
            responder(['ok' => false, 'error' => 'Indicador no válido. Usa dolar, euro, uf, utm o cny.'], 400, 0);
        }
        if ($ind === 'cny') {
            resolver('serie-cny', $ttl * 2, ['Banco Central / BCE' => fn() => ($s = serieCny()) ? ['ind' => 'cny', 'serie' => $s] : null]);
        }
        resolver("serie-$ind", $ttl * 2, [
            'mindicador.cl' => fn() => ($s = mindSerie($ind)) ? ['ind' => $ind, 'serie' => $s] : null,
            'Banco Central' => fn() => ($s = bcchSerie($ind)) ? ['ind' => $ind, 'serie' => $s] : null,
        ]);
        break;

    default:
        responder(['ok' => false, 'error' => 'Acción no válida. Usa hoy, fecha o serie.'], 400, 0);
}
