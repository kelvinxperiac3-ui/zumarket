import { exportarTodo, guardar, obtener } from "./db.js";
import { diasDesde } from "./respaldo.js";
import { el, fechaLocalISO } from "./ui.js";

const MS_24_HORAS = 24 * 60 * 60 * 1000;
const DIAS_AVISO_RESPALDO = 3;

/**
 * Pide al navegador que proteja los datos. Si ya están protegidos no hace nada; si no,
 * vuelve a pedirlo como máximo una vez al día (el navegador suele concederlo cuando
 * la app se usa seguido o está instalada).
 * @returns {Promise<boolean|null>}
 */
export async function asegurarPersistencia() {
  if (!navigator.storage || typeof navigator.storage.persist !== "function") {
    return null;
  }
  const yaProtegido = typeof navigator.storage.persisted === "function"
    ? await navigator.storage.persisted()
    : false;
  if (yaProtegido) {
    await guardar("ajustes", { clave: "almacenamientoPersistente", valor: true });
    return true;
  }
  const intento = await obtener("ajustes", "persistenciaUltimoIntento");
  const msIntento = intento?.valor ? new Date(intento.valor).getTime() : NaN;
  if (Number.isFinite(msIntento) && Date.now() - msIntento < MS_24_HORAS) {
    return false;
  }
  const concedido = Boolean(await navigator.storage.persist());
  await guardar("ajustes", { clave: "persistenciaUltimoIntento", valor: new Date().toISOString() });
  await guardar("ajustes", { clave: "almacenamientoPersistente", valor: concedido });
  return concedido;
}

/**
 * Lee el estado de persistencia y del último respaldo guardado en ajustes.
 */
export async function leerEstadoCuidado() {
  const [persistente, ultimo] = await Promise.all([
    obtener("ajustes", "almacenamientoPersistente"),
    obtener("ajustes", "ultimoRespaldo")
  ]);
  const ultimoISO = ultimo?.valor || null;
  return {
    persistente: Boolean(persistente?.valor),
    ultimoRespaldo: ultimoISO,
    diasSinRespaldo: diasDesde(ultimoISO)
  };
}

/**
 * Descarga un objeto JSON como archivo y revoca el ObjectURL tras 10 segundos (compatible con iPhone).
 * @param {object} datos
 * @param {string} nombreArchivo
 */
export function descargarJsonArchivo(datos, nombreArchivo) {
  const json = JSON.stringify(datos, null, 2);
  const blob = new Blob([json], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const enlace = el("a", { href: url, download: nombreArchivo });
  document.body.append(enlace);
  enlace.click();
  enlace.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export async function registrarUltimoRespaldo() {
  await guardar("ajustes", { clave: "ultimoRespaldo", valor: new Date().toISOString() });
}

/**
 * Exporta todos los datos, los descarga como JSON y registra la fecha del último respaldo.
 */
export async function descargarYRegistrarRespaldo() {
  const datos = await exportarTodo();
  descargarJsonArchivo(datos, `zumarket-respaldo-${fechaLocalISO()}.json`);
  await registrarUltimoRespaldo();
}

/**
 * Indica si el navegador permite compartir archivos JSON con navigator.share.
 */
export function puedeCompartirArchivo() {
  try {
    if (!navigator.share || typeof navigator.canShare !== "function") return false;
    const prueba = new File(["{}"], "zumarket-respaldo.json", { type: "application/json" });
    return navigator.canShare({ files: [prueba] });
  } catch {
    return false;
  }
}

/**
 * Comparte el respaldo como archivo .json mediante Web Share API.
 * Devuelve false si el usuario canceló la hoja de compartir.
 */
export async function compartirYRegistrarRespaldo() {
  const datos = await exportarTodo();
  const json = JSON.stringify(datos, null, 2);
  const nombre = `zumarket-respaldo-${fechaLocalISO()}.json`;
  const archivo = new File([json], nombre, { type: "application/json" });
  try {
    await navigator.share({ title: "Respaldo Zumarket", files: [archivo] });
    await registrarUltimoRespaldo();
    return true;
  } catch (err) {
    if (err && err.name === "AbortError") {
      return false;
    }
    throw err;
  }
}

/**
 * Determina si se debe mostrar el aviso discreto de respaldo en Vender.
 * @param {Array<object>|boolean} ventasOHayVentas
 */
export async function evaluarAvisoRespaldo(ventasOHayVentas) {
  const hayVentas = Array.isArray(ventasOHayVentas)
    ? ventasOHayVentas.length > 0
    : Boolean(ventasOHayVentas);
  if (!hayVentas) {
    return { mostrar: false, dias: null };
  }

  const [ultimo, pospuesto] = await Promise.all([
    obtener("ajustes", "ultimoRespaldo"),
    obtener("ajustes", "avisoRespaldoPosponer")
  ]);

  if (pospuesto?.valor) {
    const ms = new Date(pospuesto.valor).getTime();
    if (Number.isFinite(ms) && Date.now() - ms < MS_24_HORAS) {
      return { mostrar: false, dias: null };
    }
  }

  const dias = diasDesde(ultimo?.valor);
  if (dias === null || dias > DIAS_AVISO_RESPALDO) {
    return { mostrar: true, dias };
  }

  return { mostrar: false, dias };
}

export async function posponerAvisoRespaldo() {
  await guardar("ajustes", { clave: "avisoRespaldoPosponer", valor: new Date().toISOString() });
}
