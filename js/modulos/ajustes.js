import {
  compartirYRegistrarRespaldo,
  descargarJsonArchivo,
  descargarYRegistrarRespaldo,
  leerEstadoCuidado,
  puedeCompartirArchivo
} from "../cuidado-datos.js";
import { limpiarCarritoGuardado } from "../carrito.js";
import { exportarTodo, importarTodo, VERSION_ESQUEMA } from "../db.js";
import { limpiarBorrador as limpiarBorradorCompra } from "./compras.js";
import { nombreArchivoCopiaPreImportar, validarRespaldo } from "../respaldo.js";
import { conBloqueo, confirmar, el, limpiar, sustantivoCantidad, toast } from "../ui.js";

export function render(contenedor) {
  const zonaEstado = el(
    "div",
    {
      className: "texto-suave",
      style: "font-size:0.92rem;margin-top:8px;display:flex;flex-direction:column;gap:4px;"
    },
    el("div", {}, "Tus datos viven solo en este celular: guarda respaldos seguido.")
  );

  async function actualizarEstado() {
    try {
      const estado = await leerEstadoCuidado();
      limpiar(zonaEstado);
      let textoRespaldo = "Último respaldo: nunca";
      if (estado.diasSinRespaldo !== null) {
        textoRespaldo =
          estado.diasSinRespaldo === 0
            ? "Último respaldo: hoy"
            : `Último respaldo: hace ${estado.diasSinRespaldo} ${sustantivoCantidad(estado.diasSinRespaldo, "día")}`;
      }
      zonaEstado.append(
        el("div", {}, textoRespaldo),
        el(
          "div",
          {},
          estado.persistente
            ? "Tus datos viven en este celular y están protegidos."
            : "Tus datos viven solo en este celular: guarda respaldos seguido."
        )
      );
    } catch {
      // Si falla la lectura de estado, la pantalla sigue operativa.
    }
  }

  let importando = false;

  const btnGuardar = el(
    "button",
    {
      type: "button",
      className: "btn btn-primario btn-ancho",
      onClick: () =>
        conBloqueo(btnGuardar, async () => {
          try {
            await descargarYRegistrarRespaldo();
            await actualizarEstado();
            toast("Respaldo descargado", "exito");
          } catch (err) {
            toast(`Error al guardar respaldo: ${err.message}`, "peligro");
          }
        })
    },
    "Guardar respaldo"
  );

  const btnCompartir = puedeCompartirArchivo()
    ? el(
        "button",
        {
          type: "button",
          className: "btn btn-suave btn-ancho",
          onClick: () =>
            conBloqueo(btnCompartir, async () => {
              try {
                const compartido = await compartirYRegistrarRespaldo();
                if (compartido) {
                  await actualizarEstado();
                  toast("Respaldo compartido", "exito");
                }
              } catch (err) {
                toast(`Error al compartir respaldo: ${err.message}`, "peligro");
              }
            })
        },
        "Compartir respaldo"
      )
    : null;

  const btnRecuperar = el(
    "button",
    {
      type: "button",
      className: "btn btn-suave btn-ancho",
      onClick: () => {
        if (!importando) inputArchivo.click();
      }
    },
    "Recuperar respaldo"
  );

  const inputArchivo = el("input", {
    type: "file",
    accept: "application/json,.json",
    style: "display:none;",
    onChange: async (e) => {
      const archivo = e.target.files?.[0];
      inputArchivo.value = "";
      if (!archivo || importando) return;

      importando = true;
      try {
        await conBloqueo(btnRecuperar, async () => {
          const texto = await archivo.text();
          const respaldo = JSON.parse(texto);
          const validacion = validarRespaldo(respaldo, VERSION_ESQUEMA);
          if (!validacion.ok) {
            toast(validacion.error, "peligro", 4000);
            return;
          }

          const actual = await exportarTodo();
          const cantActualProd = actual.tablas.productos.length;
          const cantActualVentas = actual.tablas.ventas.length;
          const cantArchProd = validacion.resumen.productos;
          const cantArchVentas = validacion.resumen.ventas;

          const movsActual = actual.tablas.movimientos?.length ?? 0;
          const movsArch = validacion.resumen.movimientos ?? 0;
          const comprasActual = actual.tablas.compras?.length ?? 0;
          const comprasArch = validacion.resumen.compras ?? 0;

          const textoResumen = (p, v, c, m) =>
            `${p} ${sustantivoCantidad(p, "producto")}, ${v} ${sustantivoCantidad(v, "venta")}, ${c} ${sustantivoCantidad(c, "compra")} y ${m} ${sustantivoCantidad(m, "movimiento")}`;
          const ok = await confirmar(
            `Esto reemplaza todos los datos del celular por los del archivo. Ahora tienes ${textoResumen(cantActualProd, cantActualVentas, comprasActual, movsActual)}; el archivo trae ${textoResumen(cantArchProd, cantArchVentas, comprasArch, movsArch)}.`,
            "Recuperar respaldo",
            { textoConfirmar: "Reemplazar datos", peligro: true }
          );
          if (!ok) return;

          // La copia previa queda solo como archivo descargado, no dentro de la base.
          descargarJsonArchivo(actual, nombreArchivoCopiaPreImportar());

          await importarTodo(respaldo);
          // El carrito y el borrador de compra viejos no deben mezclarse con los datos recuperados.
          limpiarCarritoGuardado();
          limpiarBorradorCompra();
          await actualizarEstado();
          toast(`Respaldo recuperado (${cantArchProd} ${sustantivoCantidad(cantArchProd, "producto")}, ${cantArchVentas} ${sustantivoCantidad(cantArchVentas, "venta")})`, "exito");
        });
      } catch (err) {
        toast(`No se pudo leer el respaldo: ${err.message}`, "peligro", 4000);
      } finally {
        importando = false;
      }
    }
  });

  contenedor.append(
    el(
      "div",
      { className: "tarjeta" },
      el("h2", { style: "margin-top:0;margin-bottom:4px;" }, "Respaldo de datos"),
      zonaEstado,
      el(
        "div",
        { style: "display:flex;flex-direction:column;gap:10px;margin-top:14px;" },
        btnGuardar,
        btnCompartir,
        btnRecuperar
      ),
      inputArchivo
    ),
    el(
      "div",
      { className: "tarjeta", style: "text-align:center;" },
      el("strong", {}, globalThis.ZUMARKET_VERSION ? `Zumarket ${globalThis.ZUMARKET_VERSION}` : "Zumarket"),
      el("div", { className: "texto-suave", style: "font-size:0.9rem;margin-top:4px;" }, "Funciona sin internet · Pesos chilenos")
    )
  );

  actualizarEstado();
}
