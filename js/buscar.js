/**
 * Buscador tolerante a faltas de ortografía y orden de palabras para Zumarket.
 * Funciones puras (sin DOM ni IndexedDB).
 */

/**
 * Normaliza texto en español de Chile para búsqueda tolerante:
 * 1. Convierte a minúsculas y quita tildes/diacríticos (NFD).
 * 2. Unifica "ll" con "y" (antes de colapsar letras dobles).
 * 3. Quita la "h" muda (conservando "ch").
 * 4. Unifica "c" antes de e/i y "z" hacia "s".
 * 5. Unifica "g" antes de e/i hacia "j".
 * 6. Unifica "v" hacia "b".
 * 7. Colapsa letras dobles seguidas en una sola (sin alterar dígitos).
 * 8. Compacta espacios múltiples y recorta extremos.
 *
 * @param {string|number|null|undefined} texto
 * @returns {string}
 */
export function normalizarTexto(texto) {
  return String(texto ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ll/g, "y")
    .replace(/(?<!c)h/g, "")
    .replace(/c(?=[ei])/g, "s")
    .replace(/z/g, "s")
    .replace(/g(?=[ei])/g, "j")
    .replace(/v/g, "b")
    .replace(/([a-z])\1+/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Indica si dos palabras están a distancia de edición (Levenshtein) <= 1.
 * @param {string} a
 * @param {string} b
 * @returns {boolean}
 */
function distanciaEdicionMax1(a, b) {
  if (a === b) return true;
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > 1) return false;

  if (la === lb) {
    let diffs = 0;
    for (let i = 0; i < la; i++) {
      if (a[i] !== b[i]) {
        diffs++;
        if (diffs > 1) return false;
      }
    }
    return true;
  }

  const corta = la < lb ? a : b;
  const larga = la < lb ? b : a;
  let i = 0;
  let j = 0;
  let saltos = 0;
  while (i < corta.length && j < larga.length) {
    if (corta[i] === larga[j]) {
      i++;
      j++;
    } else {
      if (saltos === 1) return false;
      saltos = 1;
      j++;
    }
  }
  return true;
}

const comparadorES = new Intl.Collator("es");
const cacheProductoNorm = new WeakMap();

function obtenerIndiceProducto(producto) {
  const firma = `${producto?.nombre ?? ""}\0${producto?.variante ?? ""}\0${producto?.grupo ?? ""}\0${producto?.categoria ?? ""}\0${producto?.codigo ?? ""}`;
  if (producto && typeof producto === "object") {
    const previo = cacheProductoNorm.get(producto);
    if (previo && previo.firma === firma) return previo;
  }

  const nombreNorm = normalizarTexto(producto?.nombre);
  const textoNorm = normalizarTexto(
    [
      producto?.nombre,
      producto?.variante,
      producto?.grupo,
      producto?.categoria,
      producto?.codigo
    ]
      .filter(Boolean)
      .join(" ")
  );
  const palabras = textoNorm ? textoNorm.split(/[^a-z0-9]+/).filter(Boolean) : [];
  const entrada = { firma, nombreNorm, textoNorm, palabras };
  if (producto && typeof producto === "object") {
    cacheProductoNorm.set(producto, entrada);
  }
  return entrada;
}

function coincideConConsultaNorm(producto, qNorm, palabrasConsulta) {
  if (!qNorm || palabrasConsulta.length === 0) return true;

  const { textoNorm, palabras } = obtenerIndiceProducto(producto);
  if (!textoNorm) return false;

  for (const palabra of palabrasConsulta) {
    if (textoNorm.includes(palabra)) continue;
    if (palabra.length >= 5 && palabras.some((w) => distanciaEdicionMax1(palabra, w))) {
      continue;
    }
    return false;
  }

  return true;
}

/**
 * Comprueba si todas las palabras de la consulta aparecen en el producto
 * (en cualquier orden), tolerando faltas comunes y 1 letra de diferencia
 * en palabras de 5 o más letras.
 * @param {object} producto
 * @param {string} consulta
 * @returns {boolean}
 */
export function coincide(producto, consulta) {
  const qNorm = normalizarTexto(consulta);
  if (!qNorm) return true;
  const palabrasConsulta = qNorm.split(" ").filter(Boolean);
  return coincideConConsultaNorm(producto, qNorm, palabrasConsulta);
}

/**
 * Filtra y ordena productos según la consulta: primero los que empiezan
 * con la consulta normalizada y luego el resto, ambos en orden alfabético.
 * @param {Array<object>} productos
 * @param {string} consulta
 * @returns {Array<object>}
 */
export function buscarProductos(productos, consulta) {
  const lista = Array.isArray(productos) ? productos : [];
  const qNorm = normalizarTexto(consulta);

  if (!qNorm) {
    return [...lista].sort((a, b) => comparadorES.compare(String(a?.nombre || ""), String(b?.nombre || "")));
  }

  const palabrasConsulta = qNorm.split(" ").filter(Boolean);
  const filtrados = [];
  for (const p of lista) {
    if (coincideConConsultaNorm(p, qNorm, palabrasConsulta)) {
      filtrados.push({
        prod: p,
        empieza: obtenerIndiceProducto(p).nombreNorm.startsWith(qNorm),
        nombre: String(p?.nombre || "")
      });
    }
  }

  filtrados.sort((a, b) => {
    if (a.empieza !== b.empieza) return a.empieza ? -1 : 1;
    return comparadorES.compare(a.nombre, b.nombre);
  });

  return filtrados.map((item) => item.prod);
}

/**
 * En Vender, filtra por categoría solo cuando el buscador está vacío;
 * al escribir una búsqueda busca en todos los productos.
 * @param {Array<object>} productos
 * @param {string} categoriaActiva
 * @param {string} consulta
 * @returns {Array<object>}
 */
export function filtrarProductosVenta(productos, categoriaActiva, consulta) {
  const lista = Array.isArray(productos) ? productos : [];
  const hayBusqueda = String(consulta ?? "").trim() !== "";
  const base =
    hayBusqueda || !categoriaActiva || categoriaActiva === "Todos"
      ? lista
      : lista.filter((p) => (p.categoria || "Aseo").trim() === categoriaActiva);
  return buscarProductos(base, consulta);
}
