/**
 * Cálculos puros de la sección Resumen de Zumarket (sin DOM ni IndexedDB).
 * Los períodos usan la hora local del dispositivo y los montos van en pesos chilenos (enteros).
 */

import { costoUnitarioVenta, redondearCantidad, resumenGananciaVentas } from "./precios.js";

const MESES = [
  "enero",
  "febrero",
  "marzo",
  "abril",
  "mayo",
  "junio",
  "julio",
  "agosto",
  "septiembre",
  "octubre",
  "noviembre",
  "diciembre"
];

const MESES_CORTOS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sept", "oct", "nov", "dic"];
const DIAS_CORTOS = ["Lu", "Ma", "Mi", "Ju", "Vi", "Sá", "Do"];

const MS_DIA = 24 * 60 * 60 * 1000;

function capitalizar(texto) {
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

function esFechaValida(valor) {
  return valor instanceof Date && Number.isFinite(valor.getTime());
}

function inicioDelDia(fecha) {
  return new Date(fecha.getFullYear(), fecha.getMonth(), fecha.getDate(), 0, 0, 0, 0);
}

function finDelDia(fecha) {
  return new Date(fecha.getFullYear(), fecha.getMonth(), fecha.getDate(), 23, 59, 59, 999);
}

/** Número de día local, sin errores en los cambios de hora. */
function numeroDeDia(fecha) {
  return Math.round(Date.UTC(fecha.getFullYear(), fecha.getMonth(), fecha.getDate()) / MS_DIA);
}

function textoDiaCorto(fecha, referencia, forzarAnio = false) {
  const base = `${fecha.getDate()} ${MESES_CORTOS[fecha.getMonth()]}`;
  return forzarAnio || fecha.getFullYear() !== referencia.getFullYear() ? `${base} ${fecha.getFullYear()}` : base;
}

function textoRangoSemana(lunes, domingo, referencia) {
  const mismoMes = lunes.getMonth() === domingo.getMonth() && lunes.getFullYear() === domingo.getFullYear();
  if (mismoMes) {
    const anio = lunes.getFullYear() === referencia.getFullYear() ? "" : ` ${lunes.getFullYear()}`;
    return `${lunes.getDate()}–${domingo.getDate()} ${MESES_CORTOS[lunes.getMonth()]}${anio}`;
  }
  const cruzaAnio = lunes.getFullYear() !== domingo.getFullYear();
  return `${textoDiaCorto(lunes, referencia, cruzaAnio)}–${textoDiaCorto(domingo, referencia, cruzaAnio)}`;
}

function ventasValidas(ventas) {
  return (Array.isArray(ventas) ? ventas : []).filter((v) => v && !v.anulada);
}

/**
 * Calcula el rango de un período y su etiqueta para mostrar.
 * "dia" va de las 00:00 a las 23:59:59.999 locales; "semana" de lunes a domingo;
 * "mes" es el mes calendario completo.
 * @param {"dia"|"semana"|"mes"} tipo
 * @param {Date} [fechaReferencia] Fecha del período actual (por defecto, hoy).
 * @param {number} [desplazamiento] Entero <= 0: -1 es el período anterior y así.
 * @returns {{ desde: Date, hasta: Date, etiqueta: string }}
 */
export function rangoPeriodo(tipo, fechaReferencia = new Date(), desplazamiento = 0) {
  const referencia = esFechaValida(fechaReferencia) ? fechaReferencia : new Date();
  const pedido = Number(desplazamiento);
  const atras = Number.isFinite(pedido) ? Math.min(0, Math.trunc(pedido)) : 0;

  if (tipo === "semana") {
    const diasDesdeLunes = (referencia.getDay() + 6) % 7; // 0 = lunes
    const lunes = new Date(
      referencia.getFullYear(),
      referencia.getMonth(),
      referencia.getDate() - diasDesdeLunes + atras * 7,
      0,
      0,
      0,
      0
    );
    const domingo = new Date(lunes.getFullYear(), lunes.getMonth(), lunes.getDate() + 6, 23, 59, 59, 999);
    let etiqueta;
    if (atras === 0) etiqueta = "Esta semana";
    else if (atras === -1) etiqueta = "Semana pasada";
    else etiqueta = textoRangoSemana(lunes, domingo, referencia);
    return { desde: lunes, hasta: domingo, etiqueta };
  }

  if (tipo === "mes") {
    const primero = new Date(referencia.getFullYear(), referencia.getMonth() + atras, 1, 0, 0, 0, 0);
    const ultimo = new Date(primero.getFullYear(), primero.getMonth() + 1, 0, 23, 59, 59, 999);
    return {
      desde: primero,
      hasta: ultimo,
      etiqueta: `${capitalizar(MESES[primero.getMonth()])} ${primero.getFullYear()}`
    };
  }

  // "dia" y cualquier valor desconocido: un solo día.
  const dia = new Date(
    referencia.getFullYear(),
    referencia.getMonth(),
    referencia.getDate() + atras,
    0,
    0,
    0,
    0
  );
  let etiqueta;
  if (atras === 0) etiqueta = "Hoy";
  else if (atras === -1) etiqueta = "Ayer";
  else etiqueta = textoDiaCorto(dia, referencia);
  return { desde: dia, hasta: finDelDia(dia), etiqueta };
}

/**
 * Totales de un período. Las ventas anuladas no cuentan.
 * La ganancia es null cuando ninguna venta del período tiene costo anotado.
 * @param {Array<object>} ventas
 * @returns {{ vendido: number, ganancia: number|null, sinCosto: number, cantidadVentas: number, ticketPromedio: number }}
 */
export function resumenPeriodo(ventas) {
  const lista = ventasValidas(ventas);
  let vendido = 0;
  for (const venta of lista) {
    vendido += Number(venta.total) || 0;
  }
  const { ganancia, sinCosto } = resumenGananciaVentas(lista);
  const cantidadVentas = lista.length;
  return {
    vendido: Math.round(vendido),
    ganancia,
    sinCosto,
    cantidadVentas,
    ticketPromedio: cantidadVentas > 0 ? Math.round(vendido / cantidadVentas) : 0
  };
}

/**
 * Variación porcentual entre dos valores, redondeada al entero.
 * Devuelve null si no hay dato anterior (anterior = 0 o inválido).
 * @param {number} actual
 * @param {number} anterior
 * @returns {number|null}
 */
export function variacionPorcentual(actual, anterior) {
  if (actual === null || actual === undefined || actual === "" || anterior === null || anterior === undefined || anterior === "") {
    return null;
  }
  const valorActual = Number(actual);
  const valorAnterior = Number(anterior);
  if (!Number.isFinite(valorActual) || !Number.isFinite(valorAnterior) || valorAnterior === 0) {
    return null;
  }
  return Math.round(((valorActual - valorAnterior) / Math.abs(valorAnterior)) * 100);
}

/**
 * Ventas agrupadas en tramos para el gráfico de barras. Las anuladas no cuentan.
 * - "dia": una barra por hora, solo desde la primera hasta la última hora con ventas.
 * - "semana": 7 barras, de lunes a domingo (etiquetas "Lu"…"Do").
 * - "mes": una barra por cada día del mes (etiquetas "1", "2"…).
 * @param {Array<object>} ventas
 * @param {"dia"|"semana"|"mes"} tipo
 * @param {Date} desde Inicio del período (el día que se usa como referencia).
 * @returns {Array<{ etiqueta: string, total: number }>}
 */
export function ventasPorTramo(ventas, tipo, desde) {
  const lista = ventasValidas(ventas).filter((v) => v.fecha && Number.isFinite(new Date(v.fecha).getTime()));
  const inicio = esFechaValida(desde) ? inicioDelDia(desde) : inicioDelDia(new Date());

  if (tipo === "semana") {
    const tramos = DIAS_CORTOS.map((etiqueta) => ({ etiqueta, total: 0 }));
    const primerDia = numeroDeDia(inicio);
    for (const venta of lista) {
      const indice = numeroDeDia(new Date(venta.fecha)) - primerDia;
      if (indice >= 0 && indice < 7) tramos[indice].total += Number(venta.total) || 0;
    }
    return tramos;
  }

  if (tipo === "mes") {
    const cantidadDias = new Date(inicio.getFullYear(), inicio.getMonth() + 1, 0).getDate();
    const tramos = [];
    for (let dia = 1; dia <= cantidadDias; dia += 1) {
      tramos.push({ etiqueta: String(dia), total: 0 });
    }
    const primerDia = numeroDeDia(inicio);
    for (const venta of lista) {
      const indice = numeroDeDia(new Date(venta.fecha)) - primerDia;
      if (indice >= 0 && indice < cantidadDias) tramos[indice].total += Number(venta.total) || 0;
    }
    return tramos;
  }

  // "dia": 24 horas, recortadas a la primera y la última con ventas.
  const totalesHora = new Array(24).fill(0);
  const conVentas = new Array(24).fill(false);
  const diaBuscado = numeroDeDia(inicio);
  for (const venta of lista) {
    const fecha = new Date(venta.fecha);
    if (numeroDeDia(fecha) !== diaBuscado) continue;
    const hora = fecha.getHours();
    totalesHora[hora] += Number(venta.total) || 0;
    conVentas[hora] = true;
  }

  const primera = conVentas.indexOf(true);
  if (primera === -1) return [];
  let ultima = 23;
  while (ultima >= 0 && !conVentas[ultima]) ultima -= 1;

  const tramos = [];
  for (let hora = primera; hora <= ultima; hora += 1) {
    tramos.push({ etiqueta: String(hora), total: totalesHora[hora] });
  }
  return tramos;
}

function compararNombres(a, b) {
  return String(a || "").localeCompare(String(b || ""), "es", { sensitivity: "base" });
}

/**
 * Ranking de productos vendidos en el período. Las ventas anuladas no cuentan.
 * Agrupa por productoId y acumula cantidad, monto vendido y ganancia (solo líneas con costo).
 * Con criterio "ganancia", los productos sin costo anotado quedan al final con ganancia null.
 * @param {Array<object>} ventas
 * @param {"unidades"|"plata"|"ganancia"} [criterio]
 * @param {number} [limite]
 * @returns {Array<{ productoId: string, nombre: string, cantidad: number, vendido: number, ganancia: number|null }>}
 */
export function rankingProductos(ventas, criterio = "unidades", limite = 10) {
  const mapa = new Map();

  for (const venta of ventasValidas(ventas)) {
    const items = Array.isArray(venta.items) ? venta.items : [];
    for (const item of items) {
      if (!item) continue;
      const nombre = String(item.nombre || "").trim();
      const clave = item.productoId || `nombre:${nombre || "?"}`;
      let fila = mapa.get(clave);
      if (!fila) {
        fila = {
          productoId: item.productoId || clave,
          nombre: "",
          cantidad: 0,
          vendido: 0,
          gananciaExacta: 0,
          conCosto: false
        };
        mapa.set(clave, fila);
      }
      if (nombre) fila.nombre = nombre;

      const cantidad = Number(item.cantidad) || 0;
      const subtotal =
        item.subtotal !== undefined && item.subtotal !== null
          ? Number(item.subtotal) || 0
          : Math.round((Number(item.precioUnitario) || 0) * cantidad);
      const costo = Number(item.costoUnitario) || 0;

      fila.cantidad += cantidad;
      fila.vendido += subtotal;
      if (costo > 0) {
        fila.conCosto = true;
        fila.gananciaExacta += subtotal - costo * cantidad;
      }
    }
  }

  const filas = [...mapa.values()].map((fila) => ({
    productoId: fila.productoId,
    nombre: fila.nombre,
    cantidad: redondearCantidad(fila.cantidad),
    vendido: Math.round(fila.vendido),
    ganancia: fila.conCosto ? Math.round(fila.gananciaExacta) : null
  }));

  filas.sort((a, b) => {
    let diferencia = 0;
    if (criterio === "ganancia") {
      if (a.ganancia === null && b.ganancia !== null) return 1;
      if (a.ganancia !== null && b.ganancia === null) return -1;
      diferencia = (b.ganancia ?? 0) - (a.ganancia ?? 0);
    } else if (criterio === "plata") {
      diferencia = b.vendido - a.vendido;
    } else {
      diferencia = b.cantidad - a.cantidad;
    }
    if (diferencia !== 0) return diferencia;
    if (b.vendido !== a.vendido) return b.vendido - a.vendido;
    if (b.cantidad !== a.cantidad) return b.cantidad - a.cantidad;
    return compararNombres(a.nombre, b.nombre);
  });

  const maximo = Number.isFinite(Number(limite)) && Number(limite) > 0 ? Math.trunc(Number(limite)) : 10;
  return filas.slice(0, maximo);
}

function esProductoDeVenta(producto) {
  if (!producto) return false;
  if (producto.activo === false || producto.archivado === true) return false;
  return producto.tipo === undefined || producto.tipo === "venta";
}

/**
 * Valor del stock en bodega, ignorando productos sin stock, inactivos, archivados
 * y los que no son de venta (insumos). "sinCosto" cuenta productos con stock sin costo anotado.
 * @param {Array<object>} productos
 * @returns {{ alCosto: number, alPrecio: number, unidades: number, sinCosto: number }}
 */
export function valorBodega(productos) {
  let costoExacto = 0;
  let precioExacto = 0;
  let unidades = 0;
  let sinCosto = 0;

  for (const producto of Array.isArray(productos) ? productos : []) {
    if (!esProductoDeVenta(producto)) continue;
    const stock = redondearCantidad(producto.stock);
    if (stock <= 0) continue;

    const costo = costoUnitarioVenta(producto);
    if (costo > 0) costoExacto += costo * stock;
    else sinCosto += 1;

    const venta = Number(producto.ventaPrecio);
    if (
      producto.ventaPrecio !== null &&
      producto.ventaPrecio !== undefined &&
      producto.ventaPrecio !== "" &&
      Number.isFinite(venta)
    ) {
      precioExacto += venta * stock;
    }

    unidades += stock;
  }

  return {
    alCosto: Math.round(costoExacto),
    alPrecio: Math.round(precioExacto),
    unidades: redondearCantidad(unidades),
    sinCosto
  };
}

/**
 * Productos de venta con stock que no aparecieron en ninguna venta de los últimos `dias`.
 * Las ventas anuladas no cuentan como movimiento.
 * @param {Array<object>} productos
 * @param {Array<object>} ventas
 * @param {number} [dias]
 * @param {Date} [ahora] Fecha de referencia (para pruebas con fecha fija).
 * @returns {Array<object>}
 */
export function productosSinMovimiento(productos, ventas, dias = 30, ahora = new Date()) {
  const cantidadDias = Number.isFinite(Number(dias)) && Number(dias) > 0 ? Math.trunc(Number(dias)) : 30;
  const referencia = esFechaValida(ahora) ? ahora : new Date();
  const corte = referencia.getTime() - cantidadDias * MS_DIA;

  const vendidos = new Set();
  for (const venta of ventasValidas(ventas)) {
    const momento = new Date(venta.fecha).getTime();
    if (!Number.isFinite(momento) || momento < corte || momento > referencia.getTime()) continue;
    for (const item of Array.isArray(venta.items) ? venta.items : []) {
      if (item?.productoId) vendidos.add(item.productoId);
    }
  }

  return (Array.isArray(productos) ? productos : [])
    .filter((producto) => esProductoDeVenta(producto))
    .filter((producto) => redondearCantidad(producto.stock) > 0 && !vendidos.has(producto.id))
    .sort((a, b) => compararNombres(a.nombre, b.nombre));
}
