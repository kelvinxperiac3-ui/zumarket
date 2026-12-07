import { normalizarTexto } from "./buscar.js";
import { esFotoValida } from "./fotos.js";
import {
  costoUnitario,
  formatoCantidad,
  formatoPesos,
  formatoPorcentaje,
  gananciaUnitaria,
  margenPorcentaje,
  nivelMargen
} from "./precios.js";

export { formatoPesos, normalizarTexto };

/**
 * Crea un elemento DOM con atributos, eventos y contenido hijo.
 */
export function el(tag, attrs = {}, ...hijos) {
  const nodo = document.createElement(tag);
  if (attrs) {
    for (const [clave, valor] of Object.entries(attrs)) {
      if (valor === null || valor === undefined || valor === false) continue;
      if (clave === "className") {
        nodo.className = valor;
      } else if (clave === "dataset") {
        for (const [dk, dv] of Object.entries(valor)) {
          nodo.dataset[dk] = dv;
        }
      } else if (clave.startsWith("on") && typeof valor === "function") {
        nodo.addEventListener(clave.slice(2).toLowerCase(), valor);
      } else if (clave in nodo && clave !== "list") {
        nodo[clave] = valor;
      } else {
        nodo.setAttribute(clave, valor === true ? "" : String(valor));
      }
    }
  }
  for (const hijo of hijos.flat()) {
    if (hijo === null || hijo === undefined || hijo === false) continue;
    nodo.append(typeof hijo === "string" || typeof hijo === "number" ? document.createTextNode(String(hijo)) : hijo);
  }
  return nodo;
}

export function limpiar(nodo) {
  nodo.replaceChildren();
}

/**
 * Devuelve hasta dos iniciales en mayúscula a partir del nombre del producto.
 * @param {string} nombre
 * @returns {string}
 */
export function inicialesProducto(nombre) {
  const palabras = String(nombre || "").trim().split(/\s+/).filter(Boolean);
  if (palabras.length >= 2) return (palabras[0][0] + palabras[1][0]).toUpperCase();
  return String(nombre || "").trim().slice(0, 2).toUpperCase() || "?";
}

/**
 * Texto del precio de venta («Sin precio» si falta; «/kg» si se vende por kilo).
 * @param {{ ventaPrecio?: number|null, formaVenta?: string }} prod
 * @returns {string}
 */
export function textoPrecioVenta(prod) {
  if (prod.ventaPrecio === null || prod.ventaPrecio === undefined) return "Sin precio";
  return formatoPesos(prod.ventaPrecio) + (prod.formaVenta === "kilo" ? " /kg" : "");
}

/**
 * Cuánto stock queda, dicho en palabras, y su clase: "" normal, "bajo" o "peligro" (sin stock).
 * @param {{ stock?: number, stockMinimo?: number, formaVenta?: string }} prod
 * @returns {{ texto: string, clase: string }}
 */
export function estadoStock(prod) {
  const stock = Number(prod.stock) || 0;
  const sufijo = prod.formaVenta === "kilo" ? " kg" : "";
  if (stock <= 0) return { texto: "Sin stock", clase: "peligro" };
  if (stock <= Number(prod.stockMinimo ?? 2)) {
    return { texto: `¡Quedan ${formatoCantidad(stock)}${sufijo}!`, clase: "bajo" };
  }
  return { texto: `${formatoCantidad(stock)}${sufijo} en stock`, clase: "" };
}

/**
 * Crea una miniatura con la foto del producto (si es válida) o sus iniciales.
 * @param {{ nombre?: string, foto?: string|null }|null|undefined} producto
 * @param {string} [clase]
 * @returns {HTMLElement}
 */
export function crearMiniatura(producto, clase = "tarjeta-venta-ini") {
  if (esFotoValida(producto?.foto)) {
    return el("img", {
      className: `${clase} miniatura-foto`,
      src: producto.foto,
      alt: "",
      loading: "lazy",
      decoding: "async"
    });
  }
  return el(
    "div",
    { className: clase, "aria-hidden": "true" },
    inicialesProducto(producto?.nombre)
  );
}

export function fechaLocalISO(fecha = new Date()) {
  const y = fecha.getFullYear();
  const m = String(fecha.getMonth() + 1).padStart(2, "0");
  const d = String(fecha.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function formatoHora(iso) {
  const f = new Date(iso);
  const hh = String(f.getHours()).padStart(2, "0");
  const mm = String(f.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

export function formatoFechaHora(iso) {
  const f = new Date(iso);
  const d = String(f.getDate()).padStart(2, "0");
  const m = String(f.getMonth() + 1).padStart(2, "0");
  return `${d}-${m} ${formatoHora(iso)}`;
}

export function rangoDiaLocalISO(fechaStr) {
  const [y, m, d] = String(fechaStr || fechaLocalISO()).split("-").map(Number);
  const inicio = new Date(y, m - 1, d, 0, 0, 0, 0);
  const fin = new Date(y, m - 1, d, 23, 59, 59, 999);
  return {
    desdeISO: inicio.toISOString(),
    hastaISO: fin.toISOString()
  };
}

/**
 * Muestra un aviso flotante temporal.
 * @param {string} mensaje
 * @param {"info"|"exito"|"aviso"|"peligro"} [tipo]
 * @param {number} [duracion]
 * @param {{ alTocar?: () => void, cerrarAlTocar?: boolean }} [opciones]
 */
export function toast(mensaje, tipo = "info", duracion = 2600, opciones = {}) {
  const contenedor = document.getElementById("toast-contenedor");
  if (!contenedor) return;

  const { alTocar, cerrarAlTocar = false } = opciones || {};
  const interactivo = typeof alTocar === "function" || cerrarAlTocar;
  let timerId = null;
  let cerrado = false;

  const cerrarAviso = () => {
    if (cerrado) return;
    cerrado = true;
    if (timerId !== null) clearTimeout(timerId);
    aviso.remove();
  };

  const aviso = el(
    "div",
    {
      className: `toast ${tipo}${interactivo ? " toast-interactivo" : ""}`,
      role: interactivo ? "button" : null,
      tabindex: interactivo ? 0 : null,
      onClick: interactivo
        ? () => {
            cerrarAviso();
            if (typeof alTocar === "function") alTocar();
          }
        : null
    },
    mensaje
  );

  contenedor.append(aviso);
  timerId = setTimeout(cerrarAviso, duracion);
}

/**
 * Crea un campo de búsqueda con botón ✕ grande para limpiar y volver a enfocar.
 * @param {{ placeholder?: string, valor?: string, onInput: (texto: string) => void }} opciones
 * @returns {HTMLElement}
 */
export function crearBuscador({ placeholder = "Buscar...", valor = "", onInput }) {
  const btnLimpiar = el(
    "button",
    {
      type: "button",
      className: "buscador-limpiar",
      "aria-label": "Limpiar búsqueda",
      hidden: !valor,
      onClick: () => {
        input.value = "";
        btnLimpiar.hidden = true;
        onInput("");
        input.focus();
      }
    },
    "✕"
  );

  const input = el("input", {
    type: "search",
    autocomplete: "off",
    enterkeyhint: "search",
    className: "buscador-input",
    placeholder,
    value: valor,
    onInput: (e) => {
      const val = e.target.value;
      btnLimpiar.hidden = !val;
      onInput(val);
    }
  });

  return el("div", { className: "buscador-envoltorio" }, input, btnLimpiar);
}

/**
 * Renderiza costo unitario, ganancia y margen con colores de nivelMargen.
 * @param {HTMLElement} nodo
 * @param {object} producto
 */
export function actualizarVistaPreviaMargen(nodo, producto) {
  const costo = costoUnitario(producto);
  const gan = gananciaUnitaria(producto);
  const mar = margenPorcentaje(producto);
  const nivel = nivelMargen(producto);
  const claseBadge = CLASE_MARGEN[nivel];

  limpiar(nodo);
  nodo.append(
    el("span", {}, el("strong", {}, "Costo: "), formatoPesos(costo)),
    el(
      "span",
      {},
      el("strong", {}, "Ganancia: "),
      nivel === "sin-precio"
        ? el("span", { className: `badge ${claseBadge}` }, "Sin precio")
        : el("span", { className: `badge ${claseBadge}` }, formatoPesos(gan))
    ),
    el(
      "span",
      {},
      el("strong", {}, "Margen: "),
      mar === null ? "—" : el("span", { className: `badge ${claseBadge}` }, formatoPorcentaje(mar))
    )
  );
}

/**
 * Clases de badge según nivelMargen().
 */
export const CLASE_MARGEN = {
  "sin-precio": "badge-neutro",
  perdida: "badge-peligro",
  bajo: "badge-aviso",
  ok: "badge-exito"
};

/*
 * Ventanas emergentes y botón «atrás» del celular.
 * Cada ventana abierta deja una entrada en el historial (misma dirección, sin cambiar el #),
 * así «atrás» cierra la ventana en vez de salir de la pantalla. Al cerrarla con un botón,
 * se retrocede solo esa entrada para que el historial quede limpio.
 */
const pilaModales = []; // ventanas abiertas, la de arriba al final: { id, cerrar }
let entradasModal = []; // ids de las entradas del historial creadas por ventanas, en orden
let popstateIgnorar = 0; // retrocesos hechos por la propia app (no por el usuario)
let contadorModal = Date.now();
let sincronizacionPendiente = false;

const idEntradaActual = () => history.state?.zmModal ?? null;
const modalAbierto = (id) => pilaModales.some((m) => m.id === id);

// Al recargar con una ventana abierta, el navegador conserva la entrada: se limpia.
if (typeof history !== "undefined" && idEntradaActual() !== null) {
  history.replaceState(null, "");
}

/** Después de cerrar ventanas con botón, retrocede las entradas que quedaron sin ventana. */
function sincronizarHistorialModales() {
  sincronizacionPendiente = false;
  const actual = idEntradaActual();
  if (actual === null || entradasModal[entradasModal.length - 1] !== actual) {
    // Hubo un cambio de pantalla entretanto: esas entradas ya no se pueden quitar limpio.
    entradasModal = entradasModal.filter(modalAbierto);
    return;
  }
  let pasos = 0;
  while (entradasModal.length && !modalAbierto(entradasModal[entradasModal.length - 1])) {
    entradasModal.pop();
    pasos += 1;
  }
  if (pasos > 0) {
    popstateIgnorar += 1;
    history.go(-pasos);
  }
}

if (typeof window !== "undefined") {
  window.addEventListener("popstate", () => {
    if (popstateIgnorar > 0) {
      popstateIgnorar -= 1;
      return;
    }
    const actual = idEntradaActual();
    const indice = actual === null ? -1 : entradasModal.indexOf(actual);
    entradasModal = indice === -1 ? [] : entradasModal.slice(0, indice + 1);
    // El usuario apretó «atrás»: cerrar las ventanas que quedaron por encima.
    for (let i = pilaModales.length - 1; i >= 0; i -= 1) {
      const m = pilaModales[i];
      if (actual === null || m.id > actual) m.cerrar({ desdeHistorial: true });
    }
    // Entrada de una ventana que ya se cerró: no mostrar nada y seguir hacia atrás.
    if (actual !== null && !modalAbierto(actual)) {
      history.back();
    }
  });

  document.addEventListener("keydown", (e) => {
    const arriba = pilaModales[pilaModales.length - 1];
    if (!arriba) return;
    if (e.key === "Escape") {
      e.preventDefault();
      arriba.cerrar();
    } else if (e.key === "Tab") {
      // Mantener el foco dentro de la ventana de arriba.
      const enfocables = [...arriba.caja.querySelectorAll(
        "button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex='-1'])"
      )].filter((n) => n.offsetParent !== null);
      if (enfocables.length === 0) {
        e.preventDefault();
        arriba.caja.focus();
        return;
      }
      const primero = enfocables[0];
      const ultimo = enfocables[enfocables.length - 1];
      if (e.shiftKey && (document.activeElement === primero || document.activeElement === arriba.caja)) {
        e.preventDefault();
        ultimo.focus();
      } else if (!e.shiftKey && document.activeElement === ultimo) {
        e.preventDefault();
        primero.focus();
      }
    }
  });
}

/**
 * Abre un modal en #modal-raiz y devuelve una función para cerrarlo.
 * Se cierra con el botón «atrás» del celular, con Esc o tocando fuera.
 */
export function mostrarModal({ titulo, contenido, alCerrar, apilar = false }) {
  const raiz = document.getElementById("modal-raiz");
  if (!apilar) {
    // Reemplaza las ventanas abiertas (sin avisarles, como antes).
    pilaModales.length = 0;
    limpiar(raiz);
  }

  const id = ++contadorModal;
  const focoPrevio = document.activeElement;
  const fondo = el("div", { className: "modal-fondo" });
  const idTitulo = `modal-titulo-${id}`;
  const caja = el(
    "div",
    {
      className: "modal-caja",
      role: "dialog",
      "aria-modal": "true",
      tabindex: "-1",
      ...(titulo ? { "aria-labelledby": idTitulo } : {})
    },
    titulo ? el("h2", { className: "modal-titulo", id: idTitulo }, titulo) : null,
    contenido
  );

  if (!titulo) {
    // Sin título propio: usar el primer encabezado del contenido como nombre de la ventana.
    const encabezado = caja.querySelector("h1, h2, h3, h4");
    if (encabezado) {
      if (!encabezado.id) encabezado.id = idTitulo;
      caja.setAttribute("aria-labelledby", encabezado.id);
    }
  }

  let cerrado = false;
  const cerrar = ({ desdeHistorial = false } = {}) => {
    if (cerrado) return;
    cerrado = true;
    fondo.remove();
    const pos = pilaModales.findIndex((m) => m.id === id);
    if (pos !== -1) pilaModales.splice(pos, 1);
    if (focoPrevio && focoPrevio.isConnected && typeof focoPrevio.focus === "function") {
      focoPrevio.focus({ preventScroll: true });
    }
    if (!desdeHistorial && !sincronizacionPendiente) {
      sincronizacionPendiente = true;
      setTimeout(sincronizarHistorialModales, 0);
    }
    if (typeof alCerrar === "function") alCerrar();
  };

  fondo.addEventListener("click", (e) => {
    if (e.target === fondo) cerrar();
  });
  fondo.append(caja);
  raiz.append(fondo);
  pilaModales.push({ id, cerrar, caja });

  // Entrada en el historial: si la actual es de una ventana ya cerrada, se reutiliza.
  const actual = idEntradaActual();
  if (actual !== null && !modalAbierto(actual) && entradasModal[entradasModal.length - 1] === actual) {
    entradasModal[entradasModal.length - 1] = id;
    history.replaceState({ zmModal: id }, "");
  } else {
    entradasModal.push(id);
    history.pushState({ zmModal: id }, "");
  }

  caja.focus({ preventScroll: true });
  // Devuelve una función sin argumentos para que onClick: cerrar no reciba el evento.
  return { cerrar: () => cerrar() };
}

/**
 * Diálogo de confirmación que resuelve a true o false.
 */
export function confirmar(mensaje, titulo = "Confirmar") {
  return new Promise((resolve) => {
    let resuelto = false;
    const finalizar = (valor) => {
      if (resuelto) return;
      resuelto = true;
      cerrar();
      resolve(valor);
    };

    const contenido = el(
      "div",
      {},
      el("p", {}, mensaje),
      el(
        "div",
        { className: "modal-acciones" },
        el("button", { type: "button", className: "btn btn-suave", onClick: () => finalizar(false) }, "Cancelar"),
        el("button", { type: "button", className: "btn btn-primario", onClick: () => finalizar(true) }, "Confirmar")
      )
    );

    const { cerrar } = mostrarModal({
      titulo,
      contenido,
      apilar: true,
      alCerrar: () => {
        if (!resuelto) {
          resuelto = true;
          resolve(false);
        }
      }
    });
  });
}

/**
 * Deshabilita un botón mientras corre una acción asíncrona para evitar doble toque.
 * @param {HTMLButtonElement|null} boton
 * @param {() => Promise<any>} fnAsync
 */
export async function conBloqueo(boton, fnAsync) {
  if (!boton) return fnAsync();
  if (boton.disabled) return;
  const textoOriginal = boton.textContent;
  boton.disabled = true;
  boton.textContent = "Guardando…";
  try {
    return await fnAsync();
  } finally {
    boton.disabled = false;
    boton.textContent = textoOriginal;
  }
}

export const LIMITE_LISTA = 50;

/**
 * Agrega un botón "Ver más" al contenedor si faltan elementos por mostrar.
 * @param {HTMLElement} contenedor
 * @param {number} total
 * @param {number} mostrados
 * @param {() => void} alExpandir
 */
export function agregarVerMasSiFalta(contenedor, total, mostrados, alExpandir) {
  const restantes = total - mostrados;
  if (restantes <= 0) return;
  const siguientes = Math.min(LIMITE_LISTA, restantes);
  contenedor.append(
    el(
      "button",
      {
        type: "button",
        className: "btn btn-suave btn-ancho",
        onClick: alExpandir
      },
      `Ver ${siguientes} más (quedan ${restantes})`
    )
  );
}

/**
 * Muestra un mensaje de error al cargar los datos con botón para reintentar.
 * @param {HTMLElement} contenedor
 * @param {() => void} alReintentar
 */
export function mostrarErrorCarga(contenedor, alReintentar) {
  limpiar(contenedor);
  contenedor.append(
    el(
      "div",
      { className: "tarjeta", style: "text-align:center;" },
      el("p", { style: "margin-top:0;font-weight:600;" }, "No se pudieron cargar los datos"),
      el(
        "button",
        {
          type: "button",
          className: "btn btn-primario",
          onClick: alReintentar
        },
        "Reintentar"
      )
    )
  );
}
