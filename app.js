/* Conversor CL — EUR · USD · CNY · CLP · UF · UTM
 * Datos: api/indicadores.php en tu servidor (mindicador.cl → Banco Central → caché).
 * Si esa API no está disponible (por ejemplo, al abrir el archivo en tu computador),
 * consulta mindicador.cl directamente desde el navegador.
 * Todas las tasas se manejan como "pesos chilenos por 1 unidad".
 */
{
  const API_PROPIA = "api/indicadores.php";
  const API_DIRECTA = "https://mindicador.cl/api";
  const API_BCE = "https://api.frankfurter.dev/v1"; // yuanes por dólar (Banco Central Europeo)

  const MONEDAS = {
    EUR: { nombre: "Euro", simbolo: "€", dec: 2, ind: "euro" },
    USD: { nombre: "Dólar americano", simbolo: "US$", dec: 2, ind: "dolar" },
    CNY: { nombre: "Yuan chino", simbolo: "¥", dec: 2, ind: "cny" },
    CLP: { nombre: "Peso chileno", simbolo: "$", dec: 0, ind: null },
    UF:  { nombre: "Unidad de Fomento", simbolo: "UF", dec: 4, ind: "uf" },
    UTM: { nombre: "Unidad Tributaria Mensual", simbolo: "UTM", dec: 4, ind: "utm" }
  };
  const NOMBRE_IND = { dolar: "Dólar observado", euro: "Euro", uf: "Unidad de Fomento (UF)", utm: "Unidad Tributaria Mensual (UTM)", cny: "Yuan chino (CNY)" };
  const IND_A_CUR = { dolar: "USD", euro: "EUR", cny: "CNY", uf: "UF", utm: "UTM" };
  const BASE = ["USD", "EUR", "UF", "UTM"]; // obligatorias; el yuan es opcional

  const estado = {
    tasas: { CLP: 1, USD: null, EUR: null, CNY: null, UF: null, UTM: null },
    fechas: {},
    origenes: {},
    origen: "EUR",
    modo: "hoy",
    fecha: "",
    serieInd: "dolar",
    serie: []
  };

  const $ = (id) => document.getElementById(id);
  const el = {
    monto: $("monto"), resultados: $("resultados"), estado: $("estado"), tabla: $("tabla-valores"),
    fecha: $("fecha"), grafico: $("grafico"), fig: $("fig"), tip: $("tip"), resumen: $("resumen-serie")
  };

  /* ---------- Utilidades ---------- */

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function leerNumero(texto) {
    let t = String(texto).trim().replace(/\s/g, "").replace(/[^\d.,-]/g, "");
    if (!t) return NaN;
    if (t.includes(",")) t = t.replace(/\./g, "").replace(",", ".");
    else if ((t.match(/\./g) || []).length > 1) t = t.replace(/\./g, "");
    return Number(t);
  }

  function fmt(valor, dec) {
    if (valor !== 0 && Math.abs(valor) < 1 && dec < 6) {
      return new Intl.NumberFormat("es-CL", { maximumSignificantDigits: 4 }).format(valor);
    }
    return new Intl.NumberFormat("es-CL", { minimumFractionDigits: dec, maximumFractionDigits: dec }).format(valor);
  }

  function hoyLocal() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  function aFecha(iso) {
    const [y, m, d] = String(iso).slice(0, 10).split("-").map(Number);
    return new Date(y, m - 1, d);
  }

  const fmtFecha = (iso, corto) => aFecha(iso).toLocaleDateString("es-CL",
    corto ? { day: "numeric", month: "short" } : { day: "numeric", month: "short", year: "numeric" });

  function ddmmyyyy(iso) {
    const [y, m, d] = iso.split("-");
    return `${d}-${m}-${y}`;
  }

  function restarDias(iso, n) {
    const d = aFecha(iso);
    d.setDate(d.getDate() - n);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  const guardar = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
  const leer = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } };

  async function getJson(url) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 9000);
    try {
      const r = await fetch(url, { signal: ctrl.signal, headers: { Accept: "application/json" } });
      if (!r.ok) throw new Error("HTTP " + r.status);
      return await r.json();
    } finally {
      clearTimeout(t);
    }
  }

  /* ---------- Fuentes de datos ---------- */

  async function pedir(params) {
    if (location.protocol !== "file:") {
      try {
        const d = await getJson(`${API_PROPIA}?${new URLSearchParams(params)}`);
        if (d && d.ok) return d;
      } catch (e) { /* sigue con la fuente directa */ }
    }
    return directo(params);
  }

  async function directo(p) {
    const iso = (s) => String(s).slice(0, 10);
    if (p.accion === "hoy") {
      const d = await getJson(API_DIRECTA);
      const valores = {};
      for (const i of ["dolar", "euro", "uf", "utm"]) valores[i] = { valor: Number(d[i].valor), fecha: iso(d[i].fecha) };
      await agregarCny(valores, null);
      return { ok: true, fuente: "mindicador.cl", valores };
    }
    if (p.accion === "serie" && p.ind === "cny") return serieCnyDirecta();
    if (p.accion === "serie") {
      const d = await getJson(`${API_DIRECTA}/${p.ind}`);
      const serie = d.serie.map((s) => ({ fecha: iso(s.fecha), valor: Number(s.valor) }))
        .filter((s) => s.valor > 0).sort((a, b) => a.fecha.localeCompare(b.fecha)).slice(-30);
      return { ok: true, fuente: "mindicador.cl", ind: p.ind, serie };
    }
    // Fecha pasada
    const valores = {};
    for (const i of ["dolar", "euro", "uf"]) {
      for (let k = 0; k <= 10 && !valores[i]; k++) {
        const d = await getJson(`${API_DIRECTA}/${i}/${ddmmyyyy(restarDias(p.f, k))}`);
        const s = d.serie && d.serie[0];
        if (s && s.valor > 0) valores[i] = { valor: Number(s.valor), fecha: iso(s.fecha) };
      }
      if (!valores[i]) throw new Error("Sin datos para " + i);
    }
    const anio = Number(p.f.slice(0, 4));
    for (const a of [anio, anio - 1]) {
      const d = await getJson(`${API_DIRECTA}/utm/${a}`);
      for (const s of d.serie || []) {
        const f = iso(s.fecha);
        if (f <= p.f && s.valor > 0 && (!valores.utm || f > valores.utm.fecha)) valores.utm = { valor: Number(s.valor), fecha: f };
      }
      if (valores.utm) break;
    }
    if (!valores.utm) throw new Error("Sin datos para UTM");
    await agregarCny(valores, p.f);
    return { ok: true, fuente: "mindicador.cl", valores };
  }

  // Yuan = dólar observado ÷ yuanes por dólar (BCE). Si falla, el yuan queda sin valor.
  async function agregarCny(valores, fecha) {
    try {
      const d = await getJson(`${API_BCE}/${fecha || "latest"}?base=USD&symbols=CNY`);
      const r = Number(d.rates.CNY);
      if (r > 0) valores.cny = { valor: valores.dolar.valor / r, fecha: d.date, origen: "Dólar observado ÷ yuanes por dólar (BCE)" };
    } catch (e) { /* sin yuan */ }
  }

  async function serieCnyDirecta() {
    const dolar = (await directo({ accion: "serie", ind: "dolar" })).serie;
    const d = await getJson(`${API_BCE}/${restarDias(dolar[0].fecha, 10)}..?base=USD&symbols=CNY`);
    const tasas = Object.entries(d.rates).map(([f, r]) => [f, Number(r.CNY)]).sort((a, b) => a[0].localeCompare(b[0]));
    const serie = [];
    for (const p of dolar) {
      let ult = null;
      for (const [f, t] of tasas) { if (f <= p.fecha) ult = t; else break; }
      if (ult) serie.push({ fecha: p.fecha, valor: p.valor / ult });
    }
    return { ok: true, fuente: "mindicador.cl / BCE", ind: "cny", serie };
  }

  function aplicarValores(valores) {
    for (const [ind, cur] of Object.entries(IND_A_CUR)) {
      const v = valores[ind];
      estado.tasas[cur] = v && v.valor > 0 ? Number(v.valor) : null;
      estado.fechas[cur] = v ? v.fecha : null;
      estado.origenes[cur] = v && v.origen ? v.origen : "";
    }
    avisar();
  }

  // Avisa al módulo de transporte que cambiaron las tasas.
  const avisar = () => document.dispatchEvent(new CustomEvent("tasas-actualizadas"));

  async function cargarTasas() {
    const params = estado.modo === "fecha" && estado.fecha ? { accion: "fecha", f: estado.fecha } : { accion: "hoy" };
    el.estado.className = "estado";
    el.estado.textContent = "Consultando valores oficiales…";
    try {
      const d = await pedir(params);
      aplicarValores(d.valores);
      if (params.accion === "hoy") guardar("cl-tasas", d);
      let txt = `Fuente: ${d.fuente}`;
      if (params.accion === "fecha") txt += ` · valores vigentes al ${fmtFecha(params.f)}`;
      if (d.desactualizado) {
        el.estado.className = "estado alerta";
        txt += " · las fuentes no responden, se muestran los últimos valores guardados";
      }
      el.estado.textContent = txt;
    } catch (err) {
      const g = leer("cl-tasas");
      el.estado.className = "estado error";
      if (params.accion === "hoy" && g && g.valores) {
        aplicarValores(g.valores);
        el.estado.textContent = "Sin conexión: se muestran los últimos valores guardados en este dispositivo.";
      } else {
        el.estado.textContent = params.accion === "fecha"
          ? "No se pudieron obtener los valores de esa fecha. Prueba otra fecha o vuelve a intentar."
          : "No se pudo conectar. Ingresa los valores manualmente más abajo.";
        if (params.accion === "hoy") $("manual").open = true;
      }
    }
    pintarTabla();
    render();
  }

  /* ---------- Conversor ---------- */

  const tiene = (c) => estado.tasas[c] > 0;
  const convertir = (monto, de, a) => (monto * estado.tasas[de]) / estado.tasas[a];

  function render() {
    const monto = leerNumero(el.monto.value);
    el.resultados.innerHTML = Object.keys(MONEDAS).filter((c) => c !== estado.origen).map((c) => {
      const m = MONEDAS[c];
      const ok = tiene(estado.origen) && tiene(c) && !isNaN(monto);
      const numero = ok ? fmt(convertir(monto, estado.origen, c), m.dec) : "—";
      const t1 = ok ? convertir(1, estado.origen, c) : 0;
      const tasa = ok ? `1 ${estado.origen} = ${fmt(t1, 4)} ${c}` : (estado.tasas.USD && !(tiene(estado.origen) && tiene(c)) ? "Valor no disponible por ahora" : "");
      return `<article class="res">
          <div class="cur">${m.nombre} (${c})</div>
          <div class="val"><span class="sim">${m.simbolo}</span>${numero}</div>
          <div class="tasa">${tasa}</div>
          <button type="button" class="btn copiar" data-v="${esc(numero)}" ${ok ? "" : "disabled"}>Copiar</button>
        </article>`;
    }).join("");
    guardar("cl-pref", { monto: el.monto.value, origen: estado.origen });
  }

  function pintarTabla() {
    el.tabla.innerHTML = Object.entries(IND_A_CUR).map(([ind, cur]) => {
      const v = estado.tasas[cur];
      const f = estado.fechas[cur];
      const nota = estado.origenes[cur] ? `<br><small>${esc(estado.origenes[cur])}</small>` : "";
      return `<tr><td>${NOMBRE_IND[ind]}${nota}</td><td>${f ? esc(fmtFecha(f)) : "—"}</td><td>${v ? "$ " + fmt(v, 2) : "—"}</td></tr>`;
    }).join("");
    for (const cur of [...BASE, "CNY"]) $("m-" + cur).value = estado.tasas[cur] ? fmt(estado.tasas[cur], 2) : "";
  }

  function marcar(grupo, attr, boton) {
    grupo.querySelectorAll("button").forEach((b) => b.setAttribute(attr, String(b === boton)));
  }

  function elegirOrigen(cur) {
    if (!MONEDAS[cur]) return;
    estado.origen = cur;
    marcar($("origen"), "aria-checked", $("origen").querySelector(`[data-cur="${cur}"]`));
  }

  /* ---------- Gráfico ---------- */

  async function cargarSerie() {
    el.resumen.textContent = "Cargando…";
    el.grafico.innerHTML = "";
    try {
      const d = await pedir({ accion: "serie", ind: estado.serieInd });
      estado.serie = d.serie || [];
    } catch (e) {
      estado.serie = [];
    }
    dibujar();
  }

  function dibujar() {
    const s = estado.serie;
    const svg = el.grafico;
    const W = svg.clientWidth, H = svg.clientHeight;
    el.tip.hidden = true;
    if (s.length < 2) {
      svg.innerHTML = "";
      el.resumen.textContent = "No hay datos disponibles para el gráfico en este momento.";
      return;
    }
    const ult = s[s.length - 1], pri = s[0];
    const varPct = ((ult.valor - pri.valor) / pri.valor) * 100;
    const clase = varPct >= 0 ? "sube" : "baja";
    el.resumen.innerHTML = `<b>$ ${esc(fmt(ult.valor, 2))}</b> al ${esc(fmtFecha(ult.fecha))} · ` +
      `<span class="${clase}">${varPct >= 0 ? "▲" : "▼"} ${esc(new Intl.NumberFormat("es-CL", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Math.abs(varPct)))}%</span> desde el ${esc(fmtFecha(pri.fecha))}`;

    const angosto = W < 520;
    const pad = { l: angosto ? 8 : 70, r: 12, t: 14, b: 28 };
    const vals = s.map((p) => p.valor);
    let min = Math.min(...vals), max = Math.max(...vals);
    const margen = (max - min || max * 0.01) * 0.15;
    min -= margen; max += margen;
    const x = (i) => pad.l + (i / (s.length - 1)) * (W - pad.l - pad.r);
    const y = (v) => pad.t + (1 - (v - min) / (max - min)) * (H - pad.t - pad.b);

    const linea = s.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.valor).toFixed(1)}`).join("");
    const area = `${linea}L${x(s.length - 1).toFixed(1)},${H - pad.b}L${x(0).toFixed(1)},${H - pad.b}Z`;
    let grilla = "";
    for (let k = 0; k <= 3; k++) {
      const v = min + ((max - min) * k) / 3;
      grilla += `<line x1="${pad.l}" x2="${W - pad.r}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)"/>`;
      if (!angosto) grilla += `<text x="${pad.l - 8}" y="${y(v) + 4}" text-anchor="end" font-size="12" fill="var(--muted)">${fmt(v, v > 10000 ? 0 : 1)}</text>`;
    }
    const idxs = angosto ? [0, s.length - 1] : [0, Math.floor((s.length - 1) / 2), s.length - 1];
    const fechasTxt = idxs.map((i, n) => {
      const anchor = n === 0 ? "start" : n === idxs.length - 1 ? "end" : "middle";
      return `<text x="${x(i)}" y="${H - 8}" text-anchor="${anchor}" font-size="12" fill="var(--muted)">${esc(fmtFecha(s[i].fecha, true))}</text>`;
    }).join("");

    svg.innerHTML = `
      <defs><linearGradient id="gArea" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="var(--azul)" stop-opacity=".22"/><stop offset="1" stop-color="var(--azul)" stop-opacity="0"/>
      </linearGradient></defs>
      ${grilla}
      <path d="${area}" fill="url(#gArea)"/>
      <path d="${linea}" fill="none" stroke="var(--azul)" stroke-width="2.5" stroke-linejoin="round"/>
      <circle cx="${x(s.length - 1)}" cy="${y(ult.valor)}" r="4.5" fill="var(--verde)"/>
      <line id="guia" y1="${pad.t}" y2="${H - pad.b}" stroke="var(--muted)" stroke-dasharray="3 3" visibility="hidden"/>
      <circle id="punto" r="5" fill="var(--azul)" stroke="var(--card)" stroke-width="2" visibility="hidden"/>
      ${fechasTxt}`;
    svg.setAttribute("aria-label", `${NOMBRE_IND[estado.serieInd]}: ${s.length} valores, último ${fmt(ult.valor, 2)} pesos`);
    svg._geo = { x, y, pad, W };
  }

  function mover(ev) {
    const g = el.grafico._geo, s = estado.serie;
    if (!g || s.length < 2) return;
    const r = el.grafico.getBoundingClientRect();
    const px = ev.clientX - r.left;
    const i = Math.max(0, Math.min(s.length - 1, Math.round(((px - g.pad.l) / (g.W - g.pad.l - g.pad.r)) * (s.length - 1))));
    const cx = g.x(i), cy = g.y(s[i].valor);
    const guia = el.grafico.querySelector("#guia"), punto = el.grafico.querySelector("#punto");
    guia.setAttribute("x1", cx); guia.setAttribute("x2", cx); guia.setAttribute("visibility", "visible");
    punto.setAttribute("cx", cx); punto.setAttribute("cy", cy); punto.setAttribute("visibility", "visible");
    el.tip.hidden = false;
    el.tip.textContent = `${fmtFecha(s[i].fecha)} · $ ${fmt(s[i].valor, 2)}`;
    el.tip.style.left = Math.max(70, Math.min(g.W - 70, cx)) + "px";
    el.tip.style.top = cy + "px";
  }

  function salir() {
    el.tip.hidden = true;
    el.grafico.querySelectorAll("#guia, #punto").forEach((n) => n.setAttribute("visibility", "hidden"));
  }

  /* ---------- Eventos ---------- */

  el.monto.addEventListener("input", render);

  $("origen").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-cur]");
    if (!b) return;
    elegirOrigen(b.dataset.cur);
    render();
  });

  $("modo").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-modo]");
    if (!b) return;
    estado.modo = b.dataset.modo;
    marcar($("modo"), "aria-checked", b);
    el.fecha.hidden = estado.modo !== "fecha";
    if (estado.modo === "fecha") {
      if (!el.fecha.value) el.fecha.value = restarDias(hoyLocal(), 30);
      estado.fecha = el.fecha.value;
      el.fecha.focus();
    }
    cargarTasas();
  });

  el.fecha.addEventListener("change", () => {
    if (!el.fecha.value) return;
    estado.fecha = el.fecha.value > hoyLocal() ? hoyLocal() : el.fecha.value;
    el.fecha.value = estado.fecha;
    cargarTasas();
  });

  el.resultados.addEventListener("click", async (e) => {
    const b = e.target.closest(".copiar");
    if (!b) return;
    try { await navigator.clipboard.writeText(b.dataset.v); b.textContent = "¡Copiado!"; }
    catch (err) { b.textContent = "No se pudo copiar"; }
    setTimeout(() => (b.textContent = "Copiar"), 1500);
  });

  $("compartir").addEventListener("click", async () => {
    const p = new URLSearchParams({ monto: el.monto.value, de: estado.origen });
    if (estado.modo === "fecha" && estado.fecha) p.set("fecha", estado.fecha);
    const url = `${location.origin}${location.pathname}?${p}`;
    const aviso = $("aviso-compartir");
    try { await navigator.clipboard.writeText(url); aviso.textContent = "Enlace copiado."; }
    catch (err) { aviso.textContent = url; }
    setTimeout(() => (aviso.textContent = ""), 4000);
  });

  $("actualizar").addEventListener("click", () => { cargarTasas(); cargarSerie(); });

  $("aplicar").addEventListener("click", () => {
    const nuevos = {};
    for (const cur of BASE) nuevos[cur] = leerNumero($("m-" + cur).value);
    if (Object.values(nuevos).some((v) => isNaN(v) || v <= 0)) {
      el.estado.className = "estado error";
      el.estado.textContent = "Revisa los valores manuales: USD, EUR, UF y UTM deben ser números mayores que cero.";
      return;
    }
    const cny = leerNumero($("m-CNY").value);
    nuevos.CNY = cny > 0 ? cny : null;
    Object.assign(estado.tasas, nuevos);
    for (const k of Object.keys(estado.fechas)) delete estado.fechas[k];
    for (const k of Object.keys(estado.origenes)) delete estado.origenes[k];
    avisar();
    el.estado.className = "estado alerta";
    el.estado.textContent = "Usando valores ingresados manualmente.";
    pintarTabla();
    render();
  });

  $("tabs-serie").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-ind]");
    if (!b) return;
    estado.serieInd = b.dataset.ind;
    marcar($("tabs-serie"), "aria-selected", b);
    cargarSerie();
  });

  el.grafico.addEventListener("pointermove", mover);
  el.grafico.addEventListener("pointerleave", salir);
  const observador = new ResizeObserver(() => dibujar());
  observador.observe(el.fig);

  /* ---------- Pestañas (módulos) ---------- */

  const VISTAS = {
    conversor: ["Conversor de euro, dólar, yuan, peso chileno, UF y UTM", "Valores oficiales del Banco Central de Chile, actualizados cada día hábil."],
    certificado: ["Cálculo de transporte: valor certificado", "Calcula la prima del seguro de transporte a partir del valor de la mercancía y del despacho."],
    mercancia: ["Valor mercancía: cálculo inverso", "Obtén el valor de mercancía que corresponde a un valor certificado."]
  };

  function mostrarVista() {
    const v = VISTAS[location.hash.slice(1)] ? location.hash.slice(1) : "conversor";
    document.querySelectorAll("[data-vista]").forEach((s) => (s.hidden = s.dataset.vista !== v));
    document.querySelectorAll("[data-ir]").forEach((a) => {
      if (a.dataset.ir === v) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
    });
    $("titulo").textContent = VISTAS[v][0];
    $("bajada").textContent = VISTAS[v][1];
    document.title = v === "conversor"
      ? "Conversor de euro, dólar, yuan, peso chileno, UF y UTM | Conversor CL"
      : `${VISTAS[v][0]} | Conversor CL`;
    if (v === "conversor") requestAnimationFrame(dibujar);
  }
  window.addEventListener("hashchange", () => { mostrarVista(); window.scrollTo(0, 0); });

  // Herramientas compartidas con transporte.js
  window.ConvCL = { tasas: estado.tasas, fechas: estado.fechas, leerNumero, fmt, fmtFecha, esc, hoyLocal };

  /* ---------- Inicio ---------- */

  $("anio").textContent = new Date().getFullYear();
  el.fecha.max = hoyLocal();

  const q = new URLSearchParams(location.search);
  const pref = leer("cl-pref");
  if (q.has("monto")) el.monto.value = q.get("monto").slice(0, 30);
  else if (pref && pref.monto) el.monto.value = pref.monto;
  elegirOrigen((q.get("de") || (pref && pref.origen) || "EUR").toUpperCase());
  const fq = q.get("fecha");
  if (fq && /^\d{4}-\d{2}-\d{2}$/.test(fq) && fq <= hoyLocal()) {
    estado.modo = "fecha";
    estado.fecha = el.fecha.value = fq;
    el.fecha.hidden = false;
    marcar($("modo"), "aria-checked", $("modo").querySelector('[data-modo="fecha"]'));
  }

  mostrarVista();
  render();
  cargarTasas();
  cargarSerie();

  if ("serviceWorker" in navigator && location.protocol === "https:") {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }
}
