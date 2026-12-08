/**
 * Funciones puras de validación y fechas para respaldos de Zumarket.
 * Sin DOM ni IndexedDB para poder probarse en Node.
 */

import { esFotoValida } from "./fotos.js";

/**
 * Valida la estructura de un objeto de respaldo de Zumarket.
 * No modifica el objeto recibido: si hay fotos dañadas, las descarta en `datos`,
 * que es la copia limpia que debe importarse.
 * @param {unknown} obj
 * @param {number} versionActual
 * @returns {{ ok: boolean, error: string|null, resumen: { productos: number, ventas: number, movimientos?: number, compras?: number }, datos?: object }}
 */
export function validarRespaldo(obj, versionActual = 3) {
  const vacio = { productos: 0, ventas: 0 };

  if (!obj || typeof obj !== "object" || Array.isArray(obj)) {
    return { ok: false, error: "El archivo no es un respaldo válido de Zumarket.", resumen: vacio };
  }

  if (obj.app !== "Zumarket") {
    return { ok: false, error: "Este archivo no pertenece a Zumarket.", resumen: vacio };
  }

  if (!Number.isInteger(obj.versionEsquema) || obj.versionEsquema < 1) {
    return { ok: false, error: "El número de versión del respaldo no es válido.", resumen: vacio };
  }

  if (obj.versionEsquema > versionActual) {
    return {
      ok: false,
      error: "Este respaldo es de una versión más nueva de Zumarket. Actualiza la app antes de recuperarlo.",
      resumen: vacio
    };
  }

  const tablas = obj.tablas;
  if (!tablas || typeof tablas !== "object" || Array.isArray(tablas)) {
    return { ok: false, error: "El respaldo no contiene las tablas de datos.", resumen: vacio };
  }

  if (!Array.isArray(tablas.productos)) {
    return { ok: false, error: "La lista de productos del respaldo está dañada.", resumen: vacio };
  }

  if (!Array.isArray(tablas.ventas)) {
    return { ok: false, error: "La lista de ventas del respaldo está dañada.", resumen: vacio };
  }

  if (tablas.movimientos !== undefined && !Array.isArray(tablas.movimientos)) {
    return { ok: false, error: "La lista de movimientos del respaldo está dañada.", resumen: vacio };
  }

  if (tablas.compras !== undefined && !Array.isArray(tablas.compras)) {
    return { ok: false, error: "La lista de compras del respaldo está dañada.", resumen: vacio };
  }

  if (tablas.ajustes !== undefined && !Array.isArray(tablas.ajustes)) {
    return { ok: false, error: "La configuración del respaldo está dañada.", resumen: vacio };
  }

  const productosLimpios = [];
  for (const prod of tablas.productos) {
    if (
      !prod ||
      typeof prod !== "object" ||
      typeof prod.id !== "string" ||
      prod.id.trim().length === 0 ||
      typeof prod.nombre !== "string"
    ) {
      return {
        ok: false,
        error: "Uno de los productos del respaldo no es válido (le falta identificador o nombre).",
        resumen: vacio
      };
    }
    const campoMalo = campoNumericoInvalido(prod);
    if (campoMalo) {
      return {
        ok: false,
        error: `El producto «${prod.nombre}» del respaldo tiene un número dañado (${campoMalo}).`,
        resumen: vacio
      };
    }
    if (prod.foto !== undefined && prod.foto !== null && !esFotoValida(prod.foto)) {
      // Se descarta la foto en una copia: el respaldo recibido no se modifica.
      const { foto, ...sinFoto } = prod;
      productosLimpios.push(sinFoto);
    } else {
      productosLimpios.push(prod);
    }
  }

  for (const venta of tablas.ventas) {
    if (
      !venta ||
      typeof venta !== "object" ||
      typeof venta.id !== "string" ||
      venta.id.trim().length === 0 ||
      !Array.isArray(venta.items)
    ) {
      return {
        ok: false,
        error: "Una de las ventas del respaldo no es válida.",
        resumen: vacio
      };
    }
    const montoMalo = montoInvalido(venta, MONTOS_VENTA);
    if (montoMalo) {
      return {
        ok: false,
        error: `La venta «${venta.id}» del respaldo tiene un monto dañado (${montoMalo}).`,
        resumen: vacio
      };
    }
    for (const item of venta.items) {
      if (!item || typeof item !== "object") {
        return {
          ok: false,
          error: "Una de las ventas del respaldo no es válida (tiene un ítem dañado).",
          resumen: vacio
        };
      }
      const itemMalo = montoInvalido(item, MONTOS_ITEM_VENTA);
      if (itemMalo) {
        return {
          ok: false,
          error: `Una línea de la venta «${venta.id}» del respaldo tiene un monto dañado (${itemMalo}).`,
          resumen: vacio
        };
      }
    }
  }

  if (Array.isArray(tablas.movimientos)) {
    for (const mov of tablas.movimientos) {
      if (
        !mov ||
        typeof mov !== "object" ||
        typeof mov.id !== "string" ||
        mov.id.trim().length === 0 ||
        typeof mov.productoId !== "string" ||
        mov.productoId.trim().length === 0
      ) {
        return {
          ok: false,
          error: "Uno de los movimientos del respaldo no es válido.",
          resumen: vacio
        };
      }
    }
  }

  if (Array.isArray(tablas.compras)) {
    for (const comp of tablas.compras) {
      if (
        !comp ||
        typeof comp !== "object" ||
        typeof comp.id !== "string" ||
        comp.id.trim().length === 0 ||
        !Array.isArray(comp.lineas)
      ) {
        return {
          ok: false,
          error: "Una de las compras del respaldo no es válida.",
          resumen: vacio
        };
      }
      const montoMalo = montoInvalido(comp, MONTOS_COMPRA);
      if (montoMalo) {
        return {
          ok: false,
          error: `La compra «${comp.id}» del respaldo tiene un monto dañado (${montoMalo}).`,
          resumen: vacio
        };
      }
      for (const linea of comp.lineas) {
        if (!linea || typeof linea !== "object") {
          return {
            ok: false,
            error: "Una de las compras del respaldo no es válida (tiene una línea dañada).",
            resumen: vacio
          };
        }
        const lineaMala = montoInvalido(linea, MONTOS_LINEA_COMPRA);
        if (lineaMala) {
          return {
            ok: false,
            error: `Una línea de la compra «${comp.id}» del respaldo tiene un monto dañado (${lineaMala}).`,
            resumen: vacio
          };
        }
      }
    }
  }

  if (Array.isArray(tablas.ajustes)) {
    for (const ajuste of tablas.ajustes) {
      if (
        !ajuste ||
        typeof ajuste !== "object" ||
        Array.isArray(ajuste) ||
        typeof ajuste.clave !== "string" ||
        ajuste.clave.trim().length === 0
      ) {
        return {
          ok: false,
          error: "La configuración del respaldo está dañada (un ajuste no tiene clave).",
          resumen: vacio
        };
      }
    }
  }

  const resumen = {
    productos: tablas.productos.length,
    ventas: tablas.ventas.length
  };
  if (Array.isArray(tablas.movimientos)) {
    resumen.movimientos = tablas.movimientos.length;
  }
  if (Array.isArray(tablas.compras)) {
    resumen.compras = tablas.compras.length;
  }

  return {
    ok: true,
    error: null,
    resumen,
    datos: { ...obj, tablas: { ...tablas, productos: productosLimpios } }
  };
}

/**
 * Reconstruye los identificadores de producto de una compra a partir de sus líneas, sin duplicados.
 * @param {Array<{ productoId?: string }>} lineas
 * @returns {string[]}
 */
export function productoIdsDesdeLineas(lineas) {
  const ids = [];
  if (!Array.isArray(lineas)) return ids;
  for (const linea of lineas) {
    const id = linea?.productoId;
    if (typeof id !== "string" || id.trim().length === 0) continue;
    if (!ids.includes(id)) ids.push(id);
  }
  return ids;
}

// Montos que pueden faltar (o ser null), pero si vienen deben ser números reales no negativos.
const MONTOS_VENTA = [
  { campo: "total", nombre: "total" },
  { campo: "costoTotal", nombre: "costo total" },
  { campo: "montoPagado", nombre: "monto pagado" },
  { campo: "vuelto", nombre: "vuelto" }
];

const MONTOS_ITEM_VENTA = [
  { campo: "cantidad", nombre: "cantidad" },
  { campo: "precioUnitario", nombre: "precio unitario" },
  { campo: "subtotal", nombre: "subtotal" }
];

const MONTOS_COMPRA = [
  { campo: "total", nombre: "total" },
  { campo: "totalProductos", nombre: "total de productos" },
  { campo: "flete", nombre: "envío" }
];

const MONTOS_LINEA_COMPRA = [
  { campo: "bultos", nombre: "cantidad de bultos" },
  { campo: "unidadesPorBulto", nombre: "unidades por bulto" },
  { campo: "precioBulto", nombre: "precio por bulto" },
  { campo: "fletePorUnidad", nombre: "envío por unidad" },
  { campo: "nuevoPrecioVenta", nombre: "precio de venta nuevo" }
];

/**
 * Devuelve el nombre del primer monto inválido (no numérico o negativo), o null si todos están bien.
 * @param {object} obj
 * @param {Array<{ campo: string, nombre: string }>} campos
 * @returns {string|null}
 */
function montoInvalido(obj, campos) {
  for (const { campo, nombre } of campos) {
    const valor = obj[campo];
    if (valor === undefined || valor === null) continue;
    if (typeof valor !== "number" || !Number.isFinite(valor) || valor < 0) return nombre;
  }
  return null;
}

// Campos numéricos del producto: pueden faltar (o ser null), pero si vienen deben ser números reales.
const NUMEROS_PRODUCTO = [
  { campo: "stock", nombre: "stock", min: -Infinity },
  { campo: "stockMinimo", nombre: "stock mínimo", min: 0 },
  { campo: "compraPrecio", nombre: "precio de compra", min: 0 },
  { campo: "ventaPrecio", nombre: "precio de venta", min: 0 },
  { campo: "unidadesPorCompra", nombre: "unidades por compra", min: Number.MIN_VALUE }
];

/**
 * Devuelve el nombre del primer campo numérico inválido del producto, o null si todos están bien.
 * @param {object} prod
 * @returns {string|null}
 */
function campoNumericoInvalido(prod) {
  for (const { campo, nombre, min } of NUMEROS_PRODUCTO) {
    const valor = prod[campo];
    if (valor === undefined || valor === null) continue;
    if (typeof valor !== "number" || !Number.isFinite(valor) || valor < min) return nombre;
  }
  return null;
}

/**
 * Calcula cuántos días completos han pasado desde una fecha ISO.
 * @param {string|null|undefined} fechaISO
 * @param {Date} ahora
 * @returns {number|null}
 */
export function diasDesde(fechaISO, ahora = new Date()) {
  if (!fechaISO) return null;
  const fecha = new Date(fechaISO);
  const ms = fecha.getTime();
  if (!Number.isFinite(ms)) return null;
  const diffMs = Math.max(0, ahora.getTime() - ms);
  return Math.floor(diffMs / (1000 * 60 * 60 * 24));
}

/**
 * Genera el nombre del archivo de respaldo previo a importar.
 * Formato: zumarket-copia-antes-de-importar-AAAA-MM-DD-HHMM.json
 * @param {Date} fecha
 * @returns {string}
 */
export function nombreArchivoCopiaPreImportar(fecha = new Date()) {
  const y = fecha.getFullYear();
  const m = String(fecha.getMonth() + 1).padStart(2, "0");
  const d = String(fecha.getDate()).padStart(2, "0");
  const hh = String(fecha.getHours()).padStart(2, "0");
  const mm = String(fecha.getMinutes()).padStart(2, "0");
  return `zumarket-copia-antes-de-importar-${y}-${m}-${d}-${hh}${mm}.json`;
}
