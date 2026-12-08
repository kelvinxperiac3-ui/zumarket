/**
 * Cálculos puros de dinero y parseo numérico chileno para Zumarket (sin DOM ni IndexedDB).
 * Todos los montos están en pesos chilenos (enteros).
 */

export const MARGEN_BAJO = 20;

/**
 * Convierte texto en formato de pesos chilenos a entero redondeado.
 * El punto es separador de miles y la coma es decimal (p. ej. "10.000", "$1.500", "1.500,4").
 * Devuelve null si el texto está vacío, o NaN si no es un número válido.
 * @param {string|number|null|undefined} texto
 * @returns {number|null}
 */
export function parsearPesos(texto) {
  if (texto === null || texto === undefined) return null;
  if (typeof texto === "number") {
    if (!Number.isFinite(texto)) return NaN;
    const r = Math.round(texto);
    return r === 0 ? 0 : r;
  }
  const s = String(texto).trim();
  if (!s) return null;

  const sinSimbolo = s.replace(/[$\s]/g, "");
  if (!/^[+-]?(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d+)?$/.test(sinSimbolo)) {
    return NaN;
  }

  const normalizado = sinSimbolo.replace(/\./g, "").replace(",", ".");
  const n = Number(normalizado);
  if (!Number.isFinite(n)) return NaN;
  const r = Math.round(n);
  return r === 0 ? 0 : r;
}

/**
 * Convierte texto de cantidad o kilos a número redondeado a 3 decimales.
 * Si hay un solo punto o una sola coma, se interpreta como separador decimal.
 * Devuelve null si el texto está vacío, o NaN si no es un número válido.
 * @param {string|number|null|undefined} texto
 * @returns {number|null}
 */
export function parsearCantidad(texto) {
  if (texto === null || texto === undefined) return null;
  if (typeof texto === "number") {
    if (!Number.isFinite(texto)) return NaN;
    const r = Math.round(texto * 1000) / 1000;
    return r === 0 ? 0 : r;
  }
  const s = String(texto).trim();
  if (!s) return null;

  const puntos = (s.match(/\./g) || []).length;
  const comas = (s.match(/,/g) || []).length;
  let normalizado = null;

  if (puntos === 0 && comas === 0) {
    if (/^[+-]?\d+$/.test(s)) normalizado = s;
  } else if (puntos === 0 && comas === 1) {
    if (/^[+-]?(?:\d+,\d+|,\d+)$/.test(s)) normalizado = s.replace(",", ".");
  } else if (puntos === 1 && comas === 0) {
    if (/^[+-]?(?:\d+\.\d+|\.\d+)$/.test(s)) normalizado = s;
  } else if (puntos >= 1 && comas === 1) {
    if (/^[+-]?\d{1,3}(?:\.\d{3})+,\d+$/.test(s)) normalizado = s.replace(/\./g, "").replace(",", ".");
  } else if (puntos >= 2 && comas === 0) {
    if (/^[+-]?\d{1,3}(?:\.\d{3})+$/.test(s)) normalizado = s.replace(/\./g, "");
  }

  if (normalizado === null) return NaN;
  const n = Number(normalizado);
  if (!Number.isFinite(n)) return NaN;
  const r = Math.round(n * 1000) / 1000;
  return r === 0 ? 0 : r;
}

/**
 * Costo unitario exacto de venta (sin redondear).
 * @param {object} producto
 * @returns {number}
 */
export function costoUnitarioExacto(producto) {
  const compra = Number(producto?.compraPrecio) || 0;
  const unidades = Number(producto?.unidadesPorCompra);
  const divisor = Number.isFinite(unidades) && unidades > 0 ? unidades : 1;
  const gastos = Array.isArray(producto?.gastos)
    ? producto.gastos.reduce((acc, g) => acc + (Number(g?.monto) || 0), 0)
    : 0;
  return compra / divisor + gastos;
}

/**
 * Costo unitario redondeado a 2 decimales para registrar en ítems de venta.
 * @param {object} producto
 * @returns {number}
 */
export function costoUnitarioVenta(producto) {
  return Math.round(costoUnitarioExacto(producto) * 100) / 100;
}

/**
 * Costo unitario de venta redondeado al peso (para mostrar).
 * @param {object} producto
 * @returns {number}
 */
export function costoUnitario(producto) {
  return Math.round(costoUnitarioExacto(producto));
}

/**
 * Ganancia unitaria en pesos (null si no tiene precio de venta).
 * Calcula con el costo exacto y redondea solo el resultado.
 * @param {object} producto
 * @returns {number|null}
 */
export function gananciaUnitaria(producto) {
  if (producto?.ventaPrecio === null || producto?.ventaPrecio === undefined || producto?.ventaPrecio === "") {
    return null;
  }
  const venta = Number(producto.ventaPrecio);
  if (!Number.isFinite(venta)) return null;
  return Math.round(venta - costoUnitarioExacto(producto));
}

/**
 * Margen porcentual sobre el precio de venta, redondeado a 1 decimal (null si no tiene precio).
 * Calcula con el costo exacto y redondea solo el resultado.
 * @param {object} producto
 * @returns {number|null}
 */
export function margenPorcentaje(producto) {
  if (producto?.ventaPrecio === null || producto?.ventaPrecio === undefined || producto?.ventaPrecio === "") {
    return null;
  }
  const venta = Number(producto.ventaPrecio);
  if (!Number.isFinite(venta) || venta <= 0) return null;
  const gananciaExacta = venta - costoUnitarioExacto(producto);
  return Math.round((gananciaExacta / venta) * 1000) / 10;
}

/**
 * Clasifica el margen de un producto para colorearlo en pantalla.
 * @param {object} producto
 * @returns {"sin-precio"|"perdida"|"bajo"|"ok"}
 */
export function nivelMargen(producto) {
  const ganancia = gananciaUnitaria(producto);
  if (ganancia === null) return "sin-precio";
  const margen = margenPorcentaje(producto);
  if (ganancia < 0 || (margen !== null && margen < 0)) return "perdida";
  if (margen === null || margen < MARGEN_BAJO) return "bajo";
  return "ok";
}

/**
 * Desglose del cálculo de una línea del carrito según forma de venta y pack.
 * @param {object} producto
 * @param {number} cantidad
 * @returns {{
 *   subtotal: number,
 *   precioUnitario: number,
 *   packsCompletos: number,
 *   unidadesPack: number,
 *   precioPack: number,
 *   unidadesSueltas: number,
 *   texto: string
 * }}
 */
export function desgloseLinea(producto, cantidad) {
  const cant = Number(cantidad) || 0;
  const venta = producto?.ventaPrecio;
  if (cant <= 0 || venta === null || venta === undefined || venta === "") {
    return {
      subtotal: 0,
      precioUnitario: 0,
      packsCompletos: 0,
      unidadesPack: 0,
      precioPack: 0,
      unidadesSueltas: 0,
      texto: ""
    };
  }

  const precio = Number(venta) || 0;

  if (producto.formaVenta === "kilo") {
    const subtotal = Math.round(precio * cant);
    return {
      subtotal,
      precioUnitario: precio,
      packsCompletos: 0,
      unidadesPack: 0,
      precioPack: 0,
      unidadesSueltas: cant,
      texto: `${formatoCantidad(cant)} kg x ${formatoPesos(precio)}/kg`
    };
  }

  const pack = producto.pack;
  if (pack && Number(pack.unidades) > 0 && pack.precio !== null && pack.precio !== undefined) {
    const unidadesPack = Number(pack.unidades);
    const precioPack = Number(pack.precio) || 0;
    const packsCompletos = Math.floor(cant / unidadesPack);
    const resto = Math.round((cant - packsCompletos * unidadesPack) * 1000) / 1000;
    const subtotal = Math.round(packsCompletos * precioPack + resto * precio);

    let texto = `${formatoPesos(precio)} c/u`;
    if (packsCompletos > 0) {
      const unidadesEnPack = packsCompletos * unidadesPack;
      const totalPacks = packsCompletos * precioPack;
      const partePack = `${unidadesEnPack} x ${formatoPesos(totalPacks)} (pack)`;
      texto = resto > 0
        ? `${partePack} + ${formatoCantidad(resto)} x ${formatoPesos(precio)}`
        : partePack;
    }

    return {
      subtotal,
      precioUnitario: precio,
      packsCompletos,
      unidadesPack,
      precioPack,
      unidadesSueltas: resto,
      texto
    };
  }

  const subtotal = Math.round(precio * cant);
  return {
    subtotal,
    precioUnitario: precio,
    packsCompletos: 0,
    unidadesPack: 0,
    precioPack: 0,
    unidadesSueltas: cant,
    texto: `${formatoPesos(precio)} c/u`
  };
}

/**
 * Subtotal de una línea del carrito según forma de venta y pack.
 * @param {object} producto
 * @param {number} cantidad
 * @returns {number}
 */
export function subtotalLinea(producto, cantidad) {
  return desgloseLinea(producto, cantidad).subtotal;
}

/**
 * Totales de una venta a partir de sus items.
 * Suma el costo unitario exacto por cantidad y redondea una sola vez al final.
 * @param {Array<object>} items
 * @returns {{ total: number, costoTotal: number, ganancia: number }}
 */
export function totalesVenta(items) {
  if (!Array.isArray(items)) {
    return { total: 0, costoTotal: 0, ganancia: 0 };
  }
  let total = 0;
  let costoTotalExacto = 0;

  for (const item of items) {
    const cant = Number(item?.cantidad) || 0;
    const sub = item?.subtotal !== undefined && item?.subtotal !== null
      ? Number(item.subtotal) || 0
      : Math.round((Number(item?.precioUnitario) || 0) * cant);
    const costoUnit = Number(item?.costoUnitario) || 0;
    total += sub;
    costoTotalExacto += costoUnit * cant;
  }

  const costoTotal = Math.round(costoTotalExacto);
  return {
    total,
    costoTotal,
    ganancia: total - costoTotal
  };
}

/**
 * Resume un listado de ventas separando por método de pago y excluyendo anuladas.
 * @param {Array<object>} ventas
 * @returns {{
 *   cantidad: number,
 *   total: number,
 *   ganancia: number,
 *   efectivo: number,
 *   transferencia: number,
 *   otro: number,
 *   anuladas: number
 * }}
 */
export function totalesPorMetodo(ventas) {
  const res = {
    cantidad: 0,
    total: 0,
    ganancia: 0,
    efectivo: 0,
    transferencia: 0,
    otro: 0,
    anuladas: 0
  };
  if (!Array.isArray(ventas)) return res;

  for (const v of ventas) {
    if (!v) continue;
    if (v.anulada) {
      res.anuladas++;
      continue;
    }
    const total = Number(v.total) || 0;
    const ganancia = Number(v.ganancia) || 0;
    res.cantidad++;
    res.total += total;
    res.ganancia += ganancia;

    if (v.metodoPago === "efectivo") {
      res.efectivo += total;
    } else if (v.metodoPago === "transferencia") {
      res.transferencia += total;
    } else {
      res.otro += total;
    }
  }

  return res;
}

/**
 * Formatea un monto entero con separador de miles chileno y sin "$", p. ej. "10.000".
 * Útil para mostrar montos existentes dentro de campos de entrada.
 * @param {number|null|undefined} n
 * @returns {string}
 */
/**
 * Redondea una cantidad de stock a 3 decimales (gramos) y evita el -0.
 * Única función de redondeo de cantidades de la app.
 * @param {number|string|null|undefined} n
 * @returns {number}
 */
export function redondearCantidad(n) {
  const r = Math.round((Number(n) || 0) * 1000) / 1000;
  return r === 0 ? 0 : r;
}

/**
 * Formatea un porcentaje con coma decimal chilena, p. ej. 37.3 → "37,3%". Vacío si no hay número.
 * @param {number|null|undefined} n
 * @returns {string}
 */
export function formatoPorcentaje(n) {
  if (n === null || n === undefined || n === "" || !Number.isFinite(Number(n))) return "";
  return `${String(Number(n)).replace(".", ",")}%`;
}

export function formatoMiles(n) {
  if (n === null || n === undefined || n === "" || !Number.isFinite(Number(n))) {
    return "";
  }
  const redondeado = Math.round(Number(n));
  const signo = redondeado < 0 ? "-" : "";
  const absStr = String(Math.abs(redondeado));
  return `${signo}${absStr.replace(/\B(?=(\d{3})+(?!\d))/g, ".")}`;
}

/**
 * Formatea una cantidad (hasta 3 decimales) con coma decimal chilena para inputs, p. ej. "0,25" o "8".
 * @param {number|null|undefined} n
 * @returns {string}
 */
export function formatoCantidad(n) {
  if (n === null || n === undefined || n === "" || !Number.isFinite(Number(n))) {
    return "";
  }
  const redondeado = Math.round(Number(n) * 1000) / 1000;
  return String(redondeado === 0 ? 0 : redondeado).replace(".", ",");
}

/**
 * Formatea un monto entero en pesos chilenos, p. ej. "$1.500".
 * @param {number|null|undefined} n
 * @returns {string}
 */
export function formatoPesos(n) {
  if (n === null || n === undefined || !Number.isFinite(Number(n))) {
    return "$0";
  }
  const redondeado = Math.round(Number(n));
  const signo = redondeado < 0 ? "-" : "";
  return `${signo}$${formatoMiles(Math.abs(redondeado))}`;
}

/**
 * Reparte un flete total entre las líneas en proporción al valor (bultos * precioBulto),
 * en pesos enteros cuya suma es exactamente el flete (el resto del redondeo va a la línea de mayor valor).
 * Si el flete es <= 0 devuelve todo 0.
 * Si todas las líneas tienen valor 0, reparte el flete en partes iguales enteras dejando el resto
 * en las primeras líneas para conservar la suma exacta.
 * @param {Array<{ bultos?: number, precioBulto?: number }>} lineas
 * @param {number} flete
 * @returns {number[]}
 */
export function repartirFlete(lineas, flete) {
  if (!Array.isArray(lineas) || lineas.length === 0) return [];
  const fleteEntero = Math.round(Number(flete) || 0);
  if (!Number.isFinite(fleteEntero) || fleteEntero <= 0) {
    return lineas.map(() => 0);
  }

  const valores = lineas.map((l) => {
    const bultos = Number(l?.bultos) || 0;
    const precio = Number(l?.precioBulto) || 0;
    return bultos > 0 && precio > 0 ? bultos * precio : 0;
  });
  const totalValor = valores.reduce((acc, v) => acc + v, 0);

  if (totalValor <= 0) {
    const base = Math.floor(fleteEntero / lineas.length);
    const resto = fleteEntero - base * lineas.length;
    return lineas.map((_, i) => base + (i < resto ? 1 : 0));
  }

  const partes = valores.map((v) => Math.floor((fleteEntero * v) / totalValor));
  const asignado = partes.reduce((acc, p) => acc + p, 0);
  const resto = fleteEntero - asignado;

  let idxMayor = 0;
  for (let i = 1; i < valores.length; i++) {
    if (valores[i] > valores[idxMayor]) {
      idxMayor = i;
    }
  }
  partes[idxMayor] += resto;
  return partes;
}

/**
 * Calcula el flete por unidad de venta sin redondeo intermedio.
 * @param {number} parteFlete
 * @param {number} bultos
 * @param {number} unidadesPorBulto
 * @returns {number}
 */
/**
 * Redondea el flete por unidad a centavos para guardarlo o mostrarlo.
 * @param {number} monto
 * @returns {number}
 */
export function redondearFleteUnitario(monto) {
  return Math.round((Number(monto) || 0) * 100) / 100;
}

/**
 * Lo que se pagó por una línea de compra (bultos × precio por bulto), en pesos enteros.
 * @param {{ bultos?: number, precioBulto?: number }} linea
 * @returns {number}
 */
export function subtotalLineaCompra(linea) {
  const bultos = Number(linea?.bultos) || 0;
  const precio = Number(linea?.precioBulto) || 0;
  return bultos > 0 && precio > 0 ? Math.round(bultos * precio) : 0;
}

export function fletePorUnidad(parteFlete, bultos, unidadesPorBulto) {
  const flete = Number(parteFlete) || 0;
  const cantBultos = Number(bultos) || 0;
  const unid = Number(unidadesPorBulto) || 0;
  const totalUnidades = cantBultos * unid;
  if (!Number.isFinite(flete) || flete <= 0 || !Number.isFinite(totalUnidades) || totalUnidades <= 0) {
    return 0;
  }
  return flete / totalUnidades;
}

/**
 * Reemplaza el gasto de flete con origen "compra" manteniendo los demás gastos del producto.
 * @param {Array<object>|undefined} gastosActuales
 * @param {number} montoFleteUnitario
 * @returns {Array<object>}
 */
export function gastosConFleteCompra(gastosActuales, montoFleteUnitario) {
  const otros = Array.isArray(gastosActuales)
    ? gastosActuales.filter((g) => g?.origen !== "compra").map((g) => ({ ...g }))
    : [];
  const monto = Number(montoFleteUnitario) || 0;
  if (Number.isFinite(monto) && monto > 0) {
    otros.push({ nombre: "Flete", concepto: "Flete", monto, origen: "compra" });
  }
  return otros;
}

/**
 * Construye una copia del producto con los valores de compra, unidades y flete aplicados.
 * @param {object} producto
 * @param {{ precioBulto?: number, unidadesPorBulto?: number, nuevoPrecioVenta?: number|null }} linea
 * @param {number} fleteUnitario
 * @returns {object}
 */
export function productoDespuesDeCompra(producto, linea, fleteUnitario = 0) {
  const precioBulto = Math.round(Number(linea?.precioBulto) || 0);
  const unidades = Number(linea?.unidadesPorBulto);
  const unidadesPorCompra = Number.isFinite(unidades) && unidades > 0 ? unidades : 1;
  const gastos = gastosConFleteCompra(producto?.gastos, fleteUnitario);
  const resultado = {
    ...(producto || {}),
    compraPrecio: precioBulto,
    unidadesPorCompra,
    gastos
  };
  if (linea?.nuevoPrecioVenta !== undefined && linea?.nuevoPrecioVenta !== null) {
    const nuevoVenta = Math.round(Number(linea.nuevoPrecioVenta));
    if (Number.isFinite(nuevoVenta) && nuevoVenta > 0) {
      resultado.ventaPrecio = nuevoVenta;
      resultado.precioProvisorio = false;
    }
  }
  return resultado;
}

/**
 * Devuelve el costo unitario exacto que tendría el producto después de la compra.
 * Reutiliza costoUnitarioExacto armando el producto resultante.
 * @param {object} producto
 * @param {{ bultos?: number, unidadesPorBulto?: number, precioBulto?: number }} linea
 * @param {number} parteFlete
 * @returns {number}
 */
export function costoNuevoLinea(producto, linea, parteFlete = 0) {
  const fleteUnit = fletePorUnidad(parteFlete, linea?.bultos, linea?.unidadesPorBulto);
  const prodDespues = productoDespuesDeCompra(producto, linea, fleteUnit);
  return costoUnitarioExacto(prodDespues);
}

/**
 * Indica si una compra existente `otra` es posterior a `base` (excluye anuladas y la misma compra).
 * @param {object|null|undefined} otra
 * @param {object|null|undefined} base
 * @returns {boolean}
 */
export function esCompraPosterior(otra, base) {
  if (!otra || !base || otra.id === base.id || otra.anulada) return false;
  const tOtra = new Date(otra.fecha).getTime();
  const tBase = new Date(base.fecha).getTime();
  if (Number.isFinite(tOtra) && Number.isFinite(tBase) && tOtra !== tBase) {
    return tOtra > tBase;
  }
  return String(otra.creado || otra.id || "") > String(base.creado || base.id || "");
}

/**
 * Aplica una línea de compra sobre un producto.
 * Si existe una compra posterior (`tuvoPosterior`), solo suma el stock sin pisar costos ni precio de venta.
 * @param {object} producto
 * @param {object} linea
 * @param {number} fletePorUnidadGuardado
 * @param {boolean} tuvoPosterior
 * @param {string} ahoraISO
 * @returns {{ producto: object, linea: object, unidadesSumar: number, stockAntes: number, stockDespues: number }}
 */
export function aplicarCompraAProducto(producto, linea, fletePorUnidadGuardado, tuvoPosterior, ahoraISO) {
  const bultos = redondearCantidad(linea?.bultos);
  const unidadesPorBulto = redondearCantidad(linea?.unidadesPorBulto);
  const precioBulto = Math.round(Number(linea?.precioBulto) || 0);

  const stockAntes = redondearCantidad(producto?.stock);
  const unidadesSumar = redondearCantidad(bultos * unidadesPorBulto);
  const stockDespues = redondearCantidad(stockAntes + unidadesSumar);

  const compraPrecioAnterior = Number(producto?.compraPrecio) || 0;
  const unidadesPorCompraAnterior = Number(producto?.unidadesPorCompra) > 0 ? Number(producto.unidadesPorCompra) : 1;
  const gastoFletePrevio = Array.isArray(producto?.gastos)
    ? producto.gastos.find((g) => g?.origen === "compra") || null
    : null;
  const gastoFleteAnterior = gastoFletePrevio ? { ...gastoFletePrevio } : null;
  const costoUnitarioAnterior = costoUnitarioVenta(producto);

  const lineaNormalizada = {
    ...linea,
    bultos,
    unidadesPorBulto,
    precioBulto
  };

  const prodCalculado = productoDespuesDeCompra(producto, lineaNormalizada, fletePorUnidadGuardado);
  const costoUnitarioNuevo = costoUnitarioVenta(prodCalculado);

  const prodActualizado = tuvoPosterior
    ? { ...(producto || {}), stock: stockDespues, actualizado: ahoraISO }
    : { ...prodCalculado, stock: stockDespues, actualizado: ahoraISO };

  const lineaGuardada = {
    productoId: producto.id,
    nombre: linea?.nombre || (producto?.variante ? `${producto.nombre} (${producto.variante})` : producto?.nombre),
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

  if (Number(lineaNormalizada.nuevoPrecioVenta) > 0) {
    lineaGuardada.nuevoPrecioVenta = Math.round(Number(lineaNormalizada.nuevoPrecioVenta));
    if (!tuvoPosterior) {
      const ventaRaw = producto?.ventaPrecio;
      lineaGuardada.ventaPrecioAnterior =
        ventaRaw === null || ventaRaw === undefined || ventaRaw === "" ? null : Number(ventaRaw);
      lineaGuardada.precioProvisorioAnterior = Boolean(producto?.precioProvisorio);
    }
  }

  return {
    producto: prodActualizado,
    linea: lineaGuardada,
    unidadesSumar,
    stockAntes,
    stockDespues
  };
}

/**
 * Revierte una línea de compra al anularla: resta el stock y, si no hubo compra posterior,
 * restaura costos, flete y el precio de venta anterior (solo si sigue siendo el puesto por esta compra).
 * @param {object} producto
 * @param {object} linea
 * @param {boolean} tuvoPosterior
 * @param {string} ahoraISO
 * @returns {{ producto: object, unidadesSumadas: number, stockAntes: number, stockDespues: number }}
 */
export function revertirCompraEnProducto(producto, linea, tuvoPosterior, ahoraISO) {
  const stockAntes = redondearCantidad(producto?.stock);
  const unidadesSumadas = redondearCantidad((Number(linea?.bultos) || 0) * (Number(linea?.unidadesPorBulto) || 1));
  const stockDespues = redondearCantidad(stockAntes - unidadesSumadas);

  const prod = {
    ...(producto || {}),
    stock: stockDespues,
    actualizado: ahoraISO
  };

  if (!tuvoPosterior) {
    if (linea?.compraPrecioAnterior !== undefined && linea?.compraPrecioAnterior !== null) {
      prod.compraPrecio = linea.compraPrecioAnterior;
    }
    if (linea?.unidadesPorCompraAnterior !== undefined && linea?.unidadesPorCompraAnterior !== null) {
      prod.unidadesPorCompra = linea.unidadesPorCompraAnterior;
    }
    const otrosGastos = Array.isArray(producto?.gastos)
      ? producto.gastos.filter((g) => g?.origen !== "compra").map((g) => ({ ...g }))
      : [];
    prod.gastos = linea?.gastoFleteAnterior ? [...otrosGastos, { ...linea.gastoFleteAnterior }] : otrosGastos;

    const nuevoVenta = Math.round(Number(linea?.nuevoPrecioVenta));
    if (
      Number.isFinite(nuevoVenta) &&
      nuevoVenta > 0 &&
      linea?.ventaPrecioAnterior !== undefined &&
      producto?.ventaPrecio !== null &&
      producto?.ventaPrecio !== undefined &&
      producto?.ventaPrecio !== "" &&
      Math.round(Number(producto.ventaPrecio)) === nuevoVenta
    ) {
      prod.ventaPrecio = linea.ventaPrecioAnterior;
      if (linea.precioProvisorioAnterior !== undefined) {
        prod.precioProvisorio = Boolean(linea.precioProvisorioAnterior);
      }
    }
  }

  return {
    producto: prod,
    unidadesSumadas,
    stockAntes,
    stockDespues
  };
}

/**
 * Calcula los totales de una compra (productos, flete y total general).
 * @param {Array<{ bultos?: number, precioBulto?: number }>} lineas
 * @param {number} [flete]
 * @returns {{ totalProductos: number, flete: number, total: number }}
 */
export function totalesCompra(lineas, flete = 0) {
  const lista = Array.isArray(lineas) ? lineas : [];
  let totalProductos = 0;
  for (const l of lista) {
    totalProductos += subtotalLineaCompra(l);
  }
  const fleteEntero = Math.max(0, Math.round(Number(flete) || 0));
  return {
    totalProductos,
    flete: fleteEntero,
    total: totalProductos + fleteEntero
  };
}

/**
 * Calcula la ganancia solo de los productos vendidos con costo anotado (costoUnitario > 0)
 * y cuenta los productos distintos vendidos sin costo anotado (excluye ventas anuladas).
 * @param {Array<object>} ventas
 * @returns {{ ganancia: number|null, sinCosto: number }}
 */
export function resumenGananciaVentas(ventas) {
  if (!Array.isArray(ventas) || ventas.length === 0) {
    return { ganancia: 0, sinCosto: 0 };
  }
  let totalConCosto = 0;
  let costoTotal = 0;
  let hayConCosto = false;
  let gananciaFallback = 0;
  const sinCostoIds = new Set();

  for (const v of ventas) {
    if (!v || v.anulada) continue;
    if (!Array.isArray(v.items) || v.items.length === 0) {
      hayConCosto = true;
      gananciaFallback += Number(v.ganancia) || 0;
      continue;
    }
    for (let i = 0; i < v.items.length; i++) {
      const item = v.items[i];
      if (!item) continue;
      const costoUnit = Number(item.costoUnitario) || 0;
      const cant = Number(item.cantidad) || 0;
      if (costoUnit > 0) {
        hayConCosto = true;
        const sub =
          item.subtotal !== undefined && item.subtotal !== null
            ? Number(item.subtotal) || 0
            : Math.round((Number(item.precioUnitario) || 0) * cant);
        totalConCosto += sub;
        costoTotal += costoUnit * cant;
      } else {
        sinCostoIds.add(item.productoId || item.nombre || `${v.id || ""}_${i}`);
      }
    }
  }

  if (!hayConCosto && sinCostoIds.size > 0) {
    return { ganancia: null, sinCosto: sinCostoIds.size };
  }
  return {
    ganancia: Math.round(totalConCosto - costoTotal) + gananciaFallback,
    sinCosto: sinCostoIds.size
  };
}

/**
 * Resume las ventas de la Caja del día separando efectivo, transferencia, tarjeta y otro.
 * Reutiliza totalesPorMetodo sin alterar su contrato.
 * @param {Array<object>} ventas
 * @returns {{ cantidad: number, total: number, ganancia: number, efectivo: number, transferencia: number, tarjeta: number, otro: number, anuladas: number }}
 */
export function resumenCajaPorMetodo(ventas) {
  const base = totalesPorMetodo(ventas);
  let tarjeta = 0;
  if (Array.isArray(ventas)) {
    for (const v of ventas) {
      if (v && !v.anulada && v.metodoPago === "tarjeta") {
        tarjeta += Number(v.total) || 0;
      }
    }
  }
  return {
    ...base,
    tarjeta,
    otro: base.otro - tarjeta
  };
}
