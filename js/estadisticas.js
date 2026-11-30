import {
    mensaje_por_estado,
    obtener_mensaje_error,
    es_error_de_red,
    MENSAJE_SIN_CONEXION
} from "./utils.js";

const Usuario = JSON.parse(sessionStorage.getItem("usuario"));

const BASE_API = "http://localhost:3000/api";
const URL_ESTADISTICAS = `${BASE_API}/modules/estadisticas`;

// Paleta institucional.
const PALETA = [
    "#104787", "#1a5fa6", "#3366ff", "#17a2b8", "#3bb001",
    "#ffc107", "#fd7e14", "#dc3545", "#6f42c1", "#f10075"
];

const MESES_ES = [
    "Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio",
    "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"
];

// Cuántos meses hacia atrás mostrar en el selector (incluyendo el actual).
const MESES_A_MOSTRAR = 12;

// Instancias de Chart.js ya creadas, para destruirlas antes de volver a
// dibujar (si no, Chart.js va apilando canvases fantasma al re-consultar).
const graficas = {};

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

    document.getElementById("titulo-bienvenida").textContent = `Reporte de Estadísticas`;
    document.getElementById("descripcion-bienvenida").textContent = `Módulo de generación de estadísticas del sistema.`;

    generar_opciones_mes();

    document.getElementById("form-filtros-estadisticas")
        .addEventListener("submit", (evento) => {
            evento.preventDefault();
            consultar_estadisticas();
        });

    document.getElementById("filtro-mes")
        .addEventListener("change", actualizar_estado_mes);

    document.getElementById("boton-limpiar-filtros")
        .addEventListener("click", () => {
            document.getElementById("filtro-mes").value = formatear_mes_input(new Date());
            document.getElementById("filtro-limite").value = 10;
            consultar_estadisticas();
        });

    document.getElementById("boton-exportar-excel")
        .addEventListener("click", () => exportar_estadisticas("xlsx"));

    document.getElementById("boton-exportar-pdf")
        .addEventListener("click", () => exportar_estadisticas("pdf"));

    actualizar_estado_mes();
    await consultar_estadisticas();
});

function formatear_mes_input(fecha) {
    const anio = fecha.getFullYear();
    const mes = String(fecha.getMonth() + 1).padStart(2, "0");
    return `${anio}-${mes}`;
}

function formatear_fecha_input(fecha) {
    const anio = fecha.getFullYear();
    const mes = String(fecha.getMonth() + 1).padStart(2, "0");
    const dia = String(fecha.getDate()).padStart(2, "0");
    return `${anio}-${mes}-${dia}`;
}

// Llena el <select id="filtro-mes"> con los últimos MESES_A_MOSTRAR meses,
// el actual primero y con la etiqueta "Mes actual (...)".
function generar_opciones_mes() {
    const select = document.getElementById("filtro-mes");
    select.innerHTML = "";

    const hoy = new Date();

    for (let i = 0; i < MESES_A_MOSTRAR; i++) {
        const fecha = new Date(hoy.getFullYear(), hoy.getMonth() - i, 1);
        const valor = formatear_mes_input(fecha);
        const nombre_mes = MESES_ES[fecha.getMonth()];

        const opcion = document.createElement("option");
        opcion.value = valor;
        opcion.textContent = i === 0
            ? `Mes actual (${nombre_mes} ${fecha.getFullYear()})`
            : `${nombre_mes} ${fecha.getFullYear()}`;

        select.appendChild(opcion);
    }

    select.value = formatear_mes_input(hoy);
}

// A partir de "YYYY-MM" calcula el rango real a consultar:
// - Si es el mes en curso: del día 1 hasta HOY (se va actualizando día con día).
// - Si ya es un mes anterior: del día 1 al último día de ese mes (ya finalizó).
function obtener_rango_mes(valor_mes) {
    const [anio, mes] = valor_mes.split("-").map(Number);
    const hoy = new Date();
    const es_mes_actual = anio === hoy.getFullYear() && mes === (hoy.getMonth() + 1);

    const fecha_inicial = `${valor_mes}-01`;
    let fecha_final;

    if (es_mes_actual) {
        fecha_final = formatear_fecha_input(hoy);
    } else {
        const ultimo_dia = new Date(anio, mes, 0).getDate();
        fecha_final = `${valor_mes}-${String(ultimo_dia).padStart(2, "0")}`;
    }

    return { fecha_inicial, fecha_final, es_mes_actual };
}

function actualizar_estado_mes() {
    const valor_mes = document.getElementById("filtro-mes").value;
    const estado = document.getElementById("estado-mes");
    if (!valor_mes || !estado) return;

    const { es_mes_actual } = obtener_rango_mes(valor_mes);
    estado.textContent = es_mes_actual
        ? "Mes en curso: datos hasta hoy (se va actualizando cada día)."
        : "Mes finalizado: estadística completa del mes.";
}

async function obtener(ruta, parametros) {
    const limpios = Object.fromEntries(
        Object.entries(parametros).filter(([, valor]) => valor !== undefined && valor !== null && valor !== "")
    );
    const query = new URLSearchParams(limpios);

    const respuesta = await fetch(`${URL_ESTADISTICAS}/${ruta}?${query.toString()}`, {
        credentials: "include"
    });

    if (!respuesta.ok) {
        const mensaje = await obtener_mensaje_error(respuesta);
        throw new Error(mensaje);
    }

    const cuerpo = await respuesta.json();
    // El controller envuelve la respuesta como { success, data }.
    return cuerpo.data;
}

async function consultar_estadisticas() {
    const valor_mes = document.getElementById("filtro-mes").value;
    const limite = document.getElementById("filtro-limite").value || 10;

    if (!valor_mes) {
        mostrarPopup({
            tipo: "advertencia",
            titulo: "Falta el mes",
            mensaje: "Selecciona el mes del que quieres ver las estadísticas.",
            boton: true
        });
        return;
    }

    actualizar_estado_mes();
    const { fecha_inicial, fecha_final } = obtener_rango_mes(valor_mes);
    const filtros_base = { fecha_inicial, fecha_final };

    mostrarPopup({
        tipo: "carga",
        titulo: "Generando estadísticas",
        mensaje: "Esto puede tardar unos segundos...",
        boton: false
    });

    try {
        const [
            por_modulo,
            por_medico,
            primera_subsecuente,
            tendencia,
            diagnosticos,
            medicamentos,
            metodos,
            bucal,
            detecciones
        ] = await Promise.all([
            obtener("consultas-por-modulo", filtros_base),
            obtener("consultas-por-medico", filtros_base),
            obtener("primera-vez-subsecuente", filtros_base),
            obtener("tendencia-mensual", filtros_base),
            obtener("diagnosticos-frecuentes", { ...filtros_base, limite }),
            obtener("medicamentos-mas-usados", { ...filtros_base, limite }),
            obtener("metodos-anticonceptivos", filtros_base),
            obtener("salud-bucal", filtros_base),
            obtener("detecciones", filtros_base)
        ]);

        pintar_consultas_por_modulo(por_modulo);
        pintar_consultas_por_medico(por_medico);
        pintar_primera_subsecuente(primera_subsecuente);
        pintar_tendencia_mensual(tendencia);
        pintar_diagnosticos(diagnosticos);
        pintar_medicamentos(medicamentos);
        pintar_metodos_anticonceptivos(metodos);
        pintar_salud_bucal(bucal);
        pintar_detecciones(detecciones);

        cerrarPopup();
    } catch (error) {
        console.error("Error al generar las estadísticas:", error);
        mostrarPopup({
            tipo: "error",
            titulo: "Error al generar las estadísticas",
            mensaje: es_error_de_red(error)
                ? MENSAJE_SIN_CONEXION
                : (error.message || mensaje_por_estado(500)),
            boton: true
        });
    }
}

// ======================= EXPORTAR =======================

/** Nombre de archivo sugerido (sin extensión), p. ej. "Estadisticas_SIGSS_2026-11". */
function armar_nombre_archivo(valor_mes) {
    return `Estadisticas_SIGSS_${valor_mes}`;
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

async function exportar_estadisticas(tipo_salida) {
    const valor_mes = document.getElementById("filtro-mes").value;
    const limite = document.getElementById("filtro-limite").value || 10;

    if (!valor_mes) {
        mostrarPopup({
            tipo: "advertencia",
            titulo: "Falta el mes",
            mensaje: "Selecciona el mes del que quieres exportar las estadísticas.",
            boton: true
        });
        return;
    }

    const { fecha_inicial, fecha_final } = obtener_rango_mes(valor_mes);
    const nombre_archivo_solicitado = armar_nombre_archivo(valor_mes);

    mostrarPopup({
        tipo: "carga",
        titulo: tipo_salida === "pdf" ? "Generando PDF" : "Generando Excel",
        mensaje: "Esto puede tardar unos segundos...",
        boton: false
    });

    try {
        const parametros = new URLSearchParams({
            fecha_inicial,
            fecha_final,
            limite,
            tipo_salida,
            nombre_archivo: nombre_archivo_solicitado
        });

        const respuesta = await fetch(`${URL_ESTADISTICAS}/exportar?${parametros.toString()}`, {
            credentials: "include"
        });

        if (!respuesta.ok) {
            const mensaje = await obtener_mensaje_error(respuesta);
            throw new Error(mensaje);
        }

        const blob = await respuesta.blob();
        const extension = tipo_salida === "pdf" ? "pdf" : "xlsx";
        const nombre_archivo =
            extraer_nombre_archivo(respuesta.headers.get("Content-Disposition")) ||
            `${nombre_archivo_solicitado}.${extension}`;

        descargar_blob(blob, nombre_archivo);

        mostrarPopup({
            tipo: "exito",
            titulo: "Reporte generado",
            mensaje: `El archivo ${tipo_salida === "pdf" ? "PDF" : "Excel"} se descargó correctamente.`,
            boton: true
        });
    } catch (error) {
        console.error("Error al exportar las estadísticas:", error);
        mostrarPopup({
            tipo: "error",
            titulo: "Error al exportar las estadísticas",
            mensaje: es_error_de_red(error)
                ? MENSAJE_SIN_CONEXION
                : (error.message || mensaje_por_estado(500)),
            boton: true
        });
    }
}

// ======================= GRÁFICAS =======================

function pintar_grafica(id_canvas, configuracion) {
    const canvas = document.getElementById(id_canvas);
    if (!canvas) return;

    if (graficas[id_canvas]) {
        graficas[id_canvas].destroy();
    }

    // responsive + maintainAspectRatio:false es obligatorio para que el
    // canvas llene exactamente el alto fijo de .hc-grafica-wrapper; si no,
    // Chart.js intenta mantener su proporción por defecto (2:1) y la
    // gráfica termina más alta de lo que cabe, recortada por el overflow.
    configuracion.options = {
        responsive: true,
        maintainAspectRatio: false,
        ...configuracion.options
    };

    graficas[id_canvas] = new Chart(canvas.getContext("2d"), configuracion);
}

function pintar_consultas_por_modulo(rows) {
    pintar_grafica("grafica-consultas-modulo", {
        type: "doughnut",
        data: {
            labels: rows.map((r) => r.modulo),
            datasets: [{
                label: "Consultas",
                data: rows.map((r) => Number(r.total) || 0),
                backgroundColor: PALETA
            }]
        },
        options: { plugins: { legend: { position: "bottom" } } }
    });
}

function pintar_consultas_por_medico(rows) {
    pintar_grafica("grafica-consultas-medico", {
        type: "bar",
        data: {
            labels: rows.map((r) => r.medico),
            datasets: [{
                label: "Consultas",
                data: rows.map((r) => Number(r.total_consultas) || 0),
                backgroundColor: "#1a5fa6"
            }]
        },
        options: {
            indexAxis: "y",
            plugins: { legend: { display: false } },
            scales: { x: { beginAtZero: true, ticks: { precision: 0 } } }
        }
    });
}

function pintar_primera_subsecuente(datos) {
    const primera_vez = Number(datos?.primera_vez) || 0;
    const subsecuente = Number(datos?.subsecuente) || 0;

    pintar_grafica("grafica-primera-subsecuente", {
        type: "doughnut",
        data: {
            labels: ["Primera vez", "Subsecuente"],
            datasets: [{
                label: "Consultas",
                data: [primera_vez, subsecuente],
                backgroundColor: ["#3366ff", "#ffc107"]
            }]
        },
        options: { plugins: { legend: { position: "bottom" } } }
    });
}

function pintar_tendencia_mensual(rows) {
    pintar_grafica("grafica-tendencia-mensual", {
        type: "line",
        data: {
            labels: rows.map((r) => r.mes),
            datasets: [{
                label: "Consultas",
                data: rows.map((r) => Number(r.total) || 0),
                borderColor: "#104787",
                backgroundColor: "rgba(16, 71, 135, 0.15)",
                fill: true,
                tension: 0.3
            }]
        },
        options: {
            plugins: { legend: { display: false } },
            scales: { y: { beginAtZero: true, ticks: { precision: 0 } } }
        }
    });
}

function pintar_diagnosticos(rows) {
    pintar_grafica("grafica-diagnosticos", {
        type: "bar",
        data: {
            labels: rows.map((r) => (r.cie10 ? `${r.diagnostico} (${r.cie10})` : r.diagnostico)),
            datasets: [{
                label: "Consultas",
                data: rows.map((r) => Number(r.total) || 0),
                backgroundColor: "#3bb001"
            }]
        },
        options: {
            indexAxis: "y",
            plugins: { legend: { display: false } },
            scales: { x: { beginAtZero: true, ticks: { precision: 0 } } }
        }
    });
}

function pintar_medicamentos(rows) {
    pintar_grafica("grafica-medicamentos", {
        type: "bar",
        data: {
            labels: rows.map((r) => r.medicamento),
            datasets: [{
                label: "Recetas",
                data: rows.map((r) => Number(r.total) || 0),
                backgroundColor: "#fd7e14"
            }]
        },
        options: {
            indexAxis: "y",
            plugins: { legend: { display: false } },
            scales: { x: { beginAtZero: true, ticks: { precision: 0 } } }
        }
    });
}

const ETIQUETAS_METODOS_ANTICONCEPTIVOS = {
    oral: "Oral",
    inyectable_mensual: "Inyectable mensual",
    inyectable_bimestral: "Inyectable bimestral",
    inyectable_trimestral: "Inyectable trimestral",
    parche_dermico: "Parche dérmico",
    diu: "DIU",
    diu_medicado: "DIU medicado",
    quirurgico: "Quirúrgico",
    preservativo: "Preservativo",
    preservativo_femenino: "Preservativo femenino",
    otro_metodo: "Otro método",
    anticoncepcion_emergencia: "Anticoncepción de emergencia"
};

function pintar_metodos_anticonceptivos(datos) {
    const claves = Object.keys(ETIQUETAS_METODOS_ANTICONCEPTIVOS);

    pintar_grafica("grafica-metodos-anticonceptivos", {
        type: "bar",
        data: {
            labels: claves.map((clave) => ETIQUETAS_METODOS_ANTICONCEPTIVOS[clave]),
            datasets: [{
                label: "Pacientes",
                data: claves.map((clave) => Number(datos?.[clave]) || 0),
                backgroundColor: "#6f42c1"
            }]
        },
        options: {
            indexAxis: "y",
            plugins: { legend: { display: false } },
            scales: { x: { beginAtZero: true, ticks: { precision: 0 } } }
        }
    });

    const dato_puerperas = document.getElementById("dato-puerperas-aceptantes");
    if (dato_puerperas) dato_puerperas.textContent = Number(datos?.puerperas_aceptantes) || 0;
}

function pintar_salud_bucal(datos) {
    pintar_grafica("grafica-salud-bucal", {
        type: "bar",
        data: {
            labels: ["Preventivas", "Curativas", "Tratamientos terminados", "Radiografías"],
            datasets: [{
                label: "Atenciones",
                data: [
                    Number(datos?.preventivas) || 0,
                    Number(datos?.curativas) || 0,
                    Number(datos?.tratamientos_terminados) || 0,
                    Number(datos?.radiografias) || 0
                ],
                backgroundColor: ["#104787", "#1a5fa6", "#3bb001", "#17a2b8"]
            }]
        },
        options: {
            plugins: { legend: { display: false } },
            scales: { y: { beginAtZero: true, ticks: { precision: 0 } } }
        }
    });
}

const ETIQUETAS_DETECCIONES = {
    violencia_sexual: "Violencia sexual",
    violencia_mujeres: "Violencia contra mujeres 15+",
    ansiedad: "Ansiedad",
    depresion: "Depresión",
    sindrome_turner: "Síndrome de Turner",
    hiperplasia_prostatica: "Hiperplasia prostática",
    cacu_realizadas: "CaCu realizadas",
    cacu_positivas: "CaCu positivas",
    probable_tb: "Probable TB",
    riesgo_osteoporosis: "Riesgo de osteoporosis"
};

function pintar_detecciones(datos) {
    const claves = Object.keys(ETIQUETAS_DETECCIONES);

    pintar_grafica("grafica-detecciones", {
        type: "bar",
        data: {
            labels: claves.map((clave) => ETIQUETAS_DETECCIONES[clave]),
            datasets: [{
                label: "Casos",
                data: claves.map((clave) => Number(datos?.[clave]) || 0),
                backgroundColor: "#dc3545"
            }]
        },
        options: {
            indexAxis: "y",
            plugins: { legend: { display: false } },
            scales: { x: { beginAtZero: true, ticks: { precision: 0 } } }
        }
    });
}