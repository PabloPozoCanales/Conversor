/* Conversor CL — Módulos de transporte
 *
 * Módulo 2 · Valor certificado
 *   1. Tasa ajustada = Tasa base × (1 + 0,10 × Transbordos)
 *   2. VMA           = Valor mercancía + Valor despacho                 (redondeado a 2 decimales)
 *   3. Prima neta    = VMA × Tasa ajustada ÷ 100                        (redondeado a 2 decimales)
 *   4. Si Prima neta > Prima mínima → Valor certificado = Prima neta × 1,10  (redondeado a 2 decimales)
 *      Si no                        → Valor certificado = Prima mínima (sin recargo)
 *
 * Módulo 3 · Valor mercancía (inverso, sin despacho)
 *   1. Tasa ajustada (igual que arriba)
 *   2. Prima neta      = Valor certificado ÷ 1,10                       (redondeado a 2 decimales)
 *   3. Valor mercancía = Prima neta × 100 ÷ Tasa ajustada               (redondeado a 2 decimales)
 *   Si la prima neta no supera la prima mínima, se muestra una alerta.
 *
 * Los datos del cliente no salen del navegador: el PDF se genera en el propio equipo.
 */
{
  const C = window.ConvCL;
  const RECARGO_TRANSBORDO = 0.10;
  const RECARGO_FINAL = 1.10;

  /* ---------- Números ---------- */

  // Redondeo comercial a 2 decimales (evita errores de coma flotante: 1,005 → 1,01).
  const r2 = (x) => Math.round(Number((x * 100).toPrecision(15))) / 100;
  const usd = (x) => new Intl.NumberFormat("es-CL", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(x);
  const pct = (x) => new Intl.NumberFormat("es-CL", { minimumFractionDigits: 2, maximumFractionDigits: 4 }).format(x);
  const tasaAjustada = (tasa, n) => Number((tasa * (1 + RECARGO_TRANSBORDO * n)).toFixed(6));

  function leer(valor) {
    const t = String(valor).trim();
    return t === "" ? null : C.leerNumero(t);
  }

  /* ---------- RUT ---------- */

  function limpiarRut(rut) {
    return String(rut).toUpperCase().replace(/[^0-9K]/g, "");
  }

  function formatearRut(rut) {
    const r = limpiarRut(rut);
    if (r.length < 2) return r;
    const cuerpo = r.slice(0, -1).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
    return `${cuerpo}-${r.slice(-1)}`;
  }

  function rutValido(rut) {
    const r = limpiarRut(rut);
    if (!/^\d{7,8}[0-9K]$/.test(r)) return false;
    let suma = 0, mul = 2;
    for (let i = r.length - 2; i >= 0; i--) {
      suma += Number(r[i]) * mul;
      mul = mul === 7 ? 2 : mul + 1;
    }
    const dv = 11 - (suma % 11);
    return r.slice(-1) === (dv === 11 ? "0" : dv === 10 ? "K" : String(dv));
  }

  function prepararRut(prefijo) {
    const input = document.getElementById(`${prefijo}-rut`);
    const ayuda = document.getElementById(`${prefijo}-rut-ayuda`);
    const revisar = () => {
      if (!input.value.trim()) { ayuda.textContent = ""; ayuda.className = "ayuda"; input.removeAttribute("aria-invalid"); return; }
      input.value = formatearRut(input.value);
      const ok = rutValido(input.value);
      ayuda.textContent = ok ? "RUT válido" : "Revisa el RUT: el dígito verificador no coincide";
      ayuda.className = ok ? "ayuda ok" : "ayuda mal";
      if (ok) input.removeAttribute("aria-invalid"); else input.setAttribute("aria-invalid", "true");
    };
    input.addEventListener("blur", revisar);
    input.addEventListener("input", () => { ayuda.textContent = ""; });
    return revisar;
  }

  /* ---------- Cálculos ---------- */

  function calcularCertificado(d) {
    const ta = tasaAjustada(d.tasa, d.transbordos);
    const vma = r2(d.mercancia + d.despacho);
    const primaNeta = r2((vma * ta) / 100);
    const usaNeta = primaNeta > d.minima;
    const certificado = usaNeta ? r2(primaNeta * RECARGO_FINAL) : r2(d.minima);
    return { ta, vma, primaNeta, usaNeta, certificado };
  }

  function calcularMercancia(d) {
    const ta = tasaAjustada(d.tasa, d.transbordos);
    const primaNeta = r2(d.certificado / RECARGO_FINAL);
    const mercancia = r2((primaNeta * 100) / ta);
    let alerta = null;
    if (d.minima !== null && primaNeta <= d.minima) {
      const tope = r2((d.minima * 100) / ta);
      const umbral = r2(d.minima * RECARGO_FINAL);
      alerta = r2(d.certificado) === r2(d.minima)
        ? { tipo: "info", texto: `Este valor certificado es igual a la prima mínima. Corresponde a cualquier mercancía cuya prima neta no supere US$ ${usd(d.minima)}, es decir, mercancías de hasta US$ ${usd(tope)}.`, tope }
        : { tipo: "error", texto: `Este valor certificado no se puede obtener: con una prima mínima de US$ ${usd(d.minima)}, el certificado es igual a la prima mínima o mayor que US$ ${usd(umbral)} (prima mínima + 10 %). Ingresa un valor certificado mayor que US$ ${usd(umbral)}.` };
    }
    // Comprobación: el cálculo directo con la mercancía obtenida y sin despacho.
    const comp = d.minima !== null && !alerta
      ? calcularCertificado({ tasa: d.tasa, transbordos: d.transbordos, mercancia, despacho: 0, minima: d.minima }).certificado
      : null;
    return { ta, primaNeta, mercancia, alerta, comp };
  }

  /* ---------- Lectura y validación de formularios ---------- */

  function validar(form, reglas) {
    const datos = {}, errores = [], faltan = [];
    for (const [campo, regla] of Object.entries(reglas)) {
      const input = form.elements[campo];
      const v = leer(input.value);
      let msg = null;
      if (v === null) {
        if (regla.requerido) faltan.push(regla.nombre);
        datos[campo] = regla.vacio !== undefined ? regla.vacio : null;
      } else if (isNaN(v)) {
        msg = `${regla.nombre}: escribe solo números, con coma para los decimales.`;
      } else if (regla.entero && !Number.isInteger(v)) {
        msg = `${regla.nombre} debe ser un número entero.`;
      } else if (v < regla.min || (regla.minExcl && v <= regla.min)) {
        msg = `${regla.nombre} debe ser mayor ${regla.minExcl ? "que" : "o igual a"} ${regla.min}.`;
      } else if (regla.max !== undefined && v > regla.max) {
        msg = `${regla.nombre} no puede ser mayor que ${regla.max}.`;
      } else {
        datos[campo] = v;
      }
      if (msg) { errores.push(msg); input.setAttribute("aria-invalid", "true"); }
      else input.removeAttribute("aria-invalid");
    }
    datos.cliente = form.elements.cliente.value.trim();
    datos.rut = form.elements.rut.value.trim();
    return { datos, errores, faltan };
  }

  const REGLAS_CERT = {
    tasa: { nombre: "Tasa base", requerido: true, min: 0, minExcl: true, max: 100 },
    minima: { nombre: "Prima mínima", requerido: true, min: 0 },
    transbordos: { nombre: "Transbordos", min: 0, max: 50, entero: true, vacio: 0 },
    mercancia: { nombre: "Valor mercancía", requerido: true, min: 0, minExcl: true },
    despacho: { nombre: "Valor despacho", min: 0, vacio: 0 }
  };
  const REGLAS_MERC = {
    certificado: { nombre: "Valor certificado", requerido: true, min: 0, minExcl: true },
    tasa: { nombre: "Tasa base", requerido: true, min: 0, minExcl: true, max: 100 },
    minima: { nombre: "Prima mínima", min: 0 },
    transbordos: { nombre: "Transbordos", min: 0, max: 50, entero: true, vacio: 0 }
  };

  /* ---------- Informe (misma estructura para pantalla, copiar y PDF) ---------- */

  function equivalentePesos(montoUsd) {
    const dolar = C.tasas.USD;
    if (!(dolar > 0)) return null;
    const f = C.fechas.USD ? ` del ${C.fmtFecha(C.fechas.USD)}` : "";
    return `Equivale a $ ${C.fmt(montoUsd * dolar, 0)} pesos chilenos (dólar observado${f}: $ ${usd(dolar)}).`;
  }

  function lineaTasa(d, ta) {
    return d.transbordos > 0
      ? `${pct(d.tasa)} % × (1 + 0,10 × ${d.transbordos}) = ${pct(ta)} %`
      : `Sin transbordos: se usa la tasa base, ${pct(ta)} %`;
  }

  function informeCertificado(d, r) {
    return {
      archivo: "valor-certificado",
      titulo: "Cálculo de valor certificado",
      cliente: d.cliente, rut: d.rut,
      datos: [
        ["Tasa base", `${pct(d.tasa)} %`],
        ["Prima mínima", `US$ ${usd(d.minima)}`],
        ["Transbordos", String(d.transbordos)],
        ["Valor mercancía", `US$ ${usd(d.mercancia)}`],
        ["Valor despacho", `US$ ${usd(d.despacho)}`]
      ],
      pasos: [
        ["Tasa ajustada", lineaTasa(d, r.ta), `${pct(r.ta)} %`],
        ["Valor materia asegurada (VMA)", `US$ ${usd(d.mercancia)} + US$ ${usd(d.despacho)}`, `US$ ${usd(r.vma)}`],
        ["Prima neta", `US$ ${usd(r.vma)} × ${pct(r.ta)} ÷ 100`, `US$ ${usd(r.primaNeta)}`],
        r.usaNeta
          ? ["Valor certificado", `Prima neta (US$ ${usd(r.primaNeta)}) es mayor que la mínima (US$ ${usd(d.minima)}): US$ ${usd(r.primaNeta)} × 1,10`, `US$ ${usd(r.certificado)}`]
          : ["Valor certificado", `Prima neta (US$ ${usd(r.primaNeta)}) no supera la mínima (US$ ${usd(d.minima)}): se aplica la prima mínima, sin recargo`, `US$ ${usd(r.certificado)}`]
      ],
      resultado: { etiqueta: "Valor certificado", valor: `US$ ${usd(r.certificado)}`, nota: r.usaNeta ? "Prima neta + 10 %" : "Se aplicó la prima mínima" },
      extra: [equivalentePesos(r.certificado)].filter(Boolean),
      alerta: null
    };
  }

  function informeMercancia(d, r) {
    const pasos = [
      ["Tasa ajustada", lineaTasa(d, r.ta), `${pct(r.ta)} %`],
      ["Prima neta (sin el 10 % final)", `US$ ${usd(d.certificado)} ÷ 1,10`, `US$ ${usd(r.primaNeta)}`],
      ["Valor mercancía", `US$ ${usd(r.primaNeta)} × 100 ÷ ${pct(r.ta)}`, `US$ ${usd(r.mercancia)}`]
    ];
    const extra = [];
    if (r.comp !== null) {
      extra.push(r.comp === r2(d.certificado)
        ? `Comprobación: con una mercancía de US$ ${usd(r.mercancia)} y sin despacho, el valor certificado es US$ ${usd(r.comp)}.`
        : `Comprobación: con una mercancía de US$ ${usd(r.mercancia)} y sin despacho, el valor certificado da US$ ${usd(r.comp)} por el redondeo a 2 decimales.`);
    }
    if (d.minima === null) extra.push("No se ingresó prima mínima, así que no se validó contra ella.");
    const eq = r.alerta ? null : equivalentePesos(r.mercancia);
    if (eq) extra.push(eq);

    let resultado = { etiqueta: "Valor mercancía", valor: `US$ ${usd(r.mercancia)}`, nota: "Sin valor de despacho" };
    if (r.alerta && r.alerta.tipo === "error") resultado = null;
    if (r.alerta && r.alerta.tipo === "info") resultado = { etiqueta: "Valor mercancía máximo", valor: `US$ ${usd(r.alerta.tope)}`, nota: "Rango cubierto por la prima mínima" };

    return {
      archivo: "valor-mercancia",
      titulo: "Cálculo de valor mercancía",
      cliente: d.cliente, rut: d.rut,
      datos: [
        ["Valor certificado deseado", `US$ ${usd(d.certificado)}`],
        ["Tasa base", `${pct(d.tasa)} %`],
        ["Transbordos", String(d.transbordos)],
        ["Prima mínima", d.minima === null ? "No ingresada" : `US$ ${usd(d.minima)}`]
      ],
      pasos: r.alerta && r.alerta.tipo === "error" ? pasos.slice(0, 2) : pasos,
      resultado, extra, alerta: r.alerta
    };
  }

  /* ---------- Pantalla ---------- */

  function htmlInforme(inf) {
    const e = C.esc;
    const res = inf.resultado
      ? `<div class="res-grande"><span>${e(inf.resultado.etiqueta)}</span><strong>${e(inf.resultado.valor)}</strong><em class="sello">${e(inf.resultado.nota)}</em></div>`
      : "";
    const alerta = inf.alerta ? `<p class="alerta ${inf.alerta.tipo}" role="alert">${e(inf.alerta.texto)}</p>` : "";
    const pasos = inf.pasos.map(([t, f, v]) =>
      `<li><div class="paso-t">${e(t)}</div><div class="paso-f">${e(f)}</div><div class="paso-v">${e(v)}</div></li>`).join("");
    const extra = inf.extra.map((x) => `<p class="nota">${e(x)}</p>`).join("");
    return `${res}${alerta}
      <h3>Desglose</h3>
      <ol class="pasos">${pasos}</ol>
      ${extra}
      <div class="acciones">
        <button type="button" class="btn btn-pri" data-accion="pdf" ${inf.resultado ? "" : "disabled"}>Descargar PDF</button>
        <button type="button" class="btn" data-accion="copiar">Copiar desglose</button>
        <span class="estado" role="status"></span>
      </div>`;
  }

  function htmlPendiente(faltan, errores) {
    const e = C.esc;
    if (errores.length) {
      return `<h3>Revisa los datos</h3><ul class="errores">${errores.map((x) => `<li>${e(x)}</li>`).join("")}</ul>`;
    }
    return `<div class="vacio"><h3>El resultado aparecerá aquí</h3>
      <p>Falta completar: ${e(faltan.join(", "))}.</p></div>`;
  }

  function textoInforme(inf) {
    const l = [inf.titulo.toUpperCase()];
    if (inf.cliente) l.push(`Cliente: ${inf.cliente}`);
    if (inf.rut) l.push(`RUT: ${inf.rut}`);
    l.push("", "Datos ingresados:");
    inf.datos.forEach(([k, v]) => l.push(`- ${k}: ${v}`));
    l.push("", "Desglose:");
    inf.pasos.forEach(([t, f, v], i) => l.push(`${i + 1}. ${t}: ${f} = ${v}`));
    if (inf.alerta) l.push("", `Atención: ${inf.alerta.texto}`);
    if (inf.resultado) l.push("", `${inf.resultado.etiqueta.toUpperCase()}: ${inf.resultado.valor} (${inf.resultado.nota})`);
    inf.extra.forEach((x) => l.push(x));
    return l.join("\n");
  }

  /* ---------- PDF ---------- */

  let cargaJsPDF = null;
  function jsPDFListo() {
    if (window.jspdf) return Promise.resolve(window.jspdf.jsPDF);
    if (!cargaJsPDF) {
      cargaJsPDF = new Promise((ok, mal) => {
        const s = document.createElement("script");
        s.src = "assets/jspdf.umd.min.js";
        s.onload = () => (window.jspdf ? ok(window.jspdf.jsPDF) : mal(new Error("jsPDF no disponible")));
        s.onerror = () => { cargaJsPDF = null; mal(new Error("No se pudo cargar el generador de PDF")); };
        document.head.appendChild(s);
      });
    }
    return cargaJsPDF;
  }

  // Helvetica del PDF no tiene algunos signos: se reemplazan por equivalentes.
  const pdfTxt = (s) => String(s).replace(/−/g, "-").replace(/≤/g, "<=").replace(/≥/g, ">=");

  async function generarPdf(inf) {
    const JsPDF = await jsPDFListo();
    const doc = new JsPDF({ unit: "mm", format: "a4" });
    const W = 210, M = 18, ancho = W - 2 * M;
    const azul = [31, 78, 121], verde = [30, 122, 90], tinta = [20, 32, 43], gris = [91, 104, 117], linea = [211, 219, 227];
    const ahora = new Date();
    const emitido = ahora.toLocaleDateString("es-CL") + " " + ahora.toLocaleTimeString("es-CL", { hour: "2-digit", minute: "2-digit" });

    // Encabezado
    doc.setFillColor(...azul); doc.rect(0, 0, W, 30, "F");
    doc.setTextColor(255, 255, 255);
    doc.setFont("helvetica", "bold"); doc.setFontSize(17); doc.text("Conversor CL", M, 14);
    doc.setFont("helvetica", "normal"); doc.setFontSize(10); doc.text("Cálculo de seguro de transporte", M, 21);
    doc.text(`Emitido: ${emitido}`, W - M, 14, { align: "right" });

    let y = 44;
    doc.setTextColor(...tinta); doc.setFont("helvetica", "bold"); doc.setFontSize(16);
    doc.text(pdfTxt(inf.titulo), M, y);

    // Cliente
    y += 10;
    doc.setFontSize(10);
    for (const [k, v] of [["Cliente", inf.cliente || "—"], ["RUT", inf.rut || "—"]]) {
      doc.setFont("helvetica", "bold"); doc.setTextColor(...gris); doc.text(k, M, y);
      doc.setFont("helvetica", "normal"); doc.setTextColor(...tinta); doc.text(pdfTxt(v), M + 22, y);
      y += 6;
    }

    const seccion = (t) => {
      y += 6;
      doc.setFont("helvetica", "bold"); doc.setFontSize(12); doc.setTextColor(...azul); doc.text(t, M, y);
      y += 3; doc.setDrawColor(...azul); doc.setLineWidth(0.5); doc.line(M, y, W - M, y); y += 6;
      doc.setFontSize(10); doc.setTextColor(...tinta);
    };

    // Datos ingresados
    seccion("Datos ingresados");
    for (const [k, v] of inf.datos) {
      doc.setFont("helvetica", "normal"); doc.text(pdfTxt(k), M, y);
      doc.setFont("helvetica", "bold"); doc.text(pdfTxt(v), W - M, y, { align: "right" });
      y += 3; doc.setDrawColor(...linea); doc.setLineWidth(0.2); doc.line(M, y, W - M, y); y += 5;
    }

    // Desglose
    seccion("Desglose del cálculo");
    inf.pasos.forEach(([t, f, v], i) => {
      doc.setFont("helvetica", "bold"); doc.setTextColor(...tinta); doc.text(`${i + 1}. ${pdfTxt(t)}`, M, y);
      doc.text(pdfTxt(v), W - M, y, { align: "right" });
      y += 5;
      doc.setFont("helvetica", "normal"); doc.setTextColor(...gris);
      const lineas = doc.splitTextToSize(pdfTxt(f), ancho - 40);
      doc.text(lineas, M + 5, y);
      y += lineas.length * 4.6 + 3;
    });

    // Alerta
    if (inf.alerta) {
      const lineas = doc.splitTextToSize(pdfTxt(inf.alerta.texto), ancho - 10);
      const h = lineas.length * 4.6 + 8;
      doc.setFillColor(255, 244, 214); doc.roundedRect(M, y, ancho, h, 2, 2, "F");
      doc.setTextColor(110, 72, 0); doc.text(lineas, M + 5, y + 7);
      y += h + 4;
    }

    // Resultado
    if (inf.resultado) {
      y += 2;
      doc.setFillColor(231, 245, 239); doc.setDrawColor(...verde); doc.setLineWidth(0.6);
      doc.roundedRect(M, y, ancho, 26, 2, 2, "FD");
      doc.setTextColor(...verde); doc.setFont("helvetica", "bold"); doc.setFontSize(10);
      doc.text(pdfTxt(inf.resultado.etiqueta.toUpperCase()), M + 6, y + 9);
      doc.setFont("helvetica", "normal"); doc.text(pdfTxt(inf.resultado.nota), M + 6, y + 18);
      doc.setTextColor(...tinta); doc.setFont("helvetica", "bold"); doc.setFontSize(22);
      doc.text(pdfTxt(inf.resultado.valor), W - M - 6, y + 17, { align: "right" });
      y += 34;
    }

    // Notas
    doc.setFont("helvetica", "normal"); doc.setFontSize(9.5); doc.setTextColor(...gris);
    for (const x of inf.extra) {
      const lineas = doc.splitTextToSize(pdfTxt(x), ancho);
      doc.text(lineas, M, y); y += lineas.length * 4.4 + 2;
    }

    // Pie
    doc.setDrawColor(...linea); doc.setLineWidth(0.2); doc.line(M, 280, W - M, 280);
    doc.setFontSize(8.5); doc.setTextColor(...gris);
    doc.text(doc.splitTextToSize("Cálculo referencial. Montos en dólares estadounidenses (USD), redondeados a 2 decimales en cada paso. Recargo de 10 % de la tasa por cada transbordo.", ancho), M, 285);

    const slug = (inf.cliente || "sin-cliente").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "sin-cliente";
    doc.save(`${inf.archivo}_${slug}_${C.hoyLocal()}.pdf`);
  }

  /* ---------- Conectar cada módulo ---------- */

  function modulo({ formId, salidaId, prefijo, reglas, calcular, informe, clave }) {
    const form = document.getElementById(formId);
    const salida = document.getElementById(salidaId);
    const revisarRut = prepararRut(prefijo);
    let actual = null;

    // Recordar tasa, prima mínima y transbordos (nunca datos del cliente).
    try {
      const g = JSON.parse(localStorage.getItem(clave) || "null");
      if (g) for (const k of ["tasa", "minima", "transbordos"]) if (g[k] != null && form.elements[k]) form.elements[k].value = g[k];
    } catch (e) {}

    function actualizar() {
      const { datos, errores, faltan } = validar(form, reglas);
      try {
        localStorage.setItem(clave, JSON.stringify({ tasa: form.elements.tasa.value, minima: form.elements.minima.value, transbordos: form.elements.transbordos.value }));
      } catch (e) {}
      if (errores.length || faltan.length) {
        actual = null;
        salida.innerHTML = htmlPendiente(faltan, errores);
        return;
      }
      actual = informe(datos, calcular(datos));
      salida.innerHTML = htmlInforme(actual);
    }

    form.addEventListener("input", actualizar);
    form.addEventListener("reset", () => setTimeout(() => {
      form.elements.transbordos.value = "0";
      revisarRut();
      actualizar();
    }));

    form.addEventListener("click", (e) => {
      const b = e.target.closest("[data-paso]");
      if (!b) return;
      const input = form.elements.transbordos;
      const n = Math.max(0, Math.min(50, (parseInt(input.value, 10) || 0) + Number(b.dataset.paso)));
      input.value = String(n);
      actualizar();
    });

    salida.addEventListener("click", async (e) => {
      const b = e.target.closest("[data-accion]");
      if (!b || !actual) return;
      const aviso = salida.querySelector(".acciones .estado");
      if (b.dataset.accion === "copiar") {
        try { await navigator.clipboard.writeText(textoInforme(actual)); aviso.textContent = "Desglose copiado."; }
        catch (err) { aviso.textContent = "No se pudo copiar. Selecciona el texto manualmente."; }
      } else {
        const original = b.textContent;
        b.disabled = true; b.textContent = "Generando…";
        try { await generarPdf(actual); aviso.textContent = "PDF descargado."; }
        catch (err) { aviso.textContent = "No se pudo generar el PDF: " + err.message; }
        b.disabled = false; b.textContent = original;
      }
      setTimeout(() => { if (aviso) aviso.textContent = ""; }, 4000);
    });

    // El equivalente en pesos usa el dólar del conversor: se refresca cuando llega.
    document.addEventListener("tasas-actualizadas", actualizar);
    actualizar();
  }

  modulo({
    formId: "f-cert", salidaId: "o-cert", prefijo: "c", reglas: REGLAS_CERT,
    calcular: calcularCertificado, informe: informeCertificado, clave: "cl-transporte-cert"
  });
  modulo({
    formId: "f-merc", salidaId: "o-merc", prefijo: "v", reglas: REGLAS_MERC,
    calcular: calcularMercancia, informe: informeMercancia, clave: "cl-transporte-merc"
  });

  // Para pruebas automáticas
  window.ConvCL.transporte = { calcularCertificado, calcularMercancia, r2, rutValido };
}
