import { buscarProductos } from "../buscar.js";
import { achicarFoto, esFotoValida } from "../fotos.js";
import {
  borrar,
  comprasDeProducto,
  guardar,
  guardarVarios,
  listar,
  moverStock,
  movimientosDeProducto,
  productoTieneVentas
} from "../db.js";
import {
  costoUnitario,
  formatoCantidad,
  formatoMiles,
  formatoPesos,
  formatoPorcentaje,
  gananciaUnitaria,
  margenPorcentaje,
  nivelMargen,
  parsearCantidad,
  parsearPesos,
  redondearCantidad
} from "../precios.js";
import {
  activarDesvanecidoHorizontal,
  actualizarVistaPreviaMargen,
  agregarVerMasSiFalta,
  CLASE_MARGEN,
  conBloqueo,
  confirmar,
  crearBotonCerrar,
  crearBuscador,
  crearIcono,
  crearMiniatura,
  el,
  estadoStock,
  etiquetaGrupo,
  etiquetaParaCampo,
  filtrarChipsConResultados,
  formatoFechaHora,
  grupoCampo,
  LIMITE_LISTA,
  limpiar,
  mostrarErrorCarga,
  mostrarModal,
  sustantivoCantidad,
  textoPrecioVenta,
  toast
} from "../ui.js";

const ETIQUETA_MOVIMIENTO = {
  venta: { texto: "Venta", clase: "badge-neutro" },
  anulacion: { texto: "Anulación", clase: "badge-aviso" },
  ingreso: { texto: "Ingreso", clase: "badge-exito" },
  ajuste: { texto: "Ajuste", clase: "badge-aviso" },
  merma: { texto: "Merma", clase: "badge-peligro" },
  compra: { texto: "Compra", clase: "badge-exito" },
  "anulacion-compra": { texto: "Anul. compra", clase: "badge-aviso" }
};

function unidadTexto(prod, cantidad = 2) {
  return prod?.formaVenta === "kilo" ? "kg" : sustantivoCantidad(cantidad, "unidad", "unidades");
}

function esProvisorio(p) {
  return (
    Boolean(p.precioProvisorio) ||
    (p.tipo !== "insumo" && (p.ventaPrecio === null || p.ventaPrecio === undefined)) ||
    /\brevisar\b/i.test(p.nota || "")
  );
}

function cumpleFiltro(p, filtro) {
  if (filtro === "stockBajo") {
    return p.activo !== false && Number(p.stock) <= Number(p.stockMinimo ?? 2);
  }
  if (filtro === "provisorios") return esProvisorio(p);
  if (filtro === "margenBajo") return nivelMargen(p) === "bajo";
  if (filtro === "perdida") return nivelMargen(p) === "perdida";
  if (filtro === "insumos") return p.tipo === "insumo";
  return true;
}

export function render(contenedor) {
  let productos = [];
  let filtroEstado = "todos"; // todos | stockBajo | provisorios | margenBajo | perdida | insumos
  let busqueda = "";
  let limiteVisible = LIMITE_LISTA;
  let destruido = false;

  const zonaControles = el("div", {});
  const zonaLista = el("div", {});

  contenedor.append(zonaControles, zonaLista);

  async function cargarDatos() {
    try {
      productos = await listar("productos");
      if (destruido) return;
      renderTodo();
    } catch {
      if (destruido) return;
      mostrarErrorCarga(contenedor, () => {
        limpiar(contenedor);
        contenedor.append(zonaControles, zonaLista);
        cargarDatos();
      });
    }
  }

  function abrirIngresoStock(prod) {
    const esKilo = prod.formaVenta === "kilo";
    const unidadesPorCompra = Number(prod.unidadesPorCompra) > 0 ? Number(prod.unidadesPorCompra) : 1;
    const tieneBultos = unidadesPorCompra > 1;
    let modo = tieneBultos ? "bultos" : "sueltas";

    const inpCant = el("input", {
      type: "text",
      inputmode: !tieneBultos && esKilo ? "decimal" : "numeric",
      autocomplete: "off",
      className: "campo",
      placeholder: tieneBultos ? "Ej: 2" : "Ej: 10"
    });
    const vistaPrevia = el("div", { className: "texto-suave", style: "font-weight:700;margin-top:6px;" });
    const inpNuevoCompra = el("input", {
      type: "text",
      inputmode: "numeric",
      autocomplete: "off",
      className: "campo",
      placeholder: `Opcional (actual: ${formatoPesos(prod.compraPrecio)})`
    });
    const inpMotivo = el("input", {
      type: "text",
      className: "campo",
      placeholder: "Ej: Reposición"
    });

    const lblCant = etiquetaParaCampo(el("label", {}), inpCant);
    const filaModo = el("div", { className: "filtros-fila", style: tieneBultos ? "" : "display:none;" });

    const actualizarVista = () => {
      lblCant.textContent =
        modo === "bultos"
          ? `Cantidad de bultos (1 bulto = ${formatoCantidad(unidadesPorCompra)} ${unidadTexto(prod, unidadesPorCompra)})`
          : `Cantidad en ${unidadTexto(prod)}`;
      inpCant.inputMode = modo === "sueltas" && esKilo ? "decimal" : "numeric";

      const cant = parsearCantidad(inpCant.value);
      if (cant === null || !Number.isFinite(cant) || cant <= 0) {
        vistaPrevia.textContent = "";
        return;
      }
      const sumar = modo === "bultos" ? redondearCantidad(cant * unidadesPorCompra) : cant;
      const nuevoStock = redondearCantidad(Number(prod.stock || 0) + sumar);
      if (modo === "bultos") {
        vistaPrevia.textContent = `${formatoCantidad(cant)} ${sustantivoCantidad(cant, "bulto")} = ${formatoCantidad(sumar)} ${unidadTexto(prod, sumar)} → Nuevo stock: ${formatoCantidad(nuevoStock)}`;
      } else {
        vistaPrevia.textContent = `+${formatoCantidad(sumar)} ${unidadTexto(prod, sumar)} → Nuevo stock: ${formatoCantidad(nuevoStock)}`;
      }
    };

    const renderModos = () => {
      limpiar(filaModo);
      const opciones = [
        ["bultos", `Por bultos (×${formatoCantidad(unidadesPorCompra)})`],
        ["sueltas", `${esKilo ? "Por kg" : "Unidades sueltas"}`]
      ];
      for (const [id, etiqueta] of opciones) {
        filaModo.append(
          el(
            "button",
            {
              type: "button",
              className: `chip-filtro ${modo === id ? "activo" : ""}`,
              onClick: () => {
                modo = id;
                renderModos();
                actualizarVista();
                inpCant.focus();
              }
            },
            etiqueta
          )
        );
      }
    };
    if (tieneBultos) renderModos();
    inpCant.addEventListener("input", actualizarVista);
    actualizarVista();

    const btnCancelar = el("button", { type: "button", className: "btn btn-suave", onClick: () => intentarCerrar() }, "Cancelar");
    const btnGuardar = el("button", { type: "submit", className: "btn btn-primario" }, "Ingresar stock");
    let procesando = false;

    const form = el(
      "form",
      {
        novalidate: true,
        onSubmit: async (e) => {
          e.preventDefault();
          if (procesando || btnGuardar.disabled) return;

          const cant = parsearCantidad(inpCant.value);
          if (cant === null || !Number.isFinite(cant) || cant <= 0) {
            toast("Ingresa una cantidad válida mayor a 0", "aviso");
            inpCant.focus();
            return;
          }
          if (modo === "sueltas" && !esKilo && !Number.isInteger(cant)) {
            toast("Para unidad o paquete, la cantidad debe ser entera", "aviso");
            inpCant.focus();
            return;
          }
          const unidadesSumar = modo === "bultos" ? redondearCantidad(cant * unidadesPorCompra) : cant;
          if (!esKilo && !Number.isInteger(unidadesSumar)) {
            toast("Las unidades a sumar deben resultar en un entero", "aviso");
            inpCant.focus();
            return;
          }

          let nuevoCompra = null;
          if (inpNuevoCompra.value.trim() !== "") {
            const parsedCompra = parsearPesos(inpNuevoCompra.value);
            if (parsedCompra === null || !Number.isFinite(parsedCompra) || parsedCompra < 0) {
              toast("El costo debe ser 0 o mayor", "aviso");
              inpNuevoCompra.focus();
              return;
            }
            nuevoCompra = parsedCompra;
          }

          const motivoDefecto =
            modo === "bultos"
              ? `Ingreso ${formatoCantidad(cant)} ${sustantivoCantidad(cant, "bulto")}`
              : "Ingreso de stock";
          const motivo = inpMotivo.value.trim() || motivoDefecto;

          procesando = true;
          btnCancelar.disabled = true;
          try {
            await conBloqueo(btnGuardar, async () => {
              await moverStock(prod.id, unidadesSumar, "ingreso", motivo, { compraPrecio: nuevoCompra });
              cerrar();
              const sufijoAgregado = esKilo ? "agregados" : sustantivoCantidad(unidadesSumar, "agregada");
              toast(`+${formatoCantidad(unidadesSumar)} ${unidadTexto(prod, unidadesSumar)} ${sufijoAgregado}`, "exito");
              await cargarDatos();
            });
          } catch (err) {
            toast(err.message || "No se pudo ingresar el stock", "peligro", 4000);
          } finally {
            procesando = false;
            btnCancelar.disabled = false;
          }
        }
      },
      el(
        "p",
        { className: "texto-suave", style: "margin-top:0;" },
        `${prod.nombre}${prod.variante ? ` (${prod.variante})` : ""} · Stock actual: ${formatoCantidad(prod.stock)} ${unidadTexto(prod, Number(prod.stock))}`
      ),
      el(
        "div",
        { className: "texto-ayuda", style: "margin-bottom:10px;padding:8px 10px;border-radius:8px;background:var(--superficie-suave);border:1px solid var(--borde-suave);" },
        "Ajuste rápido. Para mercadería que compraste, usa ",
        el(
          "a",
          {
            href: "#compras",
            style: "font-weight:700;color:var(--primario-texto);",
            onClick: () => cerrar()
          },
          "Compras"
        ),
        "."
      ),
      filaModo,
      el("div", { className: "grupo-campo" }, lblCant, inpCant, vistaPrevia),
      el(
        "div",
        { className: "grupo-campo" },
        etiquetaParaCampo(
          el(
            "label",
            {},
            tieneBultos
              ? (esKilo ? "Nuevo costo del saco ($)" : "Nuevo costo del bulto ($)")
              : (esKilo ? "Nuevo costo por kg ($)" : "Nuevo costo por unidad ($)")
          ),
          inpNuevoCompra
        ),
        inpNuevoCompra,
        el("div", { className: "texto-ayuda" }, "Déjalo vacío si no cambió.")
      ),
      grupoCampo("Motivo (opcional)", inpMotivo),
      el("div", { className: "modal-acciones" }, btnCancelar, btnGuardar)
    );

    const { cerrar, intentarCerrar } = mostrarModal({ titulo: "Ingresar stock", contenido: form, avisarSiCambia: true });
    inpCant.focus();
  }

  function abrirAjustarStock(prod) {
    const esKilo = prod.formaVenta === "kilo";
    const stockActual = redondearCantidad(prod.stock);
    let modo = "ajuste"; // ajuste ("Conté y hay N") | merma ("Merma / regalo / roto")

    const filaModo = el("div", { className: "filtros-fila" });
    const lblCampo = el("label", {});
    const inpCantidad = el("input", {
      type: "text",
      inputmode: esKilo ? "decimal" : "numeric",
      autocomplete: "off",
      className: "campo"
    });
    etiquetaParaCampo(lblCampo, inpCantidad);
    const vistaPrevia = el("div", { className: "texto-suave", style: "font-weight:700;margin-top:6px;" });
    const inpMotivo = el("input", { type: "text", className: "campo" });
    const filaMotivosRapidos = el("div", { className: "filtros-fila", style: "margin-top:6px;" });

    for (const sugerencia of ["Roto", "Regalo", "Vencido"]) {
      filaMotivosRapidos.append(
        el(
          "button",
          {
            type: "button",
            className: "chip-filtro",
            onClick: () => {
              inpMotivo.value = sugerencia;
            }
          },
          sugerencia
        )
      );
    }

    const actualizarVista = () => {
      const val = parsearCantidad(inpCantidad.value);
      if (modo === "ajuste") {
        lblCampo.textContent = `Conté y hay (${unidadTexto(prod)})`;
        inpCantidad.placeholder = `Actual: ${formatoCantidad(stockActual)}`;
        inpMotivo.placeholder = "Opcional (ej: Conteo físico)";
        filaMotivosRapidos.style.display = "none";

        if (val === null || !Number.isFinite(val) || val < 0) {
          vistaPrevia.textContent = "";
          return;
        }
        const diff = redondearCantidad(val - stockActual);
        if (diff === 0) {
          vistaPrevia.textContent = `El stock ya es ${formatoCantidad(stockActual)} (sin cambios)`;
        } else {
          const signo = diff > 0 ? "+" : "";
          vistaPrevia.textContent = `Diferencia: ${signo}${formatoCantidad(diff)} (de ${formatoCantidad(stockActual)} a ${formatoCantidad(val)})`;
        }
      } else {
        lblCampo.textContent = `Merma / regalo / roto (${unidadTexto(prod)})`;
        inpCantidad.placeholder = "Ej: 1";
        inpMotivo.placeholder = "Ej: Botella rota, regalo, vencido";
        filaMotivosRapidos.style.display = "flex";

        if (val === null || !Number.isFinite(val) || val <= 0) {
          vistaPrevia.textContent = "";
          return;
        }
        const nuevoStock = redondearCantidad(stockActual - val);
        vistaPrevia.textContent = `Resta ${formatoCantidad(val)} → Nuevo stock: ${formatoCantidad(nuevoStock)}`;
      }
    };

    const renderModos = () => {
      limpiar(filaModo);
      const opciones = [
        ["ajuste", "Conté y hay N"],
        ["merma", "Merma / regalo / roto"]
      ];
      for (const [id, etiqueta] of opciones) {
        filaModo.append(
          el(
            "button",
            {
              type: "button",
              className: `chip-filtro ${modo === id ? "activo" : ""}`,
              onClick: () => {
                modo = id;
                inpCantidad.value = "";
                inpMotivo.value = "";
                renderModos();
                actualizarVista();
                inpCantidad.focus();
              }
            },
            etiqueta
          )
        );
      }
    };

    renderModos();
    actualizarVista();
    inpCantidad.addEventListener("input", actualizarVista);

    const btnCancelar = el("button", { type: "button", className: "btn btn-suave", onClick: () => intentarCerrar() }, "Cancelar");
    const btnGuardar = el("button", { type: "submit", className: "btn btn-primario" }, "Guardar ajuste");
    let procesando = false;

    const form = el(
      "form",
      {
        novalidate: true,
        onSubmit: async (e) => {
          e.preventDefault();
          if (procesando || btnGuardar.disabled) return;

          const val = parsearCantidad(inpCantidad.value);
          if (modo === "ajuste") {
            if (val === null || !Number.isFinite(val) || val < 0) {
              toast("Ingresa la cantidad contada (0 o mayor)", "aviso");
              inpCantidad.focus();
              return;
            }
            if (!esKilo && !Number.isInteger(val)) {
              toast("Para unidad o paquete, la cantidad debe ser entera", "aviso");
              inpCantidad.focus();
              return;
            }
            const diff = redondearCantidad(val - stockActual);
            if (diff === 0) {
              cerrar();
              toast("El stock ya coincide, sin cambios", "info");
              return;
            }
            procesando = true;
            btnCancelar.disabled = true;
            try {
              await conBloqueo(btnGuardar, async () => {
                await moverStock(prod.id, diff, "ajuste", inpMotivo.value.trim() || "Conteo físico");
                cerrar();
                toast(`Stock ajustado a ${formatoCantidad(val)}`, "exito");
                await cargarDatos();
              });
            } catch (err) {
              toast(err.message || "No se pudo ajustar el stock", "peligro", 4000);
            } finally {
              procesando = false;
              btnCancelar.disabled = false;
            }
          } else {
            if (val === null || !Number.isFinite(val) || val <= 0) {
              toast("Ingresa una cantidad mayor a 0", "aviso");
              inpCantidad.focus();
              return;
            }
            if (!esKilo && !Number.isInteger(val)) {
              toast("Para unidad o paquete, la cantidad debe ser entera", "aviso");
              inpCantidad.focus();
              return;
            }
            const motivo = inpMotivo.value.trim();
            if (!motivo) {
              toast("Indica un motivo para la merma (ej: roto, regalo)", "aviso");
              inpMotivo.focus();
              return;
            }
            procesando = true;
            btnCancelar.disabled = true;
            try {
              await conBloqueo(btnGuardar, async () => {
                await moverStock(prod.id, -val, "merma", motivo);
                cerrar();
                toast(`Merma registrada (−${formatoCantidad(val)})`, "aviso");
                await cargarDatos();
              });
            } catch (err) {
              toast(err.message || "No se pudo registrar la merma", "peligro", 4000);
            } finally {
              procesando = false;
              btnCancelar.disabled = false;
            }
          }
        }
      },
      el(
        "p",
        { className: "texto-suave", style: "margin-top:0;" },
        `${prod.nombre}${prod.variante ? ` (${prod.variante})` : ""} · Stock actual: ${formatoCantidad(stockActual)} ${unidadTexto(prod, stockActual)}`
      ),
      filaModo,
      el("div", { className: "grupo-campo" }, lblCampo, inpCantidad, vistaPrevia),
      grupoCampo("Motivo", inpMotivo, filaMotivosRapidos),
      el("div", { className: "modal-acciones" }, btnCancelar, btnGuardar)
    );

    const { cerrar, intentarCerrar } = mostrarModal({ titulo: "Ajustar stock", contenido: form, avisarSiCambia: true });
    inpCantidad.focus();
  }

  async function abrirHistorialStock(prod) {
    const zona = el("div", {}, el("p", { className: "texto-suave" }, "Cargando historial…"));
    const contenido = el(
      "div",
      {},
      el(
        "p",
        { className: "texto-suave", style: "margin-top:0;" },
        `${prod.nombre}${prod.variante ? ` (${prod.variante})` : ""} · Stock actual: ${formatoCantidad(prod.stock)} ${unidadTexto(prod, Number(prod.stock))}`
      ),
      zona,
      el(
        "div",
        { className: "modal-acciones" },
        el("button", { type: "button", className: "btn btn-primario", onClick: () => cerrar() }, "Cerrar")
      )
    );
    const { cerrar } = mostrarModal({ titulo: "Historial de stock", contenido });

    try {
      const lista = await movimientosDeProducto(prod.id, 30);
      limpiar(zona);
      if (lista.length === 0) {
        zona.append(el("p", { className: "vacio" }, "Aún no hay movimientos registrados para este producto."));
        return;
      }

      for (const m of lista) {
        const info = ETIQUETA_MOVIMIENTO[m.tipo] || { texto: m.tipo, clase: "badge-neutro" };
        const cant = Number(m.cantidad) || 0;
        const textoCant = `${cant > 0 ? "+" : ""}${formatoCantidad(cant)}`;
        zona.append(
          el(
            "div",
            { className: "movimiento-fila" },
            el(
              "div",
              { style: "display:flex;justify-content:space-between;align-items:center;gap:8px;" },
              el(
                "div",
                { style: "display:flex;align-items:center;gap:6px;flex-wrap:wrap;" },
                el("span", { className: `badge ${info.clase}` }, info.texto),
                el(
                  "strong",
                  { style: cant > 0 ? "color:var(--exito-texto);" : cant < 0 ? "color:var(--peligro-texto);" : "" },
                  textoCant
                )
              ),
              el("span", { className: "texto-suave", style: "font-size:0.82rem;" }, formatoFechaHora(m.fecha))
            ),
            el(
              "div",
              { className: "texto-suave", style: "font-size:0.85rem;margin-top:4px;" },
              `Stock: ${formatoCantidad(m.stockAntes)} → ${formatoCantidad(m.stockDespues)}`,
              m.motivo ? ` · ${m.motivo}` : ""
            )
          )
        );
      }
    } catch {
      limpiar(zona);
      zona.append(el("p", { className: "texto-suave" }, "No se pudo cargar el historial."));
    }
  }

  async function abrirHistorialCompras(prod) {
    const zona = el("div", {}, el("p", { className: "texto-suave" }, "Cargando compras…"));
    const contenido = el(
      "div",
      {},
      el(
        "p",
        { className: "texto-suave", style: "margin-top:0;" },
        `${prod.nombre}${prod.variante ? ` (${prod.variante})` : ""} · Costo actual: ${formatoPesos(costoUnitario(prod))}`
      ),
      zona,
      el(
        "div",
        { className: "modal-acciones" },
        el("button", { type: "button", className: "btn btn-primario", onClick: () => cerrar() }, "Cerrar")
      )
    );
    const { cerrar } = mostrarModal({ titulo: "Historial de compras", contenido });

    try {
      const lista = await comprasDeProducto(prod.id, 30);
      limpiar(zona);
      if (lista.length === 0) {
        zona.append(el("p", { className: "vacio" }, "Aún no hay compras registradas para este producto."));
        return;
      }

      for (const c of lista) {
        const esKiloProd = prod.formaVenta === "kilo";
        const lineasProd = (c.lineas || []).filter((l) => l.productoId === prod.id);
        for (const l of lineasProd) {
          const uBulto = Number(l.unidadesPorBulto) || 1;
          const textoCompraLinea =
            uBulto === 1
              ? `Compra: ${formatoPesos(l.precioBulto)} ${esKiloProd ? "por kg" : "cada una"} · `
              : `${esKiloProd ? "Saco" : "Bulto"}: ${formatoPesos(l.precioBulto)} (×${formatoCantidad(uBulto)}${esKiloProd ? " kg" : ""}) · `;
          zona.append(
            el(
              "div",
              { className: `movimiento-fila ${c.anulada ? "inactivo" : ""}` },
              el(
                "div",
                { style: "display:flex;justify-content:space-between;align-items:center;gap:8px;" },
                el(
                  "div",
                  { style: "display:flex;align-items:center;gap:6px;flex-wrap:wrap;" },
                  el("strong", {}, c.proveedor || "Sin proveedor"),
                  c.anulada ? el("span", { className: "badge badge-peligro" }, "Anulada") : null
                ),
                el("span", { className: "texto-suave", style: "font-size:0.82rem;" }, formatoFechaHora(c.fecha))
              ),
              el(
                "div",
                { className: "texto-suave", style: "font-size:0.86rem;margin-top:4px;" },
                textoCompraLinea,
                el("strong", { style: "color:var(--texto);" }, `Costo ${esKiloProd ? "por kg" : "por unidad"}: ${formatoPesos(Math.round(Number(l.costoUnitarioNuevo) || 0))}`)
              )
            )
          );
        }
      }
    } catch {
      limpiar(zona);
      zona.append(el("p", { className: "texto-suave" }, "No se pudo cargar el historial de compras."));
    }
  }

  function abrirFormulario(productoBase = null, esVarianteNueva = false) {
    const esEdicion = Boolean(productoBase) && !esVarianteNueva;
    const base = productoBase || {};

    const estadoForm = {
      nombre: base.nombre || "",
      codigo: esVarianteNueva ? "" : base.codigo || "",
      grupo: base.grupo || base.nombre || "",
      variante: esVarianteNueva ? "" : base.variante || "",
      categoria: base.categoria || "Aseo",
      tipo: base.tipo || "venta",
      formaVenta: base.formaVenta || "unidad",
      stock: esVarianteNueva ? 0 : base.stock ?? 0,
      stockMinimo: base.stockMinimo ?? 2,
      compraPrecio: base.compraPrecio ?? 0,
      unidadesPorCompra: base.unidadesPorCompra ?? 1,
      gastos: Array.isArray(base.gastos) ? base.gastos.map((g) => ({ ...g })) : [],
      ventaPrecio: base.ventaPrecio ?? "",
      pack: base.pack ? { ...base.pack } : null,
      nota: base.nota || "",
      activo: base.activo !== false,
      foto: esFotoValida(base.foto) ? base.foto : null
    };

    const vistaPrevia = el("div", { className: "vista-previa-cuentas" });

    const inpNombre = el("input", { type: "text", className: "campo", required: true, value: estadoForm.nombre });

    const previaFotoCaja = el("div", { className: "foto-campo-previa-caja" });
    const inpFoto = el("input", { type: "file", accept: "image/*", hidden: true });
    const btnElegirFoto = el(
      "button",
      {
        type: "button",
        className: "btn btn-suave btn-chico",
        onClick: () => inpFoto.click()
      },
      "Sacar o elegir foto"
    );
    const btnQuitarFoto = el(
      "button",
      {
        type: "button",
        className: "btn btn-suave btn-chico",
        hidden: !estadoForm.foto,
        onClick: () => {
          estadoForm.foto = null;
          renderPreviaFoto();
        }
      },
      "Quitar foto"
    );

    function renderPreviaFoto() {
      limpiar(previaFotoCaja);
      if (esFotoValida(estadoForm.foto)) {
        previaFotoCaja.append(
          crearMiniatura(
            { nombre: inpNombre.value.trim() || estadoForm.nombre, foto: estadoForm.foto },
            "foto-campo-previa"
          )
        );
      } else {
        previaFotoCaja.append(
          el("div", { className: "foto-campo-previa", "aria-hidden": "true" }, crearIcono("camara"))
        );
      }
      btnQuitarFoto.hidden = !estadoForm.foto;
    }

    inpFoto.addEventListener("change", async () => {
      const archivo = inpFoto.files?.[0];
      if (!archivo) return;
      btnElegirFoto.disabled = true;
      try {
        estadoForm.foto = await achicarFoto(archivo);
        renderPreviaFoto();
      } catch (err) {
        toast(err?.message || "No se pudo procesar la foto", "peligro", 3500);
      } finally {
        btnElegirFoto.disabled = false;
        inpFoto.value = "";
      }
    });

    renderPreviaFoto();

    const grupoFoto = el(
      "div",
      { className: "grupo-campo" },
      etiquetaParaCampo(el("label", {}, "Foto"), inpFoto),
      el(
        "div",
        { className: "foto-campo" },
        previaFotoCaja,
        el("div", { className: "foto-campo-acciones" }, btnElegirFoto, btnQuitarFoto, inpFoto)
      )
    );
    const inpCodigo = el("input", { type: "text", className: "campo", value: estadoForm.codigo });

    const datalistGruposId = "datalist-grupos-productos";
    const gruposUnicos = [...new Set(productos.map((p) => String(p.grupo || "").trim()).filter(Boolean))].sort((a, b) =>
      a.localeCompare(b, "es")
    );
    const datalistGrupos = el(
      "datalist",
      { id: datalistGruposId },
      gruposUnicos.map((g) => el("option", { value: g }))
    );

    const inpGrupo = el("input", {
      type: "text",
      className: "campo",
      list: datalistGruposId,
      value: estadoForm.grupo,
      placeholder: "Igual al nombre si no tiene variantes"
    });
    const inpVariante = el("input", { type: "text", className: "campo", value: estadoForm.variante, placeholder: "Ej: Limón, 2 L..." });
    const chkVariantes = el("input", { type: "checkbox", checked: false });
    const inpVariantesMulti = el("textarea", {
      className: "campo",
      rows: 3,
      placeholder: "Una variante por línea:\nLavanda\nLimón\nFloral"
    });
    const grupoVarianteSimple = grupoCampo("Variante", inpVariante);
    const grupoVariantesMulti = el(
      "div",
      { className: "grupo-campo", style: "display:none;" },
      etiquetaParaCampo(el("label", {}, "Variantes (una por línea)"), inpVariantesMulti),
      inpVariantesMulti
    );
    if (!esEdicion) {
      chkVariantes.addEventListener("change", () => {
        const multi = chkVariantes.checked;
        grupoVarianteSimple.style.display = multi ? "none" : "";
        grupoVariantesMulti.style.display = multi ? "" : "none";
      });
    }

    const inpCategoria = el("input", { type: "text", className: "campo", value: estadoForm.categoria });

    const selTipo = el(
      "select",
      { className: "campo" },
      el("option", { value: "venta", selected: estadoForm.tipo === "venta" }, "Venta"),
      el("option", { value: "insumo", selected: estadoForm.tipo === "insumo" }, "Uso del local")
    );

    const selForma = el(
      "select",
      { className: "campo" },
      el("option", { value: "unidad", selected: estadoForm.formaVenta === "unidad" }, "Unidad"),
      el("option", { value: "paquete", selected: estadoForm.formaVenta === "paquete" }, "Paquete"),
      el("option", { value: "kilo", selected: estadoForm.formaVenta === "kilo" }, "Kilo")
    );

    const esKiloInicial = estadoForm.formaVenta === "kilo";
    const esBultoInicial = Number(estadoForm.unidadesPorCompra) > 1;
    const lblStock = el("label", {}, esKiloInicial ? "Stock actual (kg)" : "Stock actual");
    const lblStockMin = el("label", {}, esKiloInicial ? "Stock mínimo (kg)" : "Stock mínimo");
    const lblCompra = el(
      "label",
      {},
      esKiloInicial
        ? (esBultoInicial ? "Costo del saco ($)" : "Costo por kg ($)")
        : (esBultoInicial ? "Costo del bulto ($)" : "Costo por unidad ($)")
    );
    const lblUnidades = el("label", {}, esKiloInicial ? "Kg por compra" : "Unidades por compra");
    // Los gastos son varios campos: el texto los nombra como grupo, no como etiqueta única.
    const rotuloGastos = etiquetaGrupo(esKiloInicial ? "Gastos por kg" : "Gastos por unidad de venta");
    const lblVenta = el("label", {}, esKiloInicial ? "Precio por kg ($)" : "Precio de venta ($)");

    const inpStock = el("input", {
      type: "text",
      inputmode: esKiloInicial ? "decimal" : "numeric",
      autocomplete: "off",
      className: "campo",
      value: formatoCantidad(estadoForm.stock)
    });
    const inpStockMin = el("input", {
      type: "text",
      inputmode: esKiloInicial ? "decimal" : "numeric",
      autocomplete: "off",
      className: "campo",
      value: formatoCantidad(estadoForm.stockMinimo)
    });

    const inpCompra = el("input", {
      type: "text",
      inputmode: "numeric",
      autocomplete: "off",
      className: "campo",
      value: formatoMiles(estadoForm.compraPrecio)
    });
    const inpUnidades = el("input", {
      type: "text",
      inputmode: "decimal",
      autocomplete: "off",
      className: "campo",
      value: formatoCantidad(estadoForm.unidadesPorCompra)
    });
    const inpVenta = el("input", {
      type: "text",
      inputmode: "numeric",
      autocomplete: "off",
      className: "campo",
      placeholder: "Ej: 1.500",
      value: estadoForm.ventaPrecio === null || estadoForm.ventaPrecio === undefined || estadoForm.ventaPrecio === ""
        ? ""
        : formatoMiles(estadoForm.ventaPrecio)
    });

    etiquetaParaCampo(lblStock, inpStock);
    etiquetaParaCampo(lblStockMin, inpStockMin);
    etiquetaParaCampo(lblCompra, inpCompra);
    etiquetaParaCampo(lblUnidades, inpUnidades);
    etiquetaParaCampo(lblVenta, inpVenta);

    const chkPack = el("input", { type: "checkbox", checked: Boolean(estadoForm.pack) });
    const inpPackUnid = el("input", {
      type: "text",
      inputmode: "numeric",
      autocomplete: "off",
      className: "campo",
      placeholder: "Unidades (ej: 3)",
      value: estadoForm.pack ? formatoMiles(estadoForm.pack.unidades) : ""
    });
    const inpPackPrecio = el("input", {
      type: "text",
      inputmode: "numeric",
      autocomplete: "off",
      className: "campo",
      placeholder: "Precio pack (ej: 1.000)",
      value: estadoForm.pack ? formatoMiles(estadoForm.pack.precio) : ""
    });
    const cajaPack = el("div", { className: "fila-2", style: chkPack.checked ? "" : "display:none;" }, inpPackUnid, inpPackPrecio);
    const grupoPack = el(
      "div",
      { className: "grupo-campo", style: esKiloInicial ? "display:none;" : "" },
      el("label", { style: "display:flex;align-items:center;gap:8px;min-height:44px;cursor:pointer;" }, chkPack, "Tiene precio por pack (ej: 3 x $1.000)"),
      cajaPack
    );

    chkPack.addEventListener("change", () => {
      cajaPack.style.display = chkPack.checked ? "grid" : "none";
    });

    const actualizarEtiquetasForma = () => {
      const esKilo = selForma.value === "kilo";
      const modo = esKilo ? "decimal" : "numeric";
      const uCompra = parsearCantidad(inpUnidades.value);
      const esBulto = uCompra !== null && Number.isFinite(uCompra) && uCompra > 1;
      inpStock.inputMode = modo;
      inpStockMin.inputMode = modo;
      lblStock.textContent = esKilo ? "Stock actual (kg)" : "Stock actual";
      lblStockMin.textContent = esKilo ? "Stock mínimo (kg)" : "Stock mínimo";
      lblCompra.textContent = esKilo
        ? (esBulto ? "Costo del saco ($)" : "Costo por kg ($)")
        : (esBulto ? "Costo del bulto ($)" : "Costo por unidad ($)");
      lblUnidades.textContent = esKilo ? "Kg por compra" : "Unidades por compra";
      rotuloGastos.nodo.textContent = esKilo ? "Gastos por kg" : "Gastos por unidad de venta";
      lblVenta.textContent = esKilo ? "Precio por kg ($)" : "Precio de venta ($)";
      grupoPack.style.display = esKilo ? "none" : "";
    };
    selForma.addEventListener("change", actualizarEtiquetasForma);
    inpUnidades.addEventListener("input", actualizarEtiquetasForma);

    const inpNota = el("textarea", { className: "campo", rows: 2 }, estadoForm.nota);

    const listaGastosEl = el("div", { role: "group", "aria-labelledby": rotuloGastos.id });

    function leerProductoTemporal() {
      const compra = parsearPesos(inpCompra.value);
      const unidades = parsearCantidad(inpUnidades.value);
      const venta = parsearPesos(inpVenta.value);
      const gastosValidos = estadoForm.gastos.map((g) => {
        const m = parsearPesos(g._texto !== undefined ? g._texto : g.monto);
        return {
          concepto: g.concepto,
          monto: m !== null && Number.isFinite(m) && m >= 0 ? m : 0
        };
      });
      return {
        compraPrecio: compra !== null && Number.isFinite(compra) && compra >= 0 ? compra : 0,
        unidadesPorCompra: unidades !== null && Number.isFinite(unidades) && unidades > 0 ? unidades : 1,
        gastos: gastosValidos,
        ventaPrecio: venta !== null && Number.isFinite(venta) ? venta : null
      };
    }

    function actualizarVistaPrevia() {
      actualizarVistaPreviaMargen(vistaPrevia, leerProductoTemporal());
    }

    function renderGastos() {
      limpiar(listaGastosEl);
      estadoForm.gastos.forEach((gasto, idx) => {
        if (gasto._texto === undefined) {
          gasto._texto = formatoMiles(gasto.monto ?? 0);
        }
        const inpConc = el("input", {
          type: "text",
          className: "campo",
          "aria-label": "Concepto del gasto",
          placeholder: "Concepto (ej: flete)",
          value: gasto.concepto || gasto.nombre || "",
          onInput: (e) => {
            gasto.concepto = e.target.value;
          }
        });
        const inpMonto = el("input", {
          type: "text",
          inputmode: "numeric",
          autocomplete: "off",
          className: "campo",
          "aria-label": "Monto del gasto",
          placeholder: "$",
          value: gasto._texto,
          onInput: (e) => {
            gasto._texto = e.target.value;
            const val = parsearPesos(e.target.value);
            gasto.monto = val !== null && Number.isFinite(val) ? val : 0;
            actualizarVistaPrevia();
          }
        });
        const btnQuitar = el(
          "button",
          {
            type: "button",
            className: "btn btn-suave btn-chico",
            onClick: () => {
              estadoForm.gastos.splice(idx, 1);
              renderGastos();
              actualizarVistaPrevia();
            }
          },
          "✕"
        );
        listaGastosEl.append(el("div", { className: "gasto-fila" }, inpConc, inpMonto, btnQuitar));
      });
    }

    for (const inp of [inpCompra, inpUnidades, inpVenta]) {
      inp.addEventListener("input", actualizarVistaPrevia);
    }
    renderGastos();
    actualizarVistaPrevia();

    const btnGuardar = el("button", { type: "submit", className: "btn btn-primario" }, "Guardar");
    let procesandoGuardar = false;

    const accionesExtra = [];
    const zonaAccionesExtra = el(
      "div",
      { style: "display:flex;flex-direction:column;gap:8px;margin-top:14px;padding-top:12px;border-top:1px solid var(--borde-suave);" }
    );
    const barraStockEdicion = esEdicion
      ? el(
          "div",
          { className: "producto-acciones", style: "margin-bottom:12px;" },
          el(
            "button",
            {
              type: "button",
              className: "btn btn-suave btn-chico",
              onClick: () => {
                cerrar();
                abrirIngresoStock(base);
              }
            },
            "+ Ingresar stock"
          ),
          el(
            "button",
            {
              type: "button",
              className: "btn btn-suave btn-chico",
              onClick: () => {
                cerrar();
                abrirAjustarStock(base);
              }
            },
            "Ajustar stock"
          ),
          el(
            "button",
            {
              type: "button",
              className: "btn btn-suave btn-chico",
              onClick: () => {
                cerrar();
                abrirHistorialStock(base);
              }
            },
            "Historial"
          ),
          el(
            "button",
            {
              type: "button",
              className: "btn btn-suave btn-chico",
              onClick: () => {
                cerrar();
                abrirHistorialCompras(base);
              }
            },
            "Historial de compras"
          )
        )
      : null;

    if (esEdicion) {
      accionesExtra.push(
        el(
          "button",
          {
            type: "button",
            className: "btn btn-suave btn-ancho",
            onClick: () => {
              cerrar();
              abrirFormulario(base, true);
            }
          },
          "+ Agregar variante de este producto"
        )
      );

      const btnToggleActivo = el(
        "button",
        {
          type: "button",
          className: "btn btn-suave btn-ancho",
          onClick: () =>
            conBloqueo(btnToggleActivo, async () => {
              const nuevoActivo = !estadoForm.activo;
              await guardar("productos", {
                ...base,
                activo: nuevoActivo,
                actualizado: new Date().toISOString()
              });
              cerrar();
              toast(nuevoActivo ? "Producto activado" : "Producto desactivado", "info");
              await cargarDatos();
            })
        },
        estadoForm.activo ? "Desactivar producto" : "Activar producto"
      );
      accionesExtra.push(btnToggleActivo);

      zonaAccionesExtra.append(...accionesExtra);

      productoTieneVentas(base.id)
        .then((tiene) => {
          if (tiene) return;
          const btnEliminar = el(
            "button",
            {
              type: "button",
              className: "btn btn-peligro btn-ancho",
              onClick: () =>
                conBloqueo(btnEliminar, async () => {
                  const stockActual = Number(base.stock) || 0;
                  const mensaje =
                    stockActual > 0
                      ? `Tiene ${formatoCantidad(stockActual)} ${unidadTexto(base, stockActual)} en stock. ¿Eliminar "${base.nombre}" definitivamente?`
                      : `¿Eliminar "${base.nombre}" definitivamente?`;
                  const ok = await confirmar(mensaje, "Eliminar producto", {
                    textoConfirmar: "Eliminar",
                    peligro: true
                  });
                  if (!ok) return;
                  await borrar("productos", base.id);
                  cerrar();
                  toast("Producto eliminado", "aviso");
                  await cargarDatos();
                })
            },
            "Eliminar definitivamente"
          );
          zonaAccionesExtra.append(btnEliminar);
        })
        .catch(() => {
          // Si falla la comprobación de ventas, por seguridad no se muestra eliminar.
        });
    }

    function limpiarErroresForm(raizForm) {
      for (const nodo of raizForm.querySelectorAll(".campo-invalido, [aria-invalid='true']")) {
        nodo.classList.remove("campo-invalido");
        nodo.removeAttribute("aria-invalid");
      }
      for (const msg of raizForm.querySelectorAll(".error-campo")) {
        msg.remove();
      }
    }

    function marcarError(campo, mensaje) {
      campo.classList.add("campo-invalido");
      campo.setAttribute("aria-invalid", "true");
      const grupo = campo.closest(".grupo-campo");
      const aviso = el("div", { className: "error-campo" }, mensaje);
      if (grupo) {
        grupo.append(aviso);
      } else {
        campo.insertAdjacentElement("afterend", aviso);
      }
      toast(mensaje, "aviso");
      const plegable = campo.closest("details");
      if (plegable) plegable.open = true;
      campo.focus();
      if (typeof campo.scrollIntoView === "function") {
        campo.scrollIntoView({ block: "center" });
      }
    }

    const form = el(
      "form",
      {
        novalidate: true,
        onInput: (e) => {
          if (e.target && e.target.classList) {
            e.target.classList.remove("campo-invalido");
            e.target.removeAttribute("aria-invalid");
            const grupo = e.target.closest(".grupo-campo");
            const err = grupo ? grupo.querySelector(".error-campo") : null;
            if (err) err.remove();
          }
        },
        onSubmit: async (e) => {
          e.preventDefault();
          if (procesandoGuardar) return;
          procesandoGuardar = true;
          try {
            limpiarErroresForm(form);

            const nombre = inpNombre.value.trim();
            if (!nombre) {
              marcarError(inpNombre, "El nombre es obligatorio");
              return;
            }

            const esKilo = selForma.value === "kilo";

            let stock = parsearCantidad(inpStock.value);
            if (stock === null) {
              if (esEdicion) {
                const stockAnterior = Number(base.stock) || 0;
                const mantener = await confirmar(
                  `El stock quedó vacío. ¿Dejar el stock anterior (${formatoCantidad(stockAnterior)})?`,
                  "Stock vacío"
                );
                if (!mantener) {
                  marcarError(inpStock, "Ingresa el stock actual");
                  return;
                }
                stock = stockAnterior;
              } else {
                const usarCero = await confirmar(
                  "El stock quedó vacío. ¿Guardar el producto con stock 0?",
                  "Stock vacío"
                );
                if (!usarCero) {
                  marcarError(inpStock, "Ingresa el stock actual");
                  return;
                }
                stock = 0;
              }
            } else if (!Number.isFinite(stock)) {
              marcarError(inpStock, "Ingresa un stock válido");
              return;
            } else if (!esKilo && !Number.isInteger(stock)) {
              marcarError(inpStock, "Para unidad o paquete, el stock debe ser entero");
              return;
            }

            const stockMinimo = parsearCantidad(inpStockMin.value);
            if (stockMinimo === null || !Number.isFinite(stockMinimo) || stockMinimo < 0) {
              marcarError(inpStockMin, "El stock mínimo debe ser 0 o mayor");
              return;
            }
            if (!esKilo && !Number.isInteger(stockMinimo)) {
              marcarError(inpStockMin, "Para unidad o paquete, el stock mínimo debe ser entero");
              return;
            }

            const compraParsed = parsearPesos(inpCompra.value);
            if (Number.isNaN(compraParsed) || (compraParsed !== null && compraParsed < 0)) {
              marcarError(inpCompra, "El costo no puede ser negativo ni inválido");
              return;
            }
            const compraPrecio = compraParsed ?? 0;

            const unidadesPorCompra = parsearCantidad(inpUnidades.value);
            if (unidadesPorCompra === null || !Number.isFinite(unidadesPorCompra) || unidadesPorCompra <= 0) {
              marcarError(inpUnidades, "Las unidades por compra deben ser mayores a 0");
              return;
            }

            const inputsGastosMonto = listaGastosEl.querySelectorAll(".gasto-fila input:nth-child(2)");
            const gastosLimpios = [];
            for (let i = 0; i < estadoForm.gastos.length; i++) {
              const g = estadoForm.gastos[i];
              const textoMonto = g._texto !== undefined ? g._texto : String(g.monto ?? 0);
              const monto = parsearPesos(textoMonto);
              const campoMonto = inputsGastosMonto[i] || inpCompra;
              if (Number.isNaN(monto) || (monto !== null && monto < 0)) {
                marcarError(campoMonto, "Los gastos no pueden ser negativos ni inválidos");
                return;
              }
              const concepto = String(g.concepto || g.nombre || "").trim();
              if (monto === null && concepto) {
                marcarError(campoMonto, "Ingresa el monto del gasto");
                return;
              }
              const montoFinal = monto ?? 0;
              if (concepto || montoFinal > 0) {
                const gastoObj = { concepto, monto: montoFinal };
                if (g.origen) gastoObj.origen = g.origen;
                if (g.nombre) gastoObj.nombre = g.nombre;
                gastosLimpios.push(gastoObj);
              }
            }

            const precioVentaRaw = inpVenta.value.trim();
            let ventaPrecio = null;
            if (precioVentaRaw !== "") {
              ventaPrecio = parsearPesos(precioVentaRaw);
              if (ventaPrecio === null || !Number.isFinite(ventaPrecio) || ventaPrecio <= 0) {
                marcarError(inpVenta, "El precio de venta debe ser mayor a 0 (o déjalo vacío)");
                return;
              }
            }

            let pack = null;
            if (!esKilo && chkPack.checked) {
              const u = parsearCantidad(inpPackUnid.value);
              if (u === null || !Number.isFinite(u) || !Number.isInteger(u) || u < 2) {
                marcarError(inpPackUnid, "Las unidades del pack deben ser un entero mayor o igual a 2");
                return;
              }
              const p = parsearPesos(inpPackPrecio.value);
              if (p === null || !Number.isFinite(p) || p <= 0) {
                marcarError(inpPackPrecio, "El precio del pack debe ser mayor a 0");
                return;
              }
              pack = { unidades: u, precio: p };
            }

            let listaVariantes = null;
            if (!esEdicion && chkVariantes.checked) {
              listaVariantes = inpVariantesMulti.value
                .split(/\r?\n/)
                .map((s) => s.trim())
                .filter(Boolean);
              if (listaVariantes.length === 0) {
                marcarError(inpVariantesMulti, "Escribe al menos una variante (una por línea)");
                return;
              }
            }

            const codigo = inpCodigo.value.trim();
            if (codigo) {
              const duplicado = productos.find(
                (p) =>
                  (!esEdicion || p.id !== base.id) &&
                  String(p.codigo || "").trim().toLowerCase() === codigo.toLowerCase()
              );
              if (duplicado) {
                const guardarIgual = await confirmar(
                  `El código "${codigo}" ya lo usa "${duplicado.nombre}". ¿Guardar de todas formas?`,
                  "Código repetido"
                );
                if (!guardarIgual) {
                  inpCodigo.focus();
                  return;
                }
              }
            }

            const ahora = new Date().toISOString();

            const registro = {
              id: esEdicion ? base.id : `p_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
              codigo,
              nombre,
              grupo: inpGrupo.value.trim() || nombre,
              variante: inpVariante.value.trim(),
              categoria: inpCategoria.value.trim() || "Aseo",
              tipo: selTipo.value,
              formaVenta: selForma.value,
              stock,
              stockMinimo,
              compraPrecio,
              unidadesPorCompra,
              gastos: gastosLimpios,
              ventaPrecio,
              pack,
              precioProvisorio: ventaPrecio !== null ? false : Boolean(base.precioProvisorio),
              nota: inpNota.value.trim(),
              activo: estadoForm.activo,
              creado: esEdicion && base.creado ? base.creado : ahora,
              actualizado: ahora
            };
            if (esFotoValida(estadoForm.foto)) {
              registro.foto = estadoForm.foto;
            }

            await conBloqueo(btnGuardar, async () => {
              if (listaVariantes) {
                const marca = Date.now();
                const registros = listaVariantes.map((v, idx) => ({
                  ...registro,
                  id: `p_${marca}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
                  variante: v
                }));
                await guardarVarios("productos", registros);
                cerrar();
                toast(`${registros.length} variantes creadas`, "exito");
              } else {
                await guardar("productos", registro);
                cerrar();
                toast(esEdicion ? "Producto actualizado" : "Producto creado", "exito");
              }
              await cargarDatos();
            });
          } catch (err) {
            const sinEspacio = err?.name === "QuotaExceededError" || /quota/i.test(err?.message || "");
            toast(
              sinEspacio
                ? "No hay espacio en el celular para guardar la foto"
                : `No se pudo guardar el producto: ${err.message}`,
              "peligro",
              4500
            );
          } finally {
            procesandoGuardar = false;
          }
        }
      },
      barraStockEdicion,
      datalistGrupos,
      // Lo esencial, siempre a la vista
      grupoFoto,
      grupoCampo("Nombre *", inpNombre),
      el(
        "div",
        { className: "fila-2" },
        el("div", { className: "grupo-campo" }, lblVenta, inpVenta),
        el("div", { className: "grupo-campo" }, lblStock, inpStock)
      ),
      // Costos plegados: no quedan a la vista de los clientes
      el(
        "details",
        { className: "form-plegable" },
        el(
          "summary",
          {},
          el("span", { className: "form-plegable-titulo" }, "Costo y ganancia"),
          el("span", { className: "form-plegable-ayuda" }, "Lo que te cuesta y cuánto ganas")
        ),
        el(
          "div",
          { className: "form-plegable-cuerpo" },
          el(
            "div",
            { className: "fila-2" },
            el("div", { className: "grupo-campo" }, lblCompra, inpCompra),
            el("div", { className: "grupo-campo" }, lblUnidades, inpUnidades)
          ),
          el(
            "div",
            { className: "grupo-campo" },
            rotuloGastos.nodo,
            listaGastosEl,
            el(
              "button",
              {
                type: "button",
                className: "btn btn-suave",
                onClick: () => {
                  estadoForm.gastos.push({ concepto: "", monto: 0 });
                  renderGastos();
                }
              },
              "+ Agregar gasto"
            )
          ),
          vistaPrevia
        )
      ),
      el(
        "details",
        { className: "form-plegable" },
        el(
          "summary",
          {},
          el("span", { className: "form-plegable-titulo" }, "Más opciones"),
          el("span", { className: "form-plegable-ayuda" }, "Categoría, kilo o pack, aviso de stock, variantes, código, nota")
        ),
        el(
          "div",
          { className: "form-plegable-cuerpo" },
          el(
            "div",
            { className: "fila-2" },
            grupoCampo("Categoría", inpCategoria),
            el(
              "div",
              { className: "grupo-campo" },
              etiquetaParaCampo(el("label", {}, "Se vende por"), selForma),
              selForma
            )
          ),
          grupoPack,
          el("div", { className: "grupo-campo" }, lblStockMin, inpStockMin, el("div", { className: "texto-ayuda" }, "Te avisa cuando quede esta cantidad o menos.")),
          el(
            "div",
            { className: "fila-2" },
            grupoCampo("Grupo (para variantes)", inpGrupo),
            grupoVarianteSimple
          ),
          !esEdicion
            ? el(
                "div",
                { className: "grupo-campo" },
                el("label", { style: "display:flex;align-items:center;gap:8px;min-height:44px;cursor:pointer;" }, chkVariantes, "Crear varias variantes de una vez"),
                grupoVariantesMulti
              )
            : null,
          el(
            "div",
            { className: "fila-2" },
            grupoCampo("Código", inpCodigo),
            grupoCampo("Tipo", selTipo)
          ),
          grupoCampo("Nota", inpNota)
        )
      ),
      esEdicion ? zonaAccionesExtra : null,
      el(
        "div",
        { className: "modal-acciones modal-acciones-fija" },
        el("button", { type: "button", className: "btn btn-suave", onClick: () => intentarCerrar() }, "Cancelar"),
        btnGuardar
      )
    );

    const titulo = esVarianteNueva ? "Nueva variante" : esEdicion ? "Editar producto" : "Nuevo producto";
    const { cerrar, intentarCerrar } = mostrarModal({ titulo, contenido: form, avisarSiCambia: true });
  }

  function abrirAcciones(prod) {
    const opcion = (texto, accion, primaria = false) =>
      el(
        "button",
        {
          type: "button",
          className: `btn ${primaria ? "btn-primario" : "btn-suave"} btn-ancho`,
          onClick: accion
        },
        texto
      );
    const subtitulo = [prod.variante, estadoStock(prod).texto, textoPrecioVenta(prod)].filter(Boolean).join(" · ");
    const { cerrar } = mostrarModal({
      titulo: null,
      contenido: el(
        "div",
        { className: "hoja-acciones" },
        el(
          "div",
          { className: "ficha-cabecera", style: "margin-bottom:4px;" },
          el(
            "div",
            { className: "ficha-titulo-bloque" },
            el("h2", { className: "modal-titulo", style: "margin:0;" }, prod.nombre),
            el("p", { className: "texto-suave hoja-acciones-sub", style: "margin:4px 0 0;" }, subtitulo)
          ),
          crearBotonCerrar(() => cerrar())
        ),
        opcion("+ Ingresar stock", () => abrirIngresoStock(prod), true),
        opcion("Editar producto", () => abrirFormulario(prod, false)),
        opcion("Ajustar stock", () => abrirAjustarStock(prod)),
        opcion("Historial de stock", () => abrirHistorialStock(prod)),
        opcion("Historial de compras", () => abrirHistorialCompras(prod))
      )
    });
  }

  function renderControles() {
    limpiar(zonaControles);
    const filtros = [
      ["todos", "Todos"],
      ["stockBajo", "Stock bajo"],
      ["provisorios", "Por confirmar"],
      ["margenBajo", "Margen bajo"],
      ["perdida", "Pérdida"],
      ["insumos", "Uso del local"]
    ];

    const visibles = filtrarChipsConResultados(filtros, (id) =>
      productos.filter((p) => cumpleFiltro(p, id)).length
    );
    if (filtroEstado !== "todos" && !visibles.some((f) => f.id === filtroEstado)) {
      filtroEstado = "todos";
    }

    const filaChips = el(
      "div",
      { className: "filtros-fila" },
      visibles.map(({ id, etiqueta, cantidad }) =>
        el(
          "button",
          {
            type: "button",
            className: `chip-filtro ${filtroEstado === id ? "activo" : ""}`,
            onClick: () => {
              filtroEstado = id;
              limiteVisible = LIMITE_LISTA;
              renderControles();
              renderLista();
            }
          },
          `${etiqueta} (${cantidad})`
        )
      )
    );

    const buscadorEl = crearBuscador({
      placeholder: "Buscar producto o código...",
      valor: busqueda,
      onInput: (texto) => {
        busqueda = texto;
        limiteVisible = LIMITE_LISTA;
        renderLista();
      }
    });

    const btnNuevo = el(
      "button",
      {
        type: "button",
        className: "btn btn-primario btn-ancho",
        style: "margin-bottom:10px;",
        onClick: () => abrirFormulario(null, false)
      },
      "+ Nuevo producto"
    );

    zonaControles.append(btnNuevo, el("div", { style: "margin-bottom:8px;" }, buscadorEl), filaChips);
    activarDesvanecidoHorizontal(filaChips);
  }

  function renderLista() {
    limpiar(zonaLista);

    const filtradosPorEstado = productos.filter((p) => cumpleFiltro(p, filtroEstado));

    const filtrados = buscarProductos(filtradosPorEstado, busqueda);

    if (filtrados.length === 0) {
      zonaLista.append(el("div", { className: "vacio" }, "No hay productos en este filtro."));
      return;
    }

    const grupos = new Map();
    for (const p of filtrados) {
      const claveGrupo = p.grupo || p.nombre;
      if (!grupos.has(claveGrupo)) grupos.set(claveGrupo, []);
      grupos.get(claveGrupo).push(p);
    }

    const nombresOrdenados = busqueda.trim()
      ? Array.from(grupos.keys())
      : Array.from(grupos.keys()).sort((a, b) => a.localeCompare(b, "es"));

    let mostrados = 0;

    for (const nombreGrupo of nombresOrdenados) {
      if (mostrados >= limiteVisible) break;
      const items = grupos.get(nombreGrupo);
      const restantes = limiteVisible - mostrados;
      const itemsVisibles = items.length > restantes ? items.slice(0, restantes) : items;
      mostrados += itemsVisibles.length;

      const cajaGrupo = el(
        "div",
        { className: "grupo-productos" },
        items.length > 1 ? el("div", { className: "grupo-cabecera" }, nombreGrupo) : null
      );

      for (const p of itemsVisibles) {
        const stock = estadoStock(p);
        const nombreVisible = items.length > 1 && p.variante ? p.variante : p.nombre;
        const verMargen = filtroEstado === "margenBajo" || filtroEstado === "perdida";

        let badgeMargen = null;
        if (verMargen && nivelMargen(p) !== "sin-precio") {
          const gan = gananciaUnitaria(p);
          const mar = margenPorcentaje(p);
          const textoMargen = mar !== null ? ` (${formatoPorcentaje(mar)})` : "";
          badgeMargen = el(
            "span",
            { className: `badge ${CLASE_MARGEN[nivelMargen(p)]}` },
            gan < 0 ? `Pierde ${formatoPesos(Math.abs(gan))}${textoMargen}` : `Gana ${formatoPesos(gan)}${textoMargen}`
          );
        }

        const abrir = () => abrirAcciones(p);
        const fila = el(
          "div",
          {
            className: `producto-fila ${p.activo === false ? "inactivo" : ""}`,
            role: "button",
            tabindex: "0",
            onClick: abrir,
            onKeydown: (e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                abrir();
              }
            }
          },
          crearMiniatura(p, "producto-miniatura"),
          el(
            "div",
            { className: "producto-fila-cuerpo" },
            el(
              "div",
              { className: "producto-fila-nombre" },
              nombreVisible,
              items.length === 1 && p.variante ? el("span", { className: "texto-suave" }, ` · ${p.variante}`) : null
            ),
            el(
              "div",
              { className: "producto-fila-detalle" },
              el("span", { className: `producto-fila-stock ${stock.clase}` }, stock.texto),
              p.precioProvisorio ? el("span", { className: "badge badge-aviso" }, "Precio por confirmar") : null,
              p.tipo === "insumo" ? el("span", { className: "badge badge-neutro" }, "Uso del local") : null,
              p.activo === false ? el("span", { className: "badge badge-peligro" }, "Inactivo") : null,
              badgeMargen
            )
          ),
          el(
            "div",
            { className: `producto-fila-precio${p.ventaPrecio == null ? " sin-precio" : ""}` },
            textoPrecioVenta(p)
          )
        );
        cajaGrupo.append(fila);
      }

      zonaLista.append(cajaGrupo);
    }

    agregarVerMasSiFalta(zonaLista, filtrados.length, mostrados, () => {
      limiteVisible += LIMITE_LISTA;
      renderLista();
    });
  }

  function renderTodo() {
    renderControles();
    renderLista();
  }

  cargarDatos();

  return {
    destruir() {
      destruido = true;
    }
  };
}
