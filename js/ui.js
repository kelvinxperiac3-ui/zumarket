import { normalizarTexto } from "./buscar.js";
import {
  costoUnitario,
  formatoPesos,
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
      mar === null ? "—" : el("span", { className: `badge ${claseBadge}` }, `${mar}%`)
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

/**
 * Abre un modal en #modal-raiz y devuelve una función para cerrarlo.
 */
export function mostrarModal({ titulo, contenido, alCerrar, apilar = false }) {
  const raiz = document.getElementById("modal-raiz");
  if (!apilar) {
    limpiar(raiz);
  }

  const fondo = el("div", { className: "modal-fondo" });
  const cerrar = () => {
    fondo.remove();
    if (typeof alCerrar === "function") alCerrar();
  };

  fondo.addEventListener("click", (e) => {
    if (e.target === fondo) cerrar();
  });

  fondo.append(
    el(
      "div",
      { className: "modal-caja", role: "dialog", "aria-modal": "true" },
      titulo ? el("h2", { className: "modal-titulo" }, titulo) : null,
      contenido
    )
  );

  raiz.append(fondo);
  return { cerrar };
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
