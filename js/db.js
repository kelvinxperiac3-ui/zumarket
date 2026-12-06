/**
 * Capa única de acceso a IndexedDB para Zumarket.
 * Ningún otro archivo debe usar indexedDB directamente.
 */

import {
  costoUnitarioVenta,
  fletePorUnidad as calcularFletePorUnidad,
  productoDespuesDeCompra,
  repartirFlete
} from "./precios.js";
import { validarRespaldo } from "./respaldo.js";

const NOMBRE_DB = "zumarket-db";
export const VERSION_ESQUEMA = 3;

let dbInstancia = null;
let promesaApertura = null;

/**
 * Ejecuta migraciones del esquema entre versiones sin perder datos.
 * @param {IDBDatabase} db
 * @param {number} versionAnterior
 * @param {IDBTransaction} tx
 */
function migrar(db, versionAnterior, tx) {
  if (versionAnterior < 1) {
    if (!db.objectStoreNames.contains("productos")) {
      db.createObjectStore("productos", { keyPath: "id" });
    }
    if (!db.objectStoreNames.contains("ventas")) {
      db.createObjectStore("ventas", { keyPath: "id" });
    }
    if (!db.objectStoreNames.contains("ajustes")) {
      db.createObjectStore("ajustes", { keyPath: "clave" });
    }
  }
  if (versionAnterior < 2) {
    if (db.objectStoreNames.contains("ventas")) {
      const stVentas = tx.objectStore("ventas");
      if (!stVentas.indexNames.contains("fecha")) {
        stVentas.createIndex("fecha", "fecha", { unique: false });
      }
    }
    if (!db.objectStoreNames.contains("movimientos")) {
      const stMovs = db.createObjectStore("movimientos", { keyPath: "id" });
      stMovs.createIndex("productoId", "productoId", { unique: false });
      stMovs.createIndex("fecha", "fecha", { unique: false });
    } else {
      const stMovs = tx.objectStore("movimientos");
      if (!stMovs.indexNames.contains("productoId")) {
        stMovs.createIndex("productoId", "productoId", { unique: false });
      }
      if (!stMovs.indexNames.contains("fecha")) {
        stMovs.createIndex("fecha", "fecha", { unique: false });
      }
    }
  }
  if (versionAnterior < 3) {
    if (!db.objectStoreNames.contains("compras")) {
      const stCompras = db.createObjectStore("compras", { keyPath: "id" });
      stCompras.createIndex("fecha", "fecha", { unique: false });
      stCompras.createIndex("productoIds", "productoIds", { unique: false, multiEntry: true });
    } else {
      const stCompras = tx.objectStore("compras");
      if (!stCompras.indexNames.contains("fecha")) {
        stCompras.createIndex("fecha", "fecha", { unique: false });
      }
      if (!stCompras.indexNames.contains("productoIds")) {
        stCompras.createIndex("productoIds", "productoIds", { unique: false, multiEntry: true });
      }
    }
  }
}

/**
 * Abre o reutiliza la conexión a IndexedDB.
 * @returns {Promise<IDBDatabase>}
 */
export function abrirDB() {
  if (dbInstancia) return Promise.resolve(dbInstancia);
  if (promesaApertura) return promesaApertura;

  promesaApertura = new Promise((resolve, reject) => {
    const req = indexedDB.open(NOMBRE_DB, VERSION_ESQUEMA);

    req.onupgradeneeded = (evento) => {
      migrar(req.result, evento.oldVersion, req.transaction);
    };

    req.onsuccess = () => {
      dbInstancia = req.result;
      dbInstancia.onversionchange = () => {
        dbInstancia.close();
        dbInstancia = null;
      };
      dbInstancia.onclose = () => {
        dbInstancia = null;
      };
      promesaApertura = null;
      resolve(dbInstancia);
    };

    req.onerror = () => {
      promesaApertura = null;
      reject(req.error || new Error("No se pudo abrir la base de datos"));
    };

    req.onblocked = () => {
      promesaApertura = null;
      reject(new Error("La base de datos está bloqueada por otra pestaña. Ciérrala y vuelve a intentar."));
    };
  });

  return promesaApertura;
}

function peticionAPromesa(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/**
 * Ejecuta varias operaciones en una sola transacción y resuelve solo en tx.oncomplete.
 * @param {string|string[]} tablas
 * @param {"readonly"|"readwrite"} modo
 * @param {(tx: IDBTransaction, setResultado: (val: any) => void, abortar: (err: Error) => void) => void} fnOperaciones
 * @returns {Promise<any>}
 */
async function ejecutarTransaccion(tablas, modo, fnOperaciones) {
  const db = await abrirDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(tablas, modo);
    let resultado;
    let errorAbort = null;

    const abortar = (err) => {
      errorAbort = err instanceof Error ? err : new Error(String(err || "Transacción cancelada"));
      try {
        tx.abort();
      } catch {
        // Si la transacción ya finalizó, onabort/onerror notificará el rechazo.
      }
    };

    tx.oncomplete = () => resolve(resultado);
    tx.onerror = () => reject(errorAbort || tx.error || new Error("Error en la base de datos"));
    tx.onabort = () => reject(errorAbort || tx.error || new Error("La operación en la base de datos fue cancelada"));

    try {
      fnOperaciones(tx, (val) => {
        resultado = val;
      }, abortar);
    } catch (err) {
      abortar(err);
    }
  });
}

export async function obtener(tabla, clave) {
  const db = await abrirDB();
  const tx = db.transaction(tabla, "readonly");
  return peticionAPromesa(tx.objectStore(tabla).get(clave));
}

export function guardar(tabla, registro) {
  return ejecutarTransaccion(tabla, "readwrite", (tx, setResultado) => {
    tx.objectStore(tabla).put(registro);
    setResultado(registro);
  });
}

export function borrar(tabla, clave) {
  return ejecutarTransaccion(tabla, "readwrite", (tx) => {
    tx.objectStore(tabla).delete(clave);
  });
}

/**
 * Guarda múltiples registros en varias tablas dentro de una sola transacción.
 * @param {Array<{ tabla: string, registros: Array<object> }>} entradas
 */
export function guardarLote(entradas) {
  const tablas = [...new Set(entradas.map((e) => e.tabla))];
  return ejecutarTransaccion(tablas, "readwrite", (tx) => {
    for (const { tabla, registros } of entradas) {
      const store = tx.objectStore(tabla);
      for (const reg of registros) {
        store.put(reg);
      }
    }
  });
}

/**
 * Guarda múltiples registros en una tabla dentro de una sola transacción.
 * @param {string} tabla
 * @param {Array<object>} registros
 */
export function guardarVarios(tabla, registros) {
  return guardarLote([{ tabla, registros }]);
}

function redondearCantidad(n) {
  const r = Math.round((Number(n) || 0) * 1000) / 1000;
  return r === 0 ? 0 : r;
}

function generarIdMovimiento(sufijo = "") {
  const base = `m_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  return sufijo !== "" ? `${base}_${sufijo}` : base;
}

export async function listar(tabla) {
  const db = await abrirDB();
  const tx = db.transaction(tabla, "readonly");
  return peticionAPromesa(tx.objectStore(tabla).getAll());
}

export async function contar(tabla) {
  const db = await abrirDB();
  const tx = db.transaction(tabla, "readonly");
  return peticionAPromesa(tx.objectStore(tabla).count());
}

/**
 * Lista las ventas cuyo campo fecha está entre desdeISO y hastaISO (inclusive),
 * usando el índice "fecha" de IndexedDB.
 * @param {string} desdeISO
 * @param {string} hastaISO
 * @returns {Promise<Array<object>>}
 */
export async function ventasEntre(desdeISO, hastaISO) {
  const db = await abrirDB();
  const tx = db.transaction("ventas", "readonly");
  const indice = tx.objectStore("ventas").index("fecha");
  const rango = IDBKeyRange.bound(desdeISO, hastaISO);
  const lista = await peticionAPromesa(indice.getAll(rango));
  return lista.sort((a, b) => new Date(b.fecha) - new Date(a.fecha));
}

/**
 * Lista las compras cuyo campo fecha está entre desdeISO y hastaISO (inclusive),
 * usando el índice "fecha" de IndexedDB.
 * @param {string} desdeISO
 * @param {string} hastaISO
 * @returns {Promise<Array<object>>}
 */
export async function comprasEntre(desdeISO, hastaISO) {
  const db = await abrirDB();
  const tx = db.transaction("compras", "readonly");
  const indice = tx.objectStore("compras").index("fecha");
  const rango = IDBKeyRange.bound(desdeISO, hastaISO);
  const lista = await peticionAPromesa(indice.getAll(rango));
  return lista.sort((a, b) => new Date(b.fecha) - new Date(a.fecha));
}

/**
 * Devuelve las últimas compras en las que participó un producto (más recientes primero).
 * @param {string} productoId
 * @param {number} [limite]
 * @returns {Promise<Array<object>>}
 */
export async function comprasDeProducto(productoId, limite = 30) {
  const db = await abrirDB();
  const tx = db.transaction("compras", "readonly");
  const indice = tx.objectStore("compras").index("productoIds");
  const lista = await peticionAPromesa(indice.getAll(IDBKeyRange.only(productoId)));
  return lista
    .sort((a, b) => new Date(b.fecha) - new Date(a.fecha))
    .slice(0, limite);
}

/**
 * Devuelve los últimos movimientos de stock de un producto (más recientes primero).
 * @param {string} productoId
 * @param {number} [limite]
 * @returns {Promise<Array<object>>}
 */
export async function movimientosDeProducto(productoId, limite = 30) {
  const db = await abrirDB();
  const tx = db.transaction("movimientos", "readonly");
  const indice = tx.objectStore("movimientos").index("productoId");
  const lista = await peticionAPromesa(indice.getAll(IDBKeyRange.only(productoId)));
  return lista
    .sort((a, b) => new Date(b.fecha) - new Date(a.fecha))
    .slice(0, limite);
}

/**
 * Indica si un producto tiene al menos una venta registrada sin cargar todas en memoria.
 * @param {string} productoId
 * @returns {Promise<boolean>}
 */
export async function productoTieneVentas(productoId) {
  const db = await abrirDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("ventas", "readonly");
    const req = tx.objectStore("ventas").openCursor();
    req.onsuccess = () => {
      const cursor = req.result;
      if (!cursor) {
        resolve(false);
        return;
      }
      const venta = cursor.value;
      if (Array.isArray(venta.items) && venta.items.some((it) => it.productoId === productoId)) {
        resolve(true);
        return;
      }
      cursor.continue();
    };
    req.onerror = () => reject(req.error);
  });
}

/**
 * Registra una venta, descuenta el stock y escribe sus movimientos en una sola transacción.
 * @param {object} venta
 * @param {Array<{ productoId: string, cantidad: number }>} lineasStock
 * @returns {Promise<object>}
 */
export function registrarVenta(venta, lineasStock) {
  return ejecutarTransaccion(["productos", "ventas", "movimientos"], "readwrite", (tx, setResultado, abortar) => {
    const stVentas = tx.objectStore("ventas");
    const stProductos = tx.objectStore("productos");
    const stMovimientos = tx.objectStore("movimientos");
    const ahora = venta.fecha || new Date().toISOString();
    const lineas = Array.isArray(lineasStock) ? lineasStock : [];

    stVentas.put(venta);

    function procesarLinea(indice) {
      if (indice >= lineas.length) {
        setResultado(venta);
        return;
      }
      const linea = lineas[indice];
      const req = stProductos.get(linea.productoId);
      req.onsuccess = () => {
        const actual = req.result;
        if (!actual) {
          abortar(new Error(`No se encontró el producto ${linea.productoId} para descontar stock.`));
          return;
        }
        const stockAntes = redondearCantidad(actual.stock);
        const cant = redondearCantidad(linea.cantidad);
        const stockDespues = redondearCantidad(stockAntes - cant);

        actual.stock = stockDespues;
        actual.actualizado = ahora;
        stProductos.put(actual);

        stMovimientos.put({
          id: generarIdMovimiento(indice),
          fecha: ahora,
          productoId: actual.id,
          tipo: "venta",
          cantidad: redondearCantidad(-cant),
          stockAntes,
          stockDespues,
          ventaId: venta.id
        });
        procesarLinea(indice + 1);
      };
    }

    procesarLinea(0);
  });
}

/**
 * Anula una venta, devuelve el stock y registra movimientos de anulación en una sola transacción.
 * @param {string} idVenta
 * @param {string} [motivo]
 * @returns {Promise<object>}
 */
export function anularVentaDB(idVenta, motivo = "") {
  return ejecutarTransaccion(["productos", "ventas", "movimientos"], "readwrite", (tx, setResultado, abortar) => {
    const stVentas = tx.objectStore("ventas");
    const stProductos = tx.objectStore("productos");
    const stMovimientos = tx.objectStore("movimientos");
    const reqVenta = stVentas.get(idVenta);

    reqVenta.onsuccess = () => {
      const venta = reqVenta.result;
      if (!venta) {
        abortar(new Error("No se encontró la venta a anular."));
        return;
      }
      if (venta.anulada) {
        abortar(new Error("Esta venta ya estaba anulada"));
        return;
      }

      const ahora = new Date().toISOString();
      const motivoLimpio = motivo ? String(motivo).trim() : "";
      const items = Array.isArray(venta.items) ? venta.items : [];

      function devolverItem(indice) {
        if (indice >= items.length) {
          const ventaAnulada = {
            ...venta,
            anulada: true,
            fechaAnulacion: ahora,
            motivo: motivoLimpio
          };
          stVentas.put(ventaAnulada);
          setResultado(ventaAnulada);
          return;
        }
        const item = items[indice];
        const reqProd = stProductos.get(item.productoId);
        reqProd.onsuccess = () => {
          const prod = reqProd.result;
          if (prod) {
            const stockAntes = redondearCantidad(prod.stock);
            const cant = redondearCantidad(item.cantidad);
            const stockDespues = redondearCantidad(stockAntes + cant);
            prod.stock = stockDespues;
            prod.actualizado = ahora;
            stProductos.put(prod);

            const mov = {
              id: generarIdMovimiento(indice),
              fecha: ahora,
              productoId: prod.id,
              tipo: "anulacion",
              cantidad: cant,
              stockAntes,
              stockDespues,
              ventaId: venta.id
            };
            if (motivoLimpio) mov.motivo = motivoLimpio;
            stMovimientos.put(mov);
          }
          devolverItem(indice + 1);
        };
      }

      devolverItem(0);
    };
  });
}

/**
 * Actualiza el stock de un producto y registra el movimiento en una sola transacción.
 * @param {string} productoId
 * @param {number} cantidad Diferencia de stock (+ suma, - resta)
 * @param {"ingreso"|"ajuste"|"merma"} tipo
 * @param {string} [motivo]
 * @param {{ compraPrecio?: number|null }} [extra]
 * @returns {Promise<{ producto: object, movimiento: object }>}
 */
export function moverStock(productoId, cantidad, tipo, motivo = "", extra = {}) {
  const tiposValidos = new Set(["ingreso", "ajuste", "merma"]);
  if (!tiposValidos.has(tipo)) {
    return Promise.reject(new Error("Tipo de movimiento no válido."));
  }
  const delta = redondearCantidad(cantidad);
  if (!Number.isFinite(delta) || delta === 0) {
    return Promise.reject(new Error("La cantidad del movimiento debe ser distinta de 0."));
  }

  return ejecutarTransaccion(["productos", "movimientos"], "readwrite", (tx, setResultado, abortar) => {
    const stProductos = tx.objectStore("productos");
    const stMovimientos = tx.objectStore("movimientos");
    const req = stProductos.get(productoId);

    req.onsuccess = () => {
      const prod = req.result;
      if (!prod) {
        abortar(new Error("No se encontró el producto."));
        return;
      }

      const ahora = new Date().toISOString();
      const stockAntes = redondearCantidad(prod.stock);
      const stockDespues = redondearCantidad(stockAntes + delta);
      const motivoLimpio = motivo ? String(motivo).trim() : "";

      prod.stock = stockDespues;
      prod.actualizado = ahora;

      if (extra && extra.compraPrecio !== undefined && extra.compraPrecio !== null) {
        const nuevoCompra = Number(extra.compraPrecio);
        if (Number.isFinite(nuevoCompra) && nuevoCompra >= 0) {
          prod.compraPrecio = Math.round(nuevoCompra);
        }
      }

      const mov = {
        id: generarIdMovimiento(),
        fecha: ahora,
        productoId: prod.id,
        tipo,
        cantidad: delta,
        stockAntes,
        stockDespues
      };
      if (motivoLimpio) mov.motivo = motivoLimpio;

      stProductos.put(prod);
      stMovimientos.put(mov);
      setResultado({ producto: prod, movimiento: mov });
    };
  });
}

/**
 * Registra una compra, suma stock, actualiza compraPrecio/unidadesPorCompra/flete y escribe movimientos en una sola transacción.
 * @param {object} compra
 * @returns {Promise<object>}
 */
export function registrarCompra(compra) {
  const lineasEntrada = Array.isArray(compra?.lineas) ? compra.lineas : [];
  if (!compra?.id || lineasEntrada.length === 0) {
    return Promise.reject(new Error("La compra debe incluir al menos un producto."));
  }

  return ejecutarTransaccion(["compras", "productos", "movimientos"], "readwrite", (tx, setResultado, abortar) => {
    const stCompras = tx.objectStore("compras");
    const stProductos = tx.objectStore("productos");
    const stMovimientos = tx.objectStore("movimientos");
    const ahoraRegistro = new Date().toISOString();
    const fleteTotal = Math.max(0, Math.round(Number(compra.flete) || 0));
    const partesFlete = repartirFlete(lineasEntrada, fleteTotal);
    const lineasGuardadas = [];

    function procesarLinea(indice) {
      if (indice >= lineasEntrada.length) {
        const compraFinal = {
          ...compra,
          fecha: compra.fecha || ahoraRegistro,
          creado: compra.creado || ahoraRegistro,
          flete: fleteTotal,
          lineas: lineasGuardadas,
          productoIds: [...new Set(lineasGuardadas.map((l) => l.productoId))]
        };
        stCompras.put(compraFinal);
        setResultado(compraFinal);
        return;
      }

      const linea = lineasEntrada[indice];
      const req = stProductos.get(linea.productoId);
      req.onsuccess = () => {
        const actual = req.result;
        if (!actual) {
          abortar(new Error(`No se encontró el producto ${linea.nombre || linea.productoId} para registrar la compra.`));
          return;
        }

        const bultos = redondearCantidad(linea.bultos);
        const unidadesPorBulto = redondearCantidad(linea.unidadesPorBulto);
        if (!Number.isFinite(bultos) || bultos <= 0 || !Number.isFinite(unidadesPorBulto) || unidadesPorBulto <= 0) {
          abortar(new Error(`Cantidades inválidas en la línea de ${actual.nombre}.`));
          return;
        }

        const precioBulto = Math.round(Number(linea.precioBulto) || 0);
        if (!Number.isFinite(precioBulto) || precioBulto < 0) {
          abortar(new Error(`Precio por bulto inválido en ${actual.nombre}.`));
          return;
        }

        const stockAntes = redondearCantidad(actual.stock);
        const unidadesSumar = redondearCantidad(bultos * unidadesPorBulto);
        const stockDespues = redondearCantidad(stockAntes + unidadesSumar);

        const compraPrecioAnterior = Number(actual.compraPrecio) || 0;
        const unidadesPorCompraAnterior = Number(actual.unidadesPorCompra) > 0 ? Number(actual.unidadesPorCompra) : 1;
        const gastoFletePrevio = Array.isArray(actual.gastos)
          ? actual.gastos.find((g) => g?.origen === "compra") || null
          : null;
        const gastoFleteAnterior = gastoFletePrevio ? { ...gastoFletePrevio } : null;
        const costoUnitarioAnterior = costoUnitarioVenta(actual);

        const fleteExacto =
          linea.fletePorUnidad !== undefined && linea.fletePorUnidad !== null
            ? Number(linea.fletePorUnidad) || 0
            : calcularFletePorUnidad(partesFlete[indice], bultos, unidadesPorBulto);
        const fletePorUnidadGuardado = Math.round(fleteExacto * 100) / 100;

        const lineaNormalizada = {
          ...linea,
          bultos,
          unidadesPorBulto,
          precioBulto
        };

        const prodActualizado = productoDespuesDeCompra(actual, lineaNormalizada, fletePorUnidadGuardado);
        prodActualizado.stock = stockDespues;
        prodActualizado.actualizado = ahoraRegistro;

        const costoUnitarioNuevo = costoUnitarioVenta(prodActualizado);

        const lineaGuardada = {
          productoId: actual.id,
          nombre: linea.nombre || (actual.variante ? `${actual.nombre} (${actual.variante})` : actual.nombre),
          bultos,
          unidadesPorBulto,
          precioBulto,
          fletePorUnidad: fletePorUnidadGuardado,
          costoUnitarioAnterior,
          costoUnitarioNuevo,
          compraPrecioAnterior,
          unidadesPorCompraAnterior,
          gastoFleteAnterior
        };
        if (lineaNormalizada.nuevoPrecioVenta > 0) {
          lineaGuardada.nuevoPrecioVenta = Math.round(Number(lineaNormalizada.nuevoPrecioVenta));
        }

        lineasGuardadas.push(lineaGuardada);
        stProductos.put(prodActualizado);

        const mov = {
          id: generarIdMovimiento(indice),
          fecha: ahoraRegistro,
          productoId: actual.id,
          tipo: "compra",
          cantidad: unidadesSumar,
          stockAntes,
          stockDespues,
          compraId: compra.id
        };
        if (compra.proveedor) {
          mov.motivo = `Compra: ${compra.proveedor}`;
        }
        stMovimientos.put(mov);

        procesarLinea(indice + 1);
      };
    }

    procesarLinea(0);
  });
}

function esCompraPosterior(otra, base) {
  if (!otra || otra.id === base.id || otra.anulada) return false;
  const tOtra = new Date(otra.fecha).getTime();
  const tBase = new Date(base.fecha).getTime();
  if (tOtra !== tBase) return tOtra > tBase;
  return String(otra.creado || otra.id) > String(base.creado || base.id);
}

/**
 * Anula una compra, resta el stock sumado y restaura costos/flete anteriores
 * solo si el producto no tuvo otra compra posterior no anulada.
 * @param {string} idCompra
 * @param {string} [motivo]
 * @returns {Promise<{ compra: object, conCompraPosterior: string[] }>}
 */
export function anularCompraDB(idCompra, motivo = "") {
  return ejecutarTransaccion(["compras", "productos", "movimientos"], "readwrite", (tx, setResultado, abortar) => {
    const stCompras = tx.objectStore("compras");
    const stProductos = tx.objectStore("productos");
    const stMovimientos = tx.objectStore("movimientos");
    const idxProductoIds = stCompras.index("productoIds");
    const reqCompra = stCompras.get(idCompra);

    reqCompra.onsuccess = () => {
      const compra = reqCompra.result;
      if (!compra) {
        abortar(new Error("No se encontró la compra a anular."));
        return;
      }
      if (compra.anulada) {
        abortar(new Error("Esta compra ya estaba anulada"));
        return;
      }

      const ahora = new Date().toISOString();
      const motivoLimpio = motivo ? String(motivo).trim() : "";
      const lineas = Array.isArray(compra.lineas) ? compra.lineas : [];
      const conCompraPosterior = [];

      function revertirLinea(indice) {
        if (indice >= lineas.length) {
          const compraAnulada = {
            ...compra,
            anulada: true,
            fechaAnulacion: ahora,
            motivo: motivoLimpio
          };
          stCompras.put(compraAnulada);
          setResultado({ compra: compraAnulada, conCompraPosterior });
          return;
        }

        const linea = lineas[indice];
        const reqProd = stProductos.get(linea.productoId);
        reqProd.onsuccess = () => {
          const prod = reqProd.result;
          if (!prod) {
            revertirLinea(indice + 1);
            return;
          }

          const reqOtras = idxProductoIds.getAll(IDBKeyRange.only(linea.productoId));
          reqOtras.onsuccess = () => {
            const otras = Array.isArray(reqOtras.result) ? reqOtras.result : [];
            const tuvoPosterior = otras.some((c) => esCompraPosterior(c, compra));

            const stockAntes = redondearCantidad(prod.stock);
            const unidadesSumadas = redondearCantidad((Number(linea.bultos) || 0) * (Number(linea.unidadesPorBulto) || 1));
            const stockDespues = redondearCantidad(stockAntes - unidadesSumadas);

            prod.stock = stockDespues;
            prod.actualizado = ahora;

            if (!tuvoPosterior) {
              if (linea.compraPrecioAnterior !== undefined && linea.compraPrecioAnterior !== null) {
                prod.compraPrecio = linea.compraPrecioAnterior;
              }
              if (linea.unidadesPorCompraAnterior !== undefined && linea.unidadesPorCompraAnterior !== null) {
                prod.unidadesPorCompra = linea.unidadesPorCompraAnterior;
              }
              const otrosGastos = Array.isArray(prod.gastos)
                ? prod.gastos.filter((g) => g?.origen !== "compra").map((g) => ({ ...g }))
                : [];
              if (linea.gastoFleteAnterior) {
                prod.gastos = [...otrosGastos, { ...linea.gastoFleteAnterior }];
              } else {
                prod.gastos = otrosGastos;
              }
            } else {
              conCompraPosterior.push(linea.nombre || prod.nombre);
            }

            stProductos.put(prod);

            const mov = {
              id: generarIdMovimiento(indice),
              fecha: ahora,
              productoId: prod.id,
              tipo: "anulacion-compra",
              cantidad: redondearCantidad(-unidadesSumadas),
              stockAntes,
              stockDespues,
              compraId: compra.id
            };
            if (motivoLimpio) mov.motivo = motivoLimpio;
            stMovimientos.put(mov);

            revertirLinea(indice + 1);
          };
        };
      }

      revertirLinea(0);
    };
  });
}

/**
 * Exporta todas las tablas y la versión del esquema para respaldo.
 */
export async function exportarTodo() {
  // Una sola transacción de lectura: el respaldo es una foto coherente aunque se venda al mismo tiempo.
  const nombres = ["productos", "ventas", "movimientos", "compras", "ajustes"];
  const tablas = await ejecutarTransaccion(nombres, "readonly", (tx, setResultado) => {
    const resultado = {};
    for (const nombre of nombres) {
      const req = tx.objectStore(nombre).getAll();
      req.onsuccess = () => {
        resultado[nombre] = req.result;
      };
    }
    setResultado(resultado);
  });
  const { productos, ventas, movimientos, compras, ajustes } = tablas;

  return {
    app: "Zumarket",
    versionEsquema: VERSION_ESQUEMA,
    fecha: new Date().toISOString(),
    tablas: { productos, ventas, movimientos, compras, ajustes }
  };
}

/**
 * Reemplaza todos los datos de las tablas desde un respaldo válido.
 * @param {object} respaldo
 * @returns {Promise<{ productos: number, ventas: number, movimientos: number, compras: number }>}
 */
export async function importarTodo(respaldo) {
  const validacion = validarRespaldo(respaldo, VERSION_ESQUEMA);
  if (!validacion.ok) {
    throw new Error(validacion.error);
  }

  const productos = respaldo.tablas.productos;
  const ventas = respaldo.tablas.ventas;
  const movimientos = Array.isArray(respaldo.tablas.movimientos) ? respaldo.tablas.movimientos : [];
  const compras = Array.isArray(respaldo.tablas.compras) ? respaldo.tablas.compras : [];
  const ajustes = Array.isArray(respaldo.tablas.ajustes) ? respaldo.tablas.ajustes : [];

  return ejecutarTransaccion(["productos", "ventas", "movimientos", "compras", "ajustes"], "readwrite", (tx, setResultado) => {
    const stProductos = tx.objectStore("productos");
    const stVentas = tx.objectStore("ventas");
    const stMovimientos = tx.objectStore("movimientos");
    const stCompras = tx.objectStore("compras");
    const stAjustes = tx.objectStore("ajustes");

    stProductos.clear();
    stVentas.clear();
    stMovimientos.clear();
    stCompras.clear();
    stAjustes.clear();

    for (const p of productos) stProductos.put(p);
    for (const v of ventas) stVentas.put(v);
    for (const m of movimientos) stMovimientos.put(m);
    for (const c of compras) stCompras.put(c);
    for (const a of ajustes) stAjustes.put(a);

    if (!ajustes.some((a) => a.clave === "semillaCargada")) {
      stAjustes.put({ clave: "semillaCargada", valor: true });
    }

    setResultado({
      productos: productos.length,
      ventas: ventas.length,
      movimientos: movimientos.length,
      compras: compras.length
    });
  });
}
