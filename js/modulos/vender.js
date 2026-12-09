import { filtrarProductosVenta } from "../buscar.js";
import {
  agregarLineaCarrito,
  cantidadEnCarrito,
  guardarCarrito,
  limpiarCarritoGuardado,
  restarLineaCarrito,
  resumenCarrito,
  restaurarCarrito
} from "../carrito.js";
import {
  descargarYRegistrarRespaldo,
  evaluarAvisoRespaldo,
  posponerAvisoRespaldo
} from "../cuidado-datos.js";
import { anularVentaDB, contar, guardar, listar, registrarVenta, ventasEntre } from "../db.js";
import { esFotoValida } from "../fotos.js";
import {
  costoUnitarioVenta,
  desgloseLinea,
  formatoCantidad,
  formatoMiles,
  formatoPesos,
  parsearCantidad,
  parsearPesos,
  subtotalLinea,
  totalesVenta
} from "../precios.js";
import {
  actualizarVistaPreviaMargen,
  agregarVerMasSiFalta,
  atraparFocoEnCaja,
  conBloqueo,
  confirmar,
  crearBotonCerrar,
  crearBuscador,
  crearIcono,
  crearMiniatura,
  debeMostrarPrecioPorConfirmar,
  el,
  estadoStock,
  etiquetaGrupo,
  etiquetaParaCampo,
  fechaLocalISO,
  formatoFechaHora,
  formatoHora,
  grupoCampo,
  limpiar,
  montosRapidosEfectivo,
  mostrarErrorCarga,
  mostrarModal,
  rangoDiaLocalISO,
  resumenCajaPorMetodo,
  resumenGananciaVentas,
  sustantivoCantidad,
  textoPrecioVenta,
  textoSinCosto,
  textoTotalCaja,
  toast
} from "../ui.js";

function textoDesgloseClaro(texto) {
  return String(texto || "").replace(/\bc\/u\b/g, "cada uno");
}

const CLAVE_OCULTAR_CAJA = "zumarket-ocultar-caja";
const RESULTADOS_POR_PAGINA = 8;

function normalizarSinTildes(texto) {
  return String(texto ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

/**
 * Devuelve el nombre como nodos de texto, con la parte que coincide con la búsqueda
 * dentro de <strong>. Solo resalta si el texto aparece tal cual, ignorando mayúsculas
 * y tildes; si la búsqueda tiene faltas, devuelve el nombre sin negrita.
 */
function nombreResaltado(nombre, consulta) {
  const texto = String(nombre ?? "");
  const buscado = normalizarSinTildes(String(consulta ?? "").trim());
  if (!buscado) return [document.createTextNode(texto)];

  let normalizado = "";
  const mapa = [];
  let desplazamiento = 0;
  for (const caracter of texto) {
    const pieza = normalizarSinTildes(caracter);
    for (let i = 0; i < pieza.length; i++) {
      mapa.push({ inicio: desplazamiento, fin: desplazamiento + caracter.length });
    }
    normalizado += pieza;
    desplazamiento += caracter.length;
  }

  const posicion = normalizado.indexOf(buscado);
  if (posicion < 0) return [document.createTextNode(texto)];

  const inicio = mapa[posicion].inicio;
  const fin = mapa[posicion + buscado.length - 1].fin;
  return [
    document.createTextNode(texto.slice(0, inicio)),
    el("strong", {}, texto.slice(inicio, fin)),
    document.createTextNode(texto.slice(fin))
  ];
}

function leerCajaOculta() {
  try {
    return localStorage.getItem(CLAVE_OCULTAR_CAJA) === "1";
  } catch {
    return false;
  }
}

function guardarCajaOculta(oculto) {
  try {
    if (oculto) {
      localStorage.setItem(CLAVE_OCULTAR_CAJA, "1");
    } else {
      localStorage.removeItem(CLAVE_OCULTAR_CAJA);
    }
  } catch {
    // Si localStorage no está disponible, el estado sigue funcionando en memoria.
  }
}

function pedirPrecioModal(producto) {
  return new Promise((resolve) => {
    let resuelto = false;
    const finalizar = (res) => {
      if (resuelto) return;
      resuelto = true;
      cerrar();
      resolve(res);
    };

    const vistaPrevia = el("div", { className: "vista-previa-cuentas" });
    const inputPrecio = el("input", {
      type: "text",
      inputmode: "numeric",
      autocomplete: "off",
      className: "campo",
      placeholder: "Ej: 1.500"
    });
    const checkGuardar = el("input", { type: "checkbox", checked: true, id: "chk-guardar-precio" });

    const refrescarPrevia = () => {
      const precio = parsearPesos(inputPrecio.value);
      const ventaTemp = precio !== null && Number.isFinite(precio) && precio > 0 ? precio : null;
      actualizarVistaPreviaMargen(vistaPrevia, { ...producto, ventaPrecio: ventaTemp });
    };
    inputPrecio.addEventListener("input", refrescarPrevia);
    refrescarPrevia();

    const form = el(
      "form",
      {
        onSubmit: (e) => {
          e.preventDefault();
          const precio = parsearPesos(inputPrecio.value);
          if (precio === null || !Number.isFinite(precio) || precio <= 0) {
            toast("Ingresa un precio válido mayor a 0", "aviso");
            return;
          }
          finalizar({ precio, guardarEnProducto: checkGuardar.checked });
        }
      },
      el("p", { className: "texto-suave" }, `${producto.nombre}${producto.variante ? ` (${producto.variante})` : ""}`),
      vistaPrevia,
      grupoCampo("Precio de venta ($)", inputPrecio),
      el(
        "label",
        { style: "display:flex;align-items:center;gap:8px;min-height:44px;cursor:pointer;" },
        checkGuardar,
        "Guardar como precio del producto"
      ),
      el(
        "div",
        { className: "modal-acciones" },
        el("button", { type: "button", className: "btn btn-suave", onClick: () => intentarCerrar() }, "Cancelar"),
        el("button", { type: "submit", className: "btn btn-primario" }, "Usar precio")
      )
    );

    const { cerrar, intentarCerrar } = mostrarModal({
      titulo: "Producto sin precio",
      contenido: form,
      avisarSiCambia: true,
      alCerrar: () => {
        if (!resuelto) {
          resuelto = true;
          resolve(null);
        }
      }
    });
    inputPrecio.focus();
  });
}

function abrirFichaAgregar(producto, yaEnCarrito = 0) {
  return new Promise((resolve) => {
    let resuelto = false;
    const finalizar = (res) => {
      if (resuelto) return;
      resuelto = true;
      cerrar();
      resolve(res);
    };

    const esKilo = producto.formaVenta === "kilo";
    const stockDisp = Number(producto.stock) || 0;
    const sinStock = stockDisp <= 0;
    const stockBajo = stockDisp <= Number(producto.stockMinimo ?? 2);
    const claseStock = sinStock ? "badge-peligro" : stockBajo ? "badge-aviso" : "badge-neutro";
    const precioTexto = `${formatoPesos(producto.ventaPrecio)}${esKilo ? " /kg" : ""}`;

    const inputCant = el("input", {
      type: "text",
      inputmode: esKilo ? "decimal" : "numeric",
      enterkeyhint: "go",
      autocomplete: "off",
      className: "campo ficha-input-cant",
      "aria-label": esKilo ? "Kilos a vender" : "Cantidad",
      placeholder: esKilo ? "Ej: 0,25" : "1",
      value: esKilo ? "0,25" : "1"
    });

    const vistaResumen = el("div", { className: "ficha-resumen" });
    const avisoStock = el("div", { className: "ficha-aviso-stock", hidden: true });
    const btnAgregar = el("button", { type: "submit", className: "btn btn-primario btn-ancho" }, "Agregar al carrito");

    let botonesRapidos = null;
    let selectorCantidad = null;

    if (esKilo) {
      const opcionesRapidas = [
        [0.1, "100 g"],
        [0.25, "250 g"],
        [0.5, "500 g"],
        [1, "1 kg"]
      ];
      botonesRapidos = el("div", { className: "kilos-fila" });
      for (const [kg, etiqueta] of opcionesRapidas) {
        botonesRapidos.append(
          el(
            "button",
            {
              type: "button",
              className: "chip-filtro",
              dataset: { kg: String(kg) },
              onClick: () => {
                inputCant.value = formatoCantidad(kg);
                actualizarVistaPrevia();
              }
            },
            etiqueta
          )
        );
      }
      selectorCantidad = el(
        "div",
        { className: "grupo-campo" },
        etiquetaParaCampo(el("label", {}, "Kilos a vender"), inputCant),
        botonesRapidos,
        inputCant
      );
    } else {
      const ajustarEntero = (delta) => {
        const actual = parsearCantidad(inputCant.value);
        const base = actual !== null && Number.isFinite(actual) && actual >= 1 ? Math.floor(actual) : 1;
        const siguiente = Math.max(1, base + delta);
        inputCant.value = String(siguiente);
        actualizarVistaPrevia();
      };

      selectorCantidad = el(
        "div",
        { className: "grupo-campo" },
        etiquetaParaCampo(el("label", {}, "Cantidad"), inputCant),
        el(
          "div",
          { className: "ficha-cantidad-fila" },
          el(
            "button",
            {
              type: "button",
              className: "btn btn-suave ficha-btn-paso",
              "aria-label": "Restar",
              onClick: () => ajustarEntero(-1)
            },
            "−"
          ),
          inputCant,
          el(
            "button",
            {
              type: "button",
              className: "btn btn-suave ficha-btn-paso",
              "aria-label": "Sumar",
              onClick: () => ajustarEntero(1)
            },
            "+"
          )
        )
      );
    }

    function actualizarVistaPrevia() {
      const cant = parsearCantidad(inputCant.value);
      if (botonesRapidos) {
        for (const btn of botonesRapidos.children) {
          const val = Number(btn.dataset.kg);
          btn.classList.toggle("activo", cant !== null && Math.abs(cant - val) < 0.0001);
        }
      }

      const valida = cant !== null && Number.isFinite(cant) && cant > 0 && (esKilo || Number.isInteger(cant));
      limpiar(vistaResumen);

      if (!valida) {
        vistaResumen.append(el("div", { className: "texto-suave" }, "Ingresa una cantidad válida"));
        avisoStock.hidden = true;
        avisoStock.textContent = "";
        btnAgregar.textContent = "Agregar al carrito";
        return;
      }

      const d = desgloseLinea(producto, cant);
      vistaResumen.append(
        el(
          "div",
          { className: "ficha-subtotal-fila" },
          el("span", {}, "Subtotal"),
          el("strong", { className: "ficha-subtotal-monto" }, formatoPesos(d.subtotal))
        ),
        d.texto ? el("div", { className: "texto-suave ficha-desglose" }, textoDesgloseClaro(d.texto)) : null
      );

      btnAgregar.textContent = `Agregar al carrito · ${formatoPesos(d.subtotal)}`;

      const totalEnCarrito = parsearCantidad(yaEnCarrito + cant);
      if (totalEnCarrito > stockDisp) {
        avisoStock.hidden = false;
        if (stockDisp <= 0) {
          avisoStock.textContent = "Solo quedan 0 disponibles (el stock quedará negativo)";
        } else if (yaEnCarrito > 0) {
          avisoStock.textContent = `Solo queda${stockDisp === 1 ? "" : "n"} ${formatoCantidad(stockDisp)}${esKilo ? " kg" : ""} (ya tienes ${formatoCantidad(yaEnCarrito)} en el carrito)`;
        } else {
          avisoStock.textContent = `Solo queda${stockDisp === 1 ? "" : "n"} ${formatoCantidad(stockDisp)}${esKilo ? " kg" : ""}`;
        }
      } else {
        avisoStock.hidden = true;
        avisoStock.textContent = "";
      }
    }

    inputCant.addEventListener("input", actualizarVistaPrevia);
    actualizarVistaPrevia();

    const form = el(
      "form",
      {
        novalidate: true,
        onSubmit: async (e) => {
          e.preventDefault();
          const cant = parsearCantidad(inputCant.value);
          if (cant === null || !Number.isFinite(cant) || cant <= 0) {
            toast("Ingresa una cantidad válida mayor a 0", "aviso");
            inputCant.focus();
            return;
          }
          if (!esKilo && !Number.isInteger(cant)) {
            toast("Este producto se vende solo en cantidades enteras", "aviso");
            inputCant.focus();
            return;
          }
          if (esKilo && cant > 10) {
            const seguro = await confirmar(`¿Seguro? Son ${formatoCantidad(cant)} kg`, "Cantidad alta");
            if (!seguro) {
              inputCant.focus();
              inputCant.select();
              return;
            }
          }
          finalizar(cant);
        }
      },
      el(
        "div",
        { className: "ficha-cabecera" },
        esFotoValida(producto.foto) ? crearMiniatura(producto, "ficha-foto") : null,
        el(
          "div",
          { className: "ficha-titulo-bloque" },
          el(
            "h2",
            { className: "modal-titulo", style: "margin:0;" },
            producto.nombre,
            producto.variante ? el("span", { className: "texto-suave", style: "font-weight:500;" }, ` · ${producto.variante}`) : null
          ),
          el(
            "div",
            { className: "item-meta", style: "margin-top:6px;" },
            el("span", { className: "ficha-precio" }, precioTexto),
            el("span", { className: `badge ${claseStock}` }, `Stock: ${formatoCantidad(stockDisp)}${esKilo ? " kg" : ""}`),
            debeMostrarPrecioPorConfirmar(producto) ? el("span", { className: "badge badge-aviso" }, "Precio por confirmar") : null,
            producto.pack ? el("span", { className: "badge badge-exito" }, `${producto.pack.unidades} x ${formatoPesos(producto.pack.precio)}`) : null
          )
        ),
        crearBotonCerrar(() => intentarCerrar())
      ),
      yaEnCarrito > 0
        ? el(
            "div",
            { className: "ficha-en-carrito" },
            `Ya tienes ${formatoCantidad(yaEnCarrito)}${esKilo ? " kg" : ""} en el carrito`
          )
        : null,
      selectorCantidad,
      vistaResumen,
      avisoStock,
      el("div", { style: "margin-top:14px;" }, btnAgregar)
    );

    const { cerrar, intentarCerrar } = mostrarModal({
      titulo: null,
      contenido: form,
      avisarSiCambia: true,
      alCerrar: () => {
        if (!resuelto) {
          resuelto = true;
          resolve(null);
        }
      }
    });
  });
}

function abrirModalCobrar(total, alConfirmar) {
  let metodo = "efectivo";
  const inputPaga = el("input", {
    type: "text",
    inputmode: "numeric",
    autocomplete: "off",
    enterkeyhint: "go",
    className: "campo",
    placeholder: "Ej: 10.000"
  });
  const textoVuelto = el("div", { className: "vuelto-caja", hidden: true });
  const btnConfirmar = el("button", { type: "submit", className: "btn btn-primario" }, "Confirmar venta");

  const montosRapidos = montosRapidosEfectivo(total);

  const actualizarEstadoCobro = () => {
    if (metodo !== "efectivo") {
      btnConfirmar.disabled = false;
      return;
    }
    const raw = inputPaga.value.trim();
    if (raw === "") {
      textoVuelto.hidden = true;
      textoVuelto.textContent = "";
      btnConfirmar.disabled = false;
      return;
    }
    const val = parsearPesos(raw);
    if (val === null || !Number.isFinite(val) || val < 0) {
      textoVuelto.hidden = false;
      textoVuelto.className = "vuelto-caja falta";
      textoVuelto.textContent = "Monto inválido";
      btnConfirmar.disabled = true;
      return;
    }
    const vuelto = val - total;
    textoVuelto.hidden = false;
    if (vuelto >= 0) {
      textoVuelto.className = "vuelto-caja ok";
      textoVuelto.textContent = `Vuelto: ${formatoPesos(vuelto)}`;
      btnConfirmar.disabled = false;
    } else {
      textoVuelto.className = "vuelto-caja falta";
      textoVuelto.textContent = `Faltan ${formatoPesos(Math.abs(vuelto))}`;
      btnConfirmar.disabled = true;
    }
  };
  inputPaga.addEventListener("input", actualizarEstadoCobro);

  const filaBilletes = el(
    "div",
    { className: "billetes-fila" },
    montosRapidos.map(({ monto, etiqueta }) =>
      el(
        "button",
        {
          type: "button",
          className: "btn btn-suave btn-chico",
          onClick: () => {
            inputPaga.value = formatoMiles(monto);
            actualizarEstadoCobro();
          }
        },
        etiqueta
      )
    )
  );

  const bloqueEfectivo = el(
    "div",
    { className: "grupo-campo" },
    etiquetaParaCampo(el("label", {}, "¿Con cuánto paga? (opcional)"), inputPaga),
    inputPaga,
    filaBilletes,
    textoVuelto
  );

  const botonesMetodo = el("div", { className: "filtros-fila" });
  const rotuloMetodo = etiquetaGrupo("Método de pago");
  botonesMetodo.setAttribute("role", "group");
  botonesMetodo.setAttribute("aria-labelledby", rotuloMetodo.id);
  const opciones = [
    ["efectivo", "Efectivo"],
    ["transferencia", "Transferencia"],
    ["tarjeta", "Tarjeta"],
    ["otro", "Otro"]
  ];

  const renderMetodos = () => {
    limpiar(botonesMetodo);
    for (const [id, etiqueta] of opciones) {
      botonesMetodo.append(
        el(
          "button",
          {
            type: "button",
            className: `chip-filtro ${metodo === id ? "activo" : ""}`,
            onClick: () => {
              metodo = id;
              bloqueEfectivo.style.display = metodo === "efectivo" ? "flex" : "none";
              actualizarEstadoCobro();
              renderMetodos();
            }
          },
          etiqueta
        )
      );
    }
  };
  renderMetodos();

  let guardando = false;
  const btnCancelar = el(
    "button",
    {
      type: "button",
      className: "btn btn-suave",
      onClick: () => {
        if (!guardando) intentarCerrar();
      }
    },
    "Cancelar"
  );

  const ejecutarConfirmacion = () => {
    if (guardando || btnConfirmar.disabled) return;
    return conBloqueo(btnConfirmar, async () => {
      let montoPagado = null;
      let vuelto = null;

      if (metodo === "efectivo" && inputPaga.value.trim() !== "") {
        const val = parsearPesos(inputPaga.value);
        if (val === null || !Number.isFinite(val) || val < 0 || val < total) {
          actualizarEstadoCobro();
          inputPaga.focus();
          return;
        }
        montoPagado = val;
        vuelto = val - total;
      }

      guardando = true;
      btnCancelar.disabled = true;
      // alConfirmar cambia la ruta a #vender tras guardar: eso cierra esta ventana sin preguntar.
      guardandoSinAviso(true);
      try {
        await alConfirmar({ metodoPago: metodo, montoPagado, vuelto });
        cerrar();
      } finally {
        guardandoSinAviso(false);
        guardando = false;
        btnCancelar.disabled = false;
      }
    });
  };

  const contenido = el(
    "form",
    {
      novalidate: true,
      onSubmit: (e) => {
        e.preventDefault();
        ejecutarConfirmacion();
      }
    },
    el("div", { style: "font-size:1.4rem;font-weight:800;margin-bottom:12px;" }, `Total: ${formatoPesos(total)}`),
    el("div", { className: "grupo-campo" }, rotuloMetodo.nodo, botonesMetodo),
    bloqueEfectivo,
    el("div", { className: "modal-acciones" }, btnCancelar, btnConfirmar)
  );

  const { cerrar, intentarCerrar, guardandoSinAviso } = mostrarModal({ titulo: "Cobrar venta", contenido, avisarSiCambia: true });
}

const METODOS_PAGO = {
  efectivo: "Efectivo",
  transferencia: "Transferencia",
  tarjeta: "Tarjeta",
  otro: "Otro"
};

function etiquetaMetodo(metodo) {
  return METODOS_PAGO[metodo] || "Otro";
}

function fechaAyerISO() {
  const f = new Date();
  f.setDate(f.getDate() - 1);
  return fechaLocalISO(f);
}

function confirmarAnulacionModal(venta, onConfirmar) {
  return new Promise((resolve) => {
    let resuelto = false;
    let procesando = false;
    const finalizar = (val) => {
      if (resuelto) return;
      resuelto = true;
      cerrar();
      resolve(val);
    };

    const inpMotivo = el("input", {
      type: "text",
      className: "campo",
      placeholder: "Ej: se arrepintió, error de cobro..."
    });
    const btnCancelar = el(
      "button",
      {
        type: "button",
        className: "btn btn-suave",
        onClick: () => {
          if (!procesando) intentarCerrar();
        }
      },
      "Cancelar"
    );
    const btnAnular = el("button", { type: "submit", className: "btn btn-peligro" }, "Anular");

    const form = el(
      "form",
      {
        onSubmit: async (e) => {
          e.preventDefault();
          if (procesando || btnAnular.disabled) return;
          procesando = true;
          btnCancelar.disabled = true;
          try {
            await conBloqueo(btnAnular, () => onConfirmar(inpMotivo.value.trim()));
            finalizar(true);
          } catch (err) {
            toast(err.message || "No se pudo anular la venta", "peligro", 4000);
          } finally {
            procesando = false;
            btnCancelar.disabled = false;
          }
        }
      },
      el("p", {}, `¿Anular la venta de ${formatoPesos(venta.total)}? Se devolverá el stock.`),
      grupoCampo("Motivo (opcional)", inpMotivo),
      el("div", { className: "modal-acciones" }, btnCancelar, btnAnular)
    );

    const { cerrar, intentarCerrar } = mostrarModal({
      titulo: "Anular venta",
      contenido: form,
      apilar: true,
      avisarSiCambia: true,
      alCerrar: () => {
        if (!resuelto) {
          resuelto = true;
          resolve(false);
        }
      }
    });
    inpMotivo.focus();
  });
}

export function render(contenedor, opciones = {}) {
  let productos = [];
  let ventasHoy = [];
  let totalVentasBD = 0;
  let busqueda = "";
  let limiteVisible = RESULTADOS_POR_PAGINA;
  let procesandoVenta = false;
  let procesandoAnulacion = false;
  let carritoRestaurado = false;
  let cajaOculta = leerCajaOculta();
  let vistaActiva = opciones?.ruta === "carrito" ? "carrito" : "vender";
  let enfocarHojaPendiente = vistaActiva === "carrito";
  let destruido = false;
  const carrito = [];

  const zonaAvisoRespaldo = el("div", {});
  const zonaCajaTop = el("div", { className: "caja-top-barra" });
  const zonaBuscador = el("div", { className: "buscador-caja buscador-flotante" });
  zonaBuscador.append(
    crearBuscador({
      placeholder: "¿Qué vas a vender?",
      valor: busqueda,
      onInput: (texto) => {
        busqueda = texto;
        limiteVisible = RESULTADOS_POR_PAGINA;
        renderLista();
      }
    })
  );

  const zonaLista = el("div", { className: "cuadricula-venta" });
  const zonaBarraCarrito = el("div", {});
  const zonaVistaCarrito = el("div", {});

  contenedor.append(zonaCajaTop, zonaBuscador, zonaAvisoRespaldo, zonaLista, zonaBarraCarrito, zonaVistaCarrito);

  async function renderAvisoRespaldo() {
    limpiar(zonaAvisoRespaldo);
    try {
      const estado = await evaluarAvisoRespaldo(totalVentasBD > 0);
      if (destruido) return;
      if (!estado.mostrar) return;

      const textoAviso =
        estado.dias === null
          ? "Guarda un respaldo de tus datos"
          : `Último respaldo: hace ${estado.dias} ${sustantivoCantidad(estado.dias, "día")}`;

      const btnGuardarAhora = el(
        "button",
        {
          type: "button",
          className: "btn btn-primario btn-chico",
          onClick: () =>
            conBloqueo(btnGuardarAhora, async () => {
              try {
                await descargarYRegistrarRespaldo();
                limpiar(zonaAvisoRespaldo);
                toast("Respaldo descargado", "exito");
              } catch (err) {
                toast(`Error al guardar respaldo: ${err.message}`, "peligro");
              }
            })
        },
        "Guardar"
      );

      const btnMasTarde = el(
        "button",
        {
          type: "button",
          className: "btn btn-suave btn-chico aviso-respaldo-cerrar",
          "aria-label": "Más tarde",
          title: "Más tarde",
          onClick: async () => {
            await posponerAvisoRespaldo();
            limpiar(zonaAvisoRespaldo);
          }
        },
        "✕"
      );

      zonaAvisoRespaldo.append(
        el(
          "div",
          { className: "aviso-respaldo" },
          el("span", { className: "aviso-respaldo-texto" }, textoAviso),
          el("div", { className: "aviso-respaldo-acciones" }, btnGuardarAhora, btnMasTarde)
        )
      );
    } catch {
      // Si falla la evaluación del aviso, no bloquea las ventas.
    }
  }

  async function cargarDatos() {
    try {
      const { desdeISO, hastaISO } = rangoDiaLocalISO(fechaLocalISO());
      const [todosProd, delDia, cantVentas] = await Promise.all([
        listar("productos"),
        ventasEntre(desdeISO, hastaISO),
        contar("ventas")
      ]);
      if (destruido) return;
      productos = todosProd.filter((p) => p.tipo === "venta" && p.activo !== false);
      ventasHoy = delDia;
      totalVentasBD = cantVentas;
      if (!carritoRestaurado) {
        const { lineas, quitados } = restaurarCarrito(productos);
        carrito.length = 0;
        carrito.push(...lineas);
        carritoRestaurado = true;
        if (quitados > 0) {
          toast(
            quitados === 1
              ? "Se quitó 1 producto del carrito porque ya no está disponible"
              : `Se quitaron ${quitados} productos del carrito porque ya no están disponibles`,
            "aviso"
          );
        }
      }
      await renderAvisoRespaldo();
      if (destruido) return;
      renderTodo();
    } catch {
      if (destruido) return;
      vistaActiva = "vender";
      mostrarErrorCarga(contenedor, () => {
        limpiar(contenedor);
        contenedor.append(zonaCajaTop, zonaBuscador, zonaAvisoRespaldo, zonaLista, zonaBarraCarrito, zonaVistaCarrito);
        vistaActiva = window.location.hash === "#carrito" ? "carrito" : "vender";
        cargarDatos();
      });
    }
  }

  function reemplazarCarrito(nuevasLineas) {
    carrito.length = 0;
    carrito.push(...nuevasLineas);
    guardarCarrito(carrito);
  }

  function irACarrito() {
    if (window.location.hash !== "#carrito") {
      window.location.hash = "#carrito";
    } else {
      if (vistaActiva !== "carrito") enfocarHojaPendiente = true;
      vistaActiva = "carrito";
      renderVistaCarrito();
      renderBarraCarrito();
    }
  }

  function irAVender() {
    if (window.location.hash !== "#vender") {
      window.location.hash = "#vender";
    } else {
      vistaActiva = "vender";
      renderVistaCarrito();
      renderLista();
      renderBarraCarrito();
    }
  }

  /**
   * Agrega un producto al pedido. Con `rapido` (botón «+» de la tarjeta) suma 1 unidad sin abrir
   * la ficha, salvo los productos por kilo, que siempre necesitan elegir el peso.
   */
  async function agregarAlCarrito(prod, { rapido = false } = {}) {
    let productoTrabajo = prod;
    let precioUsado = null;

    if (productoTrabajo.ventaPrecio === null || productoTrabajo.ventaPrecio === undefined) {
      const resp = await pedirPrecioModal(productoTrabajo);
      if (!resp) return;
      productoTrabajo = { ...productoTrabajo, ventaPrecio: resp.precio, precioProvisorio: false };
      if (resp.guardarEnProducto) {
        productoTrabajo.actualizado = new Date().toISOString();
        await guardar("productos", productoTrabajo);
        const idx = productos.findIndex((p) => p.id === productoTrabajo.id);
        if (idx >= 0) productos[idx] = productoTrabajo;
        toast("Precio guardado en el producto", "exito");
      } else {
        precioUsado = resp.precio;
      }
    }

    const yaEnCarrito = cantidadEnCarrito(carrito, productoTrabajo.id);
    const sumaDirecta = rapido && productoTrabajo.formaVenta !== "kilo";
    const cantidadAgregar = sumaDirecta ? 1 : await abrirFichaAgregar(productoTrabajo, yaEnCarrito);
    if (!cantidadAgregar) return;

    reemplazarCarrito(agregarLineaCarrito(carrito, productoTrabajo, cantidadAgregar, precioUsado));

    const nombreToast = productoTrabajo.variante
      ? `${productoTrabajo.nombre} (${productoTrabajo.variante})`
      : productoTrabajo.nombre;

    if (sumaDirecta) {
      const quedaNegativo = yaEnCarrito + cantidadAgregar > (Number(productoTrabajo.stock) || 0);
      const texto = quedaNegativo
        ? `Agregado sin stock: ${nombreToast} · Deshacer`
        : `Agregado: ${nombreToast} · Deshacer`;
      toast(texto, quedaNegativo ? "aviso" : "exito", 4000, {
        alTocar: () => {
          reemplazarCarrito(restarLineaCarrito(carrito, productoTrabajo.id, cantidadAgregar));
          renderLista();
          renderBarraCarrito();
        }
      });
    } else {
      toast(`Agregado: ${nombreToast}`, "exito", 1800);
    }

    renderLista();
    renderBarraCarrito(true);
  }

  function refrescarCarritoUI() {
    renderVistaCarrito();
    renderLista();
    renderBarraCarrito();
  }

  function cambiarCantidadCarrito(index, nuevaCantidad) {
    const linea = carrito[index];
    if (!linea) return;
    const prod = linea.producto;
    const esKilo = prod.formaVenta === "kilo";
    const cant = parsearCantidad(nuevaCantidad);

    if (cant !== null && Number.isFinite(cant) && cant <= 0) {
      quitarLineaCarrito(index);
      return;
    }
    if (cant === null || !Number.isFinite(cant)) {
      toast("La cantidad debe ser mayor a 0", "aviso");
      renderVistaCarrito();
      return;
    }
    if (!esKilo && !Number.isInteger(cant)) {
      toast("Este producto se vende solo en cantidades enteras", "aviso");
      renderVistaCarrito();
      return;
    }

    linea.cantidad = cant;
    guardarCarrito(carrito);
    if (prod.stock - cant < 0) {
      toast(`Stock insuficiente de ${prod.nombre} (quedará negativo)`, "aviso");
    }
    refrescarCarritoUI();
  }

  function textoDetalleLinea(producto, cantidad) {
    const d = desgloseLinea(producto, cantidad);
    if (producto.formaVenta === "kilo") {
      return `${formatoPesos(producto.ventaPrecio)} /kg`;
    }
    if (d.packsCompletos > 0) {
      return `${formatoPesos(d.precioUnitario)} cada uno · ${d.texto}`;
    }
    return textoDesgloseClaro(d.texto);
  }

  function quitarLineaCarrito(index) {
    const [quitada] = carrito.splice(index, 1);
    if (!quitada) return;
    guardarCarrito(carrito);
    refrescarCarritoUI();

    toast("Quitado · Deshacer", "info", 4000, {
      alTocar: () => {
        const yaExiste = carrito.some((item) => item.producto.id === quitada.producto.id);
        if (yaExiste) {
          reemplazarCarrito(agregarLineaCarrito(carrito, quitada.producto, quitada.cantidad, quitada.precioUsado));
        } else {
          carrito.splice(Math.min(index, carrito.length), 0, quitada);
          guardarCarrito(carrito);
        }
        refrescarCarritoUI();
      }
    });
  }

  function vaciarCarrito() {
    if (carrito.length === 0) return;
    const respaldoLineas = carrito.map((linea) => ({ ...linea }));
    carrito.length = 0;
    limpiarCarritoGuardado();
    refrescarCarritoUI();

    toast("Pedido vaciado · Deshacer", "info", 4000, {
      alTocar: () => {
        if (carrito.length === 0) {
          reemplazarCarrito(respaldoLineas);
        } else {
          let combinado = carrito;
          for (const linea of respaldoLineas) {
            combinado = agregarLineaCarrito(combinado, linea.producto, linea.cantidad, linea.precioUsado);
          }
          reemplazarCarrito(combinado);
        }
        refrescarCarritoUI();
      }
    });
  }

  async function confirmarVenta({ metodoPago, montoPagado, vuelto }) {
    if (procesandoVenta || carrito.length === 0) return;
    procesandoVenta = true;

    try {
      const items = carrito.map((linea) => {
        const p = linea.producto;
        const sub = subtotalLinea(p, linea.cantidad);
        return {
          productoId: p.id,
          nombre: p.variante ? `${p.nombre} (${p.variante})` : p.nombre,
          cantidad: linea.cantidad,
          precioUnitario: Number(p.ventaPrecio) || 0,
          subtotal: sub,
          costoUnitario: costoUnitarioVenta(p)
        };
      });

      const totales = totalesVenta(items);
      const ahora = new Date().toISOString();
      const venta = {
        id: `v_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        fecha: ahora,
        items,
        total: totales.total,
        costoTotal: totales.costoTotal,
        ganancia: totales.ganancia,
        metodoPago,
        clienteId: null,
        anulada: false
      };

      if (metodoPago === "efectivo" && montoPagado !== null && montoPagado !== undefined) {
        venta.montoPagado = montoPagado;
        venta.vuelto = vuelto;
      }

      const lineasStock = carrito.map((linea) => ({
        productoId: linea.producto.id,
        cantidad: linea.cantidad
      }));

      await registrarVenta(venta, lineasStock);

      carrito.length = 0;
      limpiarCarritoGuardado();
      vistaActiva = "vender";
      if (window.location.hash !== "#vender") {
        window.location.hash = "#vender";
      }
      renderVistaCarrito();
      renderBarraCarrito();
      const tieneVuelto = metodoPago === "efectivo" && vuelto !== null && vuelto !== undefined;
      const mensajeGuardado = tieneVuelto
        ? `Venta guardada · Vuelto ${formatoPesos(vuelto)}`
        : "Venta guardada";
      toast(mensajeGuardado, "exito", tieneVuelto ? 8000 : 5000, { cerrarAlTocar: true });
      await cargarDatos();
    } catch (err) {
      toast(`No se pudo guardar la venta: ${err.message}`, "peligro", 4000);
      throw err;
    } finally {
      procesandoVenta = false;
    }
  }

  async function anularVentaConMotivo(venta, alFinalizar) {
    if (procesandoAnulacion) return;
    procesandoAnulacion = true;
    try {
      const anulada = await confirmarAnulacionModal(venta, async (motivo) => {
        await anularVentaDB(venta.id, motivo);
      });
      if (!anulada) return;
      toast("Venta anulada y stock devuelto", "aviso");
      await cargarDatos();
      if (typeof alFinalizar === "function") {
        await alFinalizar();
      }
    } finally {
      procesandoAnulacion = false;
    }
  }

  function abrirDetalleVenta(venta, alActualizar) {
    const items = Array.isArray(venta.items) ? venta.items : [];
    const listaItems = el(
      "div",
      { className: "detalle-venta-items" },
      items.map((it) =>
        el(
          "div",
          { className: "detalle-venta-item" },
          el(
            "div",
            {},
            el("div", { style: "font-weight:600;" }, it.nombre || "Producto"),
            el(
              "div",
              { className: "texto-suave", style: "font-size:0.85rem;" },
              `${formatoCantidad(it.cantidad)} × ${formatoPesos(it.precioUnitario)}`
            )
          ),
          el("strong", {}, formatoPesos(it.subtotal))
        )
      )
    );

    const ganDetalle = resumenGananciaVentas([venta]);
    const bloquePago = el("div", { className: "detalle-venta-totales" });
    bloquePago.append(
      el("div", { className: "detalle-fila" }, el("span", {}, "Total"), el("strong", {}, formatoPesos(venta.total))),
      el(
        "div",
        { className: "detalle-fila" },
        el("span", {}, "Ganancia"),
        el("span", {}, ganDetalle.ganancia === null ? "—" : formatoPesos(ganDetalle.ganancia))
      ),
      ganDetalle.sinCosto > 0
        ? el("div", { className: "texto-suave", style: "font-size:0.83rem;margin-top:4px;" }, textoSinCosto(ganDetalle.sinCosto))
        : "" // append() nativo escribiría «null» como texto
    );
    if (venta.montoPagado !== undefined && venta.montoPagado !== null) {
      bloquePago.append(
        el("div", { className: "detalle-fila" }, el("span", {}, "Pagó con"), el("span", {}, formatoPesos(venta.montoPagado))),
        el("div", { className: "detalle-fila" }, el("span", {}, "Vuelto"), el("span", {}, formatoPesos(venta.vuelto ?? 0)))
      );
    }

    const avisoAnulada = venta.anulada
      ? el(
          "div",
          { className: "badge badge-peligro", style: "margin-bottom:10px;display:inline-flex;" },
          `Anulada${venta.fechaAnulacion ? ` · ${formatoFechaHora(venta.fechaAnulacion)}` : ""}`
        )
      : null;

    const bloqueMotivo = venta.anulada && venta.motivo
      ? el("p", { className: "texto-suave", style: "margin:0 0 10px;font-size:0.9rem;" }, `Motivo: ${venta.motivo}`)
      : null;

    const btnAnular = !venta.anulada
      ? el(
          "button",
          {
            type: "button",
            className: "btn btn-peligro",
            onClick: () =>
              anularVentaConMotivo(venta, async () => {
                cerrar();
                if (typeof alActualizar === "function") await alActualizar();
              })
          },
          "Anular venta"
        )
      : null;

    const contenido = el(
      "div",
      {},
      el(
        "div",
        { className: "texto-suave", style: "font-size:0.9rem;margin-bottom:10px;" },
        `${formatoFechaHora(venta.fecha)} · ${etiquetaMetodo(venta.metodoPago)}`
      ),
      avisoAnulada,
      bloqueMotivo,
      listaItems,
      bloquePago,
      el(
        "div",
        { className: "modal-acciones" },
        el("button", { type: "button", className: "btn btn-suave", onClick: () => cerrar() }, "Cerrar"),
        btnAnular
      )
    );

    const { cerrar } = mostrarModal({
      titulo: "Detalle de venta",
      contenido,
      apilar: true
    });
  }

  function abrirModalCaja() {
    let fechaSel = fechaLocalISO();
    const hoyStr = fechaLocalISO();
    const ayerStr = fechaAyerISO();

    const zonaSelector = el("div", { className: "caja-selector-dia" });
    const zonaCuerpo = el("div", {});

    const inpFecha = el("input", {
      type: "date",
      className: "campo caja-input-fecha",
      value: fechaSel,
      max: hoyStr,
      onChange: () => {
        if (inpFecha.value) {
          fechaSel = inpFecha.value;
          actualizarSelector();
          cargarDia();
        }
      }
    });

    const btnHoy = el(
      "button",
      {
        type: "button",
        className: "chip-filtro",
        onClick: () => {
          fechaSel = hoyStr;
          inpFecha.value = hoyStr;
          actualizarSelector();
          cargarDia();
        }
      },
      "Hoy"
    );

    const btnAyer = el(
      "button",
      {
        type: "button",
        className: "chip-filtro",
        onClick: () => {
          fechaSel = ayerStr;
          inpFecha.value = ayerStr;
          actualizarSelector();
          cargarDia();
        }
      },
      "Ayer"
    );

    zonaSelector.append(btnHoy, btnAyer, inpFecha);

    function actualizarSelector() {
      btnHoy.classList.toggle("activo", fechaSel === hoyStr);
      btnAyer.classList.toggle("activo", fechaSel === ayerStr);
    }

    async function cargarDia() {
      limpiar(zonaCuerpo);
      zonaCuerpo.append(el("p", { className: "texto-suave" }, "Cargando…"));
      try {
        const { desdeISO, hastaISO } = rangoDiaLocalISO(fechaSel);
        const lista = await ventasEntre(desdeISO, hastaISO);
        const t = resumenCajaPorMetodo(lista);
        const ganCaja = resumenGananciaVentas(lista);
        const activas = lista.filter((v) => !v.anulada);
        const anuladas = lista.filter((v) => v.anulada);

        limpiar(zonaCuerpo);

        zonaCuerpo.append(
          el(
            "div",
            { className: "resumen-hoy" },
            el("div", { className: "resumen-dato" }, el("div", { className: "etiqueta" }, "Ventas"), el("div", { className: "valor" }, String(t.cantidad))),
            el("div", { className: "resumen-dato" }, el("div", { className: "etiqueta" }, "Vendido"), el("div", { className: "valor" }, formatoPesos(t.total))),
            el(
              "div",
              { className: "resumen-dato" },
              el("div", { className: "etiqueta" }, "Ganancia"),
              el("div", { className: "valor" }, ganCaja.ganancia === null ? "—" : formatoPesos(ganCaja.ganancia))
            )
          ),
          ganCaja.sinCosto > 0
            ? el("div", { className: "caja-nota-sin-costo" }, textoSinCosto(ganCaja.sinCosto))
            : "", // append() nativo escribiría «null» como texto
          el(
            "div",
            { className: "resumen-hoy resumen-hoy-metodos" },
            el("div", { className: "resumen-dato" }, el("div", { className: "etiqueta" }, "Efectivo"), el("div", { className: "valor" }, formatoPesos(t.efectivo))),
            el("div", { className: "resumen-dato" }, el("div", { className: "etiqueta" }, "Transferencia"), el("div", { className: "valor" }, formatoPesos(t.transferencia))),
            el("div", { className: "resumen-dato" }, el("div", { className: "etiqueta" }, "Tarjeta"), el("div", { className: "valor" }, formatoPesos(t.tarjeta))),
            el("div", { className: "resumen-dato" }, el("div", { className: "etiqueta" }, "Otro"), el("div", { className: "valor" }, formatoPesos(t.otro)))
          )
        );

        if (lista.length === 0) {
          zonaCuerpo.append(el("p", { className: "vacio" }, "No hay ventas registradas en este día."));
          return;
        }

        if (activas.length > 0) {
          zonaCuerpo.append(el("h3", { className: "caja-subtitulo" }, `Ventas (${activas.length})`));
          for (const v of activas) {
            zonaCuerpo.append(
              el(
                "button",
                {
                  type: "button",
                  className: "venta-hoy-fila venta-hoy-boton",
                  onClick: () => abrirDetalleVenta(v, cargarDia)
                },
                el(
                  "div",
                  { style: "text-align:left;" },
                  el("strong", {}, formatoHora(v.fecha)),
                  ` · ${formatoPesos(v.total)}`,
                  el("div", { className: "texto-suave", style: "font-size:0.85rem;" }, etiquetaMetodo(v.metodoPago))
                ),
                el("span", { className: "texto-suave", style: "font-weight:600;font-size:0.88rem;" }, "Detalle ›")
              )
            );
          }
        }

        if (anuladas.length > 0) {
          zonaCuerpo.append(el("h3", { className: "caja-subtitulo" }, `Anuladas (${anuladas.length})`));
          for (const v of anuladas) {
            zonaCuerpo.append(
              el(
                "button",
                {
                  type: "button",
                  className: "venta-hoy-fila venta-hoy-boton anulada",
                  onClick: () => abrirDetalleVenta(v, cargarDia)
                },
                el(
                  "div",
                  { style: "text-align:left;" },
                  el("strong", {}, formatoHora(v.fecha)),
                  ` · ${formatoPesos(v.total)}`,
                  el(
                    "div",
                    { className: "texto-suave", style: "font-size:0.85rem;" },
                    `${etiquetaMetodo(v.metodoPago)} · Anulada`
                  )
                ),
                el("span", { className: "texto-suave", style: "font-size:0.85rem;" }, "Ver")
              )
            );
          }
        }
      } catch {
        limpiar(zonaCuerpo);
        zonaCuerpo.append(el("p", { className: "texto-suave" }, "No se pudieron cargar las ventas del día."));
      }
    }

    const contenido = el(
      "div",
      {},
      zonaSelector,
      zonaCuerpo,
      el(
        "div",
        { className: "modal-acciones" },
        el("button", { type: "button", className: "btn btn-primario", onClick: () => cerrar() }, "Cerrar")
      )
    );

    const { cerrar } = mostrarModal({ titulo: "Caja del día", contenido, anchoCompleto: true });
    actualizarSelector();
    cargarDia();
  }

  function renderLista() {
    limpiar(zonaLista);
    zonaLista.classList.remove("lista-sin-caja");
    const consulta = busqueda.trim();

    if (!consulta) {
      if (productos.length === 0) {
        zonaLista.append(el("div", { className: "vacio" }, "No hay productos que coincidan."));
      } else {
        zonaLista.classList.add("lista-sin-caja");
        zonaLista.append(el("div", { className: "vacio" }, "Escribe para buscar un producto"));
      }
      return;
    }

    const filtrados = filtrarProductosVenta(productos, "Todos", busqueda);

    if (filtrados.length === 0) {
      zonaLista.classList.add("lista-sin-caja");
      zonaLista.append(el("div", { className: "vacio" }, `No encontré "${consulta}"`));
      return;
    }

    const visibles = filtrados.slice(0, limiteVisible);
    for (const prod of visibles) {
      const sinStock = Number(prod.stock) <= 0;
      const precioTexto = textoPrecioVenta(prod);

      const enCarrito = cantidadEnCarrito(carrito, prod.id);
      const { texto: textoStock, clase: claseStock } = estadoStock(prod);
      const sufijoKilo = prod.formaVenta === "kilo" ? " kg" : "";

      const mostrarPorConfirmar = debeMostrarPrecioPorConfirmar(prod);
      const etiquetas =
        mostrarPorConfirmar || prod.pack
          ? el(
              "div",
              { className: "tarjeta-venta-etiquetas" },
              mostrarPorConfirmar ? el("span", { className: "badge badge-aviso" }, "Precio por confirmar") : null,
              prod.pack
                ? el("span", { className: "badge badge-exito" }, `${prod.pack.unidades} x ${formatoPesos(prod.pack.precio)}`)
                : null
            )
          : null;

      const nombreCompleto = prod.variante ? `${prod.nombre} · ${prod.variante}` : prod.nombre;
      const esKilo = prod.formaVenta === "kilo";

      // La tarjeta es un contenedor con DOS botones: el nombre (que se estira sobre toda la tarjeta
      // y abre la ficha para elegir cantidad) y el «+», que suma 1 directo.
      const tarjeta = el(
        "div",
        { className: `tarjeta-venta${sinStock ? " sin-stock" : ""}` },
        enCarrito > 0
          ? el("span", { className: "tarjeta-venta-badge" }, `${formatoCantidad(enCarrito)}${sufijoKilo}`)
          : null,
        crearMiniatura(prod, "tarjeta-venta-ini"),
        el(
          "button",
          {
            type: "button",
            className: "tarjeta-venta-abrir",
            onClick: () => agregarAlCarrito(prod)
          },
          el("span", { className: "tarjeta-venta-nombre" }, nombreResaltado(nombreCompleto, busqueda))
        ),
        el("div", { className: `tarjeta-venta-stock ${claseStock}` }, textoStock),
        etiquetas,
        el(
          "div",
          { className: "tarjeta-venta-pie" },
          el(
            "span",
            { className: `tarjeta-venta-precio${prod.ventaPrecio == null ? " sin-precio" : ""}` },
            precioTexto
          ),
          el(
            "button",
            {
              type: "button",
              className: "tarjeta-venta-mas",
              "aria-label": esKilo ? `Elegir kilos de ${nombreCompleto}` : `Sumar 1 ${nombreCompleto}`,
              onClick: () => agregarAlCarrito(prod, { rapido: true })
            },
            "+"
          )
        )
      );
      zonaLista.append(tarjeta);
    }

    agregarVerMasSiFalta(
      zonaLista,
      filtrados.length,
      visibles.length,
      () => {
        limiteVisible += RESULTADOS_POR_PAGINA;
        renderLista();
      },
      RESULTADOS_POR_PAGINA
    );
  }

  function renderBarraCarrito(animar = false) {
    limpiar(zonaBarraCarrito);
    const { cantidadProductos, total } = resumenCarrito(carrito);
    if (cantidadProductos === 0 || vistaActiva === "carrito") {
      if (cantidadProductos === 0) {
        contenedor.classList.remove("con-carrito");
      }
      return;
    }

    contenedor.classList.add("con-carrito");
    const barra = el(
      "div",
      { className: `barra-carrito${animar ? " barra-carrito-pulso" : ""}` },
      el(
        "div",
        { className: "barra-carrito-interior" },
        el(
          "div",
          { className: "barra-carrito-info" },
          el(
            "span",
            { className: "barra-carrito-cant" },
            `${cantidadProductos} ${cantidadProductos === 1 ? "producto" : "productos"} en el pedido`
          ),
          el("strong", { className: "barra-carrito-total" }, formatoPesos(total))
        ),
        el(
          "button",
          {
            type: "button",
            className: "btn barra-carrito-btn",
            onClick: irACarrito
          },
          "Ver pedido →"
        )
      )
    );
    zonaBarraCarrito.append(barra);
  }

  function renderVistaCarrito() {
    limpiar(zonaVistaCarrito);
    if (vistaActiva !== "carrito") return;

    const resumenInicial = resumenCarrito(carrito);
    const totalEl = el("div", { className: "carrito-total" }, formatoPesos(resumenInicial.total));
    const btnCobrar = el(
      "button",
      {
        type: "button",
        className: "btn btn-primario",
        disabled: carrito.length === 0
      },
      `Cobrar ${formatoPesos(resumenInicial.total)}`
    );

    const refsLineas = [];
    const lineasEl = el("div", { className: "carrito-lista-hoja" });

    carrito.forEach((linea, idx) => {
      const p = linea.producto;
      const sub = subtotalLinea(p, linea.cantidad);
      const esKilo = p.formaVenta === "kilo";
      const paso = esKilo ? 0.25 : 1;

      const detalleEl = el("div", { className: "carrito-linea-detalle" }, textoDetalleLinea(p, linea.cantidad));
      const subtotalEl = el("div", { className: "carrito-subtotal" }, formatoPesos(sub));

      const sincronizarLineaEnSitio = (val) => {
        linea.cantidad = val;
        guardarCarrito(carrito);
        subtotalEl.textContent = formatoPesos(subtotalLinea(p, val));
        detalleEl.textContent = textoDetalleLinea(p, val);
        const { total } = resumenCarrito(carrito);
        totalEl.textContent = formatoPesos(total);
        btnCobrar.textContent = `Cobrar ${formatoPesos(total)}`;
      };

      const inputCant = el("input", {
        type: "text",
        inputmode: esKilo ? "decimal" : "numeric",
        autocomplete: "off",
        className: "carrito-cant",
        "aria-label": `Cantidad de ${p.nombre}`,
        value: formatoCantidad(linea.cantidad),
        onInput: (e) => {
          const val = parsearCantidad(e.target.value);
          if (val !== null && Number.isFinite(val) && val > 0 && (esKilo || Number.isInteger(val))) {
            sincronizarLineaEnSitio(val);
          }
        },
        onChange: (e) => {
          const val = parsearCantidad(e.target.value);
          if (val === null || !Number.isFinite(val) || val <= 0) {
            toast("La cantidad debe ser mayor a 0. Se mantiene la cantidad anterior.", "aviso");
            e.target.value = formatoCantidad(linea.cantidad);
            return;
          }
          if (!esKilo && !Number.isInteger(val)) {
            toast("Este producto se vende solo en cantidades enteras", "aviso");
            e.target.value = formatoCantidad(linea.cantidad);
            return;
          }
          sincronizarLineaEnSitio(val);
          e.target.value = formatoCantidad(val);
          if (p.stock - val < 0) {
            toast(`Stock insuficiente de ${p.nombre} (quedará negativo)`, "aviso");
          }
        }
      });

      refsLineas.push({ inputCant, linea, esKilo, sincronizarLineaEnSitio });

      lineasEl.append(
        el(
          "div",
          { className: "carrito-linea carrito-linea-tarjeta" },
          el(
            "div",
            { className: "carrito-linea-arriba" },
            el(
              "div",
              { className: "carrito-linea-info" },
              el(
                "div",
                { className: "carrito-linea-nombre" },
                p.nombre,
                p.variante ? ` (${p.variante})` : ""
              ),
              detalleEl
            ),
            el(
              "button",
              {
                type: "button",
                className: "btn btn-suave btn-chico carrito-quitar",
                "aria-label": `Quitar ${p.nombre}`,
                onClick: () => quitarLineaCarrito(idx)
              },
              "✕"
            )
          ),
          el(
            "div",
            { className: "carrito-linea-abajo" },
            el(
              "div",
              { className: "carrito-controles" },
              el(
                "button",
                {
                  type: "button",
                  className: "btn btn-chico",
                  "aria-label": "Restar",
                  onClick: () => cambiarCantidadCarrito(idx, linea.cantidad - paso)
                },
                "−"
              ),
              inputCant,
              el(
                "button",
                {
                  type: "button",
                  className: "btn btn-chico",
                  "aria-label": "Sumar",
                  onClick: () => cambiarCantidadCarrito(idx, linea.cantidad + paso)
                },
                "+"
              )
            ),
            subtotalEl
          )
        )
      );
    });

    btnCobrar.addEventListener("click", () => {
      if (procesandoVenta || carrito.length === 0) return;
      for (const ref of refsLineas) {
        const val = parsearCantidad(ref.inputCant.value);
        if (val === null || !Number.isFinite(val) || val <= 0) {
          toast("Revisa las cantidades antes de cobrar", "aviso");
          ref.inputCant.value = formatoCantidad(ref.linea.cantidad);
          ref.inputCant.focus();
          return;
        }
        if (!ref.esKilo && !Number.isInteger(val)) {
          toast("Este producto se vende solo en cantidades enteras", "aviso");
          ref.inputCant.value = formatoCantidad(ref.linea.cantidad);
          ref.inputCant.focus();
          return;
        }
        if (val !== ref.linea.cantidad) {
          ref.sincronizarLineaEnSitio(val);
        }
      }
      abrirModalCobrar(resumenCarrito(carrito).total, confirmarVenta);
    });

    const cabeceraHoja = el(
      "div",
      { className: "vista-carrito-cabecera" },
      el(
        "div",
        { className: "vista-carrito-cabecera-izq" },
        el(
          "button",
          {
            type: "button",
            className: "btn btn-suave btn-chico",
            "aria-label": "Volver a vender",
            onClick: irAVender
          },
          "←"
        ),
        el("h2", { className: "vista-carrito-titulo" }, "Tu pedido")
      ),
      carrito.length > 0
        ? el(
            "button",
            {
              type: "button",
              className: "btn btn-suave btn-chico",
              onClick: () => vaciarCarrito()
            },
            "Vaciar"
          )
        : null
    );

    const cuerpoHoja = el(
      "div",
      { className: "vista-carrito-cuerpo" },
      el(
        "div",
        { className: "vista-carrito-interior" },
        carrito.length === 0
          ? el(
              "div",
              { className: "vacio" },
              el("p", { style: "font-weight:700;margin-bottom:6px;" }, "Tu carrito está vacío"),
              el("p", { className: "texto-suave", style: "margin:0;" }, "Toca un producto en Vender para agregarlo.")
            )
          : lineasEl
      )
    );

    const pieHoja = el(
      "div",
      { className: "vista-carrito-pie" },
      el(
        "div",
        { className: "vista-carrito-interior" },
        el(
          "div",
          { className: "vista-carrito-total-fila" },
          el("span", { className: "texto-suave", style: "font-weight:700;" }, "Total"),
          totalEl
        ),
        el(
          "div",
          { className: "vista-carrito-acciones" },
          el(
            "button",
            {
              type: "button",
              className: "btn btn-suave",
              onClick: irAVender
            },
            "Seguir agregando"
          ),
          btnCobrar
        )
      )
    );

    const hoja = el(
      "div",
      {
        className: "vista-carrito",
        role: "dialog",
        "aria-modal": "true",
        "aria-label": "Tu pedido",
        tabindex: "-1"
      },
      cabeceraHoja,
      cuerpoHoja,
      pieHoja
    );
    hoja.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        irAVender();
      } else if (e.key === "Tab") {
        atraparFocoEnCaja(hoja, e);
      }
    });
    zonaVistaCarrito.append(hoja);
    if (enfocarHojaPendiente) {
      enfocarHojaPendiente = false;
      hoja.focus({ preventScroll: true });
    }
  }

  function renderCajaTop() {
    limpiar(zonaCajaTop);
    const t = resumenCajaPorMetodo(ventasHoy);

    const btnCaja = el(
      "button",
      {
        type: "button",
        className: "btn-caja-hoy",
        onClick: abrirModalCaja
      },
      el("span", { className: "caja-hoy-etiqueta" }, "Caja de hoy"),
      el("strong", { className: "caja-hoy-total" }, textoTotalCaja(t.total, cajaOculta)),
      el("span", { className: "caja-hoy-flecha", "aria-hidden": "true" }, "›")
    );

    const btnOjo = el(
      "button",
      {
        type: "button",
        className: "btn-caja-ojo",
        "aria-label": cajaOculta ? "Mostrar total" : "Ocultar total",
        "aria-pressed": cajaOculta ? "true" : "false",
        onClick: () => {
          const enfocado = document.activeElement === btnOjo;
          cajaOculta = !cajaOculta;
          guardarCajaOculta(cajaOculta);
          renderCajaTop();
          if (enfocado) zonaCajaTop.querySelector(".btn-caja-ojo")?.focus();
        }
      },
      crearIcono(cajaOculta ? "ojoTachado" : "ojo")
    );

    zonaCajaTop.append(btnCaja, btnOjo);
  }

  function renderTodo() {
    renderCajaTop();
    renderLista();
    renderBarraCarrito();
    renderVistaCarrito();
  }

  cargarDatos();

  return {
    alCambiarRuta(nuevaRuta) {
      const anterior = vistaActiva;
      vistaActiva = nuevaRuta === "carrito" ? "carrito" : "vender";
      if (vistaActiva === "carrito" && anterior !== "carrito") enfocarHojaPendiente = true;
      renderVistaCarrito();
      if (vistaActiva === "vender") {
        renderLista();
      }
      renderBarraCarrito();
    },
    destruir() {
      destruido = true;
      limpiar(zonaVistaCarrito);
      contenedor.classList.remove("con-carrito");
    }
  };
}
