<?php
/*
 * Configuración del servidor de indicadores.
 * 1. Copia este archivo como "config.php" (en la misma carpeta).
 * 2. Pega tu token del Banco Central (opcional, pero recomendado como respaldo).
 *
 * Cómo obtener el token (gratis):
 *   - Regístrate en https://si3.bcentral.cl/estadisticas/Principal1/Web_Services/index.htm
 *   - Activa el uso de la API y copia el "Apikey Token" desde "Mi Cuenta".
 *   - El token dura un año: renuévalo antes de que venza.
 */
return [
    // Token de la API BDE del Banco Central de Chile. Déjalo vacío para no usarla.
    'bcentral_token' => '',

    // Alternativa antigua: usuario y clave de la BDE (solo si no tienes token).
    'bcentral_user'  => '',
    'bcentral_pass'  => '',

    // Código de la serie del yuan en la BDE. Verifícalo en el buscador de series de la BDE
    // ("Tipo de cambio nominal, yuan"). Si el código no es válido, se usa el respaldo del BCE.
    'bcentral_serie_cny' => 'F072.CLP.CNY.N.O.D',

    // Minutos que se guardan en caché los valores del día y la serie del gráfico.
    'cache_minutos'  => 30,

    // Segundos máximos de espera por cada fuente externa.
    'timeout'        => 6,

    // Dominios que pueden consultar esta API desde el navegador ('*' = cualquiera).
    // Ejemplo: ['https://www.tudominio.cl', 'https://tudominio.cl']
    'origenes_permitidos' => ['*'],
];
