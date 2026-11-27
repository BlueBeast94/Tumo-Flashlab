// ==========================================================
// TUMO Barracas — FlashLabs diciembre 2026
// Back de inscripciones en Google Sheets + Apps Script
//
// Pegar en: Planilla > Extensiones > Apps Script
// Primera vez: ejecutar setup() (o menú FlashLabs > Configurar planilla).
// Ver SETUP.md para los pasos completos.
// ==========================================================

const TAB = {
  ACT: "Actividades",
  EST: "Estudiantes",
  SOL: "Solicitudes",
  HIS: "Historial",
  MSG: "Mensajes",
  CFG: "Config",
  RES: "Resumen",
  MAN: "Estudiantes manuales",
  SYNC: "Sync",
  COLA: "Mails pendientes",
};

// Columnas fijas de Estudiantes. La sincronización agrega después las columnas de cursos del 360
// (Music_I, Programming_II, …) tal como vienen.
const STUDENT_BASE = ["DNI", "Tipo doc", "TUMO ID", "Nombre", "Apellido", "Email", "Email 2", "Estado 360", "Datos 360"];

// El código busca las columnas por nombre: se pueden reordenar o agregar columnas nuevas.
const HEADERS = {
  Actividades: ["ID", "Actividad", "Tipo", "Grupo", "Habilitado", "Inscripción", "Días", "Horario",
    "Capacidad", "Requisito", "Columna requisito", "Valor requerido", "Descripción", "Herramientas", "Imagen", "Docentes"],
  Estudiantes: STUDENT_BASE,
  "Estudiantes manuales": STUDENT_BASE,
  Solicitudes: ["ID", "Fecha", "DNI", "TUMO ID", "Nombre ingresado", "Nombre 360", "Email", "Actividad ID",
    "Actividad", "Grupo", "Estado", "Prioridad", "Validación", "Motivo", "Vence invitación", "Token", "Actualizado", "Notas", "Confirmado por el interesado", "Tiempo transcurrido", "Estado del mail"],
  Historial: ["Fecha", "Usuario", "Solicitud", "DNI", "Antes", "Después", "Detalle"],
  Mensajes: ["Clave", "Asunto", "Cuerpo"],
  Config: ["Clave", "Valor", "Descripción"],
  // Cola de todos los mails automáticos: retryMails los manda cada minuto (y reintenta los que fallan)
  "Mails pendientes": ["Fecha", "Solicitud", "Tipo", "Para", "Asunto", "Intentos", "Último error", "Enviado", "Mail"],
  Sync: ["Fecha", "Usuario", "Filas origen", "Estudiantes", "Con cursos (360)", "Sin TUMO ID",
    "TUMO ID sin 360", "Duplicados", "Filas ignoradas", "Manuales", "Segundos", "Detalle"],
};

const ESTADO = {
  VALIDACION: "En validación",
  PENDIENTE: "Pendiente del equipo",
  CONFIRMADA: "Confirmado por el equipo", // salió el mail con el botón: falta que responda la familia
  ASISTENCIA: "Asistencia confirmada", // la familia tocó el botón (o el equipo la confirmó directamente)
  ESPERA: "Lista de espera",
  CANCELADA: "Cancelada",
  NO_ELEGIBLE: "No elegible",
};
const ESTADOS = Object.keys(ESTADO).map((k) => ESTADO[k]);
// Una solicitud "activa" impide pedir otra actividad
const ACTIVOS = [ESTADO.VALIDACION, ESTADO.PENDIENTE, ESTADO.CONFIRMADA, ESTADO.ASISTENCIA, ESTADO.ESPERA];
// El equipo ya les dio la vacante
const CON_VACANTE = [ESTADO.CONFIRMADA, ESTADO.ASISTENCIA];
// Color de cada estado en Solicitudes
const COLOR_ESTADO = {
  "En validación": "#fff2cc", "Pendiente del equipo": "#cfe2f3", "Confirmado por el equipo": "#d9d2e9",
  "Asistencia confirmada": "#c6efce", "Lista de espera": "#f9cb9c", "Cancelada": "#d9d9d9", "No elegible": "#f4b6b6",
};
// Confirmación de la familia: columna ✓/✗, tiempo transcurrido y plazo
const CONFIRM_COL = "Confirmado por el interesado";
const TIEMPO_COL = "Tiempo transcurrido";
const VENCE_COL = "Vence invitación";
const CONFIRMO = "✓";
const NO_CONFIRMO = "✗";
const VENCIDO = "⚠ No confirmó";
const PLAZO_KEY = "Plazo para confirmar asistencia (días)";
const DAY_MS = 24 * 60 * 60 * 1000;

// Se puede pedir vacante aunque no se cumplan los requisitos: queda con menos prioridad.
// El equipo ordena Solicitudes por Prioridad y después por Fecha.
// La columna Prioridad dice el número y la razón: "1 · Cumple requisitos",
// "2 · SISTEMA: …" (nos falta información, no depende del estudiante) o "3 · ESTUDIANTE: …" (figura sin aprobar).
const PRIORIDAD_CUMPLE = "1 · Cumple requisitos";
const priorityText_ = (req, causa) => (req === "ok" ? PRIORIDAD_CUMPLE : (req === "no" ? "3" : "2") + " · " + causa);
const priorityOf_ = (s) => Number(String(s["Prioridad"] || "1").charAt(0)) || 1; // filas viejas sin prioridad = 1

// Lo que ve el estudiante para cada estado interno
const ESTADO_PUBLICO = {
  "En validación": "Estamos validando tus datos",
  "Pendiente del equipo": "Estamos revisando tu vacante",
  "Confirmado por el equipo": "¡Te dimos la vacante! Falta que confirmes tu asistencia desde el mail",
  "Asistencia confirmada": "¡Tu asistencia está confirmada!",
  "Lista de espera": "Estás en lista de espera",
  "Cancelada": "Tu solicitud fue cancelada",
  "No elegible": "Tu solicitud no cumple los requisitos",
};

// ---------- Datos iniciales (de "Cronograma FlashLabs") ----------

const DIAS_DICIEMBRE = "Jue 10, Vie 11, Mar 15 y Jue 17 de diciembre (Vie 18: cierre y recuperatorio)";

const SEED_ACTIVIDADES = [
  // id base, nombre, docentes, horario grupo A, horario grupo B (vacío = sin grupo B)
  ["musica-cine", "Composición de Música para Cine", "Mati C", "9:00 a 11:00", "14:00 a 16:00"],
  ["tumogotchi", "TumoGotchi", "Santi", "9:00 a 11:00", "14:00 a 16:00"],
  ["animacion-gifs", "Animación de gifs", "Oli", "9:00 a 11:00", "14:00 a 16:00"],
  ["juego-cartas", "Creación de juegos de mesa", "Mati G, Agos, Gero", "9:00 a 11:00", "14:00 a 16:00"],
  ["carreras-iot", "Carreras con IOT", "Elu", "9:00 a 11:00", "14:00 a 16:00"],
  ["sonido-codigo", "Del Sonido al Código", "Guido, Palo", "12:00 a 14:00", "17:00 a 19:00"],
  ["personajes-ia-3d", "Personajes IA en 3D", "Emi, Tade", "14:00 a 16:00", "17:00 a 19:00"],
  ["tumo-tank", "TUMO TANK", "Chichi, Marcos, Marian, Mati C", "17:00 a 19:00", ""],
];

const SEED_CONFIG = [
  ["Inscripción abierta", "SÍ", "SÍ / NO. Abre o cierra todas las inscripciones a la vez."],
  ["Capacidad por grupo", 20, "Valor por defecto al crear actividades (cada grupo se puede cambiar en Actividades)."],
  ["Modo prueba: enviar todos los mails a", "", "Si tiene un mail, TODOS los mails van ahí en lugar de al estudiante. Vaciar para producción."],
  [PLAZO_KEY, 5, "Días que tiene la familia para tocar CONFIRMAR. Después, Tiempo transcurrido muestra que no confirmó."],
  ["Contacto", "", "Mail o teléfono que se muestra cuando algo no se puede resolver en la web."],
  ["Mail del equipo: sólo aviso de recepción", "sofia.molaguero@tumo.center", "Estudiantes con este mail: sólo sale el mail de recepción y el equipo los confirma de forma individual. Varios: separados por coma."],
  ["Web: mostrar detalle de requisitos", "SÍ", "SÍ / NO. Muestra en el formulario qué cursos del requisito tiene aprobados el documento ingresado."],
  // Origen de los estudiantes (ver syncStudents)
  ["Origen estudiantes: planilla (ID o link)", "", "Planilla con las pestañas de inscripciones (back) y 360. Sólo hace falta que el dueño de este script pueda abrirla."],
  ["Origen: pestaña combinada", "360 y Back combinados-5.11.26", "Pestaña única con estudiantes y cursos. Vaciar para volver a leer back y 360 por separado."],
  ["Origen: pestaña inscripciones", "back", "Pestaña con documento + TUMO ID + nombre + mails."],
  ["Origen: pestaña 360", "360", "Pestaña del 360 (fila 1 = títulos: TumoID, Status, Music_I, …)."],
  ["Origen back: columna documento", "P", "Letra de la columna del documento del estudiante."],
  ["Origen back: columna tipo de documento", "O", "DNI / PAS / Otro."],
  ["Origen back: columna TUMO ID", "L", ""],
  ["Origen back: columna apellido", "M", ""],
  ["Origen back: columna nombre", "N", ""],
  ["Origen back: columna email", "F", "Mail real de contacto."],
  ["Origen back: columna email 2", "G", "Segundo mail (opcional)."],
  ["URL del sitio", "https://tumobarracas.vercel.app", "Dirección de la web. El botón \"Confirmar\" de los mails lleva a esta web."],
];

// Datos de "Flash Labs" (descripciones, requisitos y cupos). Se cargan con el menú
// FlashLabs > Actualizar descripciones y requisitos. null = no tocar esa columna.
// Columna requisito: columnas del 360 unidas con " o " (alcanza con una aprobada; ver requirementParts_).
const CATALOGO = {
  "musica-cine": {
    nombre: "Composición de Música para Cine",
    descripcion: "Vas a ver un poco de teoría e historia de las bandas sonoras y vas a llevar adelante la producción musical de un cortometraje de un minuto aproximadamente.",
    requisito: "Tener Nivel 1 de Música aprobado", regla: "Music_I", valor: "Completed",
    capacidad: 18, herramientas: "Logic Pro",
  },
  "sonido-codigo": {
    nombre: "Del sonido al código",
    descripcion: "Cada grupo desarrolla un pequeño software de visualización a partir de sonidos que produce en Logic Pro y procesa con código.",
    requisito: "Tener Nivel 2 de Programación o Nivel 2 de Música aprobado", regla: "Programming_II o Music_II", valor: "Completed",
    capacidad: 18, herramientas: "Logic Pro y Visual Studio Code",
    horarios: { A: "12:00 a 14:00" }, // el grupo A pasó de 14 a 16 a 12 a 14
  },
  "tumogotchi": {
    nombre: "TumoGotchi",
    descripcion: "Creás tu propio personaje y lo convertís en un TumoGotchi programado desde cero con JavaScript e inteligencia artificial: un temporizador que consume sus recursos, estados de ánimo (feliz, hambriento, dormido), un inventario de alimentos y un historial para interactuar con él.",
    requisito: "", regla: "", valor: "", capacidad: 18, herramientas: "Visual Studio Code",
  },
  "animacion-gifs": {
    nombre: "Animación de gifs",
    descripcion: "Diseñás un personaje propio (o elegís uno que ya exista) y lo transformás en un pack de stickers animados que muestran distintas acciones o emociones.",
    requisito: "", regla: "", valor: "", capacidad: 18, herramientas: "Harmony Toon Boom y tabletas Wacom",
  },
  "juego-cartas": {
    nombre: "Creación de juegos de mesa",
    descripcion: "¡Inventá tu propio juego de mesa! Desde cero, pensamos en grupo las reglas y los elementos necesarios para jugarlo. Después, nos dividimos en equipos de Diseño Gráfico y Modelado 3D para crear e imprimir las cartas y los objetos 3D del juego.",
    requisito: "Tener Diseño Gráfico 1 o Modelado 3D 1 aprobado (alcanza con uno; Videojuegos 1 recomendado)", regla: "Graphic_Design_I o 3D_Modeling_I", valor: "Completed",
    capacidad: 18, herramientas: "Illustrator y Maya",
  },
  "tumo-tank": {
    nombre: "TUMO Tank",
    descripcion: "4 clases (8 horas) en las que 8 equipos de 4 crean un juego arcade multijugador desde cero y arman su propio joystick físico con Arduino. La propuesta es asistir a las 4 clases.",
    requisito: "Tener Nivel 1 aprobado en Videojuegos, Robótica o Diseño Gráfico (alcanza con uno)",
    regla: "Game_Development_I o Robotics_I o Graphic_Design_I", valor: "Completed",
    capacidad: 32, herramientas: "Illustrator, Arduino y Unity",
  },
  "carreras-iot": {
    nombre: "Creación de juegos en el Carrier IoT",
    descripcion: "Un ciclo de 4 clases de 2 horas para desarrollar un videojuego sencillo, al estilo de Falling Bananas o Dino Run, directamente sobre las placas del taller de robótica.",
    requisito: "", regla: "", valor: "", capacidad: 12, herramientas: "Arduino Cloud y Kit Carrier IoT",
  },
  "personajes-ia-3d": {
    nombre: "Generación de Personajes 3D",
    descripcion: "4 encuentros para combinar IA generativa y 3D: creás un personaje, lo llevás a Blender y trabajás composición, iluminación y cámara hasta un render final. Si el tiempo alcanza, lo animás con IA generativa.",
    requisito: "", regla: "", valor: "", capacidad: 18, herramientas: "Blender, Poly Haven, Meshy, TumoAI, Kling AI y Gemini Pro", // 1 por computadora
  },
};

// Botón "Confirmar" del mail CONFIRMADA: {boton} se cambia por el botón (o por el link, en la versión sin formato).
// Al tocarlo, la familia confirma en la web y la columna "Confirmado por el interesado" pasa a ✓.
const CONFIRM_TEXT = "Para quedarte con tu lugar, tocá el botón dentro de los próximos 5 días. Si no, se lo damos a otro estudiante:\n{boton}";

const SEED_MENSAJES = [
  ["RECEPCION", "Recibimos tu solicitud para {actividad}",
    "¡Hola {nombre}!\n\nRecibimos tu solicitud para {actividad}.\nDías: {dias}\nHorario: {horario}\n\n" +
    "Importante: tu vacante todavía NO está confirmada. Pronto nos vamos a contactar con vos.\n\n¡Gracias!\nTUMO Barracas"],
  ["CONFIRMADA", "Te reservamos un lugar en {actividad}",
    "¡Hola {nombre}!\n\nTe reservamos un lugar en {actividad}.\n\n" +
    "Días: {dias}\nHorario: {horario}\nLugar: TUMO Barracas\n\n" + CONFIRM_TEXT + "\n\n" +
    "Es importante asistir a todas las sesiones.\n\n¡Te esperamos!\nTUMO Barracas"],
  ["ESPERA", "Estás en lista de espera para {actividad}",
    "¡Hola {nombre}!\n\nPor ahora no hay vacantes en {actividad} ({horario}), así que quedaste en lista de espera.\n" +
    "Todavía no tenés una vacante. Si se libera una, te vamos a escribir a este mail.\n\nTUMO Barracas"],
  ["CANCELADA", "Tu solicitud para {actividad} fue cancelada",
    "¡Hola {nombre}!\n\nTu solicitud para {actividad} ({horario}) fue cancelada.\n" +
    "Si creés que es un error, escribinos a {contacto}.\n\nTUMO Barracas"],
  ["NO_ELEGIBLE", "Sobre tu solicitud para {actividad}",
    "¡Hola {nombre}!\n\nRevisamos tu solicitud para {actividad} y no cumple los requisitos de la actividad.\n" +
    "Si tenés dudas, escribinos a {contacto}.\n\nTUMO Barracas"],
];

// Las familias no ven el grupo (A/B), sólo el horario. Arregla textos viejos con "(grupo {grupo})":
// si el texto ya dice el horario, lo quita; si no, lo cambia por el horario.
function withoutGroup_(text) {
  const t = String(text || "");
  if (t.indexOf("{grupo}") < 0) return t;
  const hasHorario = t.indexOf("{horario}") >= 0;
  return t.replace(/\s*\(grupo \{grupo\}\)/g, hasHorario ? "" : " ({horario})")
    .replace(/\s*grupo \{grupo\}/g, hasHorario ? "" : " {horario}");
}

// Sólo para planillas nuevas: la primera sincronización los reemplaza por los estudiantes reales
const SEED_ESTUDIANTES_PRUEBA = [
  // DNI, Tipo doc, TUMO ID, Nombre, Apellido, Email, Email 2, Estado 360, Datos 360, Programming_I
  ["40000001", "DNI", "T-0001", "Martina", "Gómez", "martina@example.com", "", "Active", "OK", "Completed"],
  ["40000002", "DNI", "T-0002", "Tomás", "Rodríguez", "tomas@example.com", "", "Active", "OK", "Completed ⭐"],
  ["40000003", "DNI", "T-0003", "Lucía", "Pérez", "lucia@example.com", "", "Active", "OK", "Prerequisite Not Done"],
  ["40000004", "DNI", "T-0004", "Benjamín", "Sosa", "benja@example.com", "", "Active", "OK", "Prerequisite Conditional"],
  ["40000005", "DNI", "T-0005", "Sofía", "López", "", "", "Freeze", "OK", "Completed"],
];

// ==========================================================
// Acceso a la planilla
// ==========================================================

function ss_() { return SpreadsheetApp.getActiveSpreadsheet(); }

// Cada pestaña se lee una sola vez por pedido. Actividades y Config además se guardan
// 30 s en caché (cambian poco): los cambios del equipo ahí tardan hasta 30 s en verse en la web.
let MEMO = {};
function resetMemo_() { MEMO = {}; }
const CACHED_TABS = ["Actividades", "Config"];

function table_(name) {
  if (MEMO[name]) return MEMO[name];
  const sh = ss_().getSheetByName(name);
  if (!sh) throw new Error("Falta la pestaña " + name + ". Ejecutá setup().");
  const cache = CACHED_TABS.indexOf(name) >= 0 ? CacheService.getScriptCache() : null;
  const hit = cache && cache.get("tab:" + name);
  const values = hit ? JSON.parse(hit) : sh.getDataRange().getValues();
  if (cache && !hit) {
    try { cache.put("tab:" + name, JSON.stringify(values), 30); } catch (err) { /* demasiado grande */ }
  }
  const headers = values.shift().map((h) => String(h).trim());
  const rows = values.map((v, i) => {
    const row = { _row: i + 2 };
    headers.forEach((h, j) => { row[h] = v[j]; });
    return row;
  });
  MEMO[name] = { sh: sh, headers: headers, rows: rows };
  return MEMO[name];
}

// Pestañas donde sólo se agregan filas (Historial, cola de mails): alcanza con leer los títulos.
// Leerlas enteras en cada inscripción se volvía más lento a medida que crecían.
function appendOnly_(name, obj) {
  const key = "titulos:" + name;
  if (!MEMO[key]) {
    const sh = ss_().getSheetByName(name);
    if (!sh) throw new Error("Falta la pestaña " + name + ". Ejecutá setup().");
    MEMO[key] = { sh: sh, headers: sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map((h) => String(h).trim()) };
  }
  append_(MEMO[key], obj);
}

// Después de escribir en Actividades/Config desde el script (setup), la caché queda vieja
function forget_(name) {
  delete MEMO[name];
  delete MEMO["titulos:" + name];
  if (CACHED_TABS.indexOf(name) >= 0) CacheService.getScriptCache().remove("tab:" + name);
}

function setCells_(t, row, changes) {
  Object.keys(changes).forEach((key) => {
    const col = t.headers.indexOf(key);
    if (col < 0) throw new Error("Falta la columna " + key + " en " + t.sh.getName());
    t.sh.getRange(row._row, col + 1).setValue(changes[key]);
    row[key] = changes[key];
  });
}

function append_(t, obj) {
  t.sh.appendRow(t.headers.map((h) => (obj[h] === undefined ? "" : obj[h])));
}

function config_() {
  const cfg = {};
  table_(TAB.CFG).rows.forEach((r) => { cfg[String(r["Clave"]).trim()] = r["Valor"]; });
  return cfg;
}

// ---------- Utilidades ----------

const norm_ = (v) => String(v === undefined || v === null ? "" : v)
  .normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
// Documento (DNI, pasaporte u otro): sólo letras y números, en mayúsculas ("40.123.456" → "40123456")
const dni_ = (v) => String(v === undefined || v === null ? "" : v).toUpperCase().replace(/[^A-Z0-9]/g, "");
const isDoc_ = (doc) => /^[A-Z0-9]{6,12}$/.test(doc) && /\d/.test(doc);
const YES = ["si", "yes", "true", "x", "1", "ok", "completado", "completada", "completo", "aprobado"];
const NO = ["no", "false", "0", "pendiente", "incompleto"];
const isYes_ = (v) => v === true || YES.indexOf(norm_(v)) >= 0;
const isNo_ = (v) => v === false || NO.indexOf(norm_(v)) >= 0;

// ---------- Requisitos ----------
// Valores del 360: "Completed", "Completed ⭐", "Prerequisite Done", "Prerequisite Conditional", "Prerequisite Not Done".
// "Valor requerido" vacío o "Completed" → hay que haberlo aprobado. "Prerequisite Done" → alcanza con estar habilitado.
// También acepta columnas propias con SÍ / NO.
function courseCheck_(value, required) {
  const v = norm_(value);
  if (!v) return "unknown";
  if (v.indexOf("completed") === 0 || isYes_(value)) return "ok";
  if (v.indexOf("prerequisite done") === 0) return norm_(required).indexOf("prerequisite done") === 0 ? "ok" : "no";
  if (v.indexOf("prerequisite not done") === 0 || isNo_(value)) return "no";
  return "unknown"; // "Prerequisite Conditional" u otro valor: lo revisa el equipo
}

// "Columna requisito": "Music_I" · "Programming_II o Music_II" · "Graphic_Design_I y 3D_Modeling_I"
// Los requisitos NO son excluyentes: alcanza con tener aprobado uno de la lista, se separen con " o " o con " y ".
// Devuelve null si no hay requisito, o { modo: "any", cursos: [{ col, header, value, result }] }
function requirementParts_(act, student, headers) {
  const rule = String(act["Columna requisito"] || "").trim();
  if (!rule) return null;
  const cursos = rule.split(/\s+[oy]\s+|[|&,]/i).map((c) => c.trim()).filter(Boolean).map((col) => {
    const header = headers.find((h) => norm_(h) === norm_(col));
    const value = header ? String(student[header] || "").trim() : "";
    return { col: col, header: header, value: value, result: header ? courseCheck_(value, act["Valor requerido"]) : "unknown" };
  });
  // Antes " y " significaba "hacen falta todos": /\s+o\s+|\|/i.test(rule) ? "any" : "all"
  return { modo: "any", cursos: cursos };
}

const datosOk_ = (student) => !student["Datos 360"] || student["Datos 360"] === "OK";

// Devuelve "ok" | "no" | "unknown". Sin datos confiables del 360 → "unknown": nunca se culpa al estudiante.
function requirement_(act, student, headers) {
  const parts = requirementParts_(act, student, headers);
  if (!parts) return "ok";
  if (!datosOk_(student)) return "unknown";
  const results = parts.cursos.map((c) => c.result);
  if (parts.modo === "any") return results.indexOf("ok") >= 0 ? "ok" : results.indexOf("unknown") >= 0 ? "unknown" : "no";
  return results.indexOf("no") >= 0 ? "no" : results.indexOf("unknown") >= 0 ? "unknown" : "ok";
}

// Para el equipo: qué valor tiene cada curso del requisito. Ej. "Robotics_I: Completed · Music_I: Prerequisite Not Done"
function requirementDetail_(act, student, headers) {
  const parts = requirementParts_(act, student, headers);
  if (!parts) return "sin requisito";
  if (student["Datos 360"] && student["Datos 360"] !== "OK") return "sin datos del 360 (" + student["Datos 360"] + ")";
  return parts.cursos.map((c) => c.col + ": " + (!c.header ? "no existe esa columna" : c.value || "vacío")).join(" · ");
}

// Para el equipo: de quién depende el resultado. "ESTUDIANTE: …" = sus cursos figuran sin aprobar.
// "SISTEMA: …" = nos falta información para saberlo.
function requirementCause_(act, student, headers) {
  const parts = requirementParts_(act, student, headers);
  if (!parts) return "Sin requisito";
  const req = requirement_(act, student, headers);
  if (req === "ok") return "Cumple";
  if (req === "no") return "ESTUDIANTE: figura sin aprobar " + parts.cursos.map((c) => c.col).join(" ni ");
  if (!datosOk_(student)) return "SISTEMA: " + student["Datos 360"];
  const missing = parts.cursos.filter((c) => !c.value).map((c) => c.col);
  if (missing.length) return "SISTEMA: no tenemos cargado " + missing.join(" ni ");
  const doubtful = parts.cursos.filter((c) => c.result === "unknown").map((c) => c.col + ": " + c.value);
  return "SISTEMA: revisar a mano (" + doubtful.join(" · ") + ")";
}

// Nombre legible de un curso del 360: "Graphic_Design_I" → "Diseño Gráfico 1"
const COURSE_NAMES = {
  Music: "Música", Programming: "Programación", Robotics: "Robótica", Graphic_Design: "Diseño Gráfico",
  Game_Development: "Videojuegos", "3D_Modeling": "Modelado 3D", Animation: "Animación", Filmmaking: "Cine",
  Photography: "Fotografía", Motion_Graphics: "Motion Graphics", GenAI: "IA generativa", Web_Development: "Desarrollo web",
};
function courseLabel_(col) {
  const m = String(col).match(/^(.*)_(I|II|III|IV)$/);
  if (!m) return String(col).replace(/_/g, " ");
  return (COURSE_NAMES[m[1]] || m[1].replace(/_/g, " ")) + " " + { I: 1, II: 2, III: 3, IV: 4 }[m[2]];
}

// Cursos del requisito para la cartelera: "Music_I o Robotics_I" → ["Nivel 1 de Música", "Nivel 1 de Robótica"]
function requirementLevels_(act) {
  const rule = String(act["Columna requisito"] || "").trim();
  if (!rule) return [];
  return rule.split(/\s+[oy]\s+|[|&,]/i).map((c) => c.trim()).filter(Boolean).map((col) => {
    const m = courseLabel_(col).match(/^(.*) (\d)$/);
    return m ? "Nivel " + m[2] + " de " + m[1] : courseLabel_(col);
  });
}

// Lo que ve el estudiante en la web: sólo los cursos del requisito de ESA actividad (nunca todo su historial).
// Se apaga con Config > "Web: mostrar detalle de requisitos" = NO.
function publicRequirements_(act, student, headers) {
  const show = config_()["Web: mostrar detalle de requisitos"];
  if (show !== undefined && show !== "" && !isYes_(show)) return null;
  const parts = requirementParts_(act, student, headers);
  if (!parts) return null;
  const sinDatos = Boolean(student["Datos 360"] && student["Datos 360"] !== "OK");
  return {
    modo: parts.modo,
    sinHistorial: sinDatos,
    cursos: parts.cursos.map((c) => ({ curso: courseLabel_(c.col), estado: c.result })),
  };
}

// Busca un estudiante por documento sin leer toda la pestaña (con ~2000 filas es bastante más rápido)
function findStudent_(doc) {
  const sh = ss_().getSheetByName(TAB.EST);
  const lastCol = sh.getLastColumn();
  const headers = sh.getRange(1, 1, 1, lastCol).getDisplayValues()[0].map((h) => String(h).trim());
  const col = headers.indexOf("DNI") + 1;
  if (!col || sh.getLastRow() < 2) return null;
  const cell = sh.getRange(2, col, sh.getLastRow() - 1, 1).createTextFinder(doc).matchEntireCell(true).findNext();
  if (!cell) return null;
  const values = sh.getRange(cell.getRow(), 1, 1, lastCol).getDisplayValues()[0];
  const student = { _row: cell.getRow() };
  headers.forEach((h, j) => { student[h] = values[j]; });
  return { student: student, headers: headers };
}

function fill_(text, vars) {
  return String(text).replace(/\{(\w+)\}/g, (m, k) => (vars[k] !== undefined ? vars[k] : m));
}

// ==========================================================
// Cartelera y disponibilidad
// ==========================================================

function availability_(act, solicitudes, cfg) {
  const mine = solicitudes.filter((s) => s["Actividad ID"] === act["ID"]);
  const count = (estados) => mine.filter((s) => estados.indexOf(s["Estado"]) >= 0).length;
  const capacidad = Number(act["Capacidad"]) || 0;
  // Sólo ocupa lugar quien tiene la asistencia confirmada (por la familia, o por el equipo con el mail de Sofía).
  // Mientras tanto se puede seguir pidiendo vacante. Con el cupo lleno de Asistencia confirmada el grupo queda
  // "completo": la web lo muestra así y no acepta más solicitudes. (El equipo igual no puede confirmar más que
  // la capacidad: ver onSheetEdit.) "Lista de espera" en la columna Inscripción sigue abriendo la lista a mano.
  const ocupadas = count([ESTADO.ASISTENCIA]);
  const inscripcion = norm_(act["Inscripción"]);

  let estado = "abierta";
  if (!isYes_(cfg["Inscripción abierta"]) || inscripcion === "cerrada") estado = "cerrada";
  else if (inscripcion === "lista de espera") estado = "espera";
  else if (ocupadas >= capacidad) estado = "completo";

  return {
    estado: estado,
    libres: Math.max(0, capacidad - ocupadas),
    confirmadas: count(CON_VACANTE),
    enEspera: count([ESTADO.ESPERA]),
  };
}

function publicActivities_() {
  const cfg = config_();
  const solicitudes = table_(TAB.SOL).rows;
  return table_(TAB.ACT).rows
    .filter((a) => a["ID"] && isYes_(a["Habilitado"]))
    .map((a) => {
      const disp = availability_(a, solicitudes, cfg);
      return {
        id: a["ID"],
        nombre: a["Actividad"],
        tipo: a["Tipo"],
        grupo: a["Grupo"],
        dias: a["Días"],
        horario: a["Horario"],
        capacidad: Number(a["Capacidad"]) || 0,
        requisito: a["Requisito"] || "",
        cursosRequisito: requirementLevels_(a), // ["Nivel 1 de Música", …]: la web los muestra con ✓
        descripcion: a["Descripción"] || "",
        herramientas: a["Herramientas"] || "",
        imagen: a["Imagen"] || "",
        estado: disp.estado,
        libres: disp.libres,
      };
    });
}

// ==========================================================
// Verificación (en tiempo real y antes de registrar)
// ==========================================================
// La identidad se valida sólo por DNI: el nombre se guarda como lo escribió el estudiante
// (para que el equipo lo vea al lado del "Nombre 360"), pero no se compara.
// Devuelve sólo códigos: nunca datos personales de otra persona.
//   ok            → puede continuar (lugar: "vacante" | "espera")
//   sin_verificar → no se pudo comprobar un requisito: se registra "En validación"
//   dni_invalido | no_encontrado | activa | no_cumple | cerrada | completo | actividad_invalida

function verify_(dni, actividadId) {
  dni = dni_(dni);
  if (!isDoc_(dni)) return { status: "dni_invalido" };

  const found = findStudent_(dni);
  if (!found) return { status: "no_encontrado" };
  const student = found.student;

  const solicitudes = table_(TAB.SOL).rows;
  if (solicitudes.some((s) => dni_(s["DNI"]) === dni && ACTIVOS.indexOf(s["Estado"]) >= 0)) {
    return { status: "activa" };
  }

  if (!actividadId) return { status: "ok", student: student };
  const act = table_(TAB.ACT).rows.find((a) => a["ID"] === actividadId && isYes_(a["Habilitado"]));
  if (!act) return { status: "actividad_invalida" };
  const disp = availability_(act, solicitudes, config_());
  if (disp.estado === "cerrada" || disp.estado === "completo") return { status: disp.estado };

  const result = {
    student: student, act: act, lugar: disp.estado === "espera" ? "espera" : "vacante",
    detalle: requirementDetail_(act, student, found.headers),
    prioridad: priorityText_(requirement_(act, student, found.headers), requirementCause_(act, student, found.headers)),
    requisitos: publicRequirements_(act, student, found.headers),
  };
  const req = requirement_(act, student, found.headers);
  if (req === "ok") return Object.assign(result, { status: "ok" });
  return Object.assign(result, { status: req === "no" ? "no_cumple" : "sin_verificar", motivo: act["Requisito"] });
}

function publicVerify_(r) {
  const out = { status: r.status };
  if (r.lugar && (r.status === "ok" || r.status === "sin_verificar")) out.lugar = r.lugar;
  if (r.motivo) out.motivo = String(r.motivo);
  if (r.requisitos) out.requisitos = r.requisitos;
  return out;
}

// ==========================================================
// Registrar solicitud
// ==========================================================

function register_(data) {
  if (data.confirmado !== true) return { status: "sin_confirmar" };
  if (!String(data.nombre || "").trim()) return { status: "falta_nombre" };

  // Lo que no depende de las demás inscripciones (estudiante, requisitos) se revisa antes de hacer fila:
  // así cada inscripción ocupa la fila muy poco tiempo y entran muchas más por minuto.
  // Sin cumplir el requisito (con datos confirmados del 360) no se registra: la web muestra que elija otro FlashLab.
  // Si faltan datos para saberlo ("sin_verificar"), se registra y lo revisa el equipo.
  const r = verify_(data.dni, data.actividad);
  if (["ok", "sin_verificar"].indexOf(r.status) < 0) return publicVerify_(r);

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return { status: "ocupado" };
  let saved = null;
  try {
    // De a uno, sólo lo que depende de las demás: solicitud activa y cupo, con Solicitudes releída.
    // Evita duplicados y que dos personas tomen la última vacante.
    forget_(TAB.SOL);
    const sol = table_(TAB.SOL);
    const doc = dni_(data.dni);
    if (sol.rows.some((s) => dni_(s["DNI"]) === doc && ACTIVOS.indexOf(s["Estado"]) >= 0)) return { status: "activa" };
    const disp = availability_(r.act, sol.rows, config_());
    if (disp.estado === "cerrada" || disp.estado === "completo") return { status: disp.estado };

    const estado = r.status === "sin_verificar" ? ESTADO.VALIDACION
      : disp.estado === "espera" ? ESTADO.ESPERA : ESTADO.PENDIENTE;
    const validacion = { ok: "Requisitos OK", sin_verificar: "Faltan datos en el sistema", no_cumple: "No cumple requisitos" }[r.status];
    const id = "S-" + Utilities.formatDate(new Date(), "America/Argentina/Buenos_Aires", "yyMMdd") + "-" +
      Utilities.getUuid().slice(0, 6).toUpperCase();
    const row = {
      "ID": id,
      "Fecha": new Date(),
      "DNI": dni_(data.dni),
      "TUMO ID": r.student["TUMO ID"],
      "Nombre ingresado": String(data.nombre).trim(),
      "Nombre 360": r.student["Nombre"] + " " + r.student["Apellido"],
      "Email": [r.student["Email"], r.student["Email 2"]].map((m) => String(m || "").trim()).filter(Boolean).join(", "),
      "Actividad ID": r.act["ID"],
      "Actividad": r.act["Actividad"],
      "Grupo": r.act["Grupo"],
      "Estado": estado,
      "Prioridad": r.prioridad,
      "Validación": "Identidad OK · " + validacion + " (" + r.detalle + ")",
      "Motivo": r.status === "sin_verificar" ? "Verificar a mano: " + (r.motivo || "requisito")
        : r.status === "no_cumple" ? "Prioridad baja, no cumple: " + (r.motivo || "requisito") : "",
      "Token": Utilities.getUuid(),
      "Actualizado": new Date(),
    };
    append_(sol, row);
    row._row = sol.sh.getLastRow(); // con el lock tomado, es la fila recién agregada (para "Estado del mail")
    saved = { row: row, act: r.act, cumple: r.status === "ok" };
  } finally {
    lock.releaseLock();
  }
  // Con la fila ya libre: Historial y el mail (va a la cola y sale en menos de un minuto)
  try { log_(saved.row, "", saved.row["Estado"], "Solicitud recibida desde la web"); } catch (err) { console.error(err); }
  try { sendTemplate_("RECEPCION", saved.row, saved.act); } catch (err) { console.error(err); }
  const estado = saved.row["Estado"];
  return { status: "ok", estado: estado, mensaje: ESTADO_PUBLICO[estado], cumple: saved.cumple, confirmaEquipo: teamMail_(saved.row, config_()) };
}

// Menú FlashLabs: vuelve a evaluar las solicitudes activas con los datos actuales de Estudiantes.
// Sólo cambia Prioridad, Validación y Motivo. No cambia el Estado ni manda mails.
function recalcPriorities() {
  resetMemo_();
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return { status: "ocupado" };
  try {
    const sol = table_(TAB.SOL);
    const est = table_(TAB.EST);
    const acts = table_(TAB.ACT).rows;
    const students = {};
    est.rows.forEach((s) => { students[dni_(s["DNI"])] = s; });
    const count = { revisadas: 0, cambiadas: 0, a1: 0, a2: 0, a3: 0 };
    sol.rows.filter((s) => ACTIVOS.indexOf(s["Estado"]) >= 0).forEach((s) => {
      const act = acts.find((a) => a["ID"] === s["Actividad ID"]);
      if (!act) return;
      count.revisadas++;
      const student = students[dni_(s["DNI"])];
      const req = student ? requirement_(act, student, est.headers) : "unknown";
      const causa = student ? requirementCause_(act, student, est.headers) : "SISTEMA: el documento no está en Estudiantes";
      const prioridad = priorityText_(req, causa);
      if (s["Prioridad"] === prioridad) return;
      const detalle = student ? requirementDetail_(act, student, est.headers) : "sin datos";
      const validacion = { ok: "Requisitos OK", unknown: "Faltan datos en el sistema", no: "No cumple requisitos" }[req];
      const before = s["Prioridad"];
      setCells_(sol, s, {
        "Prioridad": prioridad,
        "Validación": "Identidad OK · " + validacion + " (" + detalle + ")",
        "Motivo": req === "unknown" ? "Verificar a mano: " + (act["Requisito"] || "requisito")
          : req === "no" ? "Prioridad baja, no cumple: " + (act["Requisito"] || "requisito") : "",
      });
      count.cambiadas++;
      count["a" + prioridad.charAt(0)]++;
      log_(s, s["Estado"], s["Estado"], "Prioridad recalculada: " + (before || "vacía") + " → " + prioridad);
    });
    return Object.assign({ status: "ok" }, count);
  } finally {
    lock.releaseLock();
  }
}

function recalcPrioritiesNow() {
  const r = recalcPriorities();
  const text = r.status !== "ok" ? "El sistema está ocupado. Probá de nuevo en un minuto."
    : "Solicitudes activas revisadas: " + r.revisadas + "\nCambiaron de prioridad: " + r.cambiadas +
      "\n→ 1 · Cumple: " + r.a1 + "\n→ 2 · SISTEMA: " + r.a2 + "\n→ 3 · ESTUDIANTE: " + r.a3 +
      "\n\nEl Estado de las solicitudes no cambió y no se mandaron mails. Cada cambio de prioridad quedó en Historial.";
  try { SpreadsheetApp.getUi().alert(text); } catch (err) { console.log(text); }
}

// actividad (opcional): la web la manda después de un error al inscribirse, para saber si la solicitud
// igual quedó guardada. Sólo se responde sí o no: nunca a qué actividad está anotado ese documento.
function publicStatus_(dni, actividad) {
  dni = dni_(dni);
  const mine = table_(TAB.SOL).rows.filter((s) => dni_(s["DNI"]) === dni);
  const active = mine.filter((s) => ACTIVOS.indexOf(s["Estado"]) >= 0).pop();
  const last = active || mine.pop();
  if (!last) return { status: "no_encontrado" };
  const out = { status: "ok", estado: last["Estado"], mensaje: ESTADO_PUBLICO[last["Estado"]] || last["Estado"] };
  if (actividad) out.mismaActividad = Boolean(active) && active["Actividad ID"] === String(actividad);
  // Sólo con la asistencia confirmada, y sólo el primer nombre: cualquiera que tenga el documento ve esta respuesta
  if (last["Estado"] === ESTADO.ASISTENCIA) {
    const act = table_(TAB.ACT).rows.find((a) => a["ID"] === last["Actividad ID"]);
    out.detalle = {
      nombre: String(last["Nombre 360"] || last["Nombre ingresado"]).split(" ")[0],
      actividad: last["Actividad"],
      dias: act ? fullDays_(withoutExtraDay_(act["Días"])) : "",
      horario: act ? act["Horario"] : "",
    };
  }
  return out;
}

// ==========================================================
// API web (la llama /api/inscripcion en Vercel)
// ==========================================================

function authorized_(key) {
  const secret = PropertiesService.getScriptProperties().getProperty("API_SECRET");
  return secret && key === secret;
}

function doGet(e) {
  resetMemo_();
  const p = e.parameter || {};
  if (!authorized_(p.key)) return json_({ status: "no_autorizado" });
  try {
    if (p.action === "actividades") return json_({ status: "ok", actividades: publicActivities_() });
    if (p.action === "verificar") return json_(publicVerify_(verify_(p.dni, p.actividad)));
    if (p.action === "estado") return json_(publicStatus_(p.dni, p.actividad));
    if (p.action === "invitacion") return json_(publicInvite_(p.token));
    return json_({ status: "accion_invalida" });
  } catch (err) {
    console.error(err);
    return json_({ status: "error" });
  }
}

function doPost(e) {
  resetMemo_();
  try {
    const data = JSON.parse(e.postData.contents);
    if (!authorized_(data.key)) return json_({ status: "no_autorizado" });
    if (data.action === "solicitud") return json_(register_(data));
    if (data.action === "confirmar") return json_(confirmAttendance_(data.token));
    return json_({ status: "accion_invalida" });
  } catch (err) {
    console.error(err);
    return json_({ status: "error" });
  }
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

// ==========================================================
// Cambios del equipo en la planilla (trigger "Al editar" instalable)
// ==========================================================

function onSheetEdit(e) {
  resetMemo_();
  const sh = e.range.getSheet();
  if (sh.getName() !== TAB.SOL) return;
  const sol = table_(TAB.SOL);
  const col = sol.headers.indexOf("Estado") + 1;
  if (e.range.getColumn() > col || e.range.getLastColumn() < col) return;

  const acts = table_(TAB.ACT).rows;
  for (let r = e.range.getRow(); r <= e.range.getLastRow(); r++) {
    const row = sol.rows.find((x) => x._row === r);
    if (!row) continue;
    const before = e.range.getNumRows() === 1 ? (e.oldValue || "") : "?";
    const after = row["Estado"];
    if (after === before) continue;

    if (ESTADOS.indexOf(after) < 0) {
      setCells_(sol, row, { "Estado": before === "?" ? ESTADO.PENDIENTE : before });
      ss_().toast("\"" + after + "\" no es un estado válido.", "FlashLabs", 6);
      continue;
    }

    const act = acts.find((a) => a["ID"] === row["Actividad ID"]);
    if (CON_VACANTE.indexOf(after) >= 0 && act) {
      const confirmadas = sol.rows.filter((s) => s._row !== r && s["Actividad ID"] === act["ID"] &&
        CON_VACANTE.indexOf(s["Estado"]) >= 0).length;
      if (confirmadas >= (Number(act["Capacidad"]) || 0)) {
        const back = before && before !== "?" ? before : ESTADO.PENDIENTE;
        setCells_(sol, row, { "Estado": back });
        ss_().toast("Capacidad completa en " + act["Actividad"] + " " + act["Grupo"] + ". No se confirmó.", "FlashLabs", 8);
        log_(row, after, back, "Rechazado: capacidad completa");
        continue;
      }
    }

    const changes = { "Actualizado": new Date() };
    let detalle = "Cambio manual";
    // Con mail del equipo no sale el mail de confirmación: la asistencia queda confirmada por el equipo
    const byTeam = after === ESTADO.CONFIRMADA && teamMail_(row, config_());
    if (byTeam || after === ESTADO.ASISTENCIA) {
      changes["Estado"] = ESTADO.ASISTENCIA;
      changes[CONFIRM_COL] = CONFIRMO;
      changes[TIEMPO_COL] = "Confirmó el equipo";
      detalle = "Cambio manual · asistencia confirmada por el equipo";
    } else if (after === ESTADO.CONFIRMADA) {
      // Sale el mail con el botón y empieza a correr el plazo
      changes[CONFIRM_COL] = NO_CONFIRMO;
      changes[VENCE_COL] = new Date(Date.now() + plazoDias_(config_()) * DAY_MS);
      changes[TIEMPO_COL] = elapsedText_(0, plazoDias_(config_()));
    }
    setCells_(sol, row, changes);
    log_(row, before, changes["Estado"] || after, detalle);
    const template = { [ESTADO.CONFIRMADA]: "CONFIRMADA", [ESTADO.ESPERA]: "ESPERA", [ESTADO.CANCELADA]: "CANCELADA", [ESTADO.NO_ELEGIBLE]: "NO_ELEGIBLE" }[after];
    if (template) sendTemplate_(template, row, act);
  }
}

// ==========================================================
// Historial y mails
// ==========================================================

function log_(row, before, after, detail) {
  let user = "web";
  try { user = Session.getActiveUser().getEmail() || "web"; } catch (err) { /* sin permiso */ }
  appendOnly_(TAB.HIS, {
    "Fecha": new Date(), "Usuario": user, "Solicitud": row["ID"], "DNI": row["DNI"],
    "Antes": before, "Después": after, "Detalle": detail,
  });
}

// "Jue 10, … y Jue 17 de diciembre (Vie 18: cierre y recuperatorio)" → "Jue 10, … y Jue 17 de diciembre"
// Para volver a mandar el día de cierre en los mails: usar act["Días"] directo en sendTemplate_.
function withoutExtraDay_(dias) {
  return String(dias || "").replace(/\s*\([^)]*\)/g, "").trim();
}

// Días con el nombre completo, para los mails: "Jue 10, Vie 11, Mar 15 y Jue 17 de diciembre"
// → "Jueves 10, viernes 11, martes 15 y jueves 17 de diciembre"
const DIAS_COMPLETOS = { lun: "lunes", mar: "martes", mie: "miércoles", jue: "jueves", vie: "viernes", sab: "sábado", dom: "domingo" };
function fullDays_(dias) {
  const t = String(dias || "").replace(/\b(lun|mar|mi[eé]|jue|vie|s[aá]b|dom)[a-záéíóú]*\.?(?=\s+\d)/gi,
    (m, d) => DIAS_COMPLETOS[norm_(d)]);
  return t.charAt(0).toUpperCase() + t.slice(1);
}

// Estudiantes con un mail del equipo en lugar del suyo: el equipo se ocupa de confirmarlos uno por uno
function teamMail_(row, cfg) {
  const list = (v) => String(v || "").toLowerCase().split(",").map((m) => m.trim()).filter(Boolean);
  const team = list(cfg["Mail del equipo: sólo aviso de recepción"]);
  return list(row["Email"]).some((m) => team.indexOf(m) >= 0);
}

// ---------- Columna "Estado del mail" de Solicitudes ----------
// Dice qué pasó con el último mail automático de cada solicitud: ✓ enviado, ⏳ en cola, ✗ no salió, — no corresponde.
// "Enviado" = Google lo aceptó para mandar. Si después rebota, el aviso de rebote llega a la casilla que envía.
const MAIL_COL = "Estado del mail";
const MAIL_LABEL = { RECEPCION: "Recepción", CONFIRMADA: "Confirmación", ESPERA: "Lista de espera", CANCELADA: "Cancelación", NO_ELEGIBLE: "No elegible" };
const nowText_ = () => Utilities.formatDate(new Date(), "America/Argentina/Buenos_Aires", "dd/MM HH:mm");

function setMailStatus_(row, text) {
  const sol = table_(TAB.SOL);
  if (!row || !row._row || sol.headers.indexOf(MAIL_COL) < 0) return;
  const changes = {};
  changes[MAIL_COL] = text;
  try { setCells_(sol, row, changes); } catch (err) { console.error(err); }
}

function sendTemplate_(key, row, act) {
  const label = MAIL_LABEL[key] || key;
  const msg = table_(TAB.MSG).rows.find((m) => m["Clave"] === key);
  if (!msg) {
    setMailStatus_(row, "✗ " + label + ": falta su texto en Mensajes");
    return;
  }
  const cfg = config_();
  if (key !== "RECEPCION" && teamMail_(row, cfg)) {
    log_(row, row["Estado"], row["Estado"], "Mail " + key + " no enviado: mail del equipo, lo gestiona el equipo");
    setMailStatus_(row, "— " + label + ": no se manda (mail del equipo)");
    return;
  }
  const testTo = String(cfg["Modo prueba: enviar todos los mails a"] || "").trim();
  const to = testTo || String(row["Email"] || "").trim();
  if (!to) {
    log_(row, row["Estado"], row["Estado"], "Mail " + key + " no enviado: el estudiante no tiene email");
    setMailStatus_(row, "✗ " + label + ": el estudiante no tiene mail");
    return;
  }
  const vars = {
    nombre: String(row["Nombre 360"] || row["Nombre ingresado"]).split(" ")[0],
    actividad: row["Actividad"],
    grupo: row["Grupo"],
    // Sin lo que va entre paréntesis ("(Vie 18: cierre y recuperatorio)"), igual que en la web
    dias: act ? fullDays_(withoutExtraDay_(act["Días"])) : "",
    horario: act ? act["Horario"] : "",
    contacto: cfg["Contacto"] || "TUMO Barracas",
  };
  const subject = (testTo ? "[PRUEBA → " + row["Email"] + "] " : "") + fill_(withoutGroup_(msg["Asunto"]), vars);
  const text = fill_(withoutGroup_(msg["Cuerpo"]), vars);
  const mail = { to: to, subject: subject, body: text, name: "TUMO Barracas" };
  if (text.indexOf("{boton}") >= 0) {
    const url = confirmUrl_(row, cfg);
    mail.body = text.replace(/\{boton\}/g, url ? "Confirmar: " + url : "");
    mail.htmlBody = textToHtml_(text, url);
  }
  queueMail_(mail, row, key);
  setMailStatus_(row, "⏳ " + label + " en cola: sale en menos de un minuto");
}

// ---------- Envío con cola ----------
// Todos los mails pasan por la pestaña "Mails pendientes" y los manda retryMails, que corre cada minuto.
// Así nadie espera a que salga un mail (ni la familia en la web ni el equipo en la planilla), y con
// mucho tráfico los envíos no se pisan. Google limita los mails por día (cuenta de TUMO/Workspace: ~1500):
// sin cuota, quedan en la cola y salen al día siguiente.

const recipients_ = (to) => String(to || "").split(",").filter((m) => m.trim()).length;

function queueMail_(mail, row, key) {
  appendOnly_(TAB.COLA, {
    "Fecha": new Date(), "Solicitud": row["ID"], "Tipo": key, "Para": mail.to, "Asunto": mail.subject,
    "Intentos": 0, "Mail": JSON.stringify(mail),
  });
}

// Trigger cada minuto (lo crea setup). También se puede correr a mano desde el menú.
function retryMails() {
  resetMemo_();
  const lock = LockService.getDocumentLock(); // otro lock: no frena las inscripciones de la web
  if (!lock.tryLock(1000)) return { enviados: 0, pendientes: -1 };
  const started = Date.now();
  try {
    const cola = table_(TAB.COLA);
    const pending = cola.rows.filter((m) => !m["Enviado"] && m["Mail"]);
    const solicitud = (m) => table_(TAB.SOL).rows.find((s) => s["ID"] === m["Solicitud"]);
    let sent = 0;
    for (let i = 0; i < pending.length; i++) {
      if (Date.now() - started > 4 * 60 * 1000) break; // Google corta a los 6 min: el resto, en la próxima vuelta
      const m = pending[i];
      const mail = JSON.parse(m["Mail"]);
      const label = MAIL_LABEL[m["Tipo"]] || "Mail";
      if (MailApp.getRemainingDailyQuota() < recipients_(mail.to)) {
        const s = solicitud(m);
        if (s && String(s[MAIL_COL]).indexOf("sin cuota") < 0) setMailStatus_(s, "⏳ " + label + " en cola: sin cuota de mails por hoy");
        continue; // mañana sigue
      }
      try {
        MailApp.sendEmail(mail);
        setCells_(cola, m, { "Enviado": new Date() });
        setMailStatus_(solicitud(m), "✓ " + label + " enviado " + nowText_() +
          (String(mail.subject).indexOf("[PRUEBA") === 0 ? " (modo prueba)" : ""));
        sent++;
      } catch (err) {
        const intentos = (Number(m["Intentos"]) || 0) + 1;
        setCells_(cola, m, { "Intentos": intentos, "Último error": String(err && err.message || err) });
        setMailStatus_(solicitud(m), intentos >= 5
          ? "✗ " + label + ": no salió después de " + intentos + " intentos, ver Mails pendientes"
          : "⏳ " + label + ": falló el envío (intento " + intentos + "), se reintenta solo");
      }
    }
    return { enviados: sent, pendientes: pending.length - sent };
  } finally {
    lock.releaseLock();
  }
}

// Menú FlashLabs > Mails: cuota y cola
function showMailQuota() {
  resetMemo_();
  const pendientes = table_(TAB.COLA).rows.filter((m) => !m["Enviado"] && m["Mail"]).length;
  const text = "Mails que se pueden mandar hoy (destinatarios): " + MailApp.getRemainingDailyQuota() +
    "\nMails en cola (Mails pendientes): " + pendientes +
    "\n\nLa cola se manda sola cada minuto. Para mandarla ahora: FlashLabs > Reintentar mails pendientes.";
  try { SpreadsheetApp.getUi().alert(text); } catch (err) { console.log(text); }
}

function retryMailsNow() {
  const r = retryMails();
  const text = r.pendientes < 0 ? "Ya se están reintentando. Probá en un minuto."
    : "Enviados: " + r.enviados + ". Siguen en cola: " + r.pendientes + (r.pendientes ? " (sin cuota por hoy o con error: ver la pestaña)." : ".");
  try { SpreadsheetApp.getUi().alert(text); } catch (err) { console.log(text); }
}

// Link del botón "Confirmar": la web (confirmar.html) con el token de la solicitud (no se puede adivinar)
function confirmUrl_(row, cfg) {
  const token = String(row["Token"] || "").trim();
  if (!token) return "";
  const site = String(cfg["URL del sitio"] || "https://tumobarracas.vercel.app").trim().replace(/\/+$/, "");
  return site + "/confirmar.html?t=" + encodeURIComponent(token);
}

// El texto del mail como HTML (mismo contenido), con {boton} como botón azul
function textToHtml_(text, url) {
  const esc = (v) => String(v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const button = url
    ? '<a href="' + esc(url) + '" style="display:inline-block;padding:14px 32px;border-radius:999px;background:#2730e7;' +
      'color:#ffffff;font-weight:800;font-size:16px;text-decoration:none;">CONFIRMAR</a>'
    : "";
  const html = esc(text).split("\n").join("<br>")
    .replace(/(<br>)?\{boton\}(<br>)?/g, '<div style="margin:18px 0;">' + button + "</div>");
  return '<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#111;">' + html + "</div>";
}

// Agrega el párrafo del botón a un texto viejo del mail CONFIRMADA (antes del saludo final)
function withConfirmButton_(cuerpo) {
  const t = String(cuerpo || "");
  const ends = ["Es importante asistir", "¡Te esperamos!", "TUMO Barracas"].map((k) => t.indexOf(k)).filter((i) => i >= 0);
  const at = ends.length ? Math.min.apply(null, ends) : t.length;
  return t.slice(0, at).replace(/\s*$/, "\n\n") + CONFIRM_TEXT + "\n\n" + t.slice(at).replace(/^\s*/, "");
}

// ==========================================================
// Confirmación de asistencia (botón "Confirmar" del mail → confirmar.html → /api/inscripcion)
// ==========================================================

const plazoDias_ = (cfg) => Number(cfg[PLAZO_KEY]) || 5;

// Días desde que el equipo confirmó. "Vence invitación" guarda la fecha límite.
function elapsedDays_(row, plazo) {
  const vence = new Date(row[VENCE_COL]).getTime();
  return isNaN(vence) ? null : Math.max(0, Math.floor((Date.now() - vence) / DAY_MS + plazo));
}

function elapsedText_(dias, plazo) {
  if (dias >= plazo) return VENCIDO + " (" + dias + " días)";
  return dias === 0 ? "Hoy" : dias === 1 ? "1 día" : dias + " días";
}

// Trigger cada hora (lo crea setup): cuenta los días de quienes todavía no confirmaron.
// Al vencer el plazo sólo lo muestra: la vacante y el Estado no cambian hasta que el equipo decida.
function updateDeadlines() {
  resetMemo_();
  const sol = table_(TAB.SOL);
  const plazo = plazoDias_(config_());
  const count = { revisadas: 0, vencidas: 0 };
  sol.rows.filter((s) => s["Estado"] === ESTADO.CONFIRMADA && s[VENCE_COL]).forEach((s) => {
    const dias = elapsedDays_(s, plazo);
    if (dias === null) return;
    count.revisadas++;
    if (dias >= plazo) count.vencidas++;
    const text = elapsedText_(dias, plazo);
    if (text === s[TIEMPO_COL]) return;
    const justExpired = dias >= plazo && String(s[TIEMPO_COL]).indexOf(VENCIDO) !== 0;
    const changes = {};
    changes[TIEMPO_COL] = text;
    setCells_(sol, s, changes);
    if (justExpired) log_(s, s["Estado"], s["Estado"], "Plazo vencido: la familia no confirmó en " + plazo + " días");
  });
  return count;
}

// Busca la fila del token sin leer toda la pestaña Solicitudes (con muchas filas, leerla entera tarda segundos)
function byToken_(token) {
  token = String(token || "").trim();
  if (!/^[0-9a-f-]{36}$/i.test(token)) return null;
  const sh = ss_().getSheetByName(TAB.SOL);
  const lastCol = sh.getLastColumn();
  const headers = sh.getRange(1, 1, 1, lastCol).getValues()[0].map((h) => String(h).trim());
  const col = headers.indexOf("Token") + 1;
  if (!col || sh.getLastRow() < 2) return null;
  const cell = sh.getRange(2, col, sh.getLastRow() - 1, 1).createTextFinder(token).matchEntireCell(true).findNext();
  if (!cell) return null;
  const values = sh.getRange(cell.getRow(), 1, 1, lastCol).getValues()[0];
  const row = { _row: cell.getRow() };
  headers.forEach((h, j) => { row[h] = values[j]; });
  return { sol: { sh: sh, headers: headers, rows: [row] }, row: row };
}

// Lo que muestra confirmar.html antes de tocar "Confirmar" (sin documento ni mail)
function publicInvite_(token) {
  const found = byToken_(token);
  if (!found) return { status: "no_encontrado" };
  const row = found.row;
  const act = table_(TAB.ACT).rows.find((a) => a["ID"] === row["Actividad ID"]);
  return {
    status: "ok",
    nombre: String(row["Nombre 360"] || row["Nombre ingresado"]).split(" ")[0],
    actividad: row["Actividad"],
    dias: act ? withoutExtraDay_(act["Días"]) : "",
    horario: act ? act["Horario"] : "",
    confirmado: row["Estado"] === ESTADO.ASISTENCIA,
    puede: row["Estado"] === ESTADO.CONFIRMADA,
  };
}

function confirmAttendance_(token) {
  // Sin el lock de las inscripciones: confirmar sólo toca la fila de esa solicitud, así que no hace falta
  // esperar a que terminen las inscripciones de otras familias (antes, con mucha gente, se pasaba del tiempo).
  let row = null;
  try {
    const found = byToken_(token);
    if (!found) return { status: "no_encontrado" };
    row = found.row;
    if (row["Estado"] === ESTADO.ASISTENCIA) return { status: "ok", ya: true };
    if (row["Estado"] !== ESTADO.CONFIRMADA) return { status: "no_disponible" };
    // Primero lo importante: el Estado. Si después falla una columna de ayuda (validación, protección,
    // columna renombrada), la asistencia igual queda confirmada y el problema queda anotado en Historial.
    setCells_(found.sol, row, { "Estado": ESTADO.ASISTENCIA });
    const dias = elapsedDays_(row, plazoDias_(config_()));
    const extra = { "Actualizado": new Date() };
    extra[CONFIRM_COL] = CONFIRMO;
    extra[TIEMPO_COL] = dias === null ? "Confirmó" : dias === 0 ? "Confirmó el mismo día"
      : "Confirmó a " + (dias === 1 ? "1 día" : "los " + dias + " días");
    let aviso = "";
    Object.keys(extra).forEach((k) => {
      try { setCells_(found.sol, row, { [k]: extra[k] }); } catch (err) { aviso += " · No se pudo escribir " + k + ": " + err.message; }
    });
    try {
      log_(row, ESTADO.CONFIRMADA, ESTADO.ASISTENCIA, "Asistencia confirmada por el interesado (botón del mail)" + aviso);
    } catch (err) { console.error("confirmar: Historial", err); }
    return { status: "ok", ya: false };
  } catch (err) {
    // Queda a la vista del equipo en Historial (y en Ejecuciones de Apps Script) para saber qué pasó
    console.error("confirmar", err);
    try { if (row) log_(row, row["Estado"], row["Estado"], "ERROR al confirmar desde el mail: " + err.message); } catch (e2) { /* nada más que hacer */ }
    return { status: "error" };
  }
}

// ==========================================================
// Configuración inicial
// ==========================================================

function onOpen() {
  SpreadsheetApp.getUi().createMenu("FlashLabs")
    .addItem("Sincronizar estudiantes ahora", "syncStudents")
    .addItem("Recalcular prioridades", "recalcPrioritiesNow")
    .addItem("Revisar un documento…", "diagnoseStudent")
    .addItem("Actualizar descripciones y requisitos", "applyCatalog")
    .addItem("Mails: cuota y cola", "showMailQuota")
    .addItem("Reintentar mails pendientes", "retryMailsNow")
    .addItem("Diagnóstico de velocidad", "diagnoseSpeed")
    .addSeparator()
    .addItem("Configurar / reparar planilla", "setup")
    .addItem("Ver clave de la API", "showSecret")
    .addToUi();
}

function setup() {
  resetMemo_();
  const ss = ss_();
  Object.keys(HEADERS).forEach((name) => ensureTab_(name, HEADERS[name]));
  Object.keys(TAB).forEach((k) => forget_(TAB[k]));

  if (table_(TAB.CFG).rows.length === 0) {
    const sh = ss.getSheetByName(TAB.CFG);
    SEED_CONFIG.forEach((r) => sh.appendRow(r));
    // Mientras se prueba, todos los mails van al dueño de la planilla
    sh.getRange(4, 2).setValue(Session.getEffectiveUser().getEmail());
    forget_(TAB.CFG);
  } else {
    // Planillas ya instaladas: agrega las claves nuevas sin tocar las existentes
    const existing = table_(TAB.CFG).rows.map((r) => String(r["Clave"]).trim());
    const sh = ss.getSheetByName(TAB.CFG);
    // El plazo viejo (en horas) no se usaba: esa fila pasa a ser el plazo de confirmación
    const viejo = table_(TAB.CFG).rows.find((r) => String(r["Clave"]).trim() === "Plazo invitación (horas)");
    if (viejo) sh.deleteRow(viejo._row);
    SEED_CONFIG.filter((r) => existing.indexOf(r[0]) < 0).forEach((r) => sh.appendRow(r));
    forget_(TAB.CFG);
  }
  if (table_(TAB.MSG).rows.length === 0) {
    const sh = ss.getSheetByName(TAB.MSG);
    SEED_MENSAJES.forEach((r) => sh.appendRow(r));
    forget_(TAB.MSG);
  } else {
    // Planillas ya instaladas: saca el grupo de los textos (ver withoutGroup_)
    const msgs = table_(TAB.MSG);
    const sh = ss.getSheetByName(TAB.MSG);
    ["Asunto", "Cuerpo"].forEach((col) => {
      const c = msgs.headers.indexOf(col) + 1;
      msgs.rows.forEach((m) => {
        const fixed = withoutGroup_(m[col]);
        if (c && fixed !== String(m[col] || "")) sh.getRange(m._row, c).setValue(fixed);
      });
    });
    // El mail CONFIRMADA lleva el botón "Confirmar": si el texto no tiene {boton}, se agrega antes del saludo final
    const conf = msgs.rows.find((m) => m["Clave"] === "CONFIRMADA");
    const cuerpoCol = msgs.headers.indexOf("Cuerpo") + 1;
    if (conf && cuerpoCol && String(conf["Cuerpo"]).indexOf("{boton}") < 0) {
      sh.getRange(conf._row, cuerpoCol).setValue(withConfirmButton_(conf["Cuerpo"]));
    }
    forget_(TAB.MSG);
  }
  if (table_(TAB.ACT).rows.length === 0) {
    const act = table_(TAB.ACT);
    const cap = Number(config_()["Capacidad por grupo"]) || 20;
    SEED_ACTIVIDADES.forEach((a) => {
      const base = { "Actividad": a[1], "Tipo": "FlashLab", "Inscripción": "Abierta", "Días": DIAS_DICIEMBRE, "Capacidad": cap, "Docentes": a[2] };
      append_(act, Object.assign({}, base, { "ID": a[0] + "-a", "Grupo": "A", "Habilitado": "SÍ", "Horario": a[3] }));
      if (a[4]) append_(act, Object.assign({}, base, { "ID": a[0] + "-b", "Grupo": "B", "Habilitado": "NO", "Horario": a[4] }));
    });
    forget_(TAB.ACT);
    applyCatalog_();
  }
  if (table_(TAB.EST).rows.length === 0) {
    const sh = ss.getSheetByName(TAB.EST);
    sh.getRange(1, STUDENT_BASE.length + 1).setValue("Programming_I");
    SEED_ESTUDIANTES_PRUEBA.forEach((r) => sh.appendRow(r));
  }
  Object.keys(TAB).forEach((k) => forget_(TAB[k]));

  formatTabs_();
  // Después de formatTabs_: la lista de Estado ya tiene los estados nuevos
  SpreadsheetApp.flush();
  migrateStates_();
  buildSummary_();
  buildStatus_();

  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty("API_SECRET")) props.setProperty("API_SECRET", Utilities.getUuid().replace(/-/g, ""));

  ScriptApp.getProjectTriggers()
    .filter((t) => ["onSheetEdit", "syncStudents", "retryMails", "updateDeadlines"].indexOf(t.getHandlerFunction()) >= 0)
    .forEach((t) => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger("onSheetEdit").forSpreadsheet(ss).onEdit().create();
  ScriptApp.newTrigger("syncStudents").timeBased().everyDays(1).atHour(3).create(); // todas las noches
  ScriptApp.newTrigger("retryMails").timeBased().everyMinutes(1).create(); // manda los mails de la cola
  ScriptApp.newTrigger("updateDeadlines").timeBased().everyHours(1).create(); // días transcurridos para confirmar
  updateDeadlines();

  showSecret();
}

// ==========================================================
// Sincronización de estudiantes (inscripciones "back" + 360)
// ==========================================================
// El documento sale de "back" (es lo que identifica al estudiante). El TUMO ID de esa fila se
// busca en el 360 sólo para traer el estado y los cursos (para los requisitos).
// Copia únicamente las columnas que usa el sistema: nada de direcciones, fechas de nacimiento
// ni datos de los adultos. Las filas de "Estudiantes manuales" se suman (y ganan si se repite el documento).

const DATOS_360 = { OK: "OK", SIN_ID: "Sin TUMO ID en back", NO_360: "TUMO ID no está en el 360" };

// Pestaña única "360 y Back combinados": una fila por estudiante. Estado: OK (verde) o REVISAR (rojo).
// Puede inscribirse todo el que tenga DNI; las filas sin DNI se ignoran al sincronizar.
// Los cursos sólo se toman de las filas con un TUMO ID verificado (columna Motivo).
const COMBINADA_VERIFICADA = ["TUMO ID COINCIDE", "TUMO ID ENCONTRADO", "COINCIDENCIA PARCIAL"];

function readCombined_(source, tabName) {
  const sheet = source.getSheetByName(tabName);
  if (!sheet) throw new Error("No encuentro la pestaña \"" + tabName + "\" (revisá el nombre en Config).");
  const rows = sheet.getDataRange().getDisplayValues();
  const headers = rows.shift().map((h) => String(h).trim());
  const col = (name) => {
    const i = headers.indexOf(name);
    if (i < 0) throw new Error("A la pestaña \"" + tabName + "\" le falta la columna " + name + ".");
    return i;
  };
  const C = {
    motivo: col("Motivo"), doc: col("DNI"), tipo: col("Tipo doc"), ape: col("Apellido"), nom: col("Nombre"),
    mail: col("Correo electrónico"), mail2: col("Correo alternativo"), back: col("TUMO ID back"), id360: col("TUMO ID 360"),
  };
  const record = (r) => {
    const tumo = String(r[C.id360] || r[C.back] || "").replace(/\D/g, "");
    return {
      doc: dni_(r[C.doc]), tipo: r[C.tipo], tumo: tumo, nombre: r[C.nom], apellido: r[C.ape],
      mail: r[C.mail], mail2: r[C.mail2] === r[C.mail] ? "" : r[C.mail2],
      p360: COMBINADA_VERIFICADA.indexOf(r[C.motivo]) >= 0 ? r : null,
      // Sólo con TUMO ID confirmado sus cursos valen para decidir; si no, "Datos 360" dice qué falta
      datos: r[C.motivo] === "TUMO ID COINCIDE" || r[C.motivo] === "TUMO ID ENCONTRADO" ? DATOS_360.OK : r[C.motivo],
    };
  };
  return {
    backRows: rows, record: record,
    courses: headers.map((h, i) => ({ name: h, i: i })).filter((c) => /_(I|II|III|IV)$/.test(c.name)),
    statusCol: col("Status 360"), letters: { doc: "DNI", tumo: "TUMO ID 360" }, by360: {},
  };
}

// Lee la planilla de origen. Se usan valores mostrados (los TUMO ID de 16 dígitos pierden precisión como número).
function readSource_(cfg) {
  const sourceId = String(cfg["Origen estudiantes: planilla (ID o link)"] || "").replace(/.*\/d\/([^/]+).*/, "$1").trim();
  if (!sourceId) throw new Error("Falta el ID o link de la planilla de origen en Config.");
  const source = SpreadsheetApp.openById(sourceId);
  const combined = String(cfg["Origen: pestaña combinada"] || "").trim();
  if (combined) return readCombined_(source, combined);
  const backSheet = source.getSheetByName(String(cfg["Origen: pestaña inscripciones"] || "back").trim());
  const sheet360 = source.getSheetByName(String(cfg["Origen: pestaña 360"] || "360").trim());
  if (!backSheet || !sheet360) throw new Error("No encuentro las pestañas de origen (revisá los nombres en Config).");

  // 360: fila 1 = títulos
  const v360 = sheet360.getDataRange().getDisplayValues();
  const h360 = v360.shift().map((h) => String(h).trim());
  const idCol = h360.findIndex((h) => /^tumo\s*id$/i.test(h));
  const statusCol = h360.findIndex((h) => /^status$/i.test(h));
  if (idCol < 0) throw new Error("La pestaña 360 no tiene la columna TumoID.");
  const courses = h360.map((h, i) => ({ name: h, i: i })).filter((c) => /_(I|II|III|IV)$/.test(c.name));
  const by360 = {};
  v360.forEach((r) => { const id = String(r[idCol]).replace(/\D/g, ""); if (id) by360[id] = r; });

  // back: sin fila de títulos, columnas por letra (Config)
  const letter = (key, def) => columnIndex_(cfg[key] || def);
  const C = {
    doc: letter("Origen back: columna documento", "P"), tipo: letter("Origen back: columna tipo de documento", "O"),
    tumo: letter("Origen back: columna TUMO ID", "L"), ape: letter("Origen back: columna apellido", "M"),
    nom: letter("Origen back: columna nombre", "N"), mail: letter("Origen back: columna email", "F"),
    mail2: letter("Origen back: columna email 2", "G"),
  };
  const record = (r) => {
    const tumo = String(r[C.tumo] || "").replace(/\D/g, "");
    return {
      doc: dni_(r[C.doc]), tipo: r[C.tipo], tumo: tumo, nombre: r[C.nom], apellido: r[C.ape],
      mail: r[C.mail], mail2: r[C.mail2] === r[C.mail] ? "" : r[C.mail2], p360: tumo ? by360[tumo] || null : null,
    };
  };
  return {
    backRows: backSheet.getDataRange().getDisplayValues(), record: record, courses: courses, statusCol: statusCol,
    letters: { doc: cfg["Origen back: columna documento"] || "P", tumo: cfg["Origen back: columna TUMO ID"] || "L" },
    by360: by360,
  };
}

function syncStudents() {
  const started = Date.now();
  resetMemo_();
  const src = readSource_(config_());
  const courses = src.courses, statusCol = src.statusCol;

  const stats = { filas: 0, ignoradas: 0, duplicados: 0, sinTumo: 0, tumoSin360: 0, con360: 0, manuales: 0 };
  const students = {};
  src.backRows.forEach((r) => {
    stats.filas++;
    const rec = src.record(r);
    if (!isDoc_(rec.doc)) { stats.ignoradas++; return; } // fila de títulos, vacía o documento inválido
    const prev = students[rec.doc];
    if (prev) {
      stats.duplicados++;
      if (prev.p360 && !rec.p360) return; // se queda con la fila que tiene datos del 360 (o la más reciente)
    }
    students[rec.doc] = rec;
  });

  const headers = STUDENT_BASE.concat(courses.map((c) => c.name));
  const rows = {};
  Object.keys(students).forEach((doc) => {
    const s = students[doc];
    const datos = s.datos || (!s.tumo ? DATOS_360.SIN_ID : !s.p360 ? DATOS_360.NO_360 : DATOS_360.OK);
    if (!s.tumo) stats.sinTumo++; else if (!s.p360) stats.tumoSin360++; else stats.con360++;
    rows[doc] = [doc, s.tipo, s.tumo, s.nombre, s.apellido, s.mail, s.mail2, s.p360 && statusCol >= 0 ? s.p360[statusCol] : "", datos]
      .concat(courses.map((c) => (s.p360 ? s.p360[c.i] : "")));
  });

  // Estudiantes manuales: para casos que todavía no están en el origen (o para corregir alguno)
  const man = table_(TAB.MAN);
  man.rows.forEach((m) => {
    const doc = dni_(m["DNI"]);
    if (!isDoc_(doc)) return;
    stats.manuales++;
    rows[doc] = headers.map((h) => (h === "DNI" ? doc : (m[h] === undefined ? "" : String(m[h]))));
  });

  const sh = ss_().getSheetByName(TAB.EST);
  const values = [headers].concat(Object.keys(rows).map((doc) => rows[doc]));
  sh.clearContents();
  sh.getRange(1, 1, Math.max(values.length, 2), headers.length).setNumberFormat("@"); // todo como texto
  sh.getRange(1, 1, values.length, headers.length).setValues(values);
  sh.setFrozenRows(1);
  sh.getRange(1, 1, 1, headers.length).setFontWeight("bold").setBackground("#2730e7").setFontColor("#ffffff");
  forget_(TAB.EST);

  let user = "automático";
  try { user = Session.getActiveUser().getEmail() || user; } catch (err) { /* trigger */ }
  const seconds = Math.round((Date.now() - started) / 100) / 10;
  append_(table_(TAB.SYNC), {
    "Fecha": new Date(), "Usuario": user, "Filas origen": stats.filas, "Estudiantes": values.length - 1,
    "Con cursos (360)": stats.con360, "Sin TUMO ID": stats.sinTumo, "TUMO ID sin 360": stats.tumoSin360,
    "Duplicados": stats.duplicados, "Filas ignoradas": stats.ignoradas, "Manuales": stats.manuales,
    "Segundos": seconds, "Detalle": courses.length + " columnas de cursos",
  });
  try { ss_().toast((values.length - 1) + " estudiantes cargados. Detalle en la pestaña Sync.", "FlashLabs", 8); } catch (err) { /* trigger */ }
  return stats;
}

function columnIndex_(letters) {
  return String(letters).trim().toUpperCase().split("").reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
}

// ==========================================================
// Revisar un documento paso a paso (menú FlashLabs)
// ==========================================================
// 1) ¿está en back?  2) ¿su TUMO ID está en el 360?  3) valores de los cursos  4) resultado por FlashLab

function diagnoseStudent() {
  const ui = SpreadsheetApp.getUi();
  const answer = ui.prompt("Revisar un documento", "DNI o documento del estudiante:", ui.ButtonSet.OK_CANCEL);
  if (answer.getSelectedButton() !== ui.Button.OK) return;
  ui.alert("Revisión de " + dni_(answer.getResponseText()), diagnose_(answer.getResponseText()), ui.ButtonSet.OK);
}

function diagnose_(input) {
  resetMemo_();
  const doc = dni_(input);
  if (!isDoc_(doc)) return "El documento tiene que tener entre 6 y 12 letras o números (con al menos un número).";
  const lines = [];

  // Pasos 1 y 2: directo en la planilla de origen (aunque todavía no se haya sincronizado)
  let fromSource = null;
  try {
    const src = readSource_(config_());
    const rows = src.backRows.map(src.record).filter((r) => r.doc === doc);
    if (!rows.length) {
      lines.push("1) back: ✗ No hay ninguna fila con este documento en la columna " + src.letters.doc + ".");
    } else {
      fromSource = rows.filter((r) => r.p360).pop() || rows[rows.length - 1];
      lines.push("1) back: ✓ " + fromSource.nombre + " " + fromSource.apellido + (rows.length > 1 ? " (" + rows.length + " filas)" : ""));
      if (!fromSource.tumo) {
        lines.push("2) 360: ✗ La fila de back no tiene TUMO ID (columna " + src.letters.tumo + ").");
      } else if (!fromSource.p360) {
        lines.push("2) 360: ✗ El TUMO ID " + fromSource.tumo + " de back no aparece en la columna TumoID del 360.");
      } else {
        lines.push("2) 360: ✓ TUMO ID " + fromSource.tumo + (src.statusCol >= 0 ? " · Status: " + fromSource.p360[src.statusCol] : ""));
      }
    }
  } catch (err) {
    lines.push("1-2) No pude leer la planilla de origen: " + err.message);
  }

  // Estado de la sincronización
  const found = findStudent_(doc);
  if (!found) {
    lines.push("Sincronizado: ✗ Todavía no está en Estudiantes → FlashLabs > Sincronizar estudiantes ahora.");
  } else {
    lines.push("Sincronizado: ✓ Datos 360: " + (found.student["Datos 360"] || "—"));
  }

  // Pasos 3 y 4: requisito de cada FlashLab (un grupo por actividad)
  if (found) {
    lines.push("");
    const seen = {};
    table_(TAB.ACT).rows.filter((a) => a["ID"]).forEach((a) => {
      if (seen[a["Actividad"]]) return;
      seen[a["Actividad"]] = true;
      const req = requirement_(a, found.student, found.headers);
      const icon = { ok: "✅", no: "⛔", unknown: "⚠️" }[req];
      lines.push(icon + " " + a["Actividad"] + " — " + requirementDetail_(a, found.student, found.headers));
    });
    const active = table_(TAB.SOL).rows.filter((s) => dni_(s["DNI"]) === doc && ACTIVOS.indexOf(s["Estado"]) >= 0);
    lines.push("");
    lines.push(active.length
      ? "Solicitud activa: " + active.map((s) => s["Actividad"] + " " + s["Grupo"] + " (" + s["Estado"] + ")").join(", ")
      : "Solicitud activa: ninguna");
  }
  return lines.join("\n");
}

// ==========================================================
// Descripciones y requisitos (CATALOGO) → pestaña Actividades
// ==========================================================

function applyCatalog() {
  resetMemo_();
  const n = applyCatalog_();
  try { ss_().toast(n + " filas de Actividades actualizadas.", "FlashLabs", 6); } catch (err) { /* sin UI */ }
}

function applyCatalog_() {
  const act = table_(TAB.ACT);
  let updated = 0;
  act.rows.forEach((row) => {
    const base = String(row["ID"]).replace(/-[a-z]$/i, ""); // musica-cine-a → musica-cine
    const c = CATALOGO[base];
    if (!c) return;
    const changes = {
      "Actividad": c.nombre, "Descripción": c.descripcion, "Requisito": c.requisito,
      "Columna requisito": c.regla, "Valor requerido": c.valor, "Capacidad": c.capacidad, "Herramientas": c.herramientas,
      // horarios (opcional): sólo para los grupos que cambiaron, ej. { A: "12:00 a 14:00" }
      "Horario": c.horarios ? c.horarios[String(row["Grupo"]).trim().toUpperCase()] : null,
    };
    Object.keys(changes).forEach((k) => { if (changes[k] === null || changes[k] === undefined) delete changes[k]; });
    setCells_(act, row, changes);
    updated++;
  });
  forget_(TAB.ACT);
  return updated;
}

function ensureTab_(name, headers) {
  const ss = ss_();
  let sh = ss.getSheetByName(name);
  if (!sh) sh = ss.insertSheet(name);
  if (sh.getLastRow() === 0) {
    sh.getRange(1, 1, 1, headers.length).setValues([headers]);
  } else {
    // Agrega columnas que falten sin tocar las existentes
    const current = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String);
    headers.filter((h) => current.indexOf(h) < 0).forEach((h) => {
      sh.getRange(1, sh.getLastColumn() + 1).setValue(h);
    });
  }
  sh.setFrozenRows(1);
  sh.getRange(1, 1, 1, sh.getLastColumn()).setFontWeight("bold").setBackground("#2730e7").setFontColor("#ffffff");
  return sh;
}

// Pasa las solicitudes de los estados viejos a los nuevos. No manda mails y se puede correr más de una vez.
function migrateStates_() {
  const sol = table_(TAB.SOL);
  const cfg = config_();
  const plazo = plazoDias_(cfg);
  const simple = { "Pendiente de confirmación": ESTADO.PENDIENTE, "Recibida": ESTADO.PENDIENTE };
  sol.rows.forEach((s) => {
    const old = s["Estado"];
    const changes = {};
    const confirmed = isYes_(s[CONFIRM_COL]) || s[CONFIRM_COL] === CONFIRMO; // ✓: si una migración quedó a medias
    if (old === "Confirmada" || old === "Vacante ofrecida") {
      if (confirmed || teamMail_(s, cfg)) {
        changes["Estado"] = ESTADO.ASISTENCIA;
        changes[CONFIRM_COL] = CONFIRMO;
        changes[TIEMPO_COL] = teamMail_(s, cfg) ? "Confirmó el equipo" : "Confirmó";
      } else {
        const start = new Date(s["Actualizado"]).getTime();
        changes["Estado"] = ESTADO.CONFIRMADA;
        changes[CONFIRM_COL] = NO_CONFIRMO;
        changes[VENCE_COL] = new Date((isNaN(start) ? Date.now() : start) + plazo * DAY_MS);
      }
    } else if (simple[old]) {
      changes["Estado"] = simple[old];
    }
    if (isYes_(s[CONFIRM_COL]) && !changes[CONFIRM_COL]) changes[CONFIRM_COL] = CONFIRMO;
    else if (norm_(s[CONFIRM_COL]) === "no" && !changes[CONFIRM_COL]) changes[CONFIRM_COL] = NO_CONFIRMO;
    if (!Object.keys(changes).length) return;
    setCells_(sol, s, changes);
    if (changes["Estado"]) log_(s, old, changes["Estado"], "Estado actualizado al flujo nuevo (sin mail)");
  });
}

function formatTabs_() {
  const sol = table_(TAB.SOL);
  const estadoCol = sol.headers.indexOf("Estado") + 1;
  sol.sh.getRange(2, estadoCol, sol.sh.getMaxRows() - 1, 1).setDataValidation(
    SpreadsheetApp.newDataValidation().requireValueInList(ESTADOS, true).setAllowInvalid(false).build());
  // Colores: los de estas tres columnas se reemplazan; otras reglas del equipo se conservan
  const column = (h) => sol.sh.getRange(2, sol.headers.indexOf(h) + 1, sol.sh.getMaxRows() - 1, 1);
  const ours = ["Estado", CONFIRM_COL, TIEMPO_COL, MAIL_COL].map((h) => sol.headers.indexOf(h) + 1);
  const rule = () => SpreadsheetApp.newConditionalFormatRule();
  const rules = Object.keys(COLOR_ESTADO).map((e) => rule().whenTextEqualTo(e).setBackground(COLOR_ESTADO[e]).setRanges([column("Estado")]).build());
  rules.push(rule().whenTextEqualTo(CONFIRMO).setBackground("#c6efce").setRanges([column(CONFIRM_COL)]).build());
  rules.push(rule().whenTextEqualTo(NO_CONFIRMO).setBackground("#f4b6b6").setRanges([column(CONFIRM_COL)]).build());
  rules.push(rule().whenTextStartsWith(VENCIDO).setBackground("#e06666").setRanges([column(TIEMPO_COL)]).build());
  [["✓", "#c6efce"], ["⏳", "#fff2cc"], ["✗", "#f4b6b6"]].forEach(([mark, color]) => {
    rules.push(rule().whenTextStartsWith(mark).setBackground(color).setRanges([column(MAIL_COL)]).build());
  });
  const kept = sol.sh.getConditionalFormatRules().filter((r) => !r.getRanges().some((g) => ours.indexOf(g.getColumn()) >= 0));
  sol.sh.setConditionalFormatRules(kept.concat(rules));
  ["DNI"].forEach((h) => {
    [TAB.SOL, TAB.EST].forEach((tab) => {
      const t = table_(tab);
      const c = t.headers.indexOf(h) + 1;
      if (c > 0) t.sh.getRange(2, c, t.sh.getMaxRows() - 1, 1).setNumberFormat("@");
    });
  });
  const act = table_(TAB.ACT);
  const yesNo = SpreadsheetApp.newDataValidation().requireValueInList(["SÍ", "NO"], true).build();
  act.sh.getRange(2, act.headers.indexOf("Habilitado") + 1, act.sh.getMaxRows() - 1, 1).setDataValidation(yesNo);
  act.sh.getRange(2, act.headers.indexOf("Inscripción") + 1, act.sh.getMaxRows() - 1, 1).setDataValidation(
    SpreadsheetApp.newDataValidation().requireValueInList(["Abierta", "Lista de espera", "Cerrada"], true).build());
}

// Pestaña de sólo lectura con vacantes por actividad y grupo (fórmulas, se actualiza sola)
function buildSummary_() {
  const ss = ss_();
  let sh = ss.getSheetByName(TAB.RES);
  if (!sh) sh = ss.insertSheet(TAB.RES, 0);
  sh.clear();
  sh.getProtections(SpreadsheetApp.ProtectionType.SHEET).forEach((p) => p.remove());
  const act = table_(TAB.ACT);
  const sol = table_(TAB.SOL);
  const L = (t, h) => columnLetter_(t.headers.indexOf(h) + 1);
  const solId = "Solicitudes!" + L(sol, "Actividad ID") + ":" + L(sol, "Actividad ID");
  const solEstado = "Solicitudes!" + L(sol, "Estado") + ":" + L(sol, "Estado");
  const countIf = (cell, estado) => "COUNTIFS(" + solId + "," + cell + "," + solEstado + ",\"" + estado + "\")";

  sh.getRange(1, 1, 1, 10).setValues([["ID", "Actividad", "Grupo", "Habilitado", "Capacidad",
    "En validación", "Pendientes (equipo o familia)", "Asistencia confirmada", "Lista de espera", "Libres"]]);
  const rows = Math.max(act.rows.length, 1) + 20; // margen para actividades nuevas
  const formulas = [];
  for (let i = 0; i < rows; i++) {
    const r = i + 2;
    const id = "A" + r;
    const ref = (h) => "Actividades!" + L(act, h) + r;
    formulas.push([
      "=IF(" + ref("ID") + "=\"\",\"\"," + ref("ID") + ")",
      "=IF(" + id + "=\"\",\"\"," + ref("Actividad") + ")",
      "=IF(" + id + "=\"\",\"\"," + ref("Grupo") + ")",
      "=IF(" + id + "=\"\",\"\"," + ref("Habilitado") + ")",
      "=IF(" + id + "=\"\",\"\"," + ref("Capacidad") + ")",
      "=IF(" + id + "=\"\",\"\"," + countIf(id, ESTADO.VALIDACION) + ")",
      "=IF(" + id + "=\"\",\"\"," + countIf(id, ESTADO.PENDIENTE) + "+" + countIf(id, ESTADO.CONFIRMADA) + ")",
      "=IF(" + id + "=\"\",\"\"," + countIf(id, ESTADO.ASISTENCIA) + ")",
      "=IF(" + id + "=\"\",\"\"," + countIf(id, ESTADO.ESPERA) + ")",
      "=IF(" + id + "=\"\",\"\",E" + r + "-H" + r + ")",
    ]);
  }
  sh.getRange(2, 1, rows, 10).setFormulas(formulas);
  sh.setFrozenRows(1);
  sh.getRange(1, 1, 1, 10).setFontWeight("bold").setBackground("#f6ab1e");
  sh.protect().setWarningOnly(true).setDescription("Se calcula solo. Editá Actividades o Solicitudes.");
}

// Pestaña "Status-FlashLabs": una fila por FlashLab y horario con cuántos tienen la asistencia confirmada
// (sólo "Asistencia confirmada", lo mismo que usa la web para mostrar "Cupos completos").
// Son fórmulas: se actualiza sola cuando cambia Solicitudes o Actividades.
// Colores: rojo = lleno, amarillo = 75% o más del cupo, verde = hay lugar.
const STATUS_TAB = "Status-FlashLabs";
const CASI_LLENO = 0.75;

function buildStatus_() {
  const ss = ss_();
  let sh = ss.getSheetByName(STATUS_TAB);
  if (!sh) sh = ss.insertSheet(STATUS_TAB, 0);
  sh.clear();
  sh.getProtections(SpreadsheetApp.ProtectionType.SHEET).forEach((p) => p.remove());
  const act = table_(TAB.ACT);
  const sol = table_(TAB.SOL);
  const L = (t, h) => columnLetter_(t.headers.indexOf(h) + 1);
  const solId = "Solicitudes!" + L(sol, "Actividad ID") + ":" + L(sol, "Actividad ID");
  const solEstado = "Solicitudes!" + L(sol, "Estado") + ":" + L(sol, "Estado");

  const titles = ["FlashLab", "Grupo", "Horario", "Confirmados / Capacidad", "Asistencia confirmada",
    "Capacidad", "Cantidad faltante para completar workshop", "Estado"];
  const n = titles.length;
  sh.getRange(1, 1, 1, n).setValues([titles]);
  // Margen chico para actividades nuevas (abajo va la tabla de lista de espera). Si se agregan más: correr setup.
  const rows = Math.max(act.rows.length, 1) + 5;
  const formulas = [];
  for (let i = 0; i < rows; i++) {
    const r = i + 2;
    const ref = (h) => "Actividades!" + L(act, h) + r;
    // Sólo actividades con ID y Habilitado = SÍ (las demás quedan vacías)
    const on = "AND(" + ref("ID") + "<>\"\",OR(UPPER(" + ref("Habilitado") + ")=\"SÍ\",UPPER(" + ref("Habilitado") + ")=\"SI\"))";
    const show = (expr) => "=IF(" + on + "," + expr + ",\"\")";
    formulas.push([
      show(ref("Actividad")),
      show("\"Grupo \"&" + ref("Grupo")),
      show(ref("Horario")),
      show("E" + r + "&\" / \"&F" + r),
      show("COUNTIFS(" + solId + "," + ref("ID") + "," + solEstado + ",\"" + ESTADO.ASISTENCIA + "\")"),
      show("N(" + ref("Capacidad") + ")"),
      show("MAX(0,F" + r + "-E" + r + ")"),
      show("IF(E" + r + ">=F" + r + ",\"Lleno\",IF(E" + r + ">=F" + r + "*" + CASI_LLENO + ",\"Casi lleno\",\"Hay lugar\"))"),
    ]);
  }
  sh.getRange(2, 1, rows, n).setFormulas(formulas);

  const body = sh.getRange(2, 1, rows, n);
  const rule = (formula, color) => SpreadsheetApp.newConditionalFormatRule()
    .whenFormulaSatisfied(formula).setBackground(color).setRanges([body]).build();
  const rules = [
    rule("=$H2=\"Lleno\"", "#f4b6b6"),
    rule("=$H2=\"Casi lleno\"", "#fff2cc"),
    rule("=$H2=\"Hay lugar\"", "#c6efce"),
  ];

  // ---- Abajo: lista de espera (misma fila por FlashLab y horario) ----
  // Rojo = hay gente esperando y el grupo está lleno; amarillo = hay gente esperando y queda lugar
  // (el equipo puede pasarlos); verde = nadie en lista de espera.
  const top = rows + 4; // fila del título de la tabla
  const nameCol = "Solicitudes!" + L(sol, "Nombre ingresado") + ":" + L(sol, "Nombre ingresado");
  const waitTitles = ["FlashLab", "Grupo", "Horario", "En lista de espera", "Lugares libres en el grupo",
    "Estado", "Estudiantes en lista de espera"];
  const w = waitTitles.length;
  sh.getRange(top - 1, 1).setValue("LISTA DE ESPERA").setFontWeight("bold");
  sh.getRange(top, 1, 1, w).setValues([waitTitles]);
  const waitFormulas = [];
  for (let i = 0; i < rows; i++) {
    const r = i + 2; // fila de la misma actividad en Actividades y en la tabla de arriba
    const x = top + 1 + i;
    const ref = (h) => "Actividades!" + L(act, h) + r;
    const on = "AND(" + ref("ID") + "<>\"\",OR(UPPER(" + ref("Habilitado") + ")=\"SÍ\",UPPER(" + ref("Habilitado") + ")=\"SI\"))";
    const show = (expr) => "=IF(" + on + "," + expr + ",\"\")";
    waitFormulas.push([
      "=A" + r,
      "=B" + r,
      "=C" + r,
      show("COUNTIFS(" + solId + "," + ref("ID") + "," + solEstado + ",\"" + ESTADO.ESPERA + "\")"),
      "=G" + r,
      show("IF(D" + x + "=0,\"Sin lista de espera\",IF(E" + x + ">0,\"Hay lugar: se pueden pasar\",\"Grupo lleno\"))"),
      show("IFERROR(TEXTJOIN(\", \",TRUE,FILTER(" + nameCol + "," + solId + "=" + ref("ID") + "," + solEstado + "=\"" + ESTADO.ESPERA + "\")),\"\")"),
    ]);
  }
  sh.getRange(top + 1, 1, rows, w).setFormulas(waitFormulas);
  const waitBody = sh.getRange(top + 1, 1, rows, w);
  const waitRule = (formula, color) => SpreadsheetApp.newConditionalFormatRule()
    .whenFormulaSatisfied(formula).setBackground(color).setRanges([waitBody]).build();
  rules.push(
    waitRule("=$F" + (top + 1) + "=\"Grupo lleno\"", "#f4b6b6"),
    waitRule("=$F" + (top + 1) + "=\"Hay lugar: se pueden pasar\"", "#fff2cc"),
    waitRule("=$F" + (top + 1) + "=\"Sin lista de espera\"", "#c6efce"));
  sh.setConditionalFormatRules(rules);
  sh.getRange(top, 1, 1, w).setFontWeight("bold").setBackground("#f6ab1e").setWrap(true);
  sh.getRange(top + 1, 4, rows, 2).setHorizontalAlignment("center");
  sh.getRange(top + 1, 4, rows, 1).setFontWeight("bold");
  sh.getRange(top + 1, 7, rows, 1).setWrap(true);

  sh.setFrozenRows(1);
  sh.getRange(1, 1, 1, n).setFontWeight("bold").setBackground("#f6ab1e").setWrap(true);
  sh.getRange(2, 4, rows, 5).setHorizontalAlignment("center");
  sh.getRange(2, 4, rows, 1).setFontWeight("bold");
  sh.setColumnWidth(1, 240);
  sh.setColumnWidth(3, 120);
  sh.setColumnWidths(4, 4, 130);
  sh.setColumnWidth(7, 280); // también los nombres de la lista de espera
  sh.setColumnWidth(8, 110);
  sh.protect().setWarningOnly(true).setDescription("Se calcula solo. Editá Actividades o Solicitudes.");
}

function columnLetter_(n) {
  let s = "";
  while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); }
  return s;
}

// Menú FlashLabs > Diagnóstico de velocidad: tamaño de cada pestaña y cuánto tarda leerla.
// Sólo cantidades (nada de datos de estudiantes). Sirve para ver qué hace lenta la web.
function diagnoseSpeed() {
  const lines = [];
  let total = 0;
  const start = Date.now();
  ss_().getSheets().forEach((sh) => {
    const t0 = Date.now();
    const lr = sh.getLastRow(), lc = sh.getLastColumn();
    if (lr && lc) sh.getRange(1, 1, lr, lc).getValues();
    const cells = sh.getMaxRows() * sh.getMaxColumns();
    total += cells;
    lines.push(sh.getName() + ": " + lr + " filas × " + lc + " columnas con datos · " +
      sh.getMaxRows() + " × " + sh.getMaxColumns() + " en total · leer: " + (Date.now() - t0) + " ms");
  });
  const t1 = Date.now();
  byToken_("00000000-0000-4000-8000-000000000000");
  lines.push("", "Buscar un token (botón CONFIRMAR): " + (Date.now() - t1) + " ms");
  lines.push("Celdas de toda la planilla: " + total.toLocaleString("es-AR") + " (límite de Google: 10.000.000)");
  lines.push("Tiempo total: " + (Date.now() - start) + " ms");
  const text = lines.join("\n");
  console.log(text);
  try { SpreadsheetApp.getUi().alert("Diagnóstico de velocidad", text, SpreadsheetApp.getUi().ButtonSet.OK); } catch (err) { /* desde el editor */ }
  return text;
}

function showSecret() {
  const secret = PropertiesService.getScriptProperties().getProperty("API_SECRET");
  const text = "Clave de la API (pegala en Vercel como APPS_SCRIPT_KEY):\n\n" + secret;
  try { SpreadsheetApp.getUi().alert(text); } catch (err) { console.log(text); }
}
