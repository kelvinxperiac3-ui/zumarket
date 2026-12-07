/**
 * Validación y compresión de fotos de productos.
 * esFotoValida() es pura (sin DOM) para poder probarse en Node y usarse en respaldos.
 */

const PREFIJOS_FOTO_VALIDOS = [
  "data:image/jpeg;base64,",
  "data:image/png;base64,",
  "data:image/webp;base64,"
];

export const MAX_LARGO_FOTO = 400000;
const MAX_LADO_PX = 480;
const CALIDADES_JPEG = [0.72, 0.6, 0.5];

/**
 * Comprueba que el valor sea un data URL de imagen permitido y dentro del tamaño máximo.
 * @param {unknown} valor
 * @returns {boolean}
 */
export function esFotoValida(valor) {
  if (typeof valor !== "string") return false;
  if (valor.length > MAX_LARGO_FOTO) return false;
  return PREFIJOS_FOTO_VALIDOS.some((prefijo) => valor.startsWith(prefijo));
}

function cargarImagenFallback(archivo) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(archivo);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve({
        origen: img,
        ancho: img.naturalWidth || img.width,
        alto: img.naturalHeight || img.height,
        liberar: () => {}
      });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("No se pudo leer la imagen"));
    };
    img.src = url;
  });
}

async function decodificarImagen(archivo) {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(archivo, { imageOrientation: "from-image" });
      return {
        origen: bitmap,
        ancho: bitmap.width,
        alto: bitmap.height,
        liberar: () => bitmap.close()
      };
    } catch {
      // Si el navegador no soporta imageOrientation o falla createImageBitmap, usar <img>.
    }
  }
  return cargarImagenFallback(archivo);
}

/**
 * Reduce una imagen a máximo 480 px por lado y la convierte a data URL JPEG.
 * @param {File|Blob} archivo
 * @returns {Promise<string>}
 */
export async function achicarFoto(archivo) {
  if (!archivo) {
    throw new Error("No se seleccionó ninguna imagen");
  }

  const decodificada = await decodificarImagen(archivo);
  try {
    const { origen, ancho, alto } = decodificada;
    if (!ancho || !alto) {
      throw new Error("La imagen no tiene dimensiones válidas");
    }

    const ladoMayor = Math.max(ancho, alto);
    const escala = ladoMayor > MAX_LADO_PX ? MAX_LADO_PX / ladoMayor : 1;
    const anchoFinal = Math.max(1, Math.round(ancho * escala));
    const altoFinal = Math.max(1, Math.round(alto * escala));

    const canvas = document.createElement("canvas");
    canvas.width = anchoFinal;
    canvas.height = altoFinal;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("No se pudo preparar la imagen");
    }

    // Fondo blanco para evitar fondos negros si la imagen original tiene transparencia.
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, anchoFinal, altoFinal);
    ctx.drawImage(origen, 0, 0, anchoFinal, altoFinal);

    for (const calidad of CALIDADES_JPEG) {
      const dataUrl = canvas.toDataURL("image/jpeg", calidad);
      if (esFotoValida(dataUrl)) {
        return dataUrl;
      }
    }

    throw new Error("La foto es demasiado grande");
  } finally {
    decodificada.liberar();
  }
}
