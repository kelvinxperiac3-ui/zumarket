import { listar, ventasEntre } from "../db.js";
import { formatoCantidad, formatoPesos, resumenCajaPorMetodo } from "../precios.js";
import {
  productosSinMovimiento,
  rankingProductos,
  rangoPeriodo,
  resumenPeriodo,
  valorBodega,
  variacionPorcentual,
  ventasPorTramo
} from "../resumen-calculos.js";
import {
  el,
  estadoStock,
  limpiar,
  mostrarErrorCarga,
  sustantivoCantidad,
  textoSinCosto
} from "../ui.js";

const MS_DIA = 24 * 60 * 60 * 1000;
const DIAS_LARGOS = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"];
const PERIODOS = [
  ["dia", "Hoy"],
  ["semana", "Semana"],
  ["mes", "Mes"]
];
const CRITERIOS = [
  ["unidades", "Más vendidos"],
  ["plata", "Más plata"],
  ["ganancia", "Más ganancia"]
];

function textoComparacion(tipo) {
  if (tipo === "semana") return "vs la semana pasada";
  if (tipo === "mes") return "vs el mes pasado";
  return "vs ayer";
}

function textoVariacion(actual, anterior, tipo) {
  const variacion = variacionPorcentual(actual, anterior);
  if (variacion === null) return null;
  const comparacion = textoComparacion(tipo);
  if (variacion === 0) {
    return el("div", { className: "resumen-variacion" }, `Sin cambios ${comparacion}`);
  }
  const sube = variacion > 0;
  return el(
    "div",
    { className: `resumen-variacion ${sube ? "sube" : "baja"}` },
    `${sube ? "▲" : "▼"} ${Math.abs(variacion)} % ${comparacion}`
  );
}

function textoTramo(tipo, indice, etiqueta) {
  if (tipo === "dia") return `${String(etiqueta).padStart(2, "0")}:00`;
  if (tipo === "semana") return DIAS_LARGOS[indice] || etiqueta;
  return `día ${etiqueta}`;
}

function mostrarEtiquetaEje(tipo, indice, total, etiqueta) {
  if (tipo === "semana") return true;
  if (tipo === "dia") return indice === 0 || indice === total - 1 || indice % 3 === 0;
  const dia = Number(etiqueta);
  return indice === 0 || (Number.isFinite(dia) && dia % 5 === 0);
}

/**
 * Pantalla «Resumen»: ventas y ganancia del día, la semana o el mes; más vendidos,
 * medios de pago y valor de la bodega.
 * @param {HTMLElement} contenedor
 * @returns {{ destruir: () => void }}
 */
export function render(contenedor) {
  let tipo = "dia";
  let atras = 0;
  let criterio = "unidades";
  let destruido = false;
  let productos = [];
  let solicitud = 0;

  const botonesTipo = {};
  const pastillas = el("div", { className: "resumen-pastillas", role: "group", "aria-label": "Período" });
  for (const [clave, texto] of PERIODOS) {
    const boton = el(
      "button",
      {
        type: "button",
        className: "resumen-pastilla",
        "aria-pressed": "false",
        onClick: () => {
          if (tipo === clave) return;
          tipo = clave;
          atras = 0;
          cargar();
        }
      },
      texto
    );
    botonesTipo[clave] = boton;
    pastillas.append(boton);
  }

  const etiquetaPeriodo = el("span", { className: "resumen-etiqueta-periodo", "aria-live": "polite" });
  const btnAnterior = el(
    "button",
    {
      type: "button",
      className: "resumen-flecha",
      "aria-label": "Período anterior",
      onClick: () => {
        atras -= 1;
        cargar();
      }
    },
    "‹"
  );
  const btnSiguiente = el(
    "button",
    {
      type: "button",
      className: "resumen-flecha",
      "aria-label": "Período siguiente",
      onClick: () => {
        if (atras >= 0) return;
        atras += 1;
        cargar();
      }
    },
    "›"
  );

  const zonaPeriodo = el(
    "div",
    { className: "resumen-periodo" },
    pastillas,
    el("div", { className: "resumen-nav-periodo" }, btnAnterior, etiquetaPeriodo, btnSiguiente)
  );
  const zonaCuerpo = el("div", {});
  contenedor.append(zonaPeriodo, zonaCuerpo);

  function actualizarControles(rango) {
    for (const [clave, boton] of Object.entries(botonesTipo)) {
      const activo = clave === tipo;
      boton.classList.toggle("activo", activo);
      boton.setAttribute("aria-pressed", activo ? "true" : "false");
    }
    etiquetaPeriodo.textContent = rango.etiqueta;
    btnSiguiente.disabled = atras >= 0;
  }

  function tarjeta(etiqueta, valor, extra = null) {
    return el(
      "div",
      { className: "resumen-dato resumen-tarjeta" },
      el("div", { className: "etiqueta" }, etiqueta),
      el("div", { className: "valor" }, valor),
      extra
    );
  }

  function crearGrafico(tramos) {
    if (tramos.length === 0) {
      return el("p", { className: "texto-suave" }, "No hay ventas para graficar.");
    }
    const total = tramos.reduce((suma, tramo) => suma + tramo.total, 0);
    const maximo = tramos.reduce((mayor, tramo) => Math.max(mayor, tramo.total), 0);
    let indiceMayor = -1;
    if (maximo > 0) indiceMayor = tramos.findIndex((tramo) => tramo.total === maximo);

    const unidad =
      tipo === "dia" ? "por hora" : tipo === "semana" ? "por día de la semana" : "por día del mes";
    let textoAccesible = `Gráfico de ventas ${unidad}. Total ${formatoPesos(total)}.`;
    if (indiceMayor !== -1) {
      textoAccesible += ` Mayor: ${textoTramo(tipo, indiceMayor, tramos[indiceMayor].etiqueta)}, ${formatoPesos(maximo)}.`;
    }

    const barras = el(
      "div",
      { className: "resumen-barras", "aria-hidden": "true" },
      tramos.map((tramo, indice) => {
        const alto = maximo > 0 ? Math.round((tramo.total / maximo) * 100) : 0;
        return el(
          "div",
          {
            className: "resumen-barra-columna",
            title: `${textoTramo(tipo, indice, tramo.etiqueta)}: ${formatoPesos(tramo.total)}`
          },
          el("div", {
            className: `resumen-barra${tramo.total > 0 ? "" : " resumen-barra-vacia"}`,
            style: `height:${tramo.total > 0 ? Math.max(3, alto) : 2}%;`
          })
        );
      })
    );

    const eje = el(
      "div",
      { className: "resumen-eje", "aria-hidden": "true" },
      tramos.map((tramo, indice) =>
        el(
          "span",
          { className: "resumen-eje-dia" },
          mostrarEtiquetaEje(tipo, indice, tramos.length, tramo.etiqueta) ? tramo.etiqueta : ""
        )
      )
    );

    const pie =
      indiceMayor === -1
        ? null
        : el(
            "div",
            { className: "resumen-grafico-pie" },
            `Mayor venta: ${textoTramo(tipo, indiceMayor, tramos[indiceMayor].etiqueta)} con ${formatoPesos(maximo)}`
          );

    return el(
      "div",
      { className: "resumen-grafico", role: "img", "aria-label": textoAccesible },
      barras,
      eje,
      pie
    );
  }

  function renderPeriodo(rango, ventasPeriodo, ventasAnterior, ventas30, ahora) {
    actualizarControles(rango);
    limpiar(zonaCuerpo);

    const resumen = resumenPeriodo(ventasPeriodo);
    const anterior = resumenPeriodo(ventasAnterior);

    zonaCuerpo.append(
      el(
        "div",
        { className: "resumen-tarjetas" },
        tarjeta("Vendido", formatoPesos(resumen.vendido), textoVariacion(resumen.vendido, anterior.vendido, tipo)),
        tarjeta(
          "Ganancia",
          resumen.ganancia === null ? "—" : formatoPesos(resumen.ganancia),
          resumen.ganancia !== null && anterior.ganancia !== null
            ? textoVariacion(resumen.ganancia, anterior.ganancia, tipo)
            : null
        ),
        tarjeta("N.º de ventas", String(resumen.cantidadVentas)),
        tarjeta("Venta promedio", formatoPesos(resumen.ticketPromedio))
      ),
      resumen.sinCosto > 0
        ? el("div", { className: "caja-nota-sin-costo" }, textoSinCosto(resumen.sinCosto))
        : ""
    );

    if (resumen.cantidadVentas === 0) {
      zonaCuerpo.append(
        el("div", { className: "resumen-vacio" }, "Aún no hay ventas en este período")
      );
    } else {
      const tituloGrafico =
        tipo === "dia" ? "Ventas por hora" : tipo === "semana" ? "Ventas por día" : "Ventas por día del mes";
      zonaCuerpo.append(
        el("h2", { className: "seccion-titulo" }, tituloGrafico),
        crearGrafico(ventasPorTramo(ventasPeriodo, tipo, rango.desde))
      );

      const caja = resumenCajaPorMetodo(ventasPeriodo);
      zonaCuerpo.append(
        el("h2", { className: "seccion-titulo" }, "Medios de pago"),
        el(
          "div",
          { className: "resumen-hoy resumen-hoy-metodos" },
          tarjeta("Efectivo", formatoPesos(caja.efectivo)),
          tarjeta("Transferencia", formatoPesos(caja.transferencia)),
          tarjeta("Tarjeta", formatoPesos(caja.tarjeta)),
          tarjeta("Otro", formatoPesos(caja.otro))
        )
      );

      const zonaRanking = el("div", {});
      const botonesCriterio = {};
      const filaPastillas = el("div", {
        className: "resumen-pastillas resumen-pastillas-criterio",
        role: "group",
        "aria-label": "Ordenar productos"
      });

      function actualizarRanking() {
        for (const [clave, boton] of Object.entries(botonesCriterio)) {
          const activo = clave === criterio;
          boton.classList.toggle("activo", activo);
          boton.setAttribute("aria-pressed", activo ? "true" : "false");
        }
        limpiar(zonaRanking);
        const filas = rankingProductos(ventasPeriodo, criterio, 10);
        if (filas.length === 0) {
          zonaRanking.append(el("p", { className: "texto-suave" }, "Todavía no hay productos vendidos en este período."));
          return;
        }
        zonaRanking.append(
          el(
            "ol",
            { className: "resumen-ranking" },
            filas.map((fila, indice) =>
              el(
                "li",
                { className: "resumen-fila" },
                el("span", { className: "resumen-pos", "aria-hidden": "true" }, String(indice + 1)),
                el(
                  "div",
                  { className: "resumen-fila-info" },
                  el("div", { className: "resumen-fila-nombre" }, fila.nombre || "Producto"),
                  el(
                    "div",
                    { className: "resumen-fila-detalle" },
                    criterio === "ganancia"
                      ? fila.ganancia === null
                        ? `${formatoCantidad(fila.cantidad)} un. · Sin costo anotado`
                        : `${formatoCantidad(fila.cantidad)} un. · ${formatoPesos(fila.ganancia)} de ganancia`
                      : `${formatoCantidad(fila.cantidad)} un. · ${formatoPesos(fila.vendido)}`
                  )
                )
              )
            )
          )
        );
      }

      for (const [clave, texto] of CRITERIOS) {
        const boton = el(
          "button",
          {
            type: "button",
            className: "resumen-pastilla",
            "aria-pressed": "false",
            onClick: () => {
              if (criterio === clave) return;
              criterio = clave;
              actualizarRanking();
            }
          },
          texto
        );
        botonesCriterio[clave] = boton;
        filaPastillas.append(boton);
      }

      actualizarRanking();
      zonaCuerpo.append(
        el("h2", { className: "seccion-titulo" }, "Productos"),
        filaPastillas,
        zonaRanking
      );
    }

    const bodega = valorBodega(productos);
    zonaCuerpo.append(
      el("h2", { className: "seccion-titulo" }, "Bodega"),
      el(
        "div",
        { className: "resumen-hoy resumen-hoy-metodos" },
        tarjeta("Al costo", formatoPesos(bodega.alCosto)),
        tarjeta("A precio de venta", formatoPesos(bodega.alPrecio)),
        tarjeta("Ganancia posible", formatoPesos(bodega.alPrecio - bodega.alCosto)),
        tarjeta("Unidades", formatoCantidad(bodega.unidades))
      ),
      bodega.sinCosto > 0
        ? el(
            "div",
            { className: "caja-nota-sin-costo" },
            `${bodega.sinCosto} ${sustantivoCantidad(bodega.sinCosto, "producto", "productos")} sin costo anotado`
          )
        : ""
    );

    const sinMovimiento = productosSinMovimiento(productos, ventas30, 30, ahora);
    if (sinMovimiento.length === 0) {
      zonaCuerpo.append(
        el("p", { className: "resumen-todo-vendido" }, "Sin movimiento (30 días): todo se está vendiendo")
      );
    } else {
      zonaCuerpo.append(
        el(
          "details",
          { className: "resumen-plegable" },
          el("summary", {}, `Sin movimiento (30 días) (${sinMovimiento.length})`),
          el(
            "ul",
            { className: "resumen-lista-sin-movimiento" },
            sinMovimiento.map((producto) => {
              const estado = estadoStock(producto);
              return el(
                "li",
                {},
                el("span", {}, producto.nombre || "Producto"),
                el("span", { className: "resumen-sin-movimiento-stock" }, estado.texto)
              );
            })
          )
        )
      );
    }
  }

  async function cargar() {
    const numero = ++solicitud;
    const rango = rangoPeriodo(tipo, new Date(), atras);
    actualizarControles(rango);
    limpiar(zonaCuerpo);
    zonaCuerpo.append(el("p", { className: "texto-suave" }, "Cargando…"));

    try {
      const ahora = new Date();
      const rangoAnterior = rangoPeriodo(tipo, ahora, atras - 1);
      const [ventasPeriodo, ventasAnterior, ventas30, productosBD] = await Promise.all([
        ventasEntre(rango.desde.toISOString(), rango.hasta.toISOString()),
        ventasEntre(rangoAnterior.desde.toISOString(), rangoAnterior.hasta.toISOString()),
        ventasEntre(new Date(ahora.getTime() - 30 * MS_DIA).toISOString(), ahora.toISOString()),
        listar("productos")
      ]);
      if (destruido || numero !== solicitud) return;
      productos = productosBD;
      renderPeriodo(rango, ventasPeriodo, ventasAnterior, ventas30, ahora);
    } catch {
      if (destruido || numero !== solicitud) return;
      mostrarErrorCarga(contenedor, () => {
        limpiar(contenedor);
        contenedor.append(zonaPeriodo, zonaCuerpo);
        cargar();
      });
    }
  }

  cargar();

  return {
    destruir() {
      destruido = true;
    }
  };
}
