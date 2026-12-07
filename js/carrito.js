import { parsearCantidad, parsearPesos, subtotalLinea } from "./precios.js";

const CLAVE_CARRITO = "zumarket-carrito";

/**
 * Devuelve la cantidad actual de un producto en el carrito (0 si no está).
 * @param {Array<{ producto: object, cantidad: number }>} lineas
 * @param {string} productoId
 * @returns {number}
 */
export function cantidadEnCarrito(lineas, productoId) {
  if (!Array.isArray(lineas) || !productoId) return 0;
  const linea = lineas.find((item) => item?.producto?.id === productoId);
  return linea ? Number(linea.cantidad) || 0 : 0;
}

/**
 * Agrega una cantidad de producto al carrito o suma a la línea existente sin duplicarla.
 * Devuelve un nuevo arreglo de líneas sin mutar el recibido.
 * @param {Array<{ producto: object, cantidad: number, precioUsado?: number|null }>} lineas
 * @param {object} producto
 * @param {number|string} cantidad
 * @param {number|null} [precioUsado]
 * @returns {Array<{ producto: object, cantidad: number, precioUsado?: number|null }>}
 */
export function agregarLineaCarrito(lineas, producto, cantidad, precioUsado = null) {
  const base = Array.isArray(lineas) ? lineas.map((l) => ({ ...l })) : [];
  if (!producto || !producto.id) return base;

  const cant = parsearCantidad(cantidad);
  if (cant === null || !Number.isFinite(cant) || cant <= 0) return base;
  if (producto.formaVenta !== "kilo" && !Number.isInteger(cant)) return base;

  const idx = base.findIndex((item) => item?.producto?.id === producto.id);
  if (idx >= 0) {
    const existente = base[idx];
    const nuevaCant = parsearCantidad((Number(existente.cantidad) || 0) + cant);
    base[idx] = {
      producto,
      cantidad: nuevaCant,
      precioUsado: precioUsado !== null && precioUsado !== undefined ? precioUsado : (existente.precioUsado ?? null)
    };
  } else {
    base.push({
      producto,
      cantidad: cant,
      precioUsado: precioUsado !== null && precioUsado !== undefined ? precioUsado : null
    });
  }
  return base;
}

/**
 * Resta una cantidad de un producto del carrito (para «Deshacer» un agregado).
 * Si la línea llega a 0 o menos, se quita. Devuelve un nuevo arreglo sin mutar el recibido.
 * @param {Array<{ producto: object, cantidad: number, precioUsado?: number|null }>} lineas
 * @param {string} productoId
 * @param {number|string} cantidad
 */
export function restarLineaCarrito(lineas, productoId, cantidad) {
  const base = Array.isArray(lineas) ? lineas.map((l) => ({ ...l })) : [];
  const cant = parsearCantidad(cantidad);
  if (!productoId || cant === null || !Number.isFinite(cant) || cant <= 0) return base;
  const idx = base.findIndex((item) => item?.producto?.id === productoId);
  if (idx < 0) return base;
  const restante = parsearCantidad((Number(base[idx].cantidad) || 0) - cant);
  if (restante === null || restante <= 0) {
    base.splice(idx, 1);
  } else {
    base[idx].cantidad = restante;
  }
  return base;
}

/**
 * Calcula la cantidad de productos distintos y el total en pesos del carrito.
 * @param {Array<{ producto: object, cantidad: number }>} lineas
 * @returns {{ cantidadProductos: number, total: number }}
 */
export function resumenCarrito(lineas) {
  if (!Array.isArray(lineas) || lineas.length === 0) {
    return { cantidadProductos: 0, total: 0 };
  }
  let total = 0;
  for (const linea of lineas) {
    if (!linea?.producto) continue;
    total += subtotalLinea(linea.producto, linea.cantidad);
  }
  return {
    cantidadProductos: lineas.length,
    total
  };
}

/**
 * Guarda el carrito en localStorage (productoId, cantidad y precioUsado si se ingresó a mano).
 * @param {Array<{ producto: object, cantidad: number, precioUsado?: number|null }>} carrito
 */
export function guardarCarrito(carrito) {
  try {
    if (!Array.isArray(carrito) || carrito.length === 0) {
      localStorage.removeItem(CLAVE_CARRITO);
      return;
    }
    const datos = carrito.map((linea) => {
      const registro = {
        productoId: linea.producto.id,
        cantidad: linea.cantidad
      };
      if (linea.precioUsado !== null && linea.precioUsado !== undefined) {
        registro.precioUsado = linea.precioUsado;
      }
      return registro;
    });
    localStorage.setItem(CLAVE_CARRITO, JSON.stringify(datos));
  } catch {
    // Si localStorage no está disponible, el carrito sigue funcionando en memoria.
  }
}

/**
 * Vacía el carrito guardado en localStorage.
 */
export function limpiarCarritoGuardado() {
  try {
    localStorage.removeItem(CLAVE_CARRITO);
  } catch {
    // Ignorar si localStorage falla.
  }
}

/**
 * Restaura el carrito desde localStorage releyendo los productos actuales de la base.
 * @param {Array<object>} productosDisponibles
 * @returns {{ lineas: Array<{ producto: object, cantidad: number, precioUsado?: number|null }>, quitados: number }}
 */
export function restaurarCarrito(productosDisponibles) {
  let crudo = null;
  try {
    crudo = localStorage.getItem(CLAVE_CARRITO);
  } catch {
    return { lineas: [], quitados: 0 };
  }
  if (!crudo) return { lineas: [], quitados: 0 };

  let lista;
  try {
    lista = JSON.parse(crudo);
  } catch {
    limpiarCarritoGuardado();
    return { lineas: [], quitados: 0 };
  }
  if (!Array.isArray(lista)) {
    limpiarCarritoGuardado();
    return { lineas: [], quitados: 0 };
  }

  const porId = new Map(productosDisponibles.map((p) => [p.id, p]));
  const lineas = [];
  let quitados = 0;

  for (const item of lista) {
    const prod = porId.get(item?.productoId);
    const cant = parsearCantidad(item?.cantidad);
    if (!prod || cant === null || !Number.isFinite(cant) || cant <= 0) {
      quitados++;
      continue;
    }
    if (prod.formaVenta !== "kilo" && !Number.isInteger(cant)) {
      quitados++;
      continue;
    }

    let productoLinea = prod;
    let precioUsado = null;

    if (prod.ventaPrecio === null || prod.ventaPrecio === undefined) {
      const pManual = parsearPesos(item?.precioUsado);
      if (pManual === null || !Number.isFinite(pManual) || pManual <= 0) {
        quitados++;
        continue;
      }
      precioUsado = pManual;
      productoLinea = { ...prod, ventaPrecio: pManual, precioProvisorio: false };
    } else if (item?.precioUsado !== undefined && item?.precioUsado !== null) {
      const pManual = parsearPesos(item.precioUsado);
      if (pManual !== null && Number.isFinite(pManual) && pManual > 0) {
        precioUsado = pManual;
        productoLinea = { ...prod, ventaPrecio: pManual, precioProvisorio: false };
      }
    }

    lineas.push({ producto: productoLinea, cantidad: cant, precioUsado });
  }

  if (quitados > 0) {
    guardarCarrito(lineas);
  }

  return { lineas, quitados };
}
