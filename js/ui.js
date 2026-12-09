import { normalizarTexto } from "./buscar.js";
import { esFotoValida } from "./fotos.js";
import {
  costoUnitario,
  costoUnitarioExacto,
  formatoCantidad,
  formatoPesos,
  formatoPorcentaje,
  gananciaUnitaria,
  margenPorcentaje,
  nivelMargen
} from "./precios.js";

export { formatoPesos, normalizarTexto };

// Las cuentas de dinero viven en precios.js; se reexportan aquí por comodidad.
export { resumenGananciaVentas, resumenCajaPorMetodo } from "./precios.js";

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

let contadorEtiquetas = 0;

function idUnicoCampos() {
  contadorEtiquetas += 1;
  return `campo-${contadorEtiquetas}`;
}

/**
 * Une una etiqueta ya creada con su campo: le pone un id único al campo si no
 * tiene y apunta el `for` de la etiqueta a ese id. Devuelve la etiqueta.
 * @param {HTMLLabelElement} etiqueta
 * @param {HTMLElement} campo
 * @returns {HTMLLabelElement}
 */
export function etiquetaParaCampo(etiqueta, campo) {
  if (!campo.id) campo.id = idUnicoCampos();
  etiqueta.htmlFor = campo.id;
  return etiqueta;
}

/**
 * Crea un `<div class="grupo-campo">` con la etiqueta ya unida a su campo.
 * Los elementos extra (ayuda, avisos…) van debajo del campo.
 * @param {string} texto
 * @param {HTMLElement} campo
 * @param {...HTMLElement} extras
 * @returns {HTMLDivElement}
 */
export function grupoCampo(texto, campo, ...extras) {
  return el(
    "div",
    { className: "grupo-campo" },
    etiquetaParaCampo(el("label", {}, texto), campo),
    campo,
    ...extras
  );
}

/**
 * Texto visible que nombra un grupo de botones (sin `<label>`): devuelve el
 * nodo y su id para usar con `role="group"` y `aria-labelledby`.
 * @param {string} texto
 * @returns {{ id: string, nodo: HTMLElement }}
 */
export function etiquetaGrupo(texto) {
  const id = `grupo-${idUnicoCampos()}`;
  return { id, nodo: el("div", { id, className: "etiqueta-grupo" }, texto) };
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
 * Devuelve el sustantivo en singular cuando cantidad === 1 y en plural en otro caso.
 * @param {number} cantidad
 * @param {string} singular
 * @param {string} [plural]
 * @returns {string}
 */
export function sustantivoCantidad(cantidad, singular, plural = `${singular}s`) {
  return Number(cantidad) === 1 ? singular : plural;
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
    return { texto: `¡Queda${stock === 1 ? "" : "n"} ${formatoCantidad(stock)}${sufijo}!`, clase: "bajo" };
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

  // Si se puede tocar, es un <button>: Enter y Espacio funcionan solos.
  const aviso = el(
    interactivo ? "button" : "div",
    {
      type: interactivo ? "button" : null,
      className: `toast ${tipo}${interactivo ? " toast-interactivo" : ""}`,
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
    "aria-label": placeholder,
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
  const tieneCosto = costoUnitarioExacto(producto) > 0;
  limpiar(nodo);

  if (!tieneCosto) {
    nodo.classList.add("sin-costo");
    nodo.append(el("span", { className: "badge badge-neutro" }, "Falta el costo: anótalo para ver tu ganancia"));
    return;
  }

  nodo.classList.remove("sin-costo");
  const costo = costoUnitario(producto);
  const gan = gananciaUnitaria(producto);
  const mar = margenPorcentaje(producto);
  const nivel = nivelMargen(producto);
  const claseBadge = CLASE_MARGEN[nivel];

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
 * Nota corta para ventas que incluyen productos sin costo anotado.
 * @param {number} cantidad
 * @returns {string}
 */
export function textoSinCosto(cantidad) {
  return `${cantidad} ${sustantivoCantidad(cantidad, "producto vendido", "productos vendidos")} sin costo anotado`;
}

/**
 * Muestra "Precio por confirmar" en Vender solo si el precio es 0 o falta.
 * @param {object} producto
 * @returns {boolean}
 */
export function debeMostrarPrecioPorConfirmar(producto) {
  return Boolean(producto?.precioProvisorio) && !(Number(producto?.ventaPrecio) > 0);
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

const SELECTOR_ENFOCABLES =
  "button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex='-1'])";

/**
 * Mantiene el foco dentro de una caja al presionar Tab o Shift+Tab.
 * Lo usan las ventanas emergentes y la hoja «Tu pedido».
 * @param {HTMLElement} caja
 * @param {KeyboardEvent} evento
 * @returns {boolean} true si el evento quedó atrapado
 */
export function atraparFocoEnCaja(caja, evento) {
  const enfocables = [...caja.querySelectorAll(SELECTOR_ENFOCABLES)].filter((n) => n.offsetParent !== null);
  if (enfocables.length === 0) {
    evento.preventDefault();
    caja.focus();
    return true;
  }
  const primero = enfocables[0];
  const ultimo = enfocables[enfocables.length - 1];
  if (evento.shiftKey && (document.activeElement === primero || document.activeElement === caja)) {
    evento.preventDefault();
    ultimo.focus();
    return true;
  }
  if (!evento.shiftKey && document.activeElement === ultimo) {
    evento.preventDefault();
    primero.focus();
    return true;
  }
  return false;
}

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
      if (actual === null || m.id > actual) m.intentarCerrar({ desdeHistorial: true });
    }
    // Entrada de una ventana que ya se cerró: no mostrar nada y seguir hacia atrás.
    if (actual !== null && idEntradaActual() === actual && !modalAbierto(actual)) {
      history.back();
    }
  });

  document.addEventListener("keydown", (e) => {
    const arriba = pilaModales[pilaModales.length - 1];
    if (!arriba) return;
    if (e.key === "Escape") {
      e.preventDefault();
      arriba.intentarCerrar();
    } else if (e.key === "Tab") {
      // Mantener el foco dentro de la ventana de arriba.
      atraparFocoEnCaja(arriba.caja, e);
    }
  });
}

/**
 * Serializa el estado actual de los campos e imágenes dentro del modal para detectar cambios.
 * @param {HTMLElement} caja
 * @returns {string}
 */
function snapshotCampos(caja) {
  const campos = [...caja.querySelectorAll("input, select, textarea")]
    .filter((c) => c.type !== "file")
    .map((c) => (c.type === "checkbox" || c.type === "radio" ? (c.checked ? "1" : "0") : c.value));
  const fotos = [...caja.querySelectorAll("img")].map((img) => img.getAttribute("src") || "");
  return JSON.stringify({ campos, fotos });
}

/**
 * Abre un modal en #modal-raiz y devuelve funciones para cerrarlo.
 * Se cierra con el botón «atrás» del celular, con Esc o tocando fuera.
 * Con avisarSiCambia: true pregunta antes de cerrar si algún campo cambió.
 */
export function mostrarModal({ titulo, contenido, alCerrar, apilar = false, avisarSiCambia = false, anchoCompleto = false }) {
  const raiz = document.getElementById("modal-raiz");
  if (!apilar) {
    // Reemplaza las ventanas abiertas (sin avisarles, como antes).
    pilaModales.length = 0;
    limpiar(raiz);
  }

  const id = ++contadorModal;
  const focoPrevio = document.activeElement;
  const fondo = el("div", { className: `modal-fondo${anchoCompleto ? " modal-fondo-completo" : ""}` });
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

  const estadoInicial = avisarSiCambia ? snapshotCampos(caja) : null;
  // Mientras se guarda (p. ej. al cobrar), cerrar no debe preguntar «¿Salir sin guardar?».
  let sinAviso = false;
  const hayCambios = () => avisarSiCambia && !sinAviso && snapshotCampos(caja) !== estadoInicial;

  let cerrado = false;
  let confirmandoSalida = false;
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

  const intentarCerrar = async ({ desdeHistorial = false } = {}) => {
    if (cerrado) return;
    if (!hayCambios()) {
      cerrar({ desdeHistorial });
      return;
    }
    if (desdeHistorial) {
      if (!entradasModal.includes(id)) {
        entradasModal.push(id);
      }
      history.pushState({ zmModal: id }, "");
    }
    if (confirmandoSalida) return;
    confirmandoSalida = true;
    try {
      const salir = await confirmar(
        "Si sales ahora, perderás los cambios que hiciste.",
        "¿Salir sin guardar?",
        { textoCancelar: "Seguir editando", textoConfirmar: "Salir", peligro: true }
      );
      if (salir) {
        cerrar();
      }
    } finally {
      confirmandoSalida = false;
    }
  };

  fondo.addEventListener("click", (e) => {
    if (e.target === fondo) intentarCerrar();
  });
  fondo.append(caja);
  raiz.append(fondo);
  pilaModales.push({ id, cerrar, intentarCerrar, caja });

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
  // Devuelve funciones sin argumentos para que onClick: cerrar no reciba el evento.
  return {
    cerrar: () => cerrar(),
    intentarCerrar: () => intentarCerrar(),
    guardandoSinAviso: (activo) => { sinAviso = Boolean(activo); }
  };
}

/**
 * Diálogo de confirmación que resuelve a true o false.
 * @param {string} mensaje
 * @param {string} [titulo]
 * @param {{ textoConfirmar?: string, textoCancelar?: string, peligro?: boolean }} [opciones]
 */
export function confirmar(
  mensaje,
  titulo = "Confirmar",
  { textoConfirmar = "Confirmar", textoCancelar = "Cancelar", peligro = false } = {}
) {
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
        el("button", { type: "button", className: "btn btn-suave", onClick: () => finalizar(false) }, textoCancelar),
        el(
          "button",
          { type: "button", className: `btn ${peligro ? "btn-peligro" : "btn-primario"}`, onClick: () => finalizar(true) },
          textoConfirmar
        )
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
export function agregarVerMasSiFalta(contenedor, total, mostrados, alExpandir, porPagina = LIMITE_LISTA) {
  const restantes = total - mostrados;
  if (restantes <= 0) return;
  const siguientes = Math.min(porPagina, restantes);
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

const ICONOS_LINEA = {
  ojo: [
    "M10 12a2 2 0 1 0 4 0a2 2 0 0 0 -4 0",
    "M21 12c-2.4 4 -5.4 6 -9 6c-3.6 0 -6.6 -2 -9 -6c2.4 -4 5.4 -6 9 -6c3.6 0 6.6 2 9 6"
  ],
  ojoTachado: [
    "M10.585 10.587a2 2 0 0 0 2.829 2.828",
    "M16.681 16.673a8.717 8.717 0 0 1 -4.681 1.327c-3.6 0 -6.6 -2 -9 -6c1.272 -2.12 2.712 -3.678 4.32 -4.674m2.86 -1.146a9.055 9.055 0 0 1 1.82 -.18c3.6 0 6.6 2 9 6c-.666 1.11 -1.379 2.067 -2.138 2.87",
    "M3 3l18 18"
  ],
  alerta: [
    "M12 9v4",
    "M10.363 3.591l-8.106 13.534a1.914 1.914 0 0 0 1.636 2.871h16.214a1.914 1.914 0 0 0 1.636 -2.87l-8.106 -13.536a1.914 1.914 0 0 0 -3.274 0z",
    "M12 16h.01"
  ],
  camara: [
    "M5 7h1a2 2 0 0 0 2 -2a1 1 0 0 1 1 -1h6a1 1 0 0 1 1 1a2 2 0 0 0 2 2h1a2 2 0 0 1 2 2v9a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-9a2 2 0 0 1 2 -2",
    "M9 13a3 3 0 1 0 6 0a3 3 0 0 0 -6 0"
  ]
};

/**
 * Crea un botón ✕ accesible para cerrar fichas u hojas de acciones.
 * @param {() => void} alCerrar
 * @param {string} [etiqueta]
 * @returns {HTMLButtonElement}
 */
export function crearBotonCerrar(alCerrar, etiqueta = "Cerrar") {
  return el(
    "button",
    {
      type: "button",
      className: "btn btn-suave btn-chico ficha-cerrar",
      "aria-label": etiqueta,
      onClick: () => alCerrar()
    },
    "✕"
  );
}

/**
 * Crea un ícono SVG de línea coherente con los de la barra de navegación.
 * @param {"ojo"|"ojoTachado"|"alerta"|"camara"} tipo
 * @param {string} [clase]
 * @returns {SVGSVGElement}
 */
export function crearIcono(tipo, clase = "icono") {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("class", clase);
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  for (const d of ICONOS_LINEA[tipo] || []) {
    const path = document.createElementNS(ns, "path");
    path.setAttribute("d", d);
    svg.appendChild(path);
  }
  return svg;
}

/**
 * Formatea el monto de la Caja de hoy o lo oculta como «$ •••••».
 * @param {number} total
 * @param {boolean} oculto
 * @returns {string}
 */
export function textoTotalCaja(total, oculto) {
  return oculto ? "$ •••••" : formatoPesos(total);
}

const BILLETES_CHILENOS = [1000, 2000, 5000, 10000, 20000];

/**
 * Devuelve «Justo» y billetes chilenos mayores o iguales al total, máximo 4 botones en total.
 * @param {number} total
 * @returns {Array<{ monto: number, etiqueta: string }>}
 */
export function montosRapidosEfectivo(total) {
  const montoTotal = Math.max(0, Math.round(Number(total) || 0));
  const salida = [{ monto: montoTotal, etiqueta: "Justo" }];
  for (const billete of BILLETES_CHILENOS) {
    if (salida.length >= 4) break;
    if (billete >= montoTotal) {
      salida.push({ monto: billete, etiqueta: formatoPesos(billete) });
    }
  }
  return salida;
}


/**
 * Deja solo «todos» y los filtros con al menos 1 coincidencia.
 * @param {Array<[string, string]>} filtros
 * @param {(id: string) => number} contarFn
 * @returns {Array<{ id: string, etiqueta: string, cantidad: number }>}
 */
export function filtrarChipsConResultados(filtros, contarFn) {
  const salida = [];
  for (const [id, etiqueta] of filtros) {
    const cantidad = contarFn(id);
    if (id === "todos" || cantidad > 0) {
      salida.push({ id, etiqueta, cantidad });
    }
  }
  return salida;
}

/**
 * Muestra un desvanecido en el borde derecho de una fila desplazable si quedan elementos fuera de vista.
 * @param {HTMLElement} fila
 */
export function activarDesvanecidoHorizontal(fila) {
  if (!fila) return;
  const actualizar = () => {
    const hayMas = fila.scrollWidth - fila.scrollLeft - fila.clientWidth > 2;
    fila.classList.toggle("con-mas-derecha", hayMas);
  };
  if (!fila.dataset.desvanecidoListo) {
    fila.dataset.desvanecidoListo = "1";
    fila.addEventListener("scroll", actualizar, { passive: true });
    if (typeof ResizeObserver !== "undefined") {
      const obs = new ResizeObserver(actualizar);
      obs.observe(fila);
    } else if (typeof window !== "undefined") {
      window.addEventListener("resize", actualizar);
    }
  }
  if (typeof requestAnimationFrame === "function") {
    requestAnimationFrame(actualizar);
  } else {
    actualizar();
  }
}
