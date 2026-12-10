/* =====================================================================
   Gestionnaire de Rotation - Séminaire
   Theme sombre moderne + programmation de demarrage + persistence
   ===================================================================== */

// ---- Configuration ---------------------------------------------------
const APP_CONFIG = window.APP_CONFIG || {};

function configNumber(value, fallback, min = 0) {
    const number = Number(value);
    return Number.isFinite(number) && number >= min ? number : fallback;
}

const STORAGE_KEY = 'rotationSessionData';
const TOTAL_SESSION_MINS = configNumber(APP_CONFIG.totalSessionMins, 90, 1);
const TRANSITION_MINS = configNumber(APP_CONFIG.transitionMins, 5, 0);
const NUM_ATELIERS = Math.max(1, Math.round(configNumber(APP_CONFIG.numAteliers, 6, 1)));
const SIREN_DURATION = configNumber(APP_CONFIG.sirenDurationMs, 10000, 100);
const WARNING_BEFORE_TRANSITION = configNumber(APP_CONFIG.warningBeforeTransitionMins, 5, 0);
const FIREWORKS_DURATION = 10000; // 10s
const ATELIER_COUNTDOWN_SECS = 5; // compte a rebours avant la transition
const DEFAULT_SCHEDULE_TIME = typeof APP_CONFIG.defaultScheduleTime === 'string'
    && APP_CONFIG.defaultScheduleTime.trim()
    ? APP_CONFIG.defaultScheduleTime.trim()
    : '09:50'; // heure proposee par defaut

// Duree de reference d'un atelier dans le planning initial (ateliers de meme duree).
// Chaque atelier est suivi d'une transition, y compris le dernier.
const BASE_ATELIER_SECS = Math.max(
    1,
    (TOTAL_SESSION_MINS * 60 - NUM_ATELIERS * TRANSITION_MINS * 60) / NUM_ATELIERS
);

// Mode debug : durees configurables dans conf.js.
const DEBUG_ATELIER_SECS = configNumber(APP_CONFIG.debugAtelierSecs, 15, 1);
const DEBUG_TRANSITION_SECS = configNumber(APP_CONFIG.debugTransitionSecs, 15, 0);
const DEBUG_NUM_ATELIERS = Math.max(1, Math.round(configNumber(APP_CONFIG.debugNumAteliers, 6, 1)));
const DEBUG_WARNING_SECS = configNumber(APP_CONFIG.debugWarningSecs, 5, 0);

const NORMAL_PLAN = {
    debug: false,
    totalSecs: TOTAL_SESSION_MINS * 60,
    transitionSecs: TRANSITION_MINS * 60,
    numAteliers: NUM_ATELIERS,
    baseAtelierSecs: BASE_ATELIER_SECS,
    warningSecs: WARNING_BEFORE_TRANSITION * 60
};
const DEBUG_PLAN = {
    debug: true,
    totalSecs: DEBUG_NUM_ATELIERS * (DEBUG_ATELIER_SECS + DEBUG_TRANSITION_SECS),
    transitionSecs: DEBUG_TRANSITION_SECS,
    numAteliers: DEBUG_NUM_ATELIERS,
    baseAtelierSecs: DEBUG_ATELIER_SECS,
    warningSecs: DEBUG_WARNING_SECS
};
let currentPlan = NORMAL_PLAN;

// ---- Etat de l'application ------------------------------------------

const state = {
    sessionStarted: false,
    debug: false,
    startTime: null,
    endTime: null,
    currentAtelierIndex: 0,
    isTransitioning: false,
    isSirenPlaying: false,
    transitionStartTime: null,
    atelierStartTime: null,
    transitionSignaled: false,
    scheduling: false,
    scheduledStart: null
};

let timerInterval = null;
let scheduleInterval = null;
let clockInterval = null;
let lastClockText = '';
let sessionActive = false;
let timelineInterval = null;
let timelineZonesData = [];
let timelineStateKey = null;
let timelineLastNow = '';

const BG_FILTER_STORAGE_KEY = 'backgroundFilterOpacity';
const BG_FILTER_BASE_A = 0.82;
const BG_FILTER_BASE_B = 0.88;
const BG_FILTER_DEFAULT = 85; // opacite actuelle du filtre (moyenne du degrade)

// ---- Elements DOM ----------------------------------------------------
const timerEl = document.getElementById('timer');
const phaseEl = document.getElementById('phaseName');
const subEl = document.getElementById('subMessage');
const currentAtelierEl = document.getElementById('currentAtelier');
const totalRemainingEl = document.getElementById('totalRemaining');
const atelierDurationEl = document.getElementById('atelierDuration');
const progressBar = document.getElementById('progressBar');

const startControlsEl = document.getElementById('startControls');
const statusCardEl = document.getElementById('statusCard');
const infoGridEl = document.getElementById('infoGrid');
const nextControlsEl = document.getElementById('nextControls');

const startBtn = document.getElementById('startBtn');
const testSirenBtn = document.getElementById('testSirenBtn');
const nextBtn = document.getElementById('nextBtn');

const scheduleBtn = document.getElementById('scheduleBtn');
const timeHour = document.getElementById('timeHour');
const timeMinute = document.getElementById('timeMinute');
const currentClockEl = document.getElementById('currentClock');

const scheduleZoneEl = document.getElementById('scheduleZone');
const scheduleTimerHmEl = document.getElementById('scheduleHm');
const cancelBtn = document.getElementById('cancelBtn');

const stopBtn = document.getElementById('stopBtn');
const stopModalEl = document.getElementById('stopModal');
const modalCancelBtn = document.getElementById('modalCancelBtn');
const modalConfirmBtn = document.getElementById('modalConfirmBtn');

const menuBtn = document.getElementById('menuBtn');
const appMenuEl = document.getElementById('appMenu');
const topActionsEl = document.querySelector('.top-actions');
const bgFilterSlider = document.getElementById('bgFilterSlider');
const bgFilterValue = document.getElementById('bgFilterValue');

const timelineBar = document.getElementById('timelineBar');
const timelineViewport = document.getElementById('timelineViewport');
const timelineTrack = document.getElementById('timelineTrack');
const timelineZones = document.getElementById('timelineZones');
const timelineCursor = document.getElementById('timelineCursor');
const timelineNow = document.getElementById('timelineNow');

const helpBtn = document.getElementById('helpBtn');
const helpModalEl = document.getElementById('helpModal');
const helpCloseBtn = document.getElementById('helpCloseBtn');
const helpCloseIcon = document.getElementById('helpCloseIcon');

const debugBtn = document.getElementById('debugBtn');
const easterEggToggle = document.getElementById('easterEggToggle');
const fireworksCanvas = document.getElementById('fireworksCanvas');
const atelierSplashEl = document.getElementById('atelierSplash');
const atelierSplashText = document.getElementById('atelierSplashText');

// ---- Audio -----------------------------------------------------------
let audioCtx = null;
let currentOsc = null;   // oscillator de la sirene embarquee
let currentGain = null;
let sirenTimer = null;
let chimeSources = [];   // oscillateurs planifies de la sonnerie
let chimeTimers = [];
let easterEggEnabled = false; // riff The Final Countdown a la place de la sirene

function initAudio() {
    if (!audioCtx) {
        audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    }
    if (audioCtx.state === 'suspended') audioCtx.resume();
}

// Coupe immediatement la sonnerie, y compris les notes deja planifiees.
function stopChime() {
    chimeSources.forEach((osc) => {
        try { osc.stop(); } catch (e) {}
    });
    chimeSources = [];
    chimeTimers.forEach((t) => { try { clearTimeout(t); } catch (e) {} });
    chimeTimers = [];
}

function stopSiren() {
    if (currentOsc) {
        try { currentOsc.stop(); } catch (e) {}
        currentOsc = null;
        currentGain = null;
    }
    stopChime();
    if (sirenTimer) { clearTimeout(sirenTimer); sirenTimer = null; }
    state.isSirenPlaying = false;
}

function playEmbeddedSiren() {
    initAudio();
    state.isSirenPlaying = true;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();

    // forme d'onde douce (sine) au lieu de sawtooth -> beaucoup moins agressive
    osc.type = 'sine';
    // frequences plus basses et plus chaudes (G4 -> C5), balayage plus lent
    const fLow = 392, fHigh = 523;   // G4 -> C5
    const sweep = 1.5;               // secondes pour aller ou revenir (plus calme)
    const cycle = sweep * 2;         // durée d'un cycle complet aller-retour
    const startAt = audioCtx.currentTime;
    const total = SIREN_DURATION / 1000;

    // Enchaine les cycles jusqu'a couvrir toute la duree de la sirene (10s),
    // y compris un dernier cycle partiel si la duree n'est pas un multiple exact.
    for (let t = 0; t < total; t += cycle) {
        const t0 = startAt + t;
        const tMid = startAt + Math.min(t + sweep, total);
        const tEnd = startAt + Math.min(t + cycle, total);
        osc.frequency.setValueAtTime(fLow, t0);
        osc.frequency.linearRampToValueAtTime(fHigh, tMid);
        if (tEnd > tMid) osc.frequency.linearRampToValueAtTime(fLow, tEnd);
    }

    // envelope de volume douce : montée progressive, puis descente lente en fin de sirene
    gain.gain.setValueAtTime(0, startAt);
    gain.gain.linearRampToValueAtTime(0.15, startAt + 0.4);
    gain.gain.setValueAtTime(0.15, startAt + total - 1);
    gain.gain.linearRampToValueAtTime(0.001, startAt + total);

    osc.connect(gain);
    gain.connect(audioCtx.destination);

    osc.start(startAt);
    osc.stop(startAt + total);
    currentOsc = osc;
    currentGain = gain;
    sirenTimer = setTimeout(() => {
        state.isSirenPlaying = false;
    }, SIREN_DURATION);
}

function playSiren() {
    stopSiren();
    playEmbeddedSiren();
}

// Sonnerie douce : notes progressives (arpege de Do majeur montant) -> signal de fin d'atelier / de pause
// On utilise une onde sine pure + enveloppe de cloche (attack tres court, decay doux) -> apaisant
// La sonnerie enchaine ses boucles pendant SIREN_DURATION (10s au total).

// joue une boucle d'arpege (4 notes) entre les instants audio 'startAt' et 'endAt'
function playOneChimeCycle(startAt, endAt) {
    const notes = [523.25, 659.25, 783.99, 1046.5]; // C5 E5 G5 C6
    const gap = 0.35;  // espace entre le debut de chaque note
    const dur = 1.35;  // tenue de chaque note

    notes.forEach((freq, i) => {
        const t = startAt + i * gap;
        if (t >= endAt) return;

        // Derniere note eventuellement raccourcie pour ne pas depasser la fin de la sirene.
        const noteDur = Math.min(dur, endAt - t);
        if (noteDur <= 0.02) return;

        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, t);

        // enveloppe de cloche : attack tres court, decay exponentiel doux
        gain.gain.setValueAtTime(0, t);
        gain.gain.linearRampToValueAtTime(0.18, t + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, t + noteDur);

        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start(t);
        // Arret a un instant audio ABSOLU (et non un setTimeout relatif) :
        // c'est ce qui permet aux boucles suivantes de bien s'enchainer.
        osc.stop(t + noteDur + 0.05);

        chimeSources.push(osc);
    });
}

// ---- Easter egg : riff "The Final Countdown" (Europe) ----------------
// Melodie instrumentale encodee en numeros MIDI. Phrase de 8 s
// (4 mesures a 120 BPM), bouclee pour remplir les 10 s.
const FINAL_COUNTDOWN_PHRASE_SEC = 8;
const FINAL_COUNTDOWN_RIFF = [
    { at: 0.00, midi: 73, dur: 0.12 },   // C#5
    { at: 0.125, midi: 71, dur: 0.10 },  // B4
    { at: 0.25, midi: 73, dur: 0.25 },   // C#5
    { at: 0.75, midi: 66, dur: 1.20 },   // F#4
    { at: 2.00, midi: 74, dur: 0.12 },   // D5
    { at: 2.125, midi: 73, dur: 0.10 },  // C#5
    { at: 2.25, midi: 74, dur: 0.12 },   // D5
    { at: 2.50, midi: 73, dur: 0.12 },   // C#5
    { at: 2.75, midi: 71, dur: 1.20 },   // B4
    { at: 4.00, midi: 74, dur: 0.12 },   // D5
    { at: 4.125, midi: 73, dur: 0.10 },  // C#5
    { at: 4.25, midi: 74, dur: 0.12 },   // D5
    { at: 4.75, midi: 66, dur: 1.20 },   // F#4
    { at: 6.00, midi: 71, dur: 0.12 },   // B4
    { at: 6.125, midi: 69, dur: 0.10 },  // A4
    { at: 6.25, midi: 71, dur: 0.12 },   // B4
    { at: 6.50, midi: 69, dur: 0.12 },   // A4
    { at: 6.75, midi: 68, dur: 0.12 },   // G#4
    { at: 7.00, midi: 71, dur: 0.12 },   // B4
    { at: 7.25, midi: 69, dur: 0.60 }    // A4
];

function makeSoftDriveCurve() {
    const n = 1024;
    const curve = new Float32Array(n);
    for (let i = 0; i < n; i++) {
        const x = (i * 2) / n - 1;
        curve[i] = Math.tanh(x * 2.0);
    }
    return curve;
}

function playFinalCountdownRiff(startAt, endAt) {
    const total = endAt - startAt;
    const phraseSec = FINAL_COUNTDOWN_PHRASE_SEC;

    // Niveau cale sur la sirene classique (~0,23 de crete). Deux saws
    // desaccordes donnent le cote "synth brass" ; une legere saturation
    // fait ressortir la melodie sans la transformer en guitare distordue.
    const master = audioCtx.createGain();
    master.gain.setValueAtTime(0.45, startAt);

    const highpass = audioCtx.createBiquadFilter();
    highpass.type = 'highpass';
    highpass.frequency.setValueAtTime(80, startAt);
    highpass.Q.setValueAtTime(0.7, startAt);

    const filter = audioCtx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(3200, startAt);
    filter.Q.setValueAtTime(0.7, startAt);

    const shaper = audioCtx.createWaveShaper();
    shaper.curve = makeSoftDriveCurve();
    shaper.oversample = '2x';

    highpass.connect(filter);
    filter.connect(shaper);
    shaper.connect(master);
    master.connect(audioCtx.destination);

    const scheduleNote = (midi, when, dur) => {
        if (when >= endAt) return;
        const d = Math.min(dur, endAt - when);
        if (d <= 0.02) return;

        const freq = 440 * Math.pow(2, (midi - 69) / 12);
        const gain = audioCtx.createGain();
        const attack = Math.min(0.02, d * 0.4);
        gain.gain.setValueAtTime(0, when);
        gain.gain.linearRampToValueAtTime(0.15, when + attack);
        if (d > attack + 0.04) {
            gain.gain.setValueAtTime(0.15, when + d - 0.04);
            gain.gain.linearRampToValueAtTime(0.0001, when + d);
        } else {
            gain.gain.linearRampToValueAtTime(0.0001, when + d);
        }
        gain.connect(highpass);

        [-7, 7].forEach((detune) => {
            const osc = audioCtx.createOscillator();
            osc.type = 'sawtooth';
            osc.frequency.setValueAtTime(freq, when);
            osc.detune.setValueAtTime(detune, when);
            osc.connect(gain);
            osc.start(when);
            osc.stop(when + d + 0.02);
            chimeSources.push(osc);
        });
    };

    for (let loopStart = 0; loopStart < total; loopStart += phraseSec) {
        for (const ev of FINAL_COUNTDOWN_RIFF) {
            const when = startAt + loopStart + ev.at;
            if (when >= endAt) continue;
            scheduleNote(ev.midi, when, ev.dur);
        }
    }
}

// Sonnerie qui boucle pendant SIREN_DURATION (10s au total).
// On pré-planifie TOUTES les boucles d'un seul tenant, avec des instants audio absolus.
// Plus aucune recursivite de setTimeout : la boucle ne s'arrête jamais en cours de route
// (un onglet au repos peut écrêter les setTimeout récursifs -> sinon 1 seule boucle).
function playChime() {
    initAudio();
    stopChime();   // coupe toute sonnerie precedente (empilement possible au clic repeté)
    state.isSirenPlaying = true;

    const total = SIREN_DURATION / 1000;          // 10s au total
    chimeSources = [];
    chimeTimers = [];
    const startAt = audioCtx.currentTime;

    if (easterEggEnabled) {
        playFinalCountdownRiff(startAt, startAt + total);
    } else {
        const gap = 0.35, dur = 1.35;
        const cycleLen = (4 - 1) * gap + dur + 0.1;   // 2,5s par boucle
        const nbCycles = Math.ceil(total / cycleLen); // assez de boucles pour couvrir 10s
        for (let c = 0; c < nbCycles; c++) {
            playOneChimeCycle(startAt + c * cycleLen, startAt + total);
        }
    }

    // Les notes sont arretees a la fin des 10s par leurs stop() absolus ;
    // ce timer ne sert qu'a remettre l'etat a zero.
    chimeTimers.push(setTimeout(() => {
        chimeSources = [];
        chimeTimers = [];
        state.isSirenPlaying = false;
    }, SIREN_DURATION));
}

// ---- Annonce d'atelier et compte a rebours -------------------------
let splashTimer = null;
let countdownValue = null;

function showAtelierSplash(index) {
    countdownValue = null;
    if (splashTimer) { clearTimeout(splashTimer); splashTimer = null; }
    atelierSplashText.textContent = `Atelier ${index + 1}`;
    atelierSplashEl.classList.remove('hidden', 'countdown', 'pulse', 'animate');
    void atelierSplashEl.offsetWidth; // redemarre l'animation CSS
    atelierSplashEl.classList.add('animate');
    splashTimer = setTimeout(() => {
        atelierSplashEl.classList.add('hidden');
        atelierSplashEl.classList.remove('animate');
        splashTimer = null;
    }, 2600);
}

function showAtelierCountdown(value) {
    if (countdownValue === value && !atelierSplashEl.classList.contains('hidden')) return;
    countdownValue = value;
    if (splashTimer) { clearTimeout(splashTimer); splashTimer = null; }
    atelierSplashEl.classList.remove('hidden', 'animate', 'pulse');
    atelierSplashEl.classList.add('countdown');
    atelierSplashText.textContent = String(value);
    void atelierSplashEl.offsetWidth; // relance le battement a chaque seconde
    atelierSplashEl.classList.add('pulse');
}

function hideAtelierCountdown() {
    if (countdownValue === null) return;
    countdownValue = null;
    atelierSplashEl.classList.add('hidden');
    atelierSplashEl.classList.remove('countdown', 'pulse');
}

function hideAtelierSplash() {
    if (splashTimer) { clearTimeout(splashTimer); splashTimer = null; }
    countdownValue = null;
    atelierSplashEl.classList.add('hidden');
    atelierSplashEl.classList.remove('animate', 'countdown', 'pulse');
}

// ---- Feu d'artifice plein ecran (silencieux) ------------------------
let fireworksCtx = null;
let fireworksParticles = [];
let fireworksRaf = null;
let fireworksActive = false;
let fireworksEndAt = 0;
let fireworksLastLaunch = 0;
let fireworksLastFrame = 0;
let fireworksW = 0;
let fireworksH = 0;

function resizeFireworksCanvas() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    fireworksW = window.innerWidth;
    fireworksH = window.innerHeight;
    fireworksCanvas.width = Math.max(1, Math.floor(fireworksW * dpr));
    fireworksCanvas.height = Math.max(1, Math.floor(fireworksH * dpr));
    fireworksCanvas.style.width = `${fireworksW}px`;
    fireworksCanvas.style.height = `${fireworksH}px`;
    if (fireworksCtx) fireworksCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function spawnFireworkBurst() {
    const hue = Math.random() * 360;
    const cx = fireworksW * (0.12 + Math.random() * 0.76);
    const cy = fireworksH * (0.08 + Math.random() * 0.44);
    const count = 70 + Math.floor(Math.random() * 50);

    for (let i = 0; i < count; i++) {
        const angle = Math.random() * Math.PI * 2;
        const speed = 55 + Math.random() * 235;
        const white = Math.random() < 0.07;
        fireworksParticles.push({
            x: cx,
            y: cy,
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed,
            life: 0,
            maxLife: 1.0 + Math.random() * 1.1,
            hue: white ? 0 : (hue + Math.random() * 50 - 25 + 360) % 360,
            sat: white ? 0 : 100,
            light: white ? 96 : 55 + Math.random() * 20,
            size: 1.2 + Math.random() * 1.8,
            drag: 0.982 + Math.random() * 0.008,
            gravity: 55 + Math.random() * 35
        });
    }
}

function startFireworks() {
    if (!fireworksCanvas || typeof fireworksCanvas.getContext !== 'function') return;
    if (!fireworksCtx) fireworksCtx = fireworksCanvas.getContext('2d');
    if (!fireworksCtx) return;

    if (fireworksRaf) { cancelAnimationFrame(fireworksRaf); fireworksRaf = null; }
    fireworksParticles = [];
    fireworksActive = true;
    fireworksCanvas.classList.remove('hidden');
    fireworksCanvas.style.opacity = '1';
    resizeFireworksCanvas();
    fireworksCtx.clearRect(0, 0, fireworksW, fireworksH);

    const now = performance.now();
    fireworksEndAt = now + FIREWORKS_DURATION;
    fireworksLastLaunch = now;
    fireworksLastFrame = now;
    spawnFireworkBurst();

    const frame = (t) => {
        if (!fireworksActive) return;
        const dt = Math.min(0.05, Math.max(0.001, (t - fireworksLastFrame) / 1000));
        fireworksLastFrame = t;

        // Efface progressivement l'image precedente pour creer des trainees,
        // sans assombrir la page (le canvas reste transparent).
        fireworksCtx.globalCompositeOperation = 'destination-out';
        fireworksCtx.fillStyle = 'rgba(0, 0, 0, 0.16)';
        fireworksCtx.fillRect(0, 0, fireworksW, fireworksH);
        fireworksCtx.globalCompositeOperation = 'lighter';

        if (t < fireworksEndAt && t - fireworksLastLaunch > 240) {
            spawnFireworkBurst();
            if (Math.random() < 0.35) spawnFireworkBurst();
            fireworksLastLaunch = t;
        }

        for (let i = fireworksParticles.length - 1; i >= 0; i--) {
            const p = fireworksParticles[i];
            p.life += dt;
            if (p.life >= p.maxLife) {
                fireworksParticles.splice(i, 1);
                continue;
            }

            const drag = Math.pow(p.drag, dt * 60);
            p.vx *= drag;
            p.vy = p.vy * drag + p.gravity * dt;
            const prevX = p.x;
            const prevY = p.y;
            p.x += p.vx * dt;
            p.y += p.vy * dt;

            const alpha = Math.pow(1 - p.life / p.maxLife, 1.4);
            const color = `hsla(${p.hue}, ${p.sat}%, ${p.light}%, ${alpha})`;

            fireworksCtx.strokeStyle = color;
            fireworksCtx.lineWidth = Math.max(0.6, p.size * 0.7);
            fireworksCtx.beginPath();
            fireworksCtx.moveTo(prevX, prevY);
            fireworksCtx.lineTo(p.x, p.y);
            fireworksCtx.stroke();

            fireworksCtx.fillStyle = color;
            fireworksCtx.beginPath();
            fireworksCtx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
            fireworksCtx.fill();
        }

        if (t >= fireworksEndAt) {
            fireworksCanvas.style.opacity = '0';
        }
        if (t < fireworksEndAt + 500) {
            fireworksRaf = requestAnimationFrame(frame);
        } else {
            stopFireworks();
        }
    };

    fireworksRaf = requestAnimationFrame(frame);
}

function stopFireworks() {
    fireworksActive = false;
    if (fireworksRaf) { cancelAnimationFrame(fireworksRaf); fireworksRaf = null; }
    fireworksParticles = [];
    if (fireworksCanvas) {
        fireworksCanvas.classList.add('hidden');
        fireworksCanvas.style.opacity = '1';
    }
    if (fireworksCtx) fireworksCtx.clearRect(0, 0, fireworksW, fireworksH);
}



// ---- Persistance localStorage ---------------------------------------
function saveState() {
    try {
        const data = {
            v: 1,
            sessionStarted: state.sessionStarted,
            debug: state.debug,
            startTime: state.startTime,
            currentAtelierIndex: state.currentAtelierIndex,
            isTransitioning: state.isTransitioning,
            transitionStartTime: state.transitionStartTime,
            atelierStartTime: state.atelierStartTime,
            transitionSignaled: state.transitionSignaled,
            scheduling: state.scheduling,
            scheduledStart: state.scheduledStart
        };
        localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch (e) {}
}

function loadState() {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) return null;
        return JSON.parse(raw);
    } catch (e) {
        return null;
    }
}

// ---- Utilitaires -----------------------------------------------------
function formatTime(seconds) {
    const m = Math.floor(Math.abs(seconds) / 60);
    const s = Math.floor(Math.abs(seconds) % 60);
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function defaultScheduleTime() {
    return DEFAULT_SCHEDULE_TIME;
}

// Remplit les deux listes deroulantes avec un format 24 h strict.
function fillTimeSelectors() {
    for (let h = 0; h < 24; h++) {
        const value = String(h).padStart(2, '0');
        const option = document.createElement('option');
        option.value = value;
        option.textContent = value;
        timeHour.appendChild(option);
    }
    for (let m = 0; m < 60; m++) {
        const value = String(m).padStart(2, '0');
        const option = document.createElement('option');
        option.value = value;
        option.textContent = value;
        timeMinute.appendChild(option);
    }
}

function getScheduleTime() {
    return `${timeHour.value}:${timeMinute.value}`;
}

function setScheduleTime(value) {
    const parts = String(value || '00:00').split(':');
    const hh = Math.min(23, Math.max(0, parseInt(parts[0], 10) || 0));
    const mm = Math.min(59, Math.max(0, parseInt(parts[1], 10) || 0));
    timeHour.value = String(hh).padStart(2, '0');
    timeMinute.value = String(mm).padStart(2, '0');
}

// Horloge murale en 24 h, sans les secondes.
function updateCurrentClock() {
    const now = new Date();
    const text = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    if (text !== lastClockText) {
        lastClockText = text;
        currentClockEl.textContent = text;
    }
}

function startCurrentClock() {
    updateCurrentClock();
    if (clockInterval) clearInterval(clockInterval);
    clockInterval = setInterval(updateCurrentClock, 1000);
}

// Heure de fin planifiee (timestamp absolu) de l'atelier, issue du planning
// initial : ateliers de duree de reference, separes par les transitions.
// Cette heure de fin ne depend PAS de l'heure de demarrage reelle : demarrer
// plus tot allonge l'atelier, demarrer plus tard le raccourcit, mais la fin
// et le declenchement de la transition restent ceux du planning.
function getPlannedAtelierEndTime(atelierIndex) {
    const endOffsetSecs = (atelierIndex + 1) * currentPlan.baseAtelierSecs
        + atelierIndex * currentPlan.transitionSecs;
    return state.startTime + endOffsetSecs * 1000;
}

// ---- Vues ------------------------------------------------------------
function showSessionUI() {
    startControlsEl.classList.add('hidden');
    scheduleZoneEl.classList.add('hidden');
    statusCardEl.classList.remove('hidden');
    infoGridEl.classList.remove('hidden');
    progressBar.style.display = '';
    hideNextControls();
    document.body.classList.remove('warning-mode');
}

function showScheduleUI() {
    hideTimeline();
    startControlsEl.classList.add('hidden');
    statusCardEl.classList.add('hidden');
    infoGridEl.classList.add('hidden');
    progressBar.style.display = 'none';
    scheduleZoneEl.classList.remove('hidden');
    scheduleBtn.classList.add('active');
    hideNextControls();
    document.body.classList.remove('warning-mode');
}

function showDefaultUI() {
    hideTimeline();
    scheduleZoneEl.classList.add('hidden');
    startControlsEl.classList.remove('hidden');
    statusCardEl.classList.remove('hidden');
    infoGridEl.classList.remove('hidden');
    progressBar.style.display = '';
    scheduleBtn.classList.remove('active');
    timeHour.disabled = false;
    timeMinute.disabled = false;
    hideNextControls();
    document.body.classList.remove('warning-mode');
}

// Etat du bouton "Arreter la session" dans le menu.
function setSessionActive(active) {
    sessionActive = !!active;
    stopBtn.disabled = !sessionActive;
    testSirenBtn.disabled = sessionActive;
}

// ---- Frise chronologique --------------------------------------------
function timelineUsesSeconds() {
    return currentPlan.debug
        || currentPlan.transitionSecs < 60
        || currentPlan.baseAtelierSecs % 60 !== 0
        || currentPlan.totalSecs % 60 !== 0;
}

function formatTimelineClock(timestamp) {
    const date = new Date(timestamp);
    const hh = String(date.getHours()).padStart(2, '0');
    const mm = String(date.getMinutes()).padStart(2, '0');
    if (!timelineUsesSeconds()) return `${hh}:${mm}`;
    const ss = String(date.getSeconds()).padStart(2, '0');
    return `${hh}:${mm}:${ss}`;
}

function isTimelineZoneCurrent(zone) {
    if (!sessionActive) return false;
    return state.isTransitioning
        ? zone.type === 'transition' && zone.index === state.currentAtelierIndex
        : zone.type === 'atelier' && zone.index === state.currentAtelierIndex;
}

function isTimelineZoneComplete(zone) {
    if (!sessionActive) return false;
    if (zone.type === 'atelier') {
        return zone.index < state.currentAtelierIndex
            || (zone.index === state.currentAtelierIndex && state.isTransitioning);
    }
    return zone.index < state.currentAtelierIndex;
}

function updateTimelineClasses() {
    timelineZonesData.forEach((zone) => {
        const current = isTimelineZoneCurrent(zone);
        const complete = isTimelineZoneComplete(zone);
        zone.el.classList.toggle('is-current', current);
        zone.el.classList.toggle('is-complete', complete && !current);
    });
}

function updateTimeline() {
    if (!sessionActive || timelineBar.classList.contains('hidden') || !state.startTime) return;

    const now = Date.now();
    const totalMs = currentPlan.totalSecs * 1000;
    const progress = totalMs > 0
        ? Math.min(1, Math.max(0, (now - state.startTime) / totalMs))
        : 0;

    timelineCursor.style.left = `${(progress * 100).toFixed(4)}%`;

    const nowText = formatTimelineClock(now);
    if (nowText !== timelineLastNow) {
        timelineLastNow = nowText;
        timelineNow.textContent = nowText;
    }

    const stateKey = `${sessionActive ? 1 : 0}:${state.currentAtelierIndex}:${state.isTransitioning ? 1 : 0}`;
    if (stateKey !== timelineStateKey) {
        timelineStateKey = stateKey;
        updateTimelineClasses();
    }

    const trackWidth = timelineTrack.clientWidth || 0;
    const viewWidth = timelineViewport.clientWidth || 0;
    if (trackWidth > viewWidth && viewWidth > 0) {
        const cursorX = progress * trackWidth;
        const scrollLeft = timelineViewport.scrollLeft || 0;
        const margin = 60;
        if (cursorX < scrollLeft + margin) {
            timelineViewport.scrollLeft = Math.max(0, cursorX - margin);
        } else if (cursorX > scrollLeft + viewWidth - margin) {
            timelineViewport.scrollLeft = Math.min(trackWidth - viewWidth, cursorX - viewWidth + margin);
        }
    }
}

function addTimelineZone(type, index, startMs, endMs) {
    const totalMs = currentPlan.totalSecs * 1000;
    const widthPct = totalMs > 0 ? ((endMs - startMs) / totalMs) * 100 : 0;

    const zoneEl = document.createElement('div');
    zoneEl.className = `timeline-zone is-${type}`;
    zoneEl.style.flexBasis = `${widthPct.toFixed(4)}%`;
    zoneEl.title = `${type === 'atelier' ? 'Atelier' : 'Transition'} ${index + 1} : `
        + `${formatTimelineClock(startMs)} → ${formatTimelineClock(endMs)}`;

    const nameEl = document.createElement('span');
    nameEl.className = 'tz-name';
    nameEl.textContent = `${type === 'atelier' ? 'Atelier' : 'Transition'} ${index + 1}`;

    const timesEl = document.createElement('span');
    timesEl.className = 'tz-times';
    const startEl = document.createElement('span');
    startEl.textContent = formatTimelineClock(startMs);
    const sepEl = document.createElement('span');
    sepEl.className = 'tz-sep';
    sepEl.textContent = '→';
    const endEl = document.createElement('span');
    endEl.textContent = formatTimelineClock(endMs);
    timesEl.appendChild(startEl);
    timesEl.appendChild(sepEl);
    timesEl.appendChild(endEl);

    zoneEl.appendChild(nameEl);
    zoneEl.appendChild(timesEl);
    timelineZones.appendChild(zoneEl);
    timelineZonesData.push({ type, index, el: zoneEl, startMs, endMs });
}

function buildTimeline() {
    timelineZonesData = [];
    timelineZones.innerHTML = '';
    timelineStateKey = null;
    timelineLastNow = '';

    if (!state.startTime || currentPlan.totalSecs <= 0) return;

    const numAteliers = currentPlan.numAteliers;
    const baseSecs = currentPlan.baseAtelierSecs;
    const transitionSecs = currentPlan.transitionSecs;
    const start = state.startTime;

    for (let i = 0; i < numAteliers; i++) {
        const atelierStartMs = start + i * (baseSecs + transitionSecs) * 1000;
        const atelierEndMs = atelierStartMs + baseSecs * 1000;
        addTimelineZone('atelier', i, atelierStartMs, atelierEndMs);

        const transitionStartMs = atelierEndMs;
        const transitionEndMs = transitionStartMs + transitionSecs * 1000;
        addTimelineZone('transition', i, transitionStartMs, transitionEndMs);
    }

    updateTimelineClasses();
}

function showTimeline() {
    timelineBar.classList.remove('hidden');
    document.body.classList.add('timeline-open');
    buildTimeline();
    updateTimeline();

    if (timelineInterval) clearInterval(timelineInterval);
    timelineInterval = setInterval(updateTimeline, 250);
}

function hideTimeline() {
    if (timelineInterval) { clearInterval(timelineInterval); timelineInterval = null; }
    timelineBar.classList.add('hidden');
    document.body.classList.remove('timeline-open');
    timelineZonesData = [];
    timelineStateKey = null;
    timelineLastNow = '';
}

// Affiche/cache le bouton "atelier suivant" : on toggle la classe .hidden du contenaire parent
// (display:none cache tout l'arbre) ET l'affichage du bouton lui-meme. Ce dernier est nécessaire
// car le CSS definit .btn-next { display:none } ; le style inline l'emprit donc sur ce defaut.
function showNextControls() {
    // Pas d'atelier suivant apres le dernier atelier.
    if (state.currentAtelierIndex >= currentPlan.numAteliers - 1) {
        hideNextControls();
        return;
    }
    nextControlsEl.classList.remove('hidden');
    nextBtn.style.display = 'block';
}
function hideNextControls() {
    nextControlsEl.classList.add('hidden');
    nextBtn.style.display = 'none';
}

// ---- Boucle principale ----------------------------------------------
function tick() {
    const now = new Date().getTime();
    const timeElapsedTotal = (now - state.startTime) / 1000;
    const totalRemainingSecs = Math.max(0, currentPlan.totalSecs - timeElapsedTotal);

    totalRemainingEl.textContent = formatTime(totalRemainingSecs);

    if (totalRemainingSecs <= 0) {
        // Feu d'artifice aussi a la fin du dernier atelier (pas pendant une pause).
        finishSession(!state.isTransitioning);
        return;
    }

    if (!state.isTransitioning) {
        // MODE ATELIER
        // L'heure de fin est celle du planning initial : elle ne depend pas de
        // l'heure de demarrage reelle. Demarrer tot allonge l'atelier, demarrer
        // tard le raccourcit, mais la fin et la transition restent inchangees.
        const atelierEndTime = getPlannedAtelierEndTime(state.currentAtelierIndex);
        const tempsRestantDansAtelier = (atelierEndTime - now) / 1000;
        const dureeAtelierPrevue = (atelierEndTime - state.atelierStartTime) / 1000;
        const tempsEcouleDepuisDebutAtelier = (now - state.atelierStartTime) / 1000;

        phaseEl.textContent = `Atelier ${state.currentAtelierIndex + 1}`;
        timerEl.textContent = formatTime(Math.max(0, tempsRestantDansAtelier));
        currentAtelierEl.textContent = state.currentAtelierIndex + 1;
        atelierDurationEl.textContent = formatTime(Math.max(0, dureeAtelierPrevue));
        const progressionAtelier = dureeAtelierPrevue > 0
            ? Math.min(100, Math.max(0, (tempsEcouleDepuisDebutAtelier / dureeAtelierPrevue) * 100))
            : 100;
        progressBar.style.width = `${progressionAtelier}%`;

        // Meme valeur que les secondes affichees par le timer (floor), pour
        // eviter un decalage du type overlay 5 / timer 00:04.
        const atelierSecondsLeft = Math.floor(Math.max(0, tempsRestantDansAtelier));
        if (atelierSecondsLeft > 0 && atelierSecondsLeft <= ATELIER_COUNTDOWN_SECS) {
            showAtelierCountdown(atelierSecondsLeft);
        } else {
            hideAtelierCountdown();
        }

        if (tempsRestantDansAtelier <= 0 && !state.isSirenPlaying && !state.transitionSignaled) {
            startTransition(atelierEndTime);
        } else if (tempsRestantDansAtelier <= currentPlan.warningSecs && tempsRestantDansAtelier > 0) {
            document.body.classList.add('warning-mode');
            subEl.textContent = "Changement d'atelier imminent !";
            subEl.style.color = 'var(--danger)';
        } else {
            document.body.classList.remove('warning-mode');
            subEl.textContent = "Atelier en cours...";
            subEl.style.color = 'var(--text-muted)';
        }

    } else {
        // MODE TRANSITION
        const tempsEcouleDepuisTransition = (now - state.transitionStartTime) / 1000;
        const tempsRestantTransition = Math.max(0, currentPlan.transitionSecs - tempsEcouleDepuisTransition);
        const isFinalTransition = state.currentAtelierIndex >= currentPlan.numAteliers - 1;

        phaseEl.textContent = isFinalTransition ? "Transition finale" : "Transition";
        showNextControls();
        timerEl.textContent = formatTime(tempsRestantTransition);
        currentAtelierEl.textContent = "--";
        atelierDurationEl.textContent = "--";
        subEl.textContent = isFinalTransition
            ? "Dernière transition avant la fin de session..."
            : "Préparez le prochain atelier...";
        subEl.style.color = 'var(--accent)';
        progressBar.style.width = `${Math.min(100, (tempsEcouleDepuisTransition / Math.max(1, currentPlan.transitionSecs)) * 100)}%`;

        if (tempsRestantTransition <= 0 && !state.isSirenPlaying && !state.transitionSignaled) {
            playChime(); // sonnerie douce (boucle 10s) en fin de pause
            state.transitionSignaled = true;
            saveState();
        }

        if (tempsRestantTransition <= 0) {
            document.body.classList.add('warning-mode');
        } else {
            document.body.classList.remove('warning-mode');
        }
    }
}

// ---- Actions ---------------------------------------------------------
function startSession(plan = NORMAL_PLAN) {
    initAudio();
    closeAppMenu();
    currentPlan = plan;
    state.debug = !!plan.debug;
    debugBtn.disabled = true;
    setSessionActive(true);
    stopFireworks();
    if (scheduleInterval) { clearInterval(scheduleInterval); scheduleInterval = null; }

    state.sessionStarted = true;
    const now = new Date().getTime();
    state.startTime = now;
    state.currentAtelierIndex = 0;
    state.isTransitioning = false;
    state.transitionStartTime = null;
    state.atelierStartTime = now;
    state.transitionSignaled = false;
    state.scheduling = false;
    state.scheduledStart = null;

    stopSiren();
    hideNextControls();
    saveState();
    showSessionUI();
    showTimeline();
    showAtelierSplash(0);

    if (timerInterval) clearInterval(timerInterval);
    timerInterval = setInterval(tick, 1000);
    tick();
}

function scheduleStart() {
    if (state.sessionStarted) return;
    closeAppMenu();
    setSessionActive(false);
    const parts = getScheduleTime().split(':');
    const hh = parseInt(parts[0], 10);
    const mm = parseInt(parts[1], 10);
    if (isNaN(hh) || isNaN(mm)) {
        timeHour.focus();
        return;
    }

    // demarrage a HH:MM:00 (secondes ignores)
    const target = new Date();
    target.setHours(hh, mm, 0, 0);

    // si l'heure deja passee -> prochaine occurrence (demain)
    if (target.getTime() <= new Date().getTime()) {
        target.setDate(target.getDate() + 1);
    }

    stopSiren();
    state.scheduling = true;
    state.scheduledStart = target.getTime();
    debugBtn.disabled = true;
    saveState();

    showScheduleUI();
    updateScheduleTimer();
    if (scheduleInterval) clearInterval(scheduleInterval);
    scheduleInterval = setInterval(updateScheduleTimer, 1000);
}

function cancelSchedule() {
    stopSiren();
    if (scheduleInterval) { clearInterval(scheduleInterval); scheduleInterval = null; }
    state.scheduling = false;
    state.scheduledStart = null;
    debugBtn.disabled = false;
    setSessionActive(false);
    saveState();
    showDefaultUI();
}

function updateScheduleTimer() {
    const now = new Date().getTime();
    const diff = state.scheduledStart - now;
    if (diff <= 0) {
        if (scheduleInterval) { clearInterval(scheduleInterval); scheduleInterval = null; }
        startSession();
        return;
    }
    const totalSec = Math.floor(diff / 1000);
    const H = Math.floor(totalSec / 3600);
    const M = Math.floor((totalSec % 3600) / 60);
    const S = totalSec % 60;
    const hm = `${String(H).padStart(2, '0')}:${String(M).padStart(2, '0')}`;
    const sec = `:${String(S).padStart(2, '0')}`;
    scheduleTimerHmEl.innerHTML = `${hm}<span class="timer-sec">${sec}</span>`;
}

function nextAtelier() {
    // Le dernier atelier n'a pas de suivant : on ignore le clic sur l'ecran final.
    if (state.currentAtelierIndex >= currentPlan.numAteliers - 1) return;

    state.currentAtelierIndex++;
    state.isTransitioning = false;
    state.transitionStartTime = null;
    state.transitionSignaled = false;
    const now = new Date().getTime();
    state.atelierStartTime = now;
    stopSiren();
    hideNextControls();
    showAtelierSplash(state.currentAtelierIndex);
    saveState();
    tick();
}

function finishSession(withFireworks = false) {
    if (timerInterval) { clearInterval(timerInterval); timerInterval = null; }
    stopSiren();
    debugBtn.disabled = false;
    setSessionActive(false);
    hideTimeline();
    hideAtelierSplash();
    if (withFireworks) startFireworks();
    phaseEl.textContent = "Séminaire Terminé";
    timerEl.textContent = "00:00";
    subEl.textContent = "Félicitations !";
    currentAtelierEl.textContent = "--";
    atelierDurationEl.textContent = "--";
    progressBar.style.width = "100%";
    startBtn.textContent = "Recommencer";
    saveState();
    showDefaultUI();
}

function startTransition(startAt) {
    state.isTransitioning = true;
    // La transition se declenche a l'heure de fin planifiee de l'atelier.
    // Si le tick arrive apres cette heure, on conserve l'instant planifie
    // pour ne pas decaler la suite du planning.
    state.transitionStartTime = startAt || new Date().getTime();
    hideAtelierSplash();
    playChime(); // sonnerie douce a la fin de l'atelier
    startFireworks(); // feu d'artifice silencieux pendant le debut de la pause
    saveState();
}

// ---- Recuperation / demarrage via l'etat charge ----------------------
function bootstrap(loaded) {
    setScheduleTime(defaultScheduleTime());
    currentPlan = (loaded && loaded.debug) ? DEBUG_PLAN : NORMAL_PLAN;
    state.debug = !!(loaded && loaded.debug);

    if (!loaded) {
        debugBtn.disabled = false;
        setSessionActive(false);
        resetUI();
        showDefaultUI();
        return;
    }

    // session en cours
    if (loaded.sessionStarted && loaded.startTime) {
        state.sessionStarted = true;
        state.startTime = loaded.startTime;
        state.currentAtelierIndex = loaded.currentAtelierIndex || 0;
        state.isTransitioning = !!loaded.isTransitioning;
        state.transitionStartTime = loaded.transitionStartTime || null;
        state.atelierStartTime = loaded.atelierStartTime || new Date().getTime();
        state.transitionSignaled = !!loaded.transitionSignaled;
        debugBtn.disabled = true;
        setSessionActive(true);

        showSessionUI();

        // Session deja terminee pendant l'absence : on affiche l'ecran final
        // sans rejouer le feu d'artifice.
        const elapsedSecs = (new Date().getTime() - state.startTime) / 1000;
        if (elapsedSecs >= currentPlan.totalSecs) {
            finishSession(false);
            return;
        }

        // si transition deja terminee, on recupere l'etat du bouton suivant
        if (state.isTransitioning && state.transitionSignaled) {
            showNextControls();
        }
        showTimeline();
        if (timerInterval) clearInterval(timerInterval);
        timerInterval = setInterval(tick, 1000);
        tick();
        return;
    }

    // demarrage programme
    if (loaded.scheduling && loaded.scheduledStart) {
        currentPlan = NORMAL_PLAN;
        state.debug = false;
        state.scheduling = true;
        state.scheduledStart = loaded.scheduledStart;
        debugBtn.disabled = true;
        setSessionActive(false);
        showScheduleUI();
        if (scheduleInterval) clearInterval(scheduleInterval);
        scheduleInterval = setInterval(updateScheduleTimer, 1000);
        updateScheduleTimer();
        return;
    }

    currentPlan = NORMAL_PLAN;
    state.debug = false;
    debugBtn.disabled = false;
    setSessionActive(false);
    resetUI();
    showDefaultUI();
}

// ---- Initialisation --------------------------------------------------

// Remet l'interface dans son etat initial (avant demarrage)
function resetUI() {
    startBtn.textContent = "Démarrer la session";
    phaseEl.textContent = "Pret pour le demarrage";
    timerEl.textContent = "00:00";
    subEl.textContent = "Cliquez sur demarrer pour lancer la session";
    subEl.style.color = 'var(--text-muted)';
    currentAtelierEl.textContent = "--";
    totalRemainingEl.textContent = formatTime(currentPlan.totalSecs);
    atelierDurationEl.textContent = "--";
    progressBar.style.width = "0%";
    hideNextControls();
    document.body.classList.remove('warning-mode');
}

function openAppMenu() {
    appMenuEl.classList.remove('hidden');
    menuBtn.setAttribute('aria-expanded', 'true');
}
function closeAppMenu(focusMenu = false) {
    appMenuEl.classList.add('hidden');
    menuBtn.setAttribute('aria-expanded', 'false');
    if (focusMenu) menuBtn.focus();
}
function toggleAppMenu() {
    if (appMenuEl.classList.contains('hidden')) openAppMenu();
    else closeAppMenu();
}

// Opacite du filtre sombre pose sur l'image de fond.
// 85 % = rendu actuel (degrade 0,82 -> 0,88). 0 % = transparent, 100 % = opaque.
function applyBackgroundFilter(value) {
    let v = Number(value);
    if (!Number.isFinite(v)) v = BG_FILTER_DEFAULT;
    v = Math.min(100, Math.max(0, v));

    let a, b;
    if (v <= BG_FILTER_DEFAULT) {
        const ratio = v / BG_FILTER_DEFAULT;
        a = BG_FILTER_BASE_A * ratio;
        b = BG_FILTER_BASE_B * ratio;
    } else {
        const ratio = (v - BG_FILTER_DEFAULT) / (100 - BG_FILTER_DEFAULT);
        a = BG_FILTER_BASE_A + (1 - BG_FILTER_BASE_A) * ratio;
        b = BG_FILTER_BASE_B + (1 - BG_FILTER_BASE_B) * ratio;
    }

    document.documentElement.style.setProperty('--bg-filter-a', a.toFixed(3));
    document.documentElement.style.setProperty('--bg-filter-b', b.toFixed(3));
    if (bgFilterValue) bgFilterValue.textContent = `${Math.round(v)} %`;
}

function readBackgroundFilter() {
    try {
        const raw = localStorage.getItem(BG_FILTER_STORAGE_KEY);
        if (raw === null) return BG_FILTER_DEFAULT;
        const value = Number(raw);
        return Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : BG_FILTER_DEFAULT;
    } catch (e) {
        return BG_FILTER_DEFAULT;
    }
}

function initBackgroundFilter() {
    const value = readBackgroundFilter();
    if (bgFilterSlider) bgFilterSlider.value = String(Math.round(value));
    applyBackgroundFilter(value);
}

function openStopModal() {
    closeAppMenu();
    stopModalEl.classList.remove('hidden');
    modalCancelBtn.focus();
}
function closeStopModal() {
    stopModalEl.classList.add('hidden');
    menuBtn.focus();
}

function openHelpModal() {
    closeAppMenu();
    helpModalEl.classList.remove('hidden');
    document.body.classList.add('help-open');
    helpCloseIcon.focus();
}
function closeHelpModal() {
    helpModalEl.classList.add('hidden');
    document.body.classList.remove('help-open');
    menuBtn.focus();
}

// Annule toute la session, arrete les timers et la sirene, remet l'UI a zero
function stopSession() {
    if (timerInterval) { clearInterval(timerInterval); timerInterval = null; }
    if (scheduleInterval) { clearInterval(scheduleInterval); scheduleInterval = null; }
    closeAppMenu();
    stopSiren();
    stopFireworks();
    hideTimeline();
    hideAtelierSplash();
    debugBtn.disabled = false;
    setSessionActive(false);
    currentPlan = NORMAL_PLAN;

    state.sessionStarted = false;
    state.debug = false;
    state.startTime = null;
    state.currentAtelierIndex = 0;
    state.isTransitioning = false;
    state.transitionStartTime = null;
    state.atelierStartTime = null;
    state.transitionSignaled = false;
    state.scheduling = false;
    state.scheduledStart = null;

    resetUI();
    saveState();
    showDefaultUI();
    closeStopModal();
}

async function initApp() {
    applyConfig();
    fillTimeSelectors();
    initBackgroundFilter();
    bootstrap(loadState());
    startCurrentClock();

    menuBtn.addEventListener('click', toggleAppMenu);

    bgFilterSlider.addEventListener('input', () => {
        const value = Number(bgFilterSlider.value);
        applyBackgroundFilter(value);
        try { localStorage.setItem(BG_FILTER_STORAGE_KEY, String(value)); } catch (e) {}
    });

    startBtn.addEventListener('click', () => {
        initAudio();
        startSession();
    });

    scheduleBtn.addEventListener('click', () => {
        initAudio();
        scheduleStart();
    });

    cancelBtn.addEventListener('click', cancelSchedule);
    nextBtn.addEventListener('click', nextAtelier);

    debugBtn.addEventListener('click', () => {
        closeAppMenu();
        initAudio();
        startSession(DEBUG_PLAN);
    });

    easterEggToggle.addEventListener('change', () => {
        easterEggEnabled = easterEggToggle.checked;
    });

    testSirenBtn.addEventListener('click', () => {
        closeAppMenu();
        initAudio();
        playChime(); // previsualisation de la sonnerie de fin d'atelier
    });

    stopBtn.addEventListener('click', openStopModal);
    modalCancelBtn.addEventListener('click', closeStopModal);
    modalConfirmBtn.addEventListener('click', stopSession);

    window.addEventListener('resize', () => {
        if (fireworksActive) resizeFireworksCanvas();
    });

    // Manuel d'utilisation
    helpBtn.addEventListener('click', openHelpModal);
    helpCloseBtn.addEventListener('click', closeHelpModal);
    helpCloseIcon.addEventListener('click', closeHelpModal);
    helpModalEl.addEventListener('click', (e) => {
        if (e.target === helpModalEl) closeHelpModal();
    });
    stopModalEl.addEventListener('click', (e) => {
        if (e.target === stopModalEl) closeStopModal();
    });
    document.addEventListener('click', (e) => {
        if (appMenuEl.classList.contains('hidden')) return;
        if (!topActionsEl || !topActionsEl.contains(e.target)) closeAppMenu();
    });
    document.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape') return;
        if (!helpModalEl.classList.contains('hidden')) {
            closeHelpModal();
        } else if (!stopModalEl.classList.contains('hidden')) {
            closeStopModal();
        } else if (!appMenuEl.classList.contains('hidden')) {
            closeAppMenu(true);
        }
    });
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initApp);
} else {
    initApp();
}

function applyConfig() {
    const config = window.APP_CONFIG || {};
    const titleEl = document.querySelector('h1');
    const subtitleEl = document.querySelector('p.subtitle');
    const helpSubtitleEl = document.querySelector('.help-subtitle');

    if (titleEl && config.title) {
        titleEl.textContent = config.title;
        document.title = `${config.title} - Gestionnaire`; // Met aussi à jour l'onglet du navigateur
    }
    if (subtitleEl && config.subtitle) {
        subtitleEl.textContent = config.subtitle;
    }
    if (helpSubtitleEl && config.title) {
        helpSubtitleEl.textContent = `${config.title} — guide rapide`;
    }
}