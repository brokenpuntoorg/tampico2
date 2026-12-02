// =========================================================
// MOTOR DE AUDIO CENTRAL Y RACK DE EFECTOS MASTER (DSP)
// =========================================================
let audioCtx = null;
let masterBus = null;
let compressorNode = null;
let convolverNode = null;
let dryGain = null;
let wetGain = null;
let masterOutGain = null;

function initAudioEngine() {
  if (!audioCtx) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    audioCtx = new AudioCtx();

    // Bus suma de todas las pistas
    masterBus = audioCtx.createGain();

    // 1. Compresor Dinámico
    compressorNode = audioCtx.createDynamicsCompressor();
    compressorNode.threshold.value = -18;
    compressorNode.knee.value = 12;
    compressorNode.ratio.value = 4;
    compressorNode.attack.value = 0.005;
    compressorNode.release.value = 0.2;

    // 2. Reverb Algorítmica (Impulse Response sintética)
    convolverNode = audioCtx.createConvolver();
    convolverNode.buffer = createImpulseResponse(2.2, 2.5);

    dryGain = audioCtx.createGain();
    wetGain = audioCtx.createGain();
    dryGain.gain.value = 0.8;
    wetGain.gain.value = 0.2;

    // 3. Salida Master
    masterOutGain = audioCtx.createGain();
    masterOutGain.gain.value = 0.9;

    // Cadena de señal: MasterBus -> Compresor -> (Dry + Convolver/Wet) -> MasterOut -> Destino
    masterBus.connect(compressorNode);
    compressorNode.connect(dryGain);
    compressorNode.connect(convolverNode);
    convolverNode.connect(wetGain);

    dryGain.connect(masterOutGain);
    wetGain.connect(masterOutGain);
    masterOutGain.connect(audioCtx.destination);
  }
  if (audioCtx.state === "suspended") {
    audioCtx.resume();
  }
}

// Genera una respuesta al impulso estéreo para la Reverb sin archivos externos
function createImpulseResponse(duration, decay) {
  const sampleRate = audioCtx.sampleRate;
  const length = sampleRate * duration;
  const impulse = audioCtx.createBuffer(2, length, sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const channelData = impulse.getChannelData(ch);
    for (let i = 0; i < length; i++) {
      channelData[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / length, decay);
    }
  }
  return impulse;
}

document.getElementById("btn-audio-init").addEventListener("click", (e) => {
  initAudioEngine();
  e.target.textContent = "Motor Activo";
  e.target.style.opacity = "0.75";
});

// Controles Rack FX
document.getElementById("comp-thresh").addEventListener("input", (e) => {
  const val = parseFloat(e.target.value);
  document.getElementById("comp-thresh-val").textContent = `${val} dB`;
  if (compressorNode) compressorNode.threshold.value = val;
});

document.getElementById("comp-ratio").addEventListener("input", (e) => {
  const val = parseFloat(e.target.value);
  document.getElementById("comp-ratio-val").textContent = `${val}:1`;
  if (compressorNode) compressorNode.ratio.value = val;
});

document.getElementById("rev-mix").addEventListener("input", (e) => {
  const wet = parseFloat(e.target.value);
  document.getElementById("rev-mix-val").textContent = `${Math.round(wet * 100)}%`;
  if (dryGain && wetGain) {
    wetGain.gain.value = wet;
    dryGain.gain.value = 1 - wet * 0.5;
  }
});

document.getElementById("master-vol").addEventListener("input", (e) => {
  const val = parseFloat(e.target.value);
  document.getElementById("master-vol-val").textContent = `${Math.round(val * 100)}%`;
  if (masterOutGain) masterOutGain.gain.value = val;
});

// =========================================================
// ESTADO GLOBAL DEL PROYECTO Y TRANSPORTE
// =========================================================
const state = {
  bpm: 120,
  loopBars: 4,
  loopEnabled: true,
  isPlaying: false,
  isRecording: false,
  playheadBeat: 0, // Posición actual en beats (negras)
  lastFrameTime: 0,
  lastTriggeredStep: -1,
  tracks: [],
  selectedTrackId: null,
  armedTrackId: null,
  mediaRecorder: null,
  recordedChunks: []
};

function getTotalLoopBeats() {
  return state.loopBars * 4; // Compás 4/4
}

function beatsToSeconds(beats) {
  return (beats * 60) / state.bpm;
}

function secondsToBeats(seconds) {
  return (seconds * state.bpm) / 60;
}

// Notas MIDI para el Piano Roll (1 octava cromática: C5 down to C4)
const MIDI_NOTES = [
  { name: "C5", freq: 523.25, black: false },
  { name: "B4", freq: 493.88, black: false },
  { name: "A#4", freq: 466.16, black: true },
  { name: "A4", freq: 440.00, black: false },
  { name: "G#4", freq: 415.30, black: true },
  { name: "G4", freq: 392.00, black: false },
  { name: "F#4", freq: 369.99, black: true },
  { name: "F4", freq: 349.23, black: false },
  { name: "E4", freq: 329.63, black: false },
  { name: "D#4", freq: 311.13, black: true },
  { name: "D4", freq: 293.66, black: false },
  { name: "C#4", freq: 277.18, black: true },
  { name: "C4", freq: 261.63, black: false }
];

// =========================================================
// CLASE PISTA (AUDIO O MIDI)
// =========================================================
let trackCounter = 1;

class Track {
  constructor(type, name) {
    this.id = `track-${trackCounter++}`;
    this.type = type; // "audio" | "midi"
    this.name = name;
    this.volume = 0.85;
    this.pan = 0;
    this.muted = false;
    this.solo = false;

    // Datos de Audio
    this.audioBuffer = null;
    this.activeSource = null;

    // Datos MIDI (matriz de pasos en semicorcheas: 16 pasos por compás)
    this.waveType = "triangle";
    this.midiNotes = []; // [{ step: 0, noteIdx: 12, lengthSteps: 2 }]

    // Nodos Web Audio por canal
    this.gainNode = null;
    this.panNode = null;
  }

  ensureNodes() {
    initAudioEngine();
    if (!this.gainNode) {
      this.gainNode = audioCtx.createGain();
      this.gainNode.gain.value = this.volume;

      this.panNode = audioCtx.createStereoPanner();
      this.panNode.pan.value = this.pan;

      this.gainNode.connect(this.panNode);
      this.panNode.connect(masterBus);
    }
  }

  isAudible() {
    const anySolo = state.tracks.some((t) => t.solo);
    if (anySolo) return this.solo;
    return !this.muted;
  }

  updateGain() {
    if (!this.gainNode) return;
    this.gainNode.gain.value = this.isAudible() ? this.volume : 0;
  }

  startAudioPlayback(offsetBeat) {
    this.stopAudioPlayback();
    if (this.type !== "audio" || !this.audioBuffer || !this.isAudible()) return;

    this.ensureNodes();
    const offsetSec = beatsToSeconds(offsetBeat);
    if (offsetSec >= this.audioBuffer.duration) return;

    this.activeSource = audioCtx.createBufferSource();
    this.activeSource.buffer = this.audioBuffer;
    this.activeSource.connect(this.gainNode);
    this.activeSource.start(0, offsetSec);
  }

  stopAudioPlayback() {
    if (this.activeSource) {
      try {
        this.activeSource.stop();
        this.activeSource.disconnect();
      } catch (_) {}
      this.activeSource = null;
    }
  }

  triggerMidiNote(noteIdx, durationSec) {
    if (!this.isAudible()) return;
    this.ensureNodes();

    const osc = audioCtx.createOscillator();
    const env = audioCtx.createGain();
    const note = MIDI_NOTES[noteIdx];

    osc.type = this.waveType;
    osc.frequency.setValueAtTime(note.freq, audioCtx.currentTime);

    // Envolvente ADSR rápida para evitar clics
    const now = audioCtx.currentTime;
    env.gain.setValueAtTime(0.001, now);
    env.gain.linearRampToValueAtTime(0.35, now + 0.015);
    env.gain.exponentialRampToValueAtTime(0.001, now + durationSec);

    osc.connect(env);
    env.connect(this.gainNode);

    osc.start(now);
    osc.stop(now + durationSec + 0.02);
  }
}

// =========================================================
// GESTIÓN DE PISTAS Y RENDERIZADO UI
// =========================================================
const tracksContainer = document.getElementById("tracks-container");
const globalFileInput = document.getElementById("global-file-input");
let pendingAudioTrack = null;

function addTrack(type) {
  initAudioEngine();
  const count = state.tracks.filter((t) => t.type === type).length + 1;
  const label = type === "audio" ? `Audio ${count}` : `Sinte MIDI ${count}`;
  const track = new Track(type, label);

  // Patrón MIDI inicial de ejemplo en la primera pista MIDI
  if (type === "midi" && count === 1) {
    track.midiNotes = [
      { step: 0, noteIdx: 12, lengthSteps: 2 },
      { step: 4, noteIdx: 8, lengthSteps: 2 },
      { step: 8, noteIdx: 5, lengthSteps: 2 },
      { step: 12, noteIdx: 8, lengthSteps: 2 }
    ];
  }

  state.tracks.push(track);
  selectTrack(track.id);
  renderTracks();
}

function selectTrack(id) {
  state.selectedTrackId = id;
  const track = state.tracks.find((t) => t.id === id);
  const titleEl = document.getElementById("midi-editor-title");
  const waveSelect = document.getElementById("midi-wave-type");

  if (track && track.type === "midi") {
    titleEl.textContent = `EDITOR MIDI (PIANO ROLL) — ${track.name}`;
    waveSelect.value = track.waveType;
  } else {
    titleEl.textContent = "EDITOR MIDI — Selecciona una pista MIDI para editar notas";
  }

  renderTracks();
  drawPianoRoll();
}

function renderTracks() {
  tracksContainer.innerHTML = "";

  state.tracks.forEach((track) => {
    const row = document.createElement("div");
    row.className = `track-row ${track.id === state.selectedTrackId ? "selected" : ""}`;
    row.addEventListener("click", () => selectTrack(track.id));

    const isArmed = state.armedTrackId === track.id;

    row.innerHTML = `
      <div class="track-header">
        <div class="track-top">
          <span class="track-title">${track.name}</span>
          <span class="badge-type ${track.type === "audio" ? "badge-audio" : "badge-midi"}">
            ${track.type.toUpperCase()}
          </span>
        </div>

        <div class="track-buttons">
          <button class="t-btn mute ${track.muted ? "active" : ""}" title="Silenciar">M</button>
          <button class="t-btn solo ${track.solo ? "active" : ""}" title="Solo">S</button>
          ${
            track.type === "audio"
              ? `<button class="t-btn arm ${isArmed ? "active" : ""}" title="Armar para grabar micrófono">REC</button>
                 <button class="t-btn load-btn" title="Importar archivo de audio">📂 Importar</button>`
              : `<button class="t-btn edit-midi-btn">🎹 Editar</button>`
          }
        </div>

        <div class="track-sliders">
          <label>Vol
            <input type="range" class="vol-slider" min="0" max="1" step="0.01" value="${track.volume}" />
          </label>
          <label>Pan
            <input type="range" class="pan-slider" min="-1" max="1" step="0.05" value="${track.pan}" />
          </label>
        </div>
      </div>

      <div class="track-lane">
        <canvas class="track-canvas" id="canvas-${track.id}" width="900" height="90"></canvas>
      </div>
    `;

    // Eventos de controles de pista
    row.querySelector(".mute").addEventListener("click", (e) => {
      e.stopPropagation();
      track.muted = !track.muted;
      state.tracks.forEach((t) => t.updateGain());
      renderTracks();
    });

    row.querySelector(".solo").addEventListener("click", (e) => {
      e.stopPropagation();
      track.solo = !track.solo;
      state.tracks.forEach((t) => t.updateGain());
      renderTracks();
    });

    const armBtn = row.querySelector(".arm");
    if (armBtn) {
      armBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        state.armedTrackId = state.armedTrackId === track.id ? null : track.id;
        renderTracks();
      });
    }

    const loadBtn = row.querySelector(".load-btn");
    if (loadBtn) {
      loadBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        pendingAudioTrack = track;
        globalFileInput.click();
      });
    }

    row.querySelector(".vol-slider").addEventListener("input", (e) => {
      track.volume = parseFloat(e.target.value);
      track.updateGain();
    });

    row.querySelector(".pan-slider").addEventListener("input", (e) => {
      track.pan = parseFloat(e.target.value);
      if (track.panNode) track.panNode.pan.value = track.pan;
    });

    tracksContainer.appendChild(row);
  });

  drawAllTrackLanes();
}

globalFileInput.addEventListener("change", async (e) => {
  const file = e.target.files[0];
  if (!file || !pendingAudioTrack) return;
  initAudioEngine();

  const arrayBuffer = await file.arrayBuffer();
  pendingAudioTrack.audioBuffer = await audioCtx.decodeAudioData(arrayBuffer);
  pendingAudioTrack.name = file.name.replace(/\.[^/.]+$/, "");
  pendingAudioTrack = null;
  e.target.value = "";
  renderTracks();
});

document.getElementById("btn-add-audio").addEventListener("click", () => addTrack("audio"));
document.getElementById("btn-add-midi").addEventListener("click", () => addTrack("midi"));

// =========================================================
// GRABACIÓN DE AUDIO EN VIVO (MICRÓFONO)
// =========================================================
const btnRecord = document.getElementById("btn-record");

btnRecord.addEventListener("click", async () => {
  initAudioEngine();

  if (state.isRecording) {
    stopRecording();
    return;
  }

  const targetTrack = state.tracks.find((t) => t.id === state.armedTrackId && t.type === "audio");
  if (!targetTrack) {
    alert("Primero arma una pista de audio pulsando el botón 'REC' en su cabecera.");
    return;
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    state.recordedChunks = [];
    state.mediaRecorder = new MediaRecorder(stream);

    state.mediaRecorder.ondataavailable = (e) => {
      if (e.data.size > 0) state.recordedChunks.push(e.data);
    };

    state.mediaRecorder.onstop = async () => {
      const blob = new Blob(state.recordedChunks, { type: "audio/webm" });
      const arrayBuffer = await blob.arrayBuffer();
      targetTrack.audioBuffer = await audioCtx.decodeAudioData(arrayBuffer);
      stream.getTracks().forEach((t) => t.stop());
      renderTracks();
    };

    state.mediaRecorder.start();
    state.isRecording = true;
    btnRecord.classList.add("recording");
    btnRecord.textContent = "⏹ Detener Grabación";

    if (!state.isPlaying) {
      startPlayback();
    }
  } catch (err) {
    alert("No se pudo acceder al micrófono: " + err.message);
  }
});

function stopRecording() {
  if (state.mediaRecorder && state.isRecording) {
    state.mediaRecorder.stop();
    state.isRecording = false;
    btnRecord.classList.remove("recording");
    btnRecord.textContent = "● Grabar";
  }
}

// =========================================================
// TRANSPORTE, BUCLE Y RELOJ MAESTRO
// =========================================================
const btnPlay = document.getElementById("btn-play");
const btnStop = document.getElementById("btn-stop");
const btnLoop = document.getElementById("btn-loop");

function startPlayback() {
  initAudioEngine();
  if (state.isPlaying) return;

  state.isPlaying = true;
  state.lastFrameTime = performance.now();
  state.lastTriggeredStep = -1;
  btnPlay.classList.add("active");
  btnPlay.textContent = "⏸ Pausa";

  state.tracks.forEach((t) => t.startAudioPlayback(state.playheadBeat));
}

function pausePlayback() {
  state.isPlaying = false;
  btnPlay.classList.remove("active");
  btnPlay.textContent = "▶ Play";
  state.tracks.forEach((t) => t.stopAudioPlayback());
}

function stopPlayback() {
  pausePlayback();
  if (state.isRecording) stopRecording();
  state.playheadBeat = 0;
  state.lastTriggeredStep = -1;
  updateClockDisplay();
  drawAllTrackLanes();
  drawRuler();
  drawPianoRoll();
}

btnPlay.addEventListener("click", () => {
  if (state.isPlaying) pausePlayback();
  else startPlayback();
});

btnStop.addEventListener("click", stopPlayback);

btnLoop.addEventListener("click", () => {
  state.loopEnabled = !state.loopEnabled;
  btnLoop.classList.toggle("active", state.loopEnabled);
});

document.getElementById("bpm-input").addEventListener("change", (e) => {
  state.bpm = Math.max(60, Math.min(200, parseInt(e.target.value, 10) || 120));
});

document.getElementById("loop-bars").addEventListener("change", (e) => {
  state.loopBars = Math.max(1, Math.min(16, parseInt(e.target.value, 10) || 4));
  drawRuler();
  drawAllTrackLanes();
  drawPianoRoll();
});

// Salto en la regla de tiempo
document.getElementById("ruler-wrapper").addEventListener("click", (e) => {
  const rect = e.currentTarget.getBoundingClientRect();
  const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
  state.playheadBeat = ratio * getTotalLoopBeats();
  state.lastTriggeredStep = -1;

  if (state.isPlaying) {
    state.tracks.forEach((t) => t.startAudioPlayback(state.playheadBeat));
  }
  updateClockDisplay();
  drawRuler();
  drawAllTrackLanes();
  drawPianoRoll();
});

function updateClockDisplay() {
  const bar = Math.floor(state.playheadBeat / 4) + 1;
  const beat = Math.floor(state.playheadBeat % 4) + 1;
  const sec = beatsToSeconds(state.playheadBeat);
  const mins = Math.floor(sec / 60).toString().padStart(2, "0");
  const secs = (sec % 60).toFixed(1).padStart(4, "0");

  document.getElementById("master-clock").textContent =
    `${bar.toString().padStart(2, "0")}:${beat.toString().padStart(2, "0")} | ${mins}:${secs}`;
}

// =========================================================
// EDITOR MIDI (PIANO ROLL INTERACTIVO)
// =========================================================
const pianoKeysEl = document.getElementById("piano-keys");
const pianoGridCanvas = document.getElementById("piano-grid");
const pianoCtx = pianoGridCanvas.getContext("2d");

function buildPianoKeys() {
  pianoKeysEl.innerHTML = "";
  MIDI_NOTES.forEach((note, idx) => {
    const key = document.createElement("div");
    key.className = `piano-key ${note.black ? "black" : ""}`;
    key.textContent = note.name;
    key.addEventListener("mousedown", () => {
      const track = state.tracks.find((t) => t.id === state.selectedTrackId && t.type === "midi");
      if (track) track.triggerMidiNote(idx, 0.35);
    });
    pianoKeysEl.appendChild(key);
  });
}

pianoGridCanvas.addEventListener("click", (e) => {
  const track = state.tracks.find((t) => t.id === state.selectedTrackId && t.type === "midi");
  if (!track) return;

  const rect = pianoGridCanvas.getBoundingClientRect();
  const xRatio = (e.clientX - rect.left) / rect.width;
  const yRatio = (e.clientY - rect.top) / rect.height;

  const totalSteps = getTotalLoopBeats() * 4; // 16 pasos por compás
  const step = Math.floor(xRatio * totalSteps);
  const noteIdx = Math.floor(yRatio * MIDI_NOTES.length);

  // Si ya existe una nota en esa celda, la borra; si no, la crea
  const existingIndex = track.midiNotes.findIndex(
    (n) => n.noteIdx === noteIdx && step >= n.step && step < n.step + n.lengthSteps
  );

  if (existingIndex >= 0) {
    track.midiNotes.splice(existingIndex, 1);
  } else {
    track.midiNotes.push({ step, noteIdx, lengthSteps: 2 });
    track.triggerMidiNote(noteIdx, 0.25);
  }

  drawPianoRoll();
  drawAllTrackLanes();
});

document.getElementById("midi-wave-type").addEventListener("change", (e) => {
  const track = state.tracks.find((t) => t.id === state.selectedTrackId && t.type === "midi");
  if (track) track.waveType = e.target.value;
});

document.getElementById("btn-clear-midi").addEventListener("click", () => {
  const track = state.tracks.find((t) => t.id === state.selectedTrackId && t.type === "midi");
  if (track) {
    track.midiNotes = [];
    drawPianoRoll();
    drawAllTrackLanes();
  }
});

function drawPianoRoll() {
  const { width, height } = pianoGridCanvas;
  pianoCtx.clearRect(0, 0, width, height);

  const totalSteps = getTotalLoopBeats() * 4;
  const stepW = width / totalSteps;
  const rowH = height / MIDI_NOTES.length;

  // Fondo por filas
  MIDI_NOTES.forEach((note, idx) => {
    pianoCtx.fillStyle = note.black ? "#09090d" : "#0e0e14";
    pianoCtx.fillRect(0, idx * rowH, width, rowH);
    pianoCtx.strokeStyle = "#1a1a22";
    pianoCtx.strokeRect(0, idx * rowH, width, rowH);
  });

  // Líneas verticales de rejilla
  for (let s = 0; s < totalSteps; s++) {
    pianoCtx.strokeStyle = s % 16 === 0 ? "#383846" : s % 4 === 0 ? "#24242e" : "#14141a";
    pianoCtx.beginPath();
    pianoCtx.moveTo(s * stepW, 0);
    pianoCtx.lineTo(s * stepW, height);
    pianoCtx.stroke();
  }

  // Notas de la pista MIDI seleccionada
  const track = state.tracks.find((t) => t.id === state.selectedTrackId && t.type === "midi");
  if (track) {
    track.midiNotes.forEach((n) => {
      pianoCtx.fillStyle = "#a855f7";
      pianoCtx.fillRect(n.step * stepW + 1, n.noteIdx * rowH + 1, n.lengthSteps * stepW - 2, rowH - 2);
    });
  }

  // Cabezal de reproducción
  const playX = (state.playheadBeat / getTotalLoopBeats()) * width;
  pianoCtx.strokeStyle = "#10b981";
  pianoCtx.lineWidth = 2;
  pianoCtx.beginPath();
  pianoCtx.moveTo(playX, 0);
  pianoCtx.lineTo(playX, height);
  pianoCtx.stroke();
  pianoCtx.lineWidth = 1;
}

// =========================================================
// DIBUJO DE REGLA Y FORMAS DE ONDA / CLIPS EN PISTAS
// =========================================================
const rulerCanvas = document.getElementById("timeline-ruler");
const rulerCtx = rulerCanvas.getContext("2d");

function drawRuler() {
  const width = (rulerCanvas.width = rulerCanvas.parentElement.clientWidth || 900);
  const height = rulerCanvas.height;
  rulerCtx.clearRect(0, 0, width, height);

  const totalBeats = getTotalLoopBeats();
  const beatW = width / totalBeats;

  // Zona de bucle resaltada
  if (state.loopEnabled) {
    rulerCtx.fillStyle = "rgba(16, 185, 129, 0.12)";
    rulerCtx.fillRect(0, 0, width, height);
  }

  rulerCtx.fillStyle = "#8a8a9b";
  rulerCtx.font = "11px monospace";

  for (let b = 0; b < totalBeats; b++) {
    const x = b * beatW;
    const isBar = b % 4 === 0;
    rulerCtx.strokeStyle = isBar ? "#4b4b5c" : "#24242e";
    rulerCtx.beginPath();
    rulerCtx.moveTo(x, isBar ? 4 : 14);
    rulerCtx.lineTo(x, height);
    rulerCtx.stroke();

    if (isBar) {
      rulerCtx.fillText(`Compás ${b / 4 + 1}`, x + 5, 14);
    }
  }

  // Triángulo indicador de cabezal
  const playX = (state.playheadBeat / totalBeats) * width;
  rulerCtx.fillStyle = "#10b981";
  rulerCtx.fillRect(playX - 1, 0, 2, height);
}

function drawAllTrackLanes() {
  const totalBeats = getTotalLoopBeats();
  const totalDurationSec = beatsToSeconds(totalBeats);

  state.tracks.forEach((track) => {
    const canvas = document.getElementById(`canvas-${track.id}`);
    if (!canvas) return;
    const width = (canvas.width = canvas.parentElement.clientWidth || 900);
    const height = canvas.height;
    const ctx = canvas.getContext("2d");

    ctx.clearRect(0, 0, width, height);

    // Rejilla de compases
    const beatW = width / totalBeats;
    for (let b = 0; b < totalBeats; b++) {
      ctx.strokeStyle = b % 4 === 0 ? "#24242e" : "#121217";
      ctx.beginPath();
      ctx.moveTo(b * beatW, 0);
      ctx.lineTo(b * beatW, height);
      ctx.stroke();
    }

    // Clip de Audio (Forma de onda)
    if (track.type === "audio" && track.audioBuffer) {
      const clipRatio = Math.min(1, track.audioBuffer.duration / totalDurationSec);
      const clipWidth = width * clipRatio;

      ctx.fillStyle = "rgba(0, 210, 255, 0.14)";
      ctx.fillRect(0, 6, clipWidth, height - 12);
      ctx.strokeStyle = "#00d2ff";
      ctx.strokeRect(0, 6, clipWidth, height - 12);

      const data = track.audioBuffer.getChannelData(0);
      const samplesToDraw = Math.min(data.length, Math.floor(totalDurationSec * track.audioBuffer.sampleRate));
      const step = Math.max(1, Math.floor(samplesToDraw / clipWidth));
      const amp = (height - 16) / 2;

      ctx.fillStyle = "#00d2ff";
      for (let i = 0; i < clipWidth; i++) {
        let min = 1.0;
        let max = -1.0;
        for (let j = 0; j < step; j++) {
          const val = data[i * step + j] || 0;
          if (val < min) min = val;
          if (val > max) max = val;
        }
        ctx.fillRect(i, 8 + (1 + min) * amp, 1, Math.max(1, (max - min) * amp));
      }
    }

    // Clip MIDI (Vista previa de notas)
    if (track.type === "midi" && track.midiNotes.length > 0) {
      const totalSteps = totalBeats * 4;
      const stepW = width / totalSteps;
      const noteH = (height - 16) / MIDI_NOTES.length;

      ctx.fillStyle = "rgba(168, 85, 247, 0.14)";
      ctx.fillRect(0, 6, width, height - 12);
      ctx.strokeStyle = "#a855f7";
      ctx.strokeRect(0, 6, width, height - 12);

      ctx.fillStyle = "#c084fc";
      track.midiNotes.forEach((n) => {
        ctx.fillRect(n.step * stepW, 8 + n.noteIdx * noteH, n.lengthSteps * stepW, Math.max(3, noteH));
      });
    }

    // Cabezal de reproducción
    const playX = (state.playheadBeat / totalBeats) * width;
    ctx.strokeStyle = "#10b981";
    ctx.beginPath();
    ctx.moveTo(playX, 0);
    ctx.lineTo(playX, height);
    ctx.stroke();
  });
}

// =========================================================
// BUCLE PRINCIPAL DE SINCRONIZACIÓN (AUDIO + MIDI + VISUAL)
// =========================================================
function mainLoop(now) {
  if (state.isPlaying) {
    const deltaSec = (now - state.lastFrameTime) / 1000;
    state.lastFrameTime = now;

    state.playheadBeat += secondsToBeats(deltaSec);
    const totalBeats = getTotalLoopBeats();

    // Disparador de notas MIDI en tiempo real (16 pasos por compás)
    const currentStep = Math.floor(state.playheadBeat * 4);
    if (currentStep !== state.lastTriggeredStep && currentStep < totalBeats * 4) {
      state.lastTriggeredStep = currentStep;
      const stepDurationSec = beatsToSeconds(0.25);

      state.tracks.forEach((track) => {
        if (track.type === "midi") {
          track.midiNotes
            .filter((n) => n.step === currentStep)
            .forEach((n) => track.triggerMidiNote(n.noteIdx, stepDurationSec * n.lengthSteps));
        }
      });
    }

    // Gestión de fin de bucle
    if (state.playheadBeat >= totalBeats) {
      if (state.loopEnabled) {
        state.playheadBeat = 0;
        state.lastTriggeredStep = -1;
        state.tracks.forEach((t) => t.startAudioPlayback(0));
      } else {
        stopPlayback();
      }
    }

    updateClockDisplay();
    drawRuler();
    drawAllTrackLanes();
    drawPianoRoll();
  }

  requestAnimationFrame(mainLoop);
}

// =========================================================
// INICIALIZACIÓN DEL ESTUDIO
// =========================================================
buildPianoKeys();
addTrack("audio");
addTrack("midi");
drawRuler();
requestAnimationFrame(mainLoop);