import { buscarProductos } from "../buscar.js";
import { anularCompraDB, listar, registrarCompra } from "../db.js";
import {
  costoNuevoLinea,
  costoUnitarioExacto,
  fletePorUnidad,
  formatoCantidad,
  formatoMiles,
  formatoPesos,
  formatoPorcentaje,
  gananciaUnitaria,
  margenPorcentaje,
  nivelMargen,
  parsearCantidad,
  parsearPesos,
  productoDespuesDeCompra,
  redondearCantidad,
  redondearFleteUnitario,
  repartirFlete,
  subtotalLineaCompra,
  totalesCompra
} from "../precios.js";
import {
  agregarVerMasSiFalta,
  CLASE_MARGEN,
  conBloqueo,
  confirmar,
  crearBuscador,
  crearIcono,
  el,
  etiquetaParaCampo,
  fechaLocalISO,
  formatoFechaHora,
  grupoCampo,
  LIMITE_LISTA,
  limpiar,
  mostrarErrorCarga,
  mostrarModal,
  sustantivoCantidad,
  toast
} from "../ui.js";

const CLAVE_BORRADOR = "zumarket-compra-borrador";

function formatoFechaCorta(iso) {
  const f = new Date(iso);
  if (!Number.isFinite(f.getTime())) return "";
  const d = String(f.getDate()).padStart(2, "0");
  const m = String(f.getMonth() + 1).padStart(2, "0");
  const y = f.getFullYear();
  return `${d}-${m}-${y}`;
}

function fechaParaGuardar(fechaStr) {
  const hoy = fechaLocalISO();
  if (!fechaStr || fechaStr === hoy) {
    return new Date().toISOString();
  }
  const [y, m, d] = String(fechaStr).split("-").map(Number);
  if (!y || !m || !d) return new Date().toISOString();
  return new Date(y, m - 1, d, 12, 0, 0, 0).toISOString();
}

function formatoFleteUnit(monto) {
  const val = Number(monto) || 0;
  if (val <= 0) return "$0";
  const r = redondearFleteUnitario(val);
  return Number.isInteger(r) ? formatoPesos(r) : `$${String(r).replace(".", ",")}`;
}

function textoUnidadCompra(esKilo, cantidad = 2) {
  return esKilo ? "kg" : sustantivoCantidad(cantidad, "unidad", "unidades");
}

function lineaUsaBultos(prod, linea) {
  if (linea?.mostrarBultos) return true;
  const uProd = Number(prod?.unidadesPorCompra) > 0 ? Number(prod.unidadesPorCompra) : 1;
  const uLinea = parsearCantidad(linea?.unidadesPorBultoTexto);
  return uProd > 1 || (uLinea !== null && Number.isFinite(uLinea) && uLinea > 1);
}

function leerBorrador() {
  try {
    const crudo = localStorage.getItem(CLAVE_BORRADOR);
    if (!crudo) return null;
    const obj = JSON.parse(crudo);
    if (!obj || typeof obj !== "object") return null;
    return obj;
  } catch {
    return null;
  }
}

function guardarBorrador(borrador) {
  try {
    if (!borrador) {
      localStorage.removeItem(CLAVE_BORRADOR);
      return;
    }
    localStorage.setItem(CLAVE_BORRADOR, JSON.stringify(borrador));
  } catch {
    // Si localStorage falla, el formulario sigue funcionando en memoria.
  }
}

/**
 * Borra el borrador de compra guardado en localStorage.
 * También lo usa Ajustes después de recuperar un respaldo.
 */
export function limpiarBorrador() {
  try {
    localStorage.removeItem(CLAVE_BORRADOR);
  } catch {
    // Ignorar.
  }
}

function crearBorradorVacio() {
  return {
    abierto: true,
    proveedor: "",
    fecha: fechaLocalISO(),
    documento: "",
    fleteTexto: "",
    lineas: []
  };
}

export function render(contenedor) {
  let productos = [];
  let compras = [];
  let limiteVisible = LIMITE_LISTA;
  let borrador = null;
  let enFormulario = false;
  let destruido = false;

  const zonaPrincipal = el("div", {});
  contenedor.append(zonaPrincipal);

  function construirMapaProductos() {
    return new Map(productos.map((p) => [p.id, p]));
  }

  function crearLineaDesdeProducto(prod) {
    const uPorCompra = Number(prod.unidadesPorCompra) > 0 ? Number(prod.unidadesPorCompra) : 1;
    const compraActual = Number(prod.compraPrecio) > 0 ? Math.round(Number(prod.compraPrecio)) : 0;
    return {
      productoId: prod.id,
      bultosTexto: "1",
      unidadesPorBultoTexto: formatoCantidad(uPorCompra),
      precioBultoTexto: formatoMiles(compraActual),
      nuevoPrecioVentaTexto: ""
    };
  }

  async function cargarDatos() {
    try {
      const [prods, comps] = await Promise.all([listar("productos"), listar("compras")]);
      if (destruido) return;
      productos = prods;
      compras = comps.sort((a, b) => new Date(b.fecha) - new Date(a.fecha));

      const borradorGuardado = leerBorrador();
      if (borradorGuardado && Array.isArray(borradorGuardado.lineas)) {
        const porId = construirMapaProductos();
        borradorGuardado.lineas = borradorGuardado.lineas.filter((l) => porId.has(l?.productoId));
        borrador = borradorGuardado;
        if (borrador.abierto) {
          enFormulario = true;
        }
      }

      renderVista();
    } catch {
      if (destruido) return;
      mostrarErrorCarga(contenedor, () => {
        limpiar(contenedor);
        contenedor.append(zonaPrincipal);
        cargarDatos();
      });
    }
  }

  function abrirDetalleCompra(compra) {
    const porId = construirMapaProductos();
    const zonaAcciones = el("div", { className: "modal-acciones" });
    const zonaAnular = el("div", { style: "margin-top:12px;" });

    const lineasEl = el(
      "div",
      { className: "detalle-venta-items" },
      (compra.lineas || []).map((l) => {
        const prod = porId.get(l.productoId);
        const esKilo = prod?.formaVenta === "kilo";
        const uBulto = Number(l.unidadesPorBulto) || 1;
        const cantBultos = Number(l.bultos) || 0;
        const costoAntes = formatoPesos(Math.round(Number(l.costoUnitarioAnterior) || 0));
        const costoDespues = formatoPesos(Math.round(Number(l.costoUnitarioNuevo) || 0));
        const fleteU = Number(l.fletePorUnidad) || 0;
        const detalleLinea =
          uBulto === 1
            ? `${formatoCantidad(cantBultos)} ${textoUnidadCompra(esKilo, cantBultos)} a ${formatoPesos(l.precioBulto)} ${esKilo ? "por kg" : "cada una"}`
            : `${formatoCantidad(cantBultos)} × ${formatoCantidad(uBulto)} a ${formatoPesos(l.precioBulto)} por ${esKilo ? "saco" : "bulto"}`;
        return el(
          "div",
          { className: "detalle-compra-item" },
          el(
            "div",
            { style: "display:flex;justify-content:space-between;align-items:flex-start;gap:8px;" },
            el("strong", {}, l.nombre || "Producto"),
            el(
              "span",
              { style: "font-weight:700;white-space:nowrap;" },
              formatoPesos(subtotalLineaCompra(l))
            )
          ),
          el(
            "div",
            { className: "texto-suave", style: "font-size:0.86rem;margin-top:2px;" },
            detalleLinea,
            fleteU > 0 ? ` · Envío ${formatoFleteUnit(fleteU)} ${esKilo ? "por kg" : "por unidad"}` : ""
          ),
          el(
            "div",
            { style: "font-size:0.86rem;margin-top:2px;" },
            `Costo unitario: ${costoAntes} → `,
            el("strong", {}, costoDespues)
          )
        );
      })
    );

    const btnCerrar = el(
      "button",
      { type: "button", className: "btn btn-suave", onClick: () => cerrar() },
      "Cerrar"
    );
    zonaAcciones.append(btnCerrar);

    if (!compra.anulada) {
      const btnAbrirAnular = el(
        "button",
        {
          type: "button",
          className: "btn btn-peligro",
          onClick: () => {
            limpiar(zonaAnular);
            const inpMotivo = el("input", {
              type: "text",
              className: "campo",
              placeholder: "Motivo de anulación (opcional)"
            });
            const btnConfirmarAnulacion = el(
              "button",
              {
                type: "button",
                className: "btn btn-peligro",
                onClick: () =>
                  conBloqueo(btnConfirmarAnulacion, async () => {
                    try {
                      const res = await anularCompraDB(compra.id, inpMotivo.value);
                      cerrar();
                      if (res?.conCompraPosterior?.length > 0) {
                        toast(
                          `Compra anulada. Stock restado; el costo de ${res.conCompraPosterior.join(", ")} no cambió por tener otra compra después.`,
                          "aviso",
                          5500
                        );
                      } else {
                        toast("Compra anulada · Stock y costos restaurados", "aviso", 3500);
                      }
                      await cargarDatos();
                    } catch (err) {
                      toast(err.message || "No se pudo anular la compra", "peligro", 4000);
                    }
                  })
              },
              "Anular"
            );
            zonaAnular.append(
              el(
                "div",
                { className: "tarjeta", style: "margin-bottom:0;background:var(--superficie-suave);" },
                grupoCampo("Motivo (opcional)", inpMotivo),
                el(
                  "div",
                  { className: "modal-acciones", style: "margin-top:8px;" },
                  el(
                    "button",
                    {
                      type: "button",
                      className: "btn btn-suave",
                      onClick: () => limpiar(zonaAnular)
                    },
                    "Cancelar"
                  ),
                  btnConfirmarAnulacion
                )
              )
            );
            inpMotivo.focus();
          }
        },
        "Anular compra"
      );
      zonaAcciones.append(btnAbrirAnular);
    }

    const contenido = el(
      "div",
      {},
      el(
        "div",
        { className: "texto-suave", style: "margin-bottom:8px;font-size:0.92rem;" },
        el("div", {}, el("strong", {}, "Proveedor: "), compra.proveedor || "Sin proveedor"),
        el("div", {}, el("strong", {}, "Fecha: "), formatoFechaHora(compra.fecha)),
        compra.documento ? el("div", {}, el("strong", {}, "N° de boleta o factura: "), compra.documento) : null
      ),
      compra.anulada
        ? el(
            "div",
            { className: "badge badge-peligro", style: "margin-bottom:10px;display:inline-flex;" },
            `Anulada${compra.motivo ? `: ${compra.motivo}` : ""}`
          )
        : null,
      lineasEl,
      el(
        "div",
        { className: "detalle-venta-totales" },
        el(
          "div",
          { className: "detalle-fila" },
          el("span", {}, "Productos"),
          el("span", {}, formatoPesos(compra.totalProductos))
        ),
        el(
          "div",
          { className: "detalle-fila" },
          el("span", {}, "Costo de envío"),
          el("span", {}, formatoPesos(compra.flete || 0))
        ),
        el(
          "div",
          { className: "detalle-fila", style: "font-size:1.1rem;font-weight:800;margin-top:4px;" },
          el("span", {}, "Total"),
          el("span", {}, formatoPesos(compra.total))
        )
      ),
      zonaAnular,
      zonaAcciones
    );

    const { cerrar } = mostrarModal({ titulo: "Detalle de compra", contenido });
  }

  function renderListaCompras() {
    limpiar(zonaPrincipal);

    const ahora = new Date();
    const mesActual = ahora.getMonth();
    const anioActual = ahora.getFullYear();

    let comprasMes = 0;
    let totalMes = 0;
    for (const c of compras) {
      if (c.anulada) continue;
      const f = new Date(c.fecha);
      if (f.getMonth() === mesActual && f.getFullYear() === anioActual) {
        comprasMes++;
        totalMes += Number(c.total) || 0;
      }
    }

    const tieneBorrador =
      borrador &&
      (borrador.lineas?.length > 0 ||
        (borrador.proveedor && borrador.proveedor.trim() !== "") ||
        (borrador.fleteTexto && borrador.fleteTexto.trim() !== "") ||
        (borrador.documento && borrador.documento.trim() !== ""));

    const btnNueva = el(
      "button",
      {
        type: "button",
        className: "btn btn-primario btn-ancho",
        style: "margin-bottom:10px;",
        onClick: () => {
          if (!borrador || !tieneBorrador) {
            borrador = crearBorradorVacio();
          } else {
            borrador.abierto = true;
          }
          guardarBorrador(borrador);
          enFormulario = true;
          renderVista();
        }
      },
      tieneBorrador
        ? `Continuar compra en borrador (${borrador.lineas?.length || 0} ${sustantivoCantidad(borrador.lineas?.length || 0, "producto")})`
        : "+ Nueva compra"
    );

    const resumenMes = el(
      "div",
      { className: "tarjeta compra-resumen-mes" },
      el("span", {}, `Este mes: `),
      el(
        "strong",
        {},
        `${comprasMes} ${sustantivoCantidad(comprasMes, "compra")} · ${formatoPesos(totalMes)}`
      )
    );

    const listaEl = el("div", {});

    if (compras.length === 0) {
      listaEl.append(el("div", { className: "vacio" }, "Aún no hay compras registradas."));
    } else {
      const visibles = compras.slice(0, limiteVisible);
      for (const c of visibles) {
        const cantLineas = Array.isArray(c.lineas) ? c.lineas.length : 0;
        listaEl.append(
          el(
            "button",
            {
              type: "button",
              className: `venta-hoy-fila venta-hoy-boton ${c.anulada ? "anulada" : ""}`,
              onClick: () => abrirDetalleCompra(c)
            },
            el(
              "div",
              { style: "text-align:left;min-width:0;flex:1;" },
              el(
                "div",
                { style: "font-weight:700;word-break:break-word;" },
                c.proveedor || "Sin proveedor"
              ),
              el(
                "div",
                { className: "texto-suave", style: "font-size:0.85rem;margin-top:2px;display:flex;gap:6px;flex-wrap:wrap;align-items:center;" },
                el("span", {}, formatoFechaCorta(c.fecha)),
                el("span", {}, `· ${cantLineas} ${sustantivoCantidad(cantLineas, "producto")}`),
                c.anulada ? el("span", { className: "badge badge-peligro" }, "Anulada") : null
              )
            ),
            el(
              "strong",
              { style: "white-space:nowrap;color:var(--primario-texto);" },
              formatoPesos(c.total)
            )
          )
        );
      }

      agregarVerMasSiFalta(listaEl, compras.length, visibles.length, () => {
        limiteVisible += LIMITE_LISTA;
        renderListaCompras();
      });
    }

    zonaPrincipal.append(btnNueva, resumenMes, listaEl);
  }

  function renderFormularioCompra() {
    limpiar(zonaPrincipal);
    if (!borrador) borrador = crearBorradorVacio();
    borrador.abierto = true;
    guardarBorrador(borrador);

    const porId = construirMapaProductos();
    const proveedoresUnicos = [
      ...new Set(
        compras
          .map((c) => String(c.proveedor || "").trim())
          .filter(Boolean)
      )
    ].sort((a, b) => a.localeCompare(b, "es"));

    const datalistProveedoresId = "datalist-proveedores-compras";
    const datalistProveedores = el(
      "datalist",
      { id: datalistProveedoresId },
      proveedoresUnicos.map((prov) => el("option", { value: prov }))
    );

    const inpProveedor = el("input", {
      type: "text",
      className: "campo",
      list: datalistProveedoresId,
      placeholder: "Ej: Distribuidora Sur",
      value: borrador.proveedor || "",
      onInput: (e) => {
        borrador.proveedor = e.target.value;
        guardarBorrador(borrador);
      }
    });

    const hoy = fechaLocalISO();
    if (!borrador.fecha || borrador.fecha > hoy) {
      borrador.fecha = hoy;
      guardarBorrador(borrador);
    }

    const inpFecha = el("input", {
      type: "date",
      className: "campo",
      max: hoy,
      value: borrador.fecha,
      onInput: (e) => {
        borrador.fecha = e.target.value;
        guardarBorrador(borrador);
      }
    });

    const inpDocumento = el("input", {
      type: "text",
      className: "campo",
      placeholder: "Ej: 12345",
      value: borrador.documento || "",
      onInput: (e) => {
        borrador.documento = e.target.value;
        guardarBorrador(borrador);
      }
    });

    const inpFlete = el("input", {
      type: "text",
      inputmode: "numeric",
      autocomplete: "off",
      className: "campo",
      placeholder: "0",
      value: borrador.fleteTexto || "",
      onInput: (e) => {
        borrador.fleteTexto = e.target.value;
        guardarBorrador(borrador);
        recalcularTodo();
      }
    });

    let textoBusqueda = "";
    const zonaResultados = el("div", { className: "compra-resultados" });
    const zonaLineas = el("div", {});
    const zonaTotales = el("div", { className: "tarjeta compra-totales-caja" });
    const refsLineas = [];

    function calcularLineasActuales() {
      const fleteParsed = parsearPesos(borrador.fleteTexto);
      const fleteVal =
        fleteParsed !== null && Number.isFinite(fleteParsed) && fleteParsed > 0 ? fleteParsed : 0;

      const lineasCalc = borrador.lineas.map((l) => {
        const prod = porId.get(l.productoId);
        const bultosP = parsearCantidad(l.bultosTexto);
        const unidP = parsearCantidad(l.unidadesPorBultoTexto);
        const precioP = parsearPesos(l.precioBultoTexto);
        const ventaP = parsearPesos(l.nuevoPrecioVentaTexto);
        return {
          ref: l,
          prod,
          bultos: bultosP !== null && Number.isFinite(bultosP) && bultosP > 0 ? bultosP : 0,
          unidadesPorBulto: unidP !== null && Number.isFinite(unidP) && unidP > 0 ? unidP : 0,
          precioBulto: precioP !== null && Number.isFinite(precioP) && precioP >= 0 ? precioP : 0,
          nuevoPrecioVenta: ventaP !== null && Number.isFinite(ventaP) && ventaP > 0 ? ventaP : null
        };
      });

      const partesFlete = repartirFlete(lineasCalc, fleteVal);
      const totales = totalesCompra(lineasCalc, fleteVal);
      return { fleteVal, lineasCalc, partesFlete, totales };
    }

    function actualizarResumenLinea(idx, item, parteFlete) {
      const refs = refsLineas[idx];
      if (!refs || !item.prod) return;

      const prod = item.prod;
      const esKilo = prod.formaVenta === "kilo";
      const usaBultos = lineaUsaBultos(prod, item.ref);

      limpiar(refs.resumen);

      if (item.bultos <= 0 || item.unidadesPorBulto <= 0) {
        refs.resumen.append(
          el(
            "div",
            { className: "texto-suave" },
            usaBultos
              ? (esKilo ? "Ingresa sacos y kilos válidos para calcular." : "Ingresa bultos y unidades válidos para calcular.")
              : "Ingresa una cantidad válida para calcular."
          )
        );
        refs.zonaPrecioNuevo.hidden = true;
        return;
      }

      const sumaStock = redondearCantidad(item.bultos * item.unidadesPorBulto);
      const unidadTxt = textoUnidadCompra(esKilo, sumaStock);
      const subtotalLinea = subtotalLineaCompra(item);
      const costoAntes = costoUnitarioExacto(prod);
      const fleteUnitExacto = fletePorUnidad(parteFlete, item.bultos, item.unidadesPorBulto);
      const costoDespues = costoNuevoLinea(prod, item, parteFlete);

      const prodConPrecioActual = productoDespuesDeCompra(
        prod,
        {
          unidadesPorBulto: item.unidadesPorBulto,
          precioBulto: item.precioBulto
        },
        fleteUnitExacto
      );
      const nivelActual = nivelMargen(prodConPrecioActual);
      const ganActual = gananciaUnitaria(prodConPrecioActual);
      const marActual = margenPorcentaje(prodConPrecioActual);

      const badgeActual =
        nivelActual === "sin-precio"
          ? el("span", { className: `badge ${CLASE_MARGEN[nivelActual]}` }, "Sin precio de venta")
          : el(
              "span",
              { className: `badge ${CLASE_MARGEN[nivelActual]}` },
              nivelActual === "perdida"
                ? `Pérdida ${formatoPesos(ganActual)} (${formatoPorcentaje(marActual)})`
                : `Gana ${formatoPesos(ganActual)} (${formatoPorcentaje(marActual)})`
            );

      refs.resumen.append(
        el(
          "div",
          { style: "display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;" },
          el(
            "span",
            { style: "font-weight:700;color:var(--primario-texto);" },
            `Suma +${formatoCantidad(sumaStock)} ${unidadTxt}`
          ),
          el("strong", { style: "color:var(--texto);" }, `= ${formatoPesos(subtotalLinea)}`)
        ),
        el(
          "div",
          { style: "font-size:0.9rem;margin-top:2px;" },
          `Costo: ${formatoPesos(Math.round(costoAntes))} → `,
          el("strong", {}, formatoPesos(Math.round(costoDespues))),
          parteFlete > 0
            ? el(
                "span",
                { className: "texto-suave" },
                ` (incluye envío ${formatoPesos(parteFlete)} · ${formatoFleteUnit(fleteUnitExacto)} ${esKilo ? "por kg" : "por unidad"})`
              )
            : null
        ),
        el("div", { style: "margin-top:4px;display:flex;align-items:center;gap:6px;flex-wrap:wrap;" }, badgeActual)
      );

      const mostrarAlerta =
        nivelActual === "bajo" ||
        nivelActual === "perdida" ||
        (item.ref.nuevoPrecioVentaTexto && item.ref.nuevoPrecioVentaTexto.trim() !== "");

      if (mostrarAlerta) {
        refs.zonaPrecioNuevo.hidden = false;
        limpiar(refs.alertaMargen);
        const mensajeAlerta =
          nivelActual === "perdida"
            ? `Con tu precio actual (${formatoPesos(prod.ventaPrecio)}), quedas con pérdida.`
            : nivelActual === "bajo"
              ? `Con tu precio actual (${formatoPesos(prod.ventaPrecio)}), el margen baja de 20%.`
              : "";
        if (mensajeAlerta) {
          refs.alertaMargen.className =
            nivelActual === "perdida" ? "compra-aviso compra-aviso-peligro" : "compra-aviso compra-aviso-bajo";
          refs.alertaMargen.append(crearIcono("alerta", "icono icono-chico"), el("span", {}, mensajeAlerta));
        } else {
          refs.alertaMargen.className = "";
        }

        limpiar(refs.previsualizacionNuevoPrecio);
        if (item.nuevoPrecioVenta) {
          const prodConNuevo = productoDespuesDeCompra(
            prod,
            {
              unidadesPorBulto: item.unidadesPorBulto,
              precioBulto: item.precioBulto,
              nuevoPrecioVenta: item.nuevoPrecioVenta
            },
            fleteUnitExacto
          );
          const nivelN = nivelMargen(prodConNuevo);
          const ganN = gananciaUnitaria(prodConNuevo);
          const marN = margenPorcentaje(prodConNuevo);
          refs.previsualizacionNuevoPrecio.append(
            el(
              "span",
              { className: `badge ${CLASE_MARGEN[nivelN]}` },
              `Nuevo margen: ${formatoPesos(ganN)} (${formatoPorcentaje(marN)})`
            )
          );
        }
      } else {
        refs.zonaPrecioNuevo.hidden = true;
      }
    }

    function recalcularTodo() {
      const { lineasCalc, partesFlete, totales } = calcularLineasActuales();
      for (let i = 0; i < lineasCalc.length; i++) {
        actualizarResumenLinea(i, lineasCalc[i], partesFlete[i] || 0);
      }

      limpiar(zonaTotales);
      zonaTotales.append(
        el(
          "div",
          { className: "detalle-fila" },
          el("span", {}, "Productos"),
          el("strong", {}, formatoPesos(totales.totalProductos))
        ),
        el(
          "div",
          { className: "detalle-fila" },
          el("span", {}, "Costo de envío"),
          el("strong", {}, formatoPesos(totales.flete))
        ),
        el(
          "div",
          { className: "detalle-fila", style: "font-size:1.2rem;font-weight:800;margin-top:4px;" },
          el("span", {}, "Total compra"),
          el("span", { style: "color:var(--primario-texto);" }, formatoPesos(totales.total))
        )
      );
    }

    function construirTarjetaLinea(linea, idx) {
      const prod = porId.get(linea.productoId);
      if (!prod) return null;

      const esKilo = prod.formaVenta === "kilo";
      const usaBultos = lineaUsaBultos(prod, linea);

      const inpBultos = el("input", {
        type: "text",
        inputmode: esKilo ? "decimal" : "numeric",
        autocomplete: "off",
        className: "campo compra-input-bultos",
        value: linea.bultosTexto
      });

      const ajustarBultos = (delta) => {
        const actual = parsearCantidad(inpBultos.value);
        const base = actual !== null && Number.isFinite(actual) && actual >= 0 ? actual : 0;
        const siguiente = Math.max(esKilo ? 0.5 : 1, redondearCantidad(base + delta));
        inpBultos.value = formatoCantidad(siguiente);
        linea.bultosTexto = inpBultos.value;
        guardarBorrador(borrador);
        recalcularTodo();
      };

      inpBultos.addEventListener("input", () => {
        linea.bultosTexto = inpBultos.value;
        guardarBorrador(borrador);
        recalcularTodo();
      });

      const textoEquivalencia = (valorTexto) => {
        const cant = parsearCantidad(valorTexto);
        const mostrar = valorTexto || "0";
        return esKilo
          ? `1 saco = ${mostrar} kg`
          : `1 bulto = ${mostrar} ${sustantivoCantidad(cant, "unidad", "unidades")}`;
      };

      const lblEquivalencia = el(
        "div",
        { className: "texto-ayuda" },
        textoEquivalencia(linea.unidadesPorBultoTexto)
      );

      const inpUnidades = el("input", {
        type: "text",
        inputmode: esKilo ? "decimal" : "numeric",
        autocomplete: "off",
        className: "campo",
        value: linea.unidadesPorBultoTexto,
        onInput: (e) => {
          linea.unidadesPorBultoTexto = e.target.value;
          lblEquivalencia.textContent = textoEquivalencia(e.target.value);
          guardarBorrador(borrador);
          recalcularTodo();
        }
      });

      const inpPrecioBulto = el("input", {
        type: "text",
        inputmode: "numeric",
        autocomplete: "off",
        className: "campo",
        value: linea.precioBultoTexto,
        onInput: (e) => {
          linea.precioBultoTexto = e.target.value;
          guardarBorrador(borrador);
          recalcularTodo();
        }
      });

      const inpNuevoVenta = el("input", {
        type: "text",
        inputmode: "numeric",
        autocomplete: "off",
        className: "campo",
        placeholder: prod.ventaPrecio ? `Actual: ${formatoPesos(prod.ventaPrecio)}` : "Opcional",
        value: linea.nuevoPrecioVentaTexto || "",
        onInput: (e) => {
          linea.nuevoPrecioVentaTexto = e.target.value;
          guardarBorrador(borrador);
          recalcularTodo();
        }
      });

      const resumen = el("div", { className: "compra-linea-resumen" });
      const alertaMargen = el("div", {});
      const previsualizacionNuevoPrecio = el("div", { style: "margin-top:4px;" });
      const zonaPrecioNuevo = el(
        "div",
        { className: "compra-zona-precio-nuevo", hidden: true },
        alertaMargen,
        el(
          "div",
          { className: "grupo-campo", style: "margin-bottom:0;margin-top:6px;" },
          etiquetaParaCampo(el("label", {}, "Nuevo precio de venta (opcional, $)"), inpNuevoVenta),
          inpNuevoVenta,
          previsualizacionNuevoPrecio
        )
      );

      refsLineas[idx] = { resumen, alertaMargen, zonaPrecioNuevo, previsualizacionNuevoPrecio };

      const etiquetaCantidad = usaBultos
        ? (esKilo ? "Cantidad de sacos" : "Bultos")
        : (esKilo ? "Kilos comprados" : "Cantidad");
      const ariaRestar = usaBultos ? (esKilo ? "Restar saco" : "Restar bulto") : "Restar cantidad";
      const ariaSumar = usaBultos ? (esKilo ? "Sumar saco" : "Sumar bulto") : "Sumar cantidad";
      const etiquetaPrecio = usaBultos
        ? (esKilo ? "Precio por saco ($)" : "Precio por bulto ($)")
        : (esKilo ? "Precio por kg ($)" : "Precio por unidad ($)");

      const bloqueCantidad = el(
        "div",
        { className: "grupo-campo", style: "margin-bottom:8px;" },
        etiquetaParaCampo(el("label", {}, etiquetaCantidad), inpBultos),
        el(
          "div",
          { className: "ficha-cantidad-fila" },
          el(
            "button",
            {
              type: "button",
              className: "btn btn-suave btn-chico",
              "aria-label": ariaRestar,
              onClick: () => ajustarBultos(-1)
            },
            "−"
          ),
          inpBultos,
          el(
            "button",
            {
              type: "button",
              className: "btn btn-suave btn-chico",
              "aria-label": ariaSumar,
              onClick: () => ajustarBultos(1)
            },
            "+"
          )
        )
      );

      const bloquePrecioYUnidades = usaBultos
        ? el(
            "div",
            { className: "fila-2" },
            el(
              "div",
              { className: "grupo-campo", style: "margin-bottom:8px;" },
              etiquetaParaCampo(el("label", {}, esKilo ? "Kg por saco" : "Unidades por bulto"), inpUnidades),
              inpUnidades,
              lblEquivalencia
            ),
            el(
              "div",
              { className: "grupo-campo", style: "margin-bottom:8px;" },
              etiquetaParaCampo(el("label", {}, etiquetaPrecio), inpPrecioBulto),
              inpPrecioBulto
            )
          )
        : el(
            "div",
            { className: "grupo-campo", style: "margin-bottom:8px;" },
            etiquetaParaCampo(el("label", {}, etiquetaPrecio), inpPrecioBulto),
            inpPrecioBulto,
            el(
              "button",
              {
                type: "button",
                className: "compra-btn-enlace",
                onClick: () => {
                  linea.mostrarBultos = true;
                  guardarBorrador(borrador);
                  renderLineas();
                  recalcularTodo();
                }
              },
              esKilo ? "¿Llegó en sacos?" : "¿Llegó en bulto o caja?"
            )
          );

      return el(
        "div",
        { className: "tarjeta compra-linea-tarjeta" },
        el(
          "div",
          { className: "carrito-linea-arriba", style: "margin-bottom:8px;" },
          el(
            "div",
            { className: "carrito-linea-info" },
            el("strong", {}, prod.nombre),
            prod.variante ? el("span", { className: "texto-suave" }, ` · ${prod.variante}`) : null
          ),
          el(
            "button",
            {
              type: "button",
              className: "btn btn-suave btn-chico",
              "aria-label": `Quitar ${prod.nombre}`,
              onClick: () => {
                borrador.lineas.splice(idx, 1);
                guardarBorrador(borrador);
                renderLineas();
                recalcularTodo();
              }
            },
            "✕"
          )
        ),
        bloqueCantidad,
        bloquePrecioYUnidades,
        resumen,
        zonaPrecioNuevo
      );
    }

    function renderLineas() {
      limpiar(zonaLineas);
      refsLineas.length = 0;

      if (borrador.lineas.length === 0) {
        zonaLineas.append(
          el("div", { className: "vacio" }, "Busca y agrega los productos que llegaron en esta compra.")
        );
        return;
      }

      borrador.lineas.forEach((l, idx) => {
        const tarjeta = construirTarjetaLinea(l, idx);
        if (tarjeta) zonaLineas.append(tarjeta);
      });
    }

    let buscadorRef = null;

    function renderResultadosBusqueda() {
      limpiar(zonaResultados);
      const q = textoBusqueda.trim();
      if (!q) return;

      const activos = productos.filter((p) => p.activo !== false);
      const matches = buscarProductos(activos, q).slice(0, 10);

      if (matches.length === 0) {
        zonaResultados.append(
          el(
            "div",
            { className: "tarjeta", style: "padding:10px 12px;margin-bottom:8px;" },
            el("span", { className: "texto-suave" }, "No se encontró ese producto. "),
            el("a", { href: "#productos", className: "enlace-accion" }, "Créalo primero en Productos")
          )
        );
        return;
      }

      const lista = el("div", { className: "lista-productos", style: "margin-bottom:10px;" });
      for (const p of matches) {
        const uCompra = Number(p.unidadesPorCompra) > 0 ? Number(p.unidadesPorCompra) : 1;
        const esKiloProd = p.formaVenta === "kilo";
        const textoCostoMeta =
          uCompra > 1
            ? `Costo: ${formatoPesos(p.compraPrecio)} (${formatoCantidad(uCompra)} ${textoUnidadCompra(esKiloProd, uCompra)})`
            : `Costo: ${formatoPesos(p.compraPrecio)} ${esKiloProd ? "por kg" : "cada una"}`;
        lista.append(
          el(
            "button",
            {
              type: "button",
              className: "item-venta",
              onClick: () => {
                const existente = borrador.lineas.find((l) => l.productoId === p.id);
                if (existente) {
                  const actual = parsearCantidad(existente.bultosTexto) || 0;
                  existente.bultosTexto = formatoCantidad(redondearCantidad(actual + 1));
                  const sufijoMas = lineaUsaBultos(p, existente)
                    ? (esKiloProd ? "+1 saco" : "+1 bulto")
                    : (esKiloProd ? "+1 kg" : "+1 unidad");
                  toast(`${p.nombre}: ${sufijoMas}`, "info", 1600);
                } else {
                  borrador.lineas.push(crearLineaDesdeProducto(p));
                }
                guardarBorrador(borrador);
                textoBusqueda = "";
                const inpBusq = buscadorRef?.querySelector("input");
                const btnLimpiarBusq = buscadorRef?.querySelector(".buscador-limpiar");
                if (inpBusq) inpBusq.value = "";
                if (btnLimpiarBusq) btnLimpiarBusq.hidden = true;
                renderResultadosBusqueda();
                renderLineas();
                recalcularTodo();
              }
            },
            el(
              "div",
              { className: "item-info" },
              el("div", { className: "item-nombre" }, p.nombre, p.variante ? ` · ${p.variante}` : ""),
              el(
                "div",
                { className: "item-meta" },
                el("span", {}, `Stock: ${formatoCantidad(p.stock)}${esKiloProd ? " kg" : ""}`),
                el("span", {}, textoCostoMeta)
              )
            ),
            el("span", { className: "badge badge-exito" }, "+ Agregar")
          )
        );
      }
      zonaResultados.append(lista);
    }

    buscadorRef = crearBuscador({
      placeholder: "Buscar producto o código para agregar...",
      valor: "",
      onInput: (texto) => {
        textoBusqueda = texto;
        renderResultadosBusqueda();
      }
    });

    let guardando = false;
    const btnGuardar = el(
      "button",
      {
        type: "button",
        className: "btn btn-primario btn-ancho",
        onClick: () => {
          if (guardando) return;
          conBloqueo(btnGuardar, async () => {
            guardando = true;
            try {
              const proveedor = inpProveedor.value.trim();
              const hoyActual = fechaLocalISO();
              const fechaStr = inpFecha.value || hoyActual;
              if (fechaStr > hoyActual) {
                bloqueMasDatos.open = true;
                toast("La fecha de la compra no puede ser futura", "aviso");
                inpFecha.focus();
                return;
              }
              if (!borrador.lineas || borrador.lineas.length === 0) {
                toast("Agrega al menos un producto a la compra", "aviso");
                return;
              }

              const fleteParsed = parsearPesos(inpFlete.value);
              if (Number.isNaN(fleteParsed) || (fleteParsed !== null && fleteParsed < 0)) {
                bloqueMasDatos.open = true;
                toast("El costo de envío debe ser 0 o mayor", "aviso");
                inpFlete.focus();
                return;
              }
              const fleteVal = fleteParsed ?? 0;

              const lineasValidadas = [];
              for (const l of borrador.lineas) {
                const prod = porId.get(l.productoId);
                if (!prod) continue;
                const esKilo = prod.formaVenta === "kilo";
                const usaBultos = lineaUsaBultos(prod, l);

                const bultos = parsearCantidad(l.bultosTexto);
                if (bultos === null || !Number.isFinite(bultos) || bultos <= 0) {
                  toast(
                    usaBultos
                      ? `Ingresa ${esKilo ? "sacos" : "bultos"} válidos (> 0) para ${prod.nombre}`
                      : `Ingresa una cantidad válida (> 0) para ${prod.nombre}`,
                    "aviso"
                  );
                  return;
                }

                const unidadesPorBulto = parsearCantidad(l.unidadesPorBultoTexto);
                if (unidadesPorBulto === null || !Number.isFinite(unidadesPorBulto) || unidadesPorBulto <= 0) {
                  toast(`Ingresa unidades válidas (> 0) para ${prod.nombre}`, "aviso");
                  return;
                }
                if (!esKilo && !Number.isInteger(unidadesPorBulto)) {
                  toast(`En ${prod.nombre}, las unidades por bulto deben ser enteras`, "aviso");
                  return;
                }

                const unidadesSumar = redondearCantidad(bultos * unidadesPorBulto);
                if (!esKilo && !Number.isInteger(unidadesSumar)) {
                  toast(`En ${prod.nombre}, el total de unidades a sumar debe ser entero`, "aviso");
                  return;
                }

                const precioBulto = parsearPesos(l.precioBultoTexto);
                if (precioBulto === null || !Number.isFinite(precioBulto) || precioBulto < 0) {
                  toast(
                    usaBultos
                      ? `Ingresa un precio por ${esKilo ? "saco" : "bulto"} válido para ${prod.nombre}`
                      : `Ingresa un precio válido para ${prod.nombre}`,
                    "aviso"
                  );
                  return;
                }

                let nuevoPrecioVenta = null;
                if (l.nuevoPrecioVentaTexto && l.nuevoPrecioVentaTexto.trim() !== "") {
                  const pv = parsearPesos(l.nuevoPrecioVentaTexto);
                  if (pv === null || !Number.isFinite(pv) || pv <= 0) {
                    toast(`El nuevo precio de venta de ${prod.nombre} debe ser mayor a 0`, "aviso");
                    return;
                  }
                  nuevoPrecioVenta = pv;
                }

                lineasValidadas.push({
                  productoId: prod.id,
                  nombre: prod.variante ? `${prod.nombre} (${prod.variante})` : prod.nombre,
                  bultos,
                  unidadesPorBulto,
                  precioBulto,
                  nuevoPrecioVenta
                });
              }

              const partesFlete = repartirFlete(lineasValidadas, fleteVal);
              const lineasConFlete = lineasValidadas.map((l, idx) => {
                const fleteU = fletePorUnidad(partesFlete[idx], l.bultos, l.unidadesPorBulto);
                return {
                  ...l,
                  fletePorUnidad: redondearFleteUnitario(fleteU)
                };
              });

              const { totalProductos, total } = totalesCompra(lineasConFlete, fleteVal);
              const preciosActualizados = lineasConFlete.filter((l) => l.nuevoPrecioVenta > 0).length;

              const resumenConfirm =
                `Proveedor: ${proveedor || "Sin proveedor"} · ` +
                `${lineasConFlete.length} ${sustantivoCantidad(lineasConFlete.length, "producto")} · Total: ${formatoPesos(total)}` +
                (preciosActualizados > 0
                  ? ` (actualizará precio de venta de ${preciosActualizados} ${sustantivoCantidad(preciosActualizados, "producto")})`
                  : "");

              const ok = await confirmar(resumenConfirm, "Guardar compra");
              if (!ok) return;

              const compra = {
                id: `c_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                fecha: fechaParaGuardar(fechaStr),
                proveedor,
                documento: inpDocumento.value.trim(),
                flete: fleteVal,
                lineas: lineasConFlete,
                totalProductos,
                total
              };

              await registrarCompra(compra);
              limpiarBorrador();
              borrador = null;
              enFormulario = false;
              toast("Compra guardada", "exito");
              await cargarDatos();
            } catch (err) {
              toast(err.message || "No se pudo guardar la compra", "peligro", 4000);
            } finally {
              guardando = false;
            }
          });
        }
      },
      "Guardar compra"
    );

    const btnDescartar = el(
      "button",
      {
        type: "button",
        className: "btn btn-suave btn-chico",
        onClick: async () => {
          if (
            borrador.lineas.length > 0 ||
            inpProveedor.value.trim() !== "" ||
            inpDocumento.value.trim() !== "" ||
            inpFlete.value.trim() !== ""
          ) {
            const ok = await confirmar("¿Descartar este borrador de compra?", "Descartar compra", {
              textoConfirmar: "Descartar",
              peligro: true
            });
            if (!ok) return;
          }
          limpiarBorrador();
          borrador = null;
          enFormulario = false;
          renderListaCompras();
        }
      },
      "Descartar"
    );

    const btnVolver = el(
      "button",
      {
        type: "button",
        className: "btn btn-suave btn-chico",
        onClick: () => {
          if (borrador) {
            borrador.abierto = false;
            guardarBorrador(borrador);
          }
          enFormulario = false;
          renderListaCompras();
        }
      },
      "← Volver"
    );

    const cabeceraForm = el(
      "div",
      { style: "display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px;" },
      btnVolver,
      el("strong", { style: "font-size:1.05rem;" }, "Nueva compra"),
      btnDescartar
    );

    const bloqueMasDatos = el(
      "details",
      { className: "form-plegable" },
      el(
        "summary",
        {},
        el("span", { className: "form-plegable-titulo" }, "Más datos (opcional)"),
        el("span", { className: "form-plegable-ayuda" }, "Proveedor, fecha, boleta o factura y costo de envío")
      ),
      el(
        "div",
        { className: "form-plegable-cuerpo" },
        datalistProveedores,
        grupoCampo("Proveedor", inpProveedor),
        grupoCampo("Fecha", inpFecha),
        grupoCampo("N° de boleta o factura", inpDocumento),
        grupoCampo("Costo de envío ($)", inpFlete)
      )
    );

    const tarjetaBuscador = el(
      "div",
      { className: "tarjeta" },
      // No es etiqueta de un campo: el buscador ya tiene su propio nombre accesible.
      el("div", { style: "font-weight:700;display:block;margin-bottom:6px;" }, "Agregar productos"),
      buscadorRef,
      el(
        "div",
        { className: "texto-ayuda", style: "margin-top:6px;" },
        "¿No aparece el producto? ",
        el("a", { href: "#productos", className: "enlace-accion" }, "Créalo primero en Productos")
      )
    );

    zonaPrincipal.append(
      cabeceraForm,
      tarjetaBuscador,
      zonaResultados,
      zonaLineas,
      bloqueMasDatos,
      zonaTotales,
      el("div", { style: "margin-bottom:12px;" }, btnGuardar)
    );

    renderLineas();
    recalcularTodo();
  }

  function renderVista() {
    if (enFormulario) {
      renderFormularioCompra();
    } else {
      renderListaCompras();
    }
  }

  cargarDatos();

  return {
    destruir() {
      destruido = true;
      // Nada que desuscribir por ahora.
    }
  };
}
