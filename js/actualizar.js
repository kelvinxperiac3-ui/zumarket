import { el, limpiar } from "./ui.js";

/**
 * Registra el service worker, detecta versiones en espera y muestra
 * la banda "Hay una versión nueva" para actualizar sin bucles.
 */
export function iniciarActualizacionSW() {
  if (!("serviceWorker" in navigator)) return;

  let recargando = false;
  let actualizacionSolicitada = false;
  let workerPendiente = null;

  function mostrarBanda(worker) {
    workerPendiente = worker;
    const banda = document.getElementById("banda-actualizacion");
    if (!banda) return;

    const btnActualizar = el(
      "button",
      {
        type: "button",
        className: "btn btn-primario btn-chico",
        onClick: () => {
          if (!workerPendiente) return;
          btnActualizar.disabled = true;
          btnActualizar.textContent = "Actualizando…";
          actualizacionSolicitada = true;
          workerPendiente.postMessage({ tipo: "SKIP_WAITING" });
        }
      },
      "Actualizar"
    );

    limpiar(banda);
    banda.append(
      el("span", { className: "banda-actualizacion-texto" }, "Hay una versión nueva"),
      btnActualizar
    );
    banda.hidden = false;
  }

  function vigilarInstalacion(worker) {
    if (!worker) return;
    if (worker.state === "installed" && navigator.serviceWorker.controller) {
      mostrarBanda(worker);
      return;
    }
    worker.addEventListener("statechange", () => {
      if (worker.state === "installed" && navigator.serviceWorker.controller) {
        mostrarBanda(worker);
      }
    });
  }

  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!actualizacionSolicitada || recargando) return;
    recargando = true;
    window.location.reload();
  });

  navigator.serviceWorker
    .register("./sw.js", { updateViaCache: "none" })
    .then((reg) => {
      if (reg.waiting) {
        mostrarBanda(reg.waiting);
      }

      if (reg.installing) {
        vigilarInstalacion(reg.installing);
      }

      reg.addEventListener("updatefound", () => {
        vigilarInstalacion(reg.installing);
      });

      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible") {
          reg.update().catch(() => {});
        }
      });
    })
    .catch(() => {
      // Si falla el registro en entorno local sin HTTPS, la app sigue funcionando igual.
    });
}
