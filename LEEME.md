# Conversor CL — Guía de publicación

Conversor de euro, dólar americano, yuan chino, peso chileno, UF y UTM con valores oficiales del Banco Central de Chile,
más dos calculadoras de seguro de transporte: **Valor certificado** (`#certificado`) y **Valor mercancía** (`#mercancia`).

## Qué necesita tu hosting

- PHP 7.4 o superior (cualquier plan con cPanel lo tiene), con la extensión cURL (casi siempre activa).
- Certificado SSL (HTTPS). La mayoría de los hostings lo dan gratis con Let's Encrypt.

## Pasos para publicar

1. **Reemplaza el dominio.** Busca `https://www.tudominio.cl` y cámbialo por tu dominio real en:
   `index.html`, `aviso-legal.html`, `robots.txt` y `sitemap.xml`.
   En `aviso-legal.html` cambia también `contacto@tudominio.cl`.
2. **Sube todo el contenido** de esta carpeta a `public_html` (o a la carpeta de tu dominio), respetando las subcarpetas `api/` y `assets/`. El archivo `.htaccess` está oculto en algunos sistemas: asegúrate de subirlo.
3. **Permisos:** la carpeta `api/cache/` debe permitir escritura al servidor (permisos 755; si no funciona, 775).
4. **Activa HTTPS:** en `.htaccess`, quita los `#` de las 3 líneas bajo "Forzar HTTPS".
5. **Prueba la API:** abre `https://tudominio.cl/api/indicadores.php?accion=hoy`. Debe mostrar `"ok":true` con los 4 valores.
6. **Prueba la página** en el computador y en el celular.

## Respaldo con el Banco Central (recomendado)

mindicador.cl es gratuito pero no garantiza estar siempre disponible. Si falla, el servidor usa la API oficial del Banco Central:

1. Regístrate gratis en la Base de Datos Estadísticos (BDE) del Banco Central:
   https://si3.bcentral.cl/estadisticas/Principal1/Web_Services/index.htm
2. Activa el uso de la API y copia tu **Apikey Token** desde "Mi Cuenta".
3. En el servidor, copia `api/config.sample.php` como `api/config.php` y pega el token en `bcentral_token`.
4. El token dura un año. Anota la fecha para renovarlo.

**Yuan (CNY):** con token se usa la serie del Banco Central (código en `bcentral_serie_cny`; verifícalo en el buscador de series de la BDE). Sin token, o si el código falla, se calcula como dólar observado ÷ yuanes por dólar del Banco Central Europeo (frankfurter.dev, gratis).

Orden de las fuentes: caché reciente (30 min) → mindicador.cl → Banco Central → último valor guardado.
Si nada responde, la página muestra los últimos valores guardados en el navegador del visitante o permite ingresarlos a mano.

## Cambiar la marca

- Nombre: busca `Conversor CL` en `index.html`, `aviso-legal.html`, `manifest.webmanifest` y `api/indicadores.php` (user agent).
- Logo: reemplaza `assets/logo.svg` y regenera `icon-192.png`, `icon-512.png`, `apple-touch-icon.png` y `og-image.png` (imagen al compartir en redes, 1200×630).
- Colores: variables al inicio de `assets/styles.css` (`--azul`, `--verde`, `--band`).

## Fórmulas de transporte

Valor certificado:
1. Tasa ajustada = Tasa base × (1 + 0,10 × Transbordos)
2. VMA = Valor mercancía + Valor despacho
3. Prima neta = VMA × Tasa ajustada ÷ 100
4. Si Prima neta > Prima mínima: Valor certificado = Prima neta × 1,10. Si no: Valor certificado = Prima mínima (sin recargo).

Valor mercancía (inverso, sin despacho):
1. Prima neta = Valor certificado ÷ 1,10
2. Valor mercancía = Prima neta × 100 ÷ Tasa ajustada
3. Si la prima neta no supera la prima mínima, se muestra una alerta.

Los montos (VMA, prima neta, certificado, mercancía) se redondean a 2 decimales en cada paso; la tasa ajustada se usa completa.
Las constantes están al inicio de `assets/transporte.js`. El PDF se genera en el navegador con jsPDF 4.2.1 (`assets/jspdf.umd.min.js`, se carga solo al pulsar "Descargar PDF").

## Al actualizar archivos

- Si cambias `styles.css` o `app.js`, sube el número `?v=4` en `index.html` y `aviso-legal.html`, y el `VERSION` y la lista de archivos en `sw.js`. Así los visitantes reciben la versión nueva.

## Después de publicar

- Registra el sitio en Google Search Console y envía `sitemap.xml`.
- Revisa la vista previa al compartir con https://www.opengraph.xyz o similar.

## Estructura

```
index.html            Página principal
aviso-legal.html      Aviso legal y privacidad
manifest.webmanifest  Instalación como app en el celular
sw.js                 Funcionamiento sin conexión
robots.txt, sitemap.xml
.htaccess             Seguridad, HTTPS, compresión y caché (Apache)
assets/               CSS, JS (app.js conversor, transporte.js calculadoras, jsPDF), logo e íconos
api/indicadores.php   API propia con respaldo y caché
api/config.sample.php Plantilla de configuración (token del Banco Central)
api/cache/            Caché de valores (el servidor escribe aquí)
```

## API propia

- `api/indicadores.php?accion=hoy` → valores más recientes
- `api/indicadores.php?accion=fecha&f=AAAA-MM-DD` → valores vigentes en esa fecha (desde 2000)
- `api/indicadores.php?accion=serie&ind=dolar|euro|uf|utm|cny` → últimos 30 valores
