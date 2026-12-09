import { iniciarActualizacionSW } from "./actualizar.js";
import { asegurarPersistencia } from "./cuidado-datos.js";
import { cargarSemillaSiFalta } from "./semilla.js";
import { limpiar, toast } from "./ui.js";
import { render as renderVender } from "./modulos/vender.js";
import { render as renderProductos } from "./modulos/productos.js";
import { render as renderCompras } from "./modulos/compras.js";
import { render as renderResumen } from "./modulos/resumen.js";
import { render as renderAjustes } from "./modulos/ajustes.js";

const RUTAS = {
  vender: renderVender,
  carrito: renderVender,
  productos: renderProductos,
  compras: renderCompras,
  resumen: renderResumen,
  ajustes: renderAjustes
};

let moduloActual = null;
let controladorActual = null;

function obtenerModuloDeRuta(ruta) {
  return ruta === "carrito" ? "vender" : ruta;
}

function obtenerRutaActual() {
  const hash = window.location.hash.replace(/^#/, "").trim().toLowerCase();
  // Object.hasOwn: «#__proto__» o «#constructor» no son pantallas.
  return Object.hasOwn(RUTAS, hash) ? hash : "vender";
}

const TITULOS = {
  vender: "Vender",
  productos: "Productos",
  compras: "Compras",
  resumen: "Resumen",
  ajustes: "Ajustes"
};

function actualizarNav(modulo) {
  const botones = document.querySelectorAll("#barra-inferior .nav-btn");
  for (const btn of botones) {
    const activo = btn.dataset.ruta === modulo;
    btn.classList.toggle("activo", activo);
    if (activo) btn.setAttribute("aria-current", "page");
    else btn.removeAttribute("aria-current");
  }
  const titulo = document.getElementById("cabecera-titulo");
  if (titulo) titulo.textContent = TITULOS[modulo] || "Zumarket";
}

// La app funciona sin internet: solo se avisa cuando no hay conexión.
function actualizarEstadoConexion() {
  const badge = document.getElementById("estado-conexion");
  if (!badge) return;
  badge.textContent = navigator.onLine ? "" : "Sin internet";
}

function navegar() {
  const ruta = obtenerRutaActual();
  if (window.location.hash !== `#${ruta}`) {
    window.location.hash = `#${ruta}`;
    return;
  }
  const modulo = obtenerModuloDeRuta(ruta);
  actualizarNav(modulo);
  const contenedor = document.getElementById("app");

  if (modulo === moduloActual && controladorActual?.alCambiarRuta) {
    controladorActual.alCambiarRuta(ruta);
    return;
  }

  if (controladorActual?.destruir) {
    controladorActual.destruir();
  }
  contenedor.classList.remove("con-carrito");
  limpiar(contenedor);
  moduloActual = modulo;
  controladorActual = RUTAS[ruta](contenedor, { ruta }) || null;
}

async function iniciar() {
  iniciarActualizacionSW();
  actualizarEstadoConexion();
  window.addEventListener("online", actualizarEstadoConexion);
  window.addEventListener("offline", actualizarEstadoConexion);

  try {
    const cargo = await cargarSemillaSiFalta();
    if (cargo) {
      toast("Productos iniciales cargados", "exito");
    }
  } catch (err) {
    toast(`Error al cargar productos iniciales: ${err.message}`, "peligro", 4000);
  }

  try {
    await asegurarPersistencia();
  } catch {
    // Si el navegador no soporta persistencia o falla, la app continúa igual.
  }

  window.addEventListener("hashchange", navegar);
  navegar();
}

iniciar();
