import { guardarLote, obtener } from "./db.js";

/**
 * Extrae la cantidad de unidades de venta desde textos como
 * "1 bulto = 8 paquetes", "1 caja = 12 pares" o "1 bolsa = 6 rollos".
 * @param {string|undefined} texto
 * @returns {number}
 */
function extraerUnidadesPorCompra(texto) {
  if (typeof texto !== "string") return 1;
  const coincidencia = texto.match(/=\s*(\d+)/);
  if (!coincidencia) return 1;
  const n = Number.parseInt(coincidencia[1], 10);
  return n > 0 ? n : 1;
}

/**
 * Convierte un producto crudo de productos-iniciales.json al modelo de la app.
 * Función pura exportada para pruebas.
 * @param {object} raw
 * @param {string} ahoraISO
 * @returns {object}
 */
export function convertirProductoInicial(raw, ahoraISO = new Date().toISOString()) {
  const codigo = String(raw.codigo ?? "");
  const nombre = String(raw.nombre ?? "");
  const unidadesPorCompra = extraerUnidadesPorCompra(raw.se_compra_en);
  const cantidadCompra = Number(raw.cantidad) || 0;

  return {
    id: `p_${codigo}`,
    codigo,
    nombre,
    grupo: nombre,
    variante: raw.variante ? String(raw.variante) : "",
    categoria: "Aseo",
    tipo: raw.tipo === "insumo" ? "insumo" : "venta",
    formaVenta: raw.unidad_venta === "paquete" ? "paquete" : "unidad",
    stock: cantidadCompra * unidadesPorCompra,
    stockMinimo: 2,
    compraPrecio: Number(raw.compra) || 0,
    unidadesPorCompra,
    gastos: [],
    ventaPrecio: raw.venta === null || raw.venta === undefined ? null : Number(raw.venta),
    pack: raw.pack
      ? { unidades: Number(raw.pack.unidades), precio: Number(raw.pack.precio) }
      : null,
    precioProvisorio: Boolean(raw.provisorio),
    nota: raw.nota ? String(raw.nota) : "",
    activo: true,
    creado: ahoraISO,
    actualizado: ahoraISO
  };
}

/**
 * Convierte el objeto o arreglo completo de productos-iniciales.json.
 * Función pura exportada para pruebas.
 * @param {object|Array} datosJson
 * @param {string} ahoraISO
 * @returns {Array<object>}
 */
export function convertirListaInicial(datosJson, ahoraISO = new Date().toISOString()) {
  const lista = Array.isArray(datosJson) ? datosJson : datosJson?.productos || [];
  return lista.map((item) => convertirProductoInicial(item, ahoraISO));
}

/**
 * Carga los 42 productos iniciales la primera vez que se abre la app.
 * @returns {Promise<boolean>} true si cargó la semilla, false si ya estaba cargada.
 */
export async function cargarSemillaSiFalta() {
  const marca = await obtener("ajustes", "semillaCargada");
  if (marca && marca.valor === true) {
    return false;
  }

  const respuesta = await fetch("./datos/productos-iniciales.json");
  if (!respuesta.ok) {
    throw new Error("No se pudo cargar datos/productos-iniciales.json");
  }
  const datosJson = await respuesta.json();
  const productos = convertirListaInicial(datosJson);

  await guardarLote([
    { tabla: "productos", registros: productos },
    { tabla: "ajustes", registros: [{ clave: "semillaCargada", valor: true }] }
  ]);
  return true;
}
