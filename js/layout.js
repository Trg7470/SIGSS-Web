(function cargarPartials() {
  "use strict";

  var ATRIBUTO = "data-layout";

  function incluirPartial(contenedor) {
    var ruta = contenedor.getAttribute(ATRIBUTO);

    if (!ruta) return;

    var xhr = new XMLHttpRequest();
    xhr.open("GET", ruta, false);

    try {
      xhr.send(null);

      if (xhr.status === 200 || xhr.status === 0) {
        contenedor.outerHTML = xhr.responseText;
      } else {
        console.error(
          "[layout.js] No se pudo cargar el partial:",
          ruta,
          "- HTTP " + xhr.status
        );
      }
    } catch (error) {
      console.error(
        "[layout.js] Error al cargar el partial:",
        ruta,
        error
      );
    }
  }

  var contenedores = document.querySelectorAll("[" + ATRIBUTO + "]");

  contenedores.forEach(incluirPartial);

  document.dispatchEvent(new CustomEvent("layoutCargado"));
})();
