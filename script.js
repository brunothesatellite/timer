/* =====================================================================
   Gestionnaire de Rotation - Séminaire
   Theme sombre moderne + programmation de demarrage + persistence
   ===================================================================== */

// ---- Configuration ---------------------------------------------------
const STORAGE_KEY = 'rotationSessionData';
const TOTAL_SESSION_MINS = 20; // 90
const TRANSITION_MINS = 5; // 5
const NUM_ATELIERS = 6; // 6
const SIREN_DURATION = 10000; // 10s
const WARNING_BEFORE_TRANSITION = 5; // min

// ---- Etat de l'application ------------------------------------------

const state = {
    sessionStarted: false,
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

const startBtn = document.getElementById('startBtn');
const testSirenBtn = document.getElementById('testSirenBtn');
const nextBtn = document.getElementById('nextBtn');

const scheduleBtn = document.getElementById('scheduleBtn');
const timeInput = document.getElementById('timeInput');

const scheduleZoneEl = document.getElementById('scheduleZone');
const scheduleTimerHmEl = document.getElementById('scheduleHm');
const cancelBtn = document.getElementById('cancelBtn');

const stopControlsEl = document.getElementById('stopControls');
const stopBtn = document.getElementById('stopBtn');
const stopModalEl = document.getElementById('stopModal');
const modalCancelBtn = document.getElementById('modalCancelBtn');
const modalConfirmBtn = document.getElementById('modalConfirmBtn');

// ---- Audio -----------------------------------------------------------
let audioCtx = null;
let currentOsc = null;   // oscillator de la square embeddee
let currentGain = null;
let sirenTimer = null;

function initAudio() {
    if (!audioCtx) {
        audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    }
    if (audioCtx.state === 'suspended') audioCtx.resume();
}

function stopSiren() {
    // Square embeddee
    if (currentOsc) {
        try { currentOsc.stop(); } catch (e) {}
    }
    if (sirenTimer) { clearTimeout(sirenTimer); sirenTimer = null; }
    state.isSirenPlaying = false;
}

function playEmbeddedSiren() {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    state.isSirenPlaying = true;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();

    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(440, audioCtx.currentTime);
    osc.frequency.linearRampToValueAtTime(880, audioCtx.currentTime + 0.5);
    osc.frequency.linearRampToValueAtTime(440, audioCtx.currentTime + 1);
    // boucle du pattern pendant la duree de la sirene
    const loopCount = Math.floor((SIREN_DURATION / 1000) / 1);
    for (let i = 1; i < loopCount; i++) {
        const t = audioCtx.currentTime + i;
        osc.frequency.setValueAtTime(440, t);
        osc.frequency.linearRampToValueAtTime(880, t + 0.5);
        osc.frequency.linearRampToValueAtTime(440, t + 1);
    }

    gain.gain.setValueAtTime(0.2, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + SIREN_DURATION / 1000);

    osc.connect(gain);
    gain.connect(audioCtx.destination);

    osc.start();
    currentOsc = osc;
    currentGain = gain;
    sirenTimer = setTimeout(() => {
        try { osc.stop(); } catch (e) {}
        state.isSirenPlaying = false;
    }, SIREN_DURATION);
}

function playSiren() {
    stopSiren();
    playEmbeddedSiren();
}



// ---- Persistance localStorage ---------------------------------------
function saveState() {
    try {
        const data = {
            v: 1,
            sessionStarted: state.sessionStarted,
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
    const d = new Date();
    d.setMinutes(d.getMinutes() + 30);
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return `${hh}:${mm}`;
}

// ---- Vues ------------------------------------------------------------
function showSessionUI() {
    startControlsEl.classList.add('hidden');
    scheduleZoneEl.classList.add('hidden');
    statusCardEl.classList.remove('hidden');
    infoGridEl.classList.remove('hidden');
    progressBar.style.display = '';
    stopControlsEl.classList.remove('hidden');
    document.body.classList.remove('warning-mode');
}

function showScheduleUI() {
    startControlsEl.classList.add('hidden');
    statusCardEl.classList.add('hidden');
    infoGridEl.classList.add('hidden');
    progressBar.style.display = 'none';
    scheduleZoneEl.classList.remove('hidden');
    scheduleBtn.classList.add('active');
    stopControlsEl.classList.add('hidden');
    document.body.classList.remove('warning-mode');
}

function showDefaultUI() {
    scheduleZoneEl.classList.add('hidden');
    startControlsEl.classList.remove('hidden');
    scheduleBtn.classList.remove('active');
    timeInput.disabled = false;
    stopControlsEl.classList.add('hidden');
    document.body.classList.remove('warning-mode');
}

// ---- Boucle principale ----------------------------------------------
function tick() {
    const now = new Date().getTime();
    const timeElapsedTotal = (now - state.startTime) / 1000;
    const totalRemainingSecs = Math.max(0, (TOTAL_SESSION_MINS * 60) - timeElapsedTotal);

    totalRemainingEl.textContent = formatTime(totalRemainingSecs);

    if (totalRemainingSecs <= 0) {
        finishSession();
        return;
    }

    if (!state.isTransitioning) {
        // MODE ATELIER
        const ateliersRestants = NUM_ATELIERS - state.currentAtelierIndex;
        const transitionsRestantes = Math.max(0, ateliersRestants - 1);
        const tempsDisponiblePourAteliers = totalRemainingSecs - (transitionsRestantes * TRANSITION_MINS * 60);
        const dureeAtelierPrevue = Math.max(1, tempsDisponiblePourAteliers / ateliersRestants);

        const tempsEcouleDepuisDebutAtelier = (now - state.atelierStartTime) / 1000;
        const tempsRestantDansAtelier = dureeAtelierPrevue - tempsEcouleDepuisDebutAtelier;

        phaseEl.textContent = `Atelier ${state.currentAtelierIndex + 1}`;
        timerEl.textContent = formatTime(tempsRestantDansAtelier);
        currentAtelierEl.textContent = state.currentAtelierIndex + 1;
        atelierDurationEl.textContent = formatTime(dureeAtelierPrevue);
        progressBar.style.width = `${Math.min(100, (tempsEcouleDepuisDebutAtelier / dureeAtelierPrevue) * 100)}%`;

        if (tempsRestantDansAtelier <= 0 && !state.isSirenPlaying && !state.transitionSignaled) {
            startTransition();
        } else if (tempsRestantDansAtelier <= (WARNING_BEFORE_TRANSITION * 60) && tempsRestantDansAtelier > 0) {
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
        const tempsRestantTransition = Math.max(0, (TRANSITION_MINS * 60) - tempsEcouleDepuisTransition);

        phaseEl.textContent = "Transition";
        nextBtn.style.display = "block";
        timerEl.textContent = formatTime(tempsRestantTransition);
        currentAtelierEl.textContent = "--";
        atelierDurationEl.textContent = "--";
        subEl.textContent = "Préparez le prochain atelier...";
        subEl.style.color = 'var(--accent)';
        progressBar.style.width = `${Math.min(100, (tempsEcouleDepuisTransition / (TRANSITION_MINS * 60)) * 100)}%`;

        if (tempsRestantTransition <= 0 && !state.isSirenPlaying && !state.transitionSignaled) {
            playSiren();
            state.transitionSignaled = true;
        }

        if (tempsRestantTransition <= 0) {
            document.body.classList.add('warning-mode');
        } else {
            document.body.classList.remove('warning-mode');
        }
    }
}

// ---- Actions ---------------------------------------------------------
function startSession() {
    initAudio();
    if (scheduleInterval) { clearInterval(scheduleInterval); scheduleInterval = null; }

    state.sessionStarted = true;
    state.startTime = new Date().getTime();
    state.currentAtelierIndex = 0;
    state.isTransitioning = false;
    state.transitionStartTime = null;
    state.atelierStartTime = new Date().getTime();
    state.transitionSignaled = false;
    state.scheduling = false;
    state.scheduledStart = null;

    stopSiren();
    nextBtn.style.display = "none";
    saveState();
    showSessionUI();

    if (timerInterval) clearInterval(timerInterval);
    timerInterval = setInterval(tick, 1000);
    tick();
}

function scheduleStart() {
    if (state.sessionStarted) return;
    const val = timeInput.value;
    if (!val) {
        timeInput.focus();
        return;
    }
    const parts = val.split(':');
    const hh = parseInt(parts[0], 10);
    const mm = parseInt(parts[1], 10);
    if (isNaN(hh) || isNaN(mm)) return;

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
    state.currentAtelierIndex++;
    state.isTransitioning = false;
    state.transitionStartTime = null;
    state.transitionSignaled = false;
    state.atelierStartTime = new Date().getTime();
    stopSiren();
    nextBtn.style.display = "none";
    saveState();
    tick();
}

function finishSession() {
    if (timerInterval) { clearInterval(timerInterval); timerInterval = null; }
    stopSiren();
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

function startTransition() {
    state.isTransitioning = true;
    state.transitionStartTime = new Date().getTime();
    state.transitionSignaled = true;
    playSiren();
    saveState();
}

// ---- Recuperation / demarrage via l'etat charge ----------------------
function bootstrap(loaded) {
    timeInput.value = defaultScheduleTime();

    if (!loaded) {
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

        showSessionUI();
        // si transition deja terminee, on recupere l'etat du bouton suivant
        if (state.isTransitioning && state.transitionSignaled) {
            nextBtn.style.display = "block";
        }
        if (timerInterval) clearInterval(timerInterval);
        timerInterval = setInterval(tick, 1000);
        tick();
        return;
    }

    // demarrage programme
    if (loaded.scheduling && loaded.scheduledStart) {
        state.scheduling = true;
        state.scheduledStart = loaded.scheduledStart;
        showScheduleUI();
        if (scheduleInterval) clearInterval(scheduleInterval);
        scheduleInterval = setInterval(updateScheduleTimer, 1000);
        updateScheduleTimer();
        return;
    }

    showDefaultUI();
}

// ---- Initialisation --------------------------------------------------

// Remet l'interface dans son etat initial (avant demarrage)
function resetUI() {
    phaseEl.textContent = "Pret pour le demarrage";
    timerEl.textContent = "00:00";
    subEl.textContent = "Cliquez sur demarrer pour lancer la session";
    subEl.style.color = 'var(--text-muted)';
    currentAtelierEl.textContent = "--";
    totalRemainingEl.textContent = formatTime(TOTAL_SESSION_MINS * 60);
    atelierDurationEl.textContent = "--";
    progressBar.style.width = "0%";
    nextBtn.style.display = "none";
    document.body.classList.remove('warning-mode');
}

function openStopModal() { stopModalEl.classList.remove('hidden'); }
function closeStopModal() { stopModalEl.classList.add('hidden'); }

// Annule toute la session, arrete les timers et la sirene, remet l'UI a zero
function stopSession() {
    if (timerInterval) { clearInterval(timerInterval); timerInterval = null; }
    if (scheduleInterval) { clearInterval(scheduleInterval); scheduleInterval = null; }
    stopSiren();

    state.sessionStarted = false;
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
    bootstrap(loadState());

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

    testSirenBtn.addEventListener('click', () => {
        initAudio();
        playSiren();
    });

    stopBtn.addEventListener('click', openStopModal);
    modalCancelBtn.addEventListener('click', closeStopModal);
    modalConfirmBtn.addEventListener('click', stopSession);
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initApp);
} else {
    initApp();
}
