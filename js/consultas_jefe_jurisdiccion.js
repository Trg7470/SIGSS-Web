import {
    mensaje_por_estado,
    obtener_mensaje_error,
    es_error_de_red,
    MENSAJE_SIN_CONEXION,
    crear_paginador
} from "./utils.js";

const Usuario = JSON.parse(sessionStorage.getItem("usuario"));

const BASE_API = "http://localhost:3000/api";
const URL_EXPORTAR = `${BASE_API}/documentos/exportar`;
const URL_PRESTADORES = `${BASE_API}/prestadores`;
const LIMITE_POR_PAGINA = 10;

// Módulos que sí tienen Nota Médica asociada (ver construir_fila más abajo).
const MODULOS_CON_NOTA_MEDICA = ["consulta-externa", "planificacion-familiar", "salud-bucal"];

function url_historial(modulo) {
    return `${BASE_API}/modules/${modulo}/historial`;
}

let paginador = null;
let modulo_actual = "consulta-externa";

document.addEventListener("DOMContentLoaded", async () => {
    if (!Usuario) {
        mostrarPopup({
            tipo: "error",
            titulo: "Sesión no válida",
            mensaje: "No fue posible recuperar los datos del usuario.",
            boton: true
        });
        window.location.href = "../index.html";
        return;
    }

    document.getElementById("titulo-bienvenida").textContent = "Consultas";
    document.getElementById("descripcion-bienvenida").textContent =
        "Consulta los registros de consultas registradas por los médicos, filtrando por módulo, fecha y médico.";

    await cargar_medicos();
    actualizar_columna_nota_medica();

    document.getElementById("selector-modulos")
        .addEventListener("click", manejar_click_selector_modulo);

    document.getElementById("form-filtros-historial")
        .addEventListener("submit", (evento) => {
            evento.preventDefault();
            buscar_historial(modulo_actual, 1);
        });

    document.getElementById("boton-limpiar-filtros")
        .addEventListener("click", () => {
            document.getElementById("filtro-medico").value = "";
            buscar_historial(modulo_actual, 1);
        });

    document.getElementById("cuerpo-tabla-historial")
        .addEventListener("click", manejar_click_tabla);

    paginador = crear_paginador((nueva_pagina) => buscar_historial(modulo_actual, nueva_pagina));
});

function manejar_click_selector_modulo(evento) {
    const enlace = evento.target.closest("a[data-modulo]");
    if (!enlace) return;
    evento.preventDefault();

    const nuevo_modulo = enlace.dataset.modulo;
    if (nuevo_modulo === modulo_actual) return;

    modulo_actual = nuevo_modulo;

    document.querySelectorAll("#selector-modulos .nav-link")
        .forEach((el) => el.classList.toggle("active", el === enlace));

    actualizar_columna_nota_medica();

    // Al cambiar de módulo se limpia la tabla hasta que vuelvan a buscar;
    // los filtros de fecha/médico se conservan tal cual estén.
    obtener_cuerpo_tabla().replaceChildren();
    paginador.actualizar(0, 1, LIMITE_POR_PAGINA);
}

function actualizar_columna_nota_medica() {
    const columna = document.getElementById("columna-nota-medica");
    const mostrar = MODULOS_CON_NOTA_MEDICA.includes(modulo_actual);
    if (columna) columna.style.display = mostrar ? "" : "none";
}

async function cargar_medicos() {
    try {
        const respuesta = await fetch(URL_PRESTADORES, { credentials: "include" });
        if (!respuesta.ok) return;

        const prestadores = await respuesta.json();
        const select = document.getElementById("filtro-medico");

        prestadores.forEach((prestador) => {
            const opcion = document.createElement("option");
            opcion.value = prestador.Curp;
            opcion.textContent = `${prestador.nombre_completo} (${prestador.tipo_personal})`;
            select.appendChild(opcion);
        });
    } catch (error) {
        console.error("Error al cargar el catálogo de médicos:", error);
    }
}

function formatear_fecha_para_mostrar(valor_fecha) {
    if (!valor_fecha) return "—";
    const solo_fecha = String(valor_fecha).slice(0, 10);
    const [anio, mes, dia] = solo_fecha.split("-");
    if (!anio || !mes || !dia) return solo_fecha;
    return `${dia}/${mes}/${anio}`;
}

async function buscar_historial(modulo, pagina = 1) {
    if (modulo) modulo_actual = modulo;

    const fecha_inicial = document.getElementById("filtro-fecha-inicial").value;
    const fecha_final = document.getElementById("filtro-fecha-final").value;
    const medico = document.getElementById("filtro-medico").value;

    if (!fecha_inicial || !fecha_final) {
        mostrarPopup({
            tipo: "advertencia",
            titulo: "Fechas incompletas",
            mensaje: "Indica la fecha inicial y la fecha final para buscar.",
            boton: true
        });
        return;
    }

    if (fecha_inicial > fecha_final) {
        mostrarPopup({
            tipo: "advertencia",
            titulo: "Rango de fechas inválido",
            mensaje: "La fecha inicial no puede ser mayor que la fecha final.",
            boton: true
        });
        return;
    }

    if (!medico) {
        mostrarPopup({
            tipo: "advertencia",
            titulo: "Falta el médico",
            mensaje: "Selecciona el médico del que quieres consultar sus registros.",
            boton: true
        });
        return;
    }

    mostrarPopup({
        tipo: "carga",
        titulo: "Buscando",
        mensaje: "Buscando consultas...",
        boton: false
    });

    const parametros = new URLSearchParams({
        fecha_inicial,
        fecha_final,
        prestador: medico,
        pagina: String(pagina),
        limite: String(LIMITE_POR_PAGINA)
    });

    try {
        const response = await fetch(`${url_historial(modulo_actual)}?${parametros.toString()}`, {
            credentials: "include"
        });

        if (!response.ok) {
            const mensaje = await obtener_mensaje_error(response);
            throw new Error(mensaje);
        }

        const datos = await response.json();
        pintar_resultados(datos);
    } catch (error) {
        console.error("Error al buscar las consultas:", error);
        obtener_cuerpo_tabla().replaceChildren();
        paginador.actualizar(0, 1, LIMITE_POR_PAGINA);
        mostrarPopup({
            tipo: "error",
            titulo: "Error al buscar",
            mensaje: es_error_de_red(error)
                ? MENSAJE_SIN_CONEXION
                : (error.message || mensaje_por_estado(500)),
            boton: true
        });
    }
}

// ======================= RENDER DE LA TABLA =======================

function obtener_cuerpo_tabla() {
    return document.getElementById("cuerpo-tabla-historial");
}

function iniciales_de_nombre(nombre) {
    const palabras = String(nombre || "").trim().split(/\s+/).filter(Boolean);
    const primera = palabras[0]?.[0] || "";
    const segunda = palabras[1]?.[0] || "";
    return (primera + segunda).toUpperCase() || "--";
}

function construir_boton_exportar(registro, tipo_salida, texto, etiqueta, formato) {
    const boton = document.createElement("button");
    boton.type = "button";
    boton.className = "btn btn-sm btn-outline-secondary btn-exportar";
    boton.dataset.idConsulta = registro.id_consulta;
    boton.dataset.tipoSalida = tipo_salida;
    if (formato) boton.dataset.formato = formato;
    // Para armar el nombre de descarga en el cliente:
    // Apellido_Paterno_Apellido_Materno_Modulo_FechaConsulta.
    boton.dataset.apellidoPaterno = registro.apellido_paterno || "";
    boton.dataset.apellidoMaterno = registro.apellido_materno || "";
    boton.dataset.fecha = registro.fecha || "";
    boton.setAttribute("aria-label", etiqueta);

    const texto_boton = document.createElement("span");
    texto_boton.className = "hc-texto-boton";
    texto_boton.textContent = texto;
    boton.appendChild(texto_boton);

    return boton;
}

function construir_celda_nota_medica(registro) {
    const celda = document.createElement("td");
    celda.className = "text-center";

    if (!registro.id_nota_medica) {
        celda.textContent = "—";
        return celda;
    }

    const boton = construir_boton_exportar(
        registro,
        "pdf",
        "",
        "Generar PDF de la nota médica",
        "nota-medica"
    );
    boton.classList.replace("btn-outline-secondary", "btn-outline-primary");

    const icono = document.createElement("i");
    icono.className = "fa-solid fa-notes-medical";
    icono.setAttribute("aria-hidden", "true");
    boton.prepend(icono);

    const texto_boton = boton.querySelector(".hc-texto-boton");
    texto_boton.textContent = " Nota";

    celda.appendChild(boton);
    return celda;
}

function construir_fila(registro) {
    const fila = document.createElement("tr");
    fila.dataset.idConsulta = registro.id_consulta;

    const celda_folio = document.createElement("td");
    celda_folio.className = "hc-celda-monoespaciada";
    celda_folio.textContent = registro.folio_receta || "—";
    fila.appendChild(celda_folio);

    const celda_expediente = document.createElement("td");
    celda_expediente.textContent = registro.expediente || "—";
    fila.appendChild(celda_expediente);

    const celda_fecha = document.createElement("td");
    celda_fecha.textContent = formatear_fecha_para_mostrar(registro.fecha);
    fila.appendChild(celda_fecha);

    const celda_paciente = document.createElement("td");
    celda_paciente.className = "hc-celda-paciente";
    const avatar = document.createElement("span");
    avatar.className = "hc-avatar";
    avatar.textContent = iniciales_de_nombre(registro.nombre_paciente);
    const nombre_paciente = document.createElement("span");
    nombre_paciente.className = "hc-nombre-paciente";
    nombre_paciente.textContent = registro.nombre_paciente || "—";
    celda_paciente.append(avatar, nombre_paciente);
    fila.appendChild(celda_paciente);

    const celda_curp = document.createElement("td");
    celda_curp.className = "hc-celda-monoespaciada";
    celda_curp.textContent = registro.curp || "—";
    fila.appendChild(celda_curp);

    if (MODULOS_CON_NOTA_MEDICA.includes(modulo_actual)) {
        fila.appendChild(construir_celda_nota_medica(registro));
    } else {
        // Detecciones no tiene Nota Médica; se agrega una celda vacía para
        // no romper el conteo de columnas (la columna está oculta, pero
        // la fila debe mantener el mismo número de <td> que <th>).
        const celda_vacia = document.createElement("td");
        celda_vacia.style.display = "none";
        fila.appendChild(celda_vacia);
    }

    const celda_acciones = document.createElement("td");
    celda_acciones.className = "text-center";
    const contenedor_acciones = document.createElement("span");
    contenedor_acciones.className = "hc-acciones-exportar";
    contenedor_acciones.append(
        construir_boton_exportar(registro, "xlsx", "Excel", "Exportar a Excel"),
        construir_boton_exportar(registro, "pdf", "PDF", "Exportar a PDF")
    );
    celda_acciones.appendChild(contenedor_acciones);
    fila.appendChild(celda_acciones);

    return fila;
}

function pintar_resultados(datos) {
    const { registros = [], total = 0, pagina = 1, limite = LIMITE_POR_PAGINA } = datos;

    const cuerpo = obtener_cuerpo_tabla();
    cuerpo.replaceChildren();

    if (registros.length === 0) {
        mostrarPopup({
            tipo: "advertencia",
            titulo: "Sin resultados",
            mensaje: "No se encontraron consultas con esos filtros.",
            boton: true
        });
    } else {
        for (const registro of registros) {
            cuerpo.appendChild(construir_fila(registro));
        }
        cerrarPopup();
    }

    paginador.actualizar(total, pagina, limite);
}

function manejar_click_tabla(evento) {
    const boton = evento.target.closest(".btn-exportar");
    if (!boton) return;
    exportar_consulta(boton);
}

function armar_nombre_archivo(apellido_paterno, apellido_materno, modulo, fecha) {
    const solo_fecha = fecha ? String(fecha).slice(0, 10) : "";
    return [apellido_paterno, apellido_materno, modulo, solo_fecha]
        .filter(Boolean)
        .join("_")
        .replace(/\s+/g, "_");
}

async function exportar_consulta(boton) {
    const {
        idConsulta: id_consulta,
        tipoSalida: tipo_salida,
        apellidoPaterno: apellido_paterno,
        apellidoMaterno: apellido_materno,
        fecha,
        formato: formato_boton
    } = boton.dataset;
    if (!id_consulta || !tipo_salida) return;
    const formato_a_exportar = formato_boton || modulo_actual;

    const etiqueta_formato = tipo_salida === "pdf" ? "PDF" : "Excel";
    boton.disabled = true;

    mostrarPopup({
        tipo: "carga",
        titulo: "Generando documento",
        mensaje: `Preparando el archivo ${etiqueta_formato}. Esto puede tardar unos segundos...`,
        boton: false
    });

    const nombre_archivo_solicitado = armar_nombre_archivo(apellido_paterno, apellido_materno, formato_a_exportar, fecha);

    const parametros = new URLSearchParams({
        formato: formato_a_exportar,
        tipo_salida,
        id_consulta,
        nombre_archivo: nombre_archivo_solicitado
    });

    try {
        const response = await fetch(`${URL_EXPORTAR}?${parametros.toString()}`, {
            credentials: "include"
        });

        if (!response.ok) {
            const mensaje = await obtener_mensaje_error(response);
            throw new Error(mensaje);
        }

        const blob = await response.blob();
        const extension = tipo_salida === "pdf" ? "pdf" : "xlsx";
        const nombre_archivo =
            extraer_nombre_archivo(response.headers.get("Content-Disposition")) ||
            `${nombre_archivo_solicitado || `${formato_a_exportar}-${id_consulta}`}.${extension}`;

        descargar_blob(blob, nombre_archivo);

        mostrarPopup({
            tipo: "exito",
            titulo: "Documento generado",
            mensaje: `El archivo ${etiqueta_formato} se descargó correctamente.`,
            boton: true
        });
    } catch (error) {
        console.error("Error al exportar la consulta:", error);
        mostrarPopup({
            tipo: "error",
            titulo: "Error al exportar",
            mensaje: es_error_de_red(error)
                ? MENSAJE_SIN_CONEXION
                : (error.message || mensaje_por_estado(500)),
            boton: true
        });
    } finally {
        boton.disabled = false;
    }
}

function extraer_nombre_archivo(encabezado_disposicion) {
    if (!encabezado_disposicion) return null;
    const coincidencia = /filename="?([^";]+)"?/.exec(encabezado_disposicion);
    return coincidencia ? coincidencia[1] : null;
}

function descargar_blob(blob, nombre_archivo) {
    const url = URL.createObjectURL(blob);
    const enlace = document.createElement("a");
    enlace.href = url;
    enlace.download = nombre_archivo;
    document.body.appendChild(enlace);
    enlace.click();
    enlace.remove();
    URL.revokeObjectURL(url);
}