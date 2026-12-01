// ==========================================================
// TUMO Barracas FlashLabs — cartelera (index.html)
// Las actividades vienen de la planilla (apiCall de config.js).
// ==========================================================

const $  = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => root.querySelectorAll(sel);

const COLORS = ["blue", "red", "yellow", "dark"];
const STATE = {
    abierta: { label: "Inscripción abierta", cta: "Solicitar vacante" },
    espera:  { label: "Lista de espera", cta: "Anotarme en lista de espera" },
    completo: { label: "Cupos completos", cta: "" },
    cerrada: { label: "Inscripción cerrada", cta: "" },
};
// Estados en los que no se puede pedir vacante
const SIN_INSCRIPCION = ["completo", "cerrada"];

// Versión corta del estado, arriba a la derecha de la imagen en cada tarjeta
const CARD_STATE = { abierta: "Disponible", espera: "En espera", completo: "Completo", cerrada: "Cerrada" };

let actividades = []; // una por actividad (los grupos A y B juntos, ver joinGroups)

// La planilla tiene una fila por grupo (musica-cine-a, musica-cine-b). En la cartelera va una tarjeta
// por actividad con los horarios de todos sus grupos; el horario se elige en el formulario.
function joinGroups(rows) {
    const byBase = new Map();
    rows.forEach((r) => {
        const base = baseId(r);
        if (!byBase.has(base)) byBase.set(base, []);
        byBase.get(base).push(r);
    });
    return [...byBase.entries()].map(([base, grupos]) => {
        grupos.sort((a, b) => String(a.grupo).localeCompare(String(b.grupo)));
        const estados = grupos.map((g) => g.estado);
        return {
            ...grupos[0],
            id: grupos.length > 1 ? base : grupos[0].id,
            grupos,
            horarios: grupos.map((g) => g.horario),
            // Horarios con el cupo lleno de Asistencia confirmada: se muestran tachados
            horariosLlenos: grupos.map((g) => g.estado === "completo"),
            // Disponible si algún grupo tiene vacantes; si no, en espera si alguno la tiene; si todos están llenos, completo
            estado: estados.includes("abierta") ? "abierta" : estados.includes("espera") ? "espera"
                : estados.includes("completo") ? "completo" : "cerrada",
            libres: grupos.reduce((n, g) => n + (g.estado === "abierta" ? Number(g.libres) || 0 : 0), 0),
        };
    });
}

const signupUrl = (act) => `inscripcion.html?actividad=${encodeURIComponent(act.id)}`;

// Color y animación de cada actividad (los grupos A y B comparten). La clave es el ID sin "-a"/"-b".
//   color:  color de la tarjeta y del panel
//   art:    animación dibujada con código (ART, más abajo), si no hay imagen
//   imagen: GIF, foto o video propio (archivo en la carpeta img/). Tiene prioridad sobre "art".
//           La columna "Imagen" de la planilla, si está completa, le gana a esta.
//   zoom:   (opcional) agranda la imagen en la tarjeta, si el dibujo queda chico (1.5 = 50% más grande)
//   quieto: (opcional, para GIF) imagen fija de la tarjeta: el GIF sólo se reproduce con el mouse encima
const LOOKS = {
    "musica-cine":      { color: "blue",   art: "notes" },
    "tumogotchi":       { color: "purple", art: "pet" },
    "animacion-gifs":   { color: "yellow", art: "yellow" },
    "juego-cartas":     { color: "dark",   art: "cards" },
    "carreras-iot":     { color: "green",  art: "red" },
    "sonido-codigo":    { color: "teal",   art: "blue" },
    "personajes-ia-3d": { color: "pink",   art: "character" },
    "tumo-tank":        { color: "red",    art: "dark", imagen: "img/Logomotion.gif", quieto: "img/Logomotion-quieto.png", zoom: 1.5 },
};

// Una actividad nueva que no está en LOOKS toma un color por orden
function lookOf(act) {
    if (LOOKS[baseId(act)]) return LOOKS[baseId(act)];
    const names = [...new Set(actividades.map((a) => a.nombre))];
    const color = COLORS[names.indexOf(act.nombre) % COLORS.length];
    return { color, art: color };
}
const colorOf = (act) => lookOf(act).color;
const artOf = (act) => ART[lookOf(act).art];

// Encabezado de la tarjeta y del panel: imagen/GIF/video propio, o la animación de código.
// En la tarjeta (card) arranca quieto: se anima con el mouse encima o con el foco del teclado.
function mediaOf(act, card = false) {
    const src = act.imagen || lookOf(act).imagen;
    if (!src) return artOf(act);
    const url = escapeHtml(src);
    const zoom = !act.imagen && lookOf(act).zoom ? ` style="--zoom:${Number(lookOf(act).zoom)}"` : "";
    if (/\.(mp4|webm)$/i.test(src)) {
        return `<video src="${url}"${card ? "" : " autoplay"} muted loop playsinline${zoom}></video>`;
    }
    const still = card && !act.imagen && lookOf(act).quieto;
    return still
        ? `<img src="${escapeHtml(still)}" data-gif="${url}" alt="" loading="lazy"${zoom}>`
        : `<img src="${url}" alt=""${card ? ' loading="lazy"' : ""}${zoom}>`;
}

// GIF con imagen fija o video de la tarjeta: se reproducen sólo mientras la tarjeta está activa.
// (Las animaciones de código se pausan desde style.css.)
function playMedia(card, play) {
    const video = $("video", card);
    if (video) {
        if (play) video.play().catch(() => {});
        else video.pause();
    }
    const gif = $("img[data-gif]", card);
    if (!gif) return;
    gif.dataset.still = gif.dataset.still || gif.getAttribute("src");
    gif.src = play ? gif.dataset.gif : gif.dataset.still;
}

// Animaciones del encabezado del panel, hasta que cada actividad tenga su imagen
const ART = {
    blue: `
        <div class="art-code">
            <div class="art-code__bar"><i></i><i></i><i></i></div>
            <span class="art-code__line" style="--w:70%;--d:0s"></span>
            <span class="art-code__line art-code__line--in" style="--w:55%;--d:.6s"></span>
            <span class="art-code__line art-code__line--in" style="--w:80%;--d:1.2s"></span>
            <span class="art-code__line" style="--w:35%;--d:1.8s"></span>
            <span class="art-code__cursor"></span>
        </div>`,
    red: `
        <div class="art-game">
            <span class="art-game__coin" style="--d:0s"></span>
            <span class="art-game__coin" style="--d:-1s"></span>
            <span class="art-game__hero"></span>
            <span class="art-game__block" style="--d:0s"></span>
            <span class="art-game__block" style="--d:-1.4s"></span>
            <span class="art-game__ground"></span>
        </div>`,
    yellow: `
        <div class="art-anim">
            <span class="art-anim__ghost" style="--x:-120px;--o:.15;--t:-.3s"></span>
            <span class="art-anim__ghost" style="--x:-80px;--o:.3;--t:-.2s"></span>
            <span class="art-anim__ghost" style="--x:-40px;--o:.5;--t:-.1s"></span>
            <span class="art-anim__ball"></span>
            <span class="art-anim__floor"></span>
        </div>`,
    dark: `
        <div class="art-robot">
            <span class="art-robot__gear art-robot__gear--big"></span>
            <span class="art-robot__gear art-robot__gear--small"></span>
            <div class="art-robot__head"><i></i><i></i></div>
        </div>`,

    // Creación de cartas: una carta que se da vuelta, dos que se abanican y un dado que rueda
    cards: `
        <div class="art-cards">
            <span class="art-cards__card art-cards__card--l"><i>K</i><b>♣</b></span>
            <span class="art-cards__card art-cards__card--r"><i>7</i><b>♦</b></span>
            <div class="art-cards__flip">
                <span class="art-cards__face art-cards__face--front"><i>A</i><b>♥</b></span>
                <span class="art-cards__face art-cards__face--back"></span>
            </div>
            <span class="art-cards__die"><i></i><i></i><i></i></span>
        </div>`,

    // Música para cine: notas que suben desde una cinta de película, sobre un pentagrama
    notes: `
        <div class="art-notes">
            <div class="art-notes__staff"><i></i><i></i><i></i><i></i><i></i></div>
            <span class="art-notes__note" style="--x:30px;--d:0s">♪</span>
            <span class="art-notes__note" style="--x:85px;--d:-0.8s">♫</span>
            <span class="art-notes__note" style="--x:140px;--d:-1.6s">♪</span>
            <span class="art-notes__note" style="--x:195px;--d:-2.4s">♬</span>
            <span class="art-notes__note" style="--x:240px;--d:-3.2s">♫</span>
            <div class="art-notes__film"></div>
        </div>`,

    // Personajes 3D: un personaje que gira sobre una base (el giro es una ilusión: la cara se desliza)
    character: `
        <div class="art-char">
            <span class="art-char__spark" style="--x:30px;--y:30px;--d:0s">✦</span>
            <span class="art-char__spark" style="--x:225px;--y:50px;--d:-0.7s">✦</span>
            <span class="art-char__spark" style="--x:205px;--y:10px;--d:-1.4s">✦</span>
            <div class="art-char__table"><span></span></div>
            <div class="art-char__fig">
                <span class="art-char__head"><span class="art-char__face"><i></i><i></i><u></u></span></span>
                <span class="art-char__body"><span class="art-char__badge"></span></span>
            </div>
        </div>`,

    // TumoGotchi: el aparatito con su mascota de píxeles, un corazón y los botones
    pet: `
        <div class="art-pet">
            <div class="art-pet__egg">
                <div class="art-pet__screen">
                    <span class="art-pet__heart">♥</span>
                    <span class="art-pet__pet"><i></i><i></i></span>
                    <span class="art-pet__floor"></span>
                </div>
                <div class="art-pet__btns"><i></i><i></i><i></i></div>
            </div>
        </div>`,
};

// ---------- Cartelera ----------

function stateBadge(estado) {
    return `<span class="state state--${estado}">${STATE[estado].label}</span>`;
}

function signupButton(act, extraClass = "") {
    if (SIN_INSCRIPCION.includes(act.estado)) {
        return `<span class="btn card__signup is-disabled ${extraClass}" aria-disabled="true">${STATE[act.estado].label}</span>`;
    }
    return `<a class="btn card__signup ${extraClass}" href="${signupUrl(act)}">${STATE[act.estado].cta}</a>`;
}

function renderCards() {
    const wrap = $("[data-lab-cards]");
    wrap.removeAttribute("aria-busy");
    // Tarjeta: imagen (o animación), nombre, horario + estado, días y botón.
    // Toda la tarjeta abre el detalle; el botón "Solicitar vacante" va directo al formulario.
    wrap.innerHTML = actividades.map((act) => `
        <article class="card card--${colorOf(act)} ${act.estado === "cerrada" ? "is-closed" : ""} ${act.estado === "completo" ? "is-full" : ""}">
            ${act.estado === "completo" ? '<span class="card__strap" aria-hidden="true">Cupos completos</span>' : ""}
            <div class="card__media">
                ${mediaOf(act, true)}
                <span class="card__badge state state--${act.estado}">${CARD_STATE[act.estado]}</span>
            </div>
            <h3>
                <button class="card__open" data-open-lab="${escapeHtml(act.id)}" aria-haspopup="dialog">${escapeHtml(act.nombre)}</button>
            </h3>
            <!-- Grupo oculto para las familias: <span class="card__type">Grupo ${escapeHtml(act.grupo)}</span> -->
            ${scheduleHtml(act, "sm")}
            ${signupButton(act)}
        </article>`).join("");
    /* Tarjeta anterior (por si se quiere volver):
        <div class="card__top">
            <span class="card__type">${tipo} · Grupo ${grupo}</span>
            ${stateBadge(act.estado)}
        </div>
        <h3><button class="card__open" …>${nombre}</button></h3>
        <p class="card__desc">${descripcion}</p>
        ${scheduleHtml(act, "sm")}
        <p class="card__meta"><span>${capacidad} vacantes</span><span>Requisito: …</span></p>
        <span class="card__more" aria-hidden="true">Ver detalle +</span>
        ${signupButton(act)}
    */

    // Un clic en cualquier parte de la tarjeta abre el detalle, salvo en el botón de inscripción.
    // (Con teclado, el nombre es un botón.)
    $$(".card", wrap).forEach((card) => {
        const id = $("[data-open-lab]", card).dataset.openLab;
        card.addEventListener("click", (e) => {
            if (!e.target.closest(".card__signup")) openPanel(id);
        });
        card.addEventListener("pointerenter", (e) => { if (e.pointerType === "mouse") playMedia(card, true); });
        card.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse") playMedia(card, false); });
        card.addEventListener("focusin", (e) => { if (e.target.matches(":focus-visible")) playMedia(card, true); });
        card.addEventListener("focusout", () => playMedia(card, false));
    });
    watchCenterCard($$(".card", wrap));
}

// En pantallas táctiles no hay mouse: se anima la tarjeta que pasa por el centro de la pantalla
let centerWatcher = null;
function watchCenterCard(cards) {
    if (centerWatcher) centerWatcher.disconnect();
    if (!window.IntersectionObserver || !matchMedia("(hover: none)").matches) return;
    centerWatcher = new IntersectionObserver((entries) => {
        entries.forEach((entry) => {
            entry.target.classList.toggle("is-centered", entry.isIntersecting);
            playMedia(entry.target, entry.isIntersecting);
        });
    }, { rootMargin: "-50% 0px -50% 0px" }); // una línea en el medio de la pantalla: nunca hay dos tarjetas a la vez
    cards.forEach((card) => centerWatcher.observe(card));
}

function renderSkeleton() {
    const wrap = $("[data-lab-cards]");
    wrap.setAttribute("aria-busy", "true");
    wrap.innerHTML = Array.from({ length: 4 }, () => '<div class="card card--skeleton" aria-hidden="true"></div>').join("");
    $("[data-cartelera-msg]").hidden = true;
}

function renderError(status) {
    const text = {
        timeout: "La cartelera está tardando más de lo esperado.",
        no_configurado: "La cartelera todavía no está conectada.",
        demasiados_intentos: "Hubo demasiados intentos seguidos. Esperá un minuto.",
    }[status] || "No pudimos cargar la cartelera.";
    $("[data-lab-cards]").innerHTML = "";
    const msg = $("[data-cartelera-msg]");
    msg.hidden = false;
    msg.innerHTML = `<p>${text} Actualizá para probar de nuevo.</p>
        <button type="button" class="btn btn--blue" data-retry>Reintentar</button>`;
    $("[data-retry]", msg).addEventListener("click", loadCartelera);
}

async function loadCartelera() {
    renderSkeleton();
    const data = await apiCall({ action: "actividades" });
    if (data.status !== "ok") return renderError(data.status);
    window.FLASHLAB_ACTIVIDADES = data.actividades || []; // el chatbot las usa para armar links (una por grupo)
    actividades = joinGroups(data.actividades || []);
    if (!actividades.length) {
        $("[data-lab-cards]").innerHTML = "";
        const msg = $("[data-cartelera-msg]");
        msg.hidden = false;
        msg.innerHTML = "<p>Todavía no hay actividades publicadas.</p>";
        return;
    }
    renderCards();
    showPromo();
}

// ---------- Pop-up de publicidad ("¡Últimas vacantes!") ----------
// Aparece en el centro cada vez que se abre la página, sólo si el FlashLab todavía acepta solicitudes
// (si se llena o se cierra, deja de mostrarse solo). Después de cerrarlo maxCierres veces en esa
// pestaña, no aparece más en ella (en una pestaña nueva vuelve a empezar). Para apagarlo: activo: false.
// Para verlo igual (pruebas): index.html?promo=1
const PROMO = { activo: true, id: "juego-cartas", segundos: 1.2, maxCierres: 3 };
const PROMO_KEY = () => "promo-cierres:" + PROMO.id;
const promoCierres = () => { try { return Number(sessionStorage.getItem(PROMO_KEY())) || 0; } catch (err) { return 0; } };

const PROMO_ART = `
    <div class="promo-art" aria-hidden="true">
        <span class="promo-art__glow"></span>
        <div class="promo-art__fan">
            ${[["♥", "red"], ["♠", "ink"], ["★", "blue"], ["♦", "yellow"], ["♣", "purple"]].map(([s, c], i) => `
                <div class="promo-card${i === 2 ? " promo-card--flip" : ""}" style="--i:${i - 2}">
                    <div class="promo-card__inner">
                        <div class="promo-card__face promo-card__face--${c}">
                            <span class="promo-card__corner">${s}</span>
                            <span class="promo-card__big">${s}</span>
                            <span class="promo-card__corner promo-card__corner--end">${s}</span>
                        </div>
                        <div class="promo-card__back"></div>
                    </div>
                </div>`).join("")}
        </div>
        <span class="promo-die promo-die--a"><i></i><i></i><i></i><i></i><i></i></span>
        <span class="promo-die promo-die--b"><i></i><i></i><i></i></span>
        <span class="promo-pawn promo-pawn--a"></span>
        <span class="promo-pawn promo-pawn--b"></span>
        <span class="promo-spark promo-spark--a">✦</span>
        <span class="promo-spark promo-spark--b">✦</span>
        <span class="promo-spark promo-spark--c">✦</span>
    </div>`;

function showPromo() {
    if (!PROMO.activo) return;
    const forced = new URLSearchParams(location.search).has("promo");
    if (!forced && promoCierres() >= PROMO.maxCierres) return;
    const act = actividades.find((a) => baseId(a) === PROMO.id);
    if (!act || !["abierta", "espera"].includes(act.estado)) return;
    // Sólo los horarios donde todavía se puede pedir vacante (sin los completos ni los cerrados)
    const libres = act.grupos.filter((g) => ["abierta", "espera"].includes(g.estado));
    const promoAct = {
        ...act,
        id: libres.length === 1 ? libres[0].id : act.id, // con un solo horario, el link ya lo preelige
        horarios: libres.map((g) => g.horario),
        horariosLlenos: libres.map(() => false),
    };

    const dlg = document.createElement("dialog");
    dlg.className = "promo";
    dlg.setAttribute("aria-labelledby", "promo-title");
    dlg.innerHTML = `
        <button type="button" class="promo__close" data-promo-close aria-label="Cerrar">✕</button>
        ${PROMO_ART}
        <div class="promo__body">
            <span class="promo__badge">¡Últimas vacantes!</span>
            <p class="promo__kicker">FlashLab · diciembre</p>
            <h2 class="promo__title" id="promo-title">${escapeHtml(act.nombre)}</h2>
            <p class="promo__text">¡Inventá tu propio juego de mesa! Pensá las reglas, diseñá las cartas y jugalo con tu grupo.</p>
            <div class="promo__sched">${scheduleHtml(promoAct, "md")}</div>
            <div class="promo__actions">
                <a class="btn btn--red" href="${signupUrl(promoAct)}">Quiero mi lugar</a>
            </div>
        </div>`;
    document.body.appendChild(dlg);
    const close = () => dlg.close();
    dlg.querySelectorAll("[data-promo-close]").forEach((b) => b.addEventListener("click", close));
    dlg.addEventListener("click", (e) => { if (e.target === dlg) close(); }); // clic afuera
    dlg.addEventListener("close", () => {
        // Cuenta los cierres (X, clic afuera o Esc). Tocar "Quiero mi lugar" no cuenta.
        try { sessionStorage.setItem(PROMO_KEY(), String(promoCierres() + 1)); } catch (err) { /* sin storage */ }
        dlg.remove();
    });
    setTimeout(() => {
        if (document.querySelector("dialog[open]")) return; // no tapa otro panel abierto
        dlg.showModal();
    }, PROMO.segundos * 1000);
}

// ---------- Panel de detalle ----------

function openPanel(id) {
    const act = actividades.find((a) => a.id === id);
    if (!act) return;
    const panel = $("[data-lab-panel]");
    const color = colorOf(act);

    panel.className = `lab-panel lab-panel--${color}`;
    $("[data-lab-media]").innerHTML = mediaOf(act);
    $("[data-lab-kicker]").textContent = act.tipo; // sin el grupo: `${act.tipo} · Grupo ${act.grupo}`
    $("[data-lab-title]").textContent = act.nombre;
    const pocas = act.estado === "abierta" && act.libres > 0 && act.libres <= 5;
    $("[data-lab-state]").innerHTML = stateBadge(act.estado) +
        (pocas ? ` <span class="lab-panel__few">¡Quedan pocas vacantes!</span>` : "");
    $("[data-lab-intro]").textContent = act.descripcion || "Pronto vamos a publicar la descripción completa de esta actividad.";
    $("[data-lab-sched]").innerHTML = scheduleHtml(act, "md");
    $("[data-lab-capacidad]").textContent = act.grupos.length > 1 ? `${act.capacidad} vacantes por horario` : `${act.capacidad} vacantes`;
    $("[data-lab-requisito]").innerHTML = requisitoHtml(act);
    $("[data-lab-herramientas]").textContent = act.herramientas || "";
    $("[data-lab-tools-box]").hidden = !act.herramientas;

    const cta = $("[data-lab-signup]");
    cta.hidden = SIN_INSCRIPCION.includes(act.estado);
    cta.href = signupUrl(act);
    cta.textContent = STATE[act.estado].cta;

    panel.showModal();
}

function initPanel() {
    const panel = $("[data-lab-panel]");
    $("[data-lab-close]").addEventListener("click", () => panel.close());
    panel.addEventListener("click", (e) => {
        if (e.target === panel) panel.close();
    });
}

// ---------- Consultar el estado de una solicitud (en las preguntas frecuentes) ----------

function initStatus() {
    $("[data-status-form]").addEventListener("submit", async (e) => {
        e.preventDefault();
        const out = $("[data-status-result]");
        const dni = cleanDoc($("#status-dni").value);
        out.className = "status__result";
        out.textContent = "Buscando…";
        const r = await apiCall({ action: "estado", dni });
        if (r.status === "ok") {
            out.textContent = statusLines(r).join("\n");
            out.classList.add(["Confirmado por el equipo", "Asistencia confirmada"].includes(r.estado) ? "is-ok" : "is-warn");
        } else if (r.status === "no_encontrado") {
            out.textContent = "No encontramos solicitudes con ese documento.";
            out.classList.add("is-warn");
        } else {
            out.textContent = r.status === "timeout"
                ? "Está tardando más de lo esperado. Probá de nuevo en un rato."
                : "No pudimos consultar ahora. Probá de nuevo en un rato.";
            out.classList.add("is-warn");
        }
    });

    // Los links a #estado (botón "Consultar mi solicitud", mensajes del formulario) abren la pregunta
    const openStatus = () => {
        if (location.hash !== "#estado") return;
        $("#estado").open = true;
        $("#status-dni").focus({ preventScroll: true });
    };
    window.addEventListener("hashchange", openStatus);
    // Si ya estaba en #estado, el click no cambia el hash: se abre igual
    $$('a[href="#estado"]').forEach((a) => a.addEventListener("click", () => setTimeout(openStatus)));
    openStatus();
}

// ---------- Carrusel del inicio ----------
// Fotos de estudiantes: poné los archivos en img/carrusel/ y agregalos acá, en el orden en que se van a ver.
// Tamaño ideal: 1400 × 1050 px (horizontal 4:3), JPG o WebP de menos de 300 KB (no HEIC: muchos navegadores no lo muestran).
// Mientras la lista esté vacía, se ve el dibujo del camino de TUMO.
const FOTOS_CARRUSEL = [
    { src: "img/carrusel/estudiantes-musica.jpg", alt: "Estudiantes con auriculares componiendo música en las computadoras de TUMO" },
    { src: "img/carrusel/robot-tumo.jpg", alt: "Robot con brazo y orugas armado en el laboratorio de robótica de TUMO" },
    { src: "img/carrusel/espacio-tumo.jpg", alt: "El espacio de TUMO Barracas, con gradas rojas y mesas de trabajo" },
];
const CARRUSEL_SEGUNDOS = 4;

function initCarousel() {
    const box = $("[data-carousel]");
    if (!box || !FOTOS_CARRUSEL.length) return;
    box.classList.add("carousel");
    box.setAttribute("role", "region");
    box.setAttribute("aria-roledescription", "carrusel");
    box.setAttribute("aria-label", "Fotos de estudiantes en TUMO");
    const slide = (f, i, copy) => `
        <figure class="carousel__slide"${copy ? ' aria-hidden="true"' : ` aria-roledescription="foto" aria-label="${i + 1} de ${FOTOS_CARRUSEL.length}"`}>
            <img src="${escapeHtml(f.src)}" alt="${copy ? "" : escapeHtml(f.alt || "")}"${i ? ' loading="lazy"' : ""}>
        </figure>`;
    // Al final va una copia de la primera foto: así de la última a la primera también se desliza hacia la izquierda
    box.innerHTML = `<div class="carousel__track">
        ${FOTOS_CARRUSEL.map((f, i) => slide(f, i, false)).join("")}
        ${FOTOS_CARRUSEL.length > 1 ? slide(FOTOS_CARRUSEL[0], 0, true) : ""}
    </div>`;
    if (FOTOS_CARRUSEL.length < 2) return;

    const track = $(".carousel__track", box);
    const total = FOTOS_CARRUSEL.length;
    let current = 0;
    let timer = null;
    const moveTo = (i) => { current = i; track.style.transform = `translateX(-${i * 100}%)`; };
    // Al llegar a la copia, vuelve a la primera foto de verdad sin animación (no se nota: son iguales)
    const backToStart = () => {
        if (current !== total) return;
        track.classList.add("is-jumping");
        moveTo(0);
        void track.offsetWidth; // aplica el salto antes de volver a animar
        track.classList.remove("is-jumping");
    };
    track.addEventListener("transitionend", backToStart);
    const next = () => {
        backToStart(); // por si el navegador no avisó el fin de la animación
        moveTo(current + 1);
    };
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const stop = () => { clearInterval(timer); timer = null; };
    const start = () => {
        if (reduced || timer || document.hidden) return; // con "reducir movimiento" queda la primera foto
        timer = setInterval(next, CARRUSEL_SEGUNDOS * 1000);
    };
    // Se frena con la pestaña oculta y sigue al volver
    document.addEventListener("visibilitychange", () => (document.hidden ? stop() : start()));
    start();
}

initPanel();
initStatus();
initCarousel();
loadCartelera();
