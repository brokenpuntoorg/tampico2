// =========================================================
// CAPA DE ABSTRACCIÓN MULTIPLATAFORMA & DSP (C++ JUCE / BIQUAD / WEB AUDIO)
// =========================================================
const bridgeState = {
  target: "web", // "web" | "flutter" | "rn"
  dspLib: "juce", // "juce" | "biquad-cpp" | "webaudio"
  stemModel: "spectral-dsp" // "spectral-dsp" | "demucs-onnx" | "spleeter-coreml"
};

function updateBridgeBadge() {
  const badge = document.getElementById("bridge-arch-label");
  if (!badge) return;
  const uiLabel =
    bridgeState.target === "flutter"
      ? "Flutter FFI"
      : bridgeState.target === "rn"
      ? "React Native JSI"
      : "Web Audio API";
  badge.textContent = `DSP: ${bridgeState.dspLib.toUpperCase()} • MODEL: ${bridgeState.stemModel} • UI: ${uiLabel}`;
}

function emitNativeBridgeCommand(method, payload = {}) {
  const logEl = document.getElementById("bridge-log");
  if (!logEl) return;

  const prefix =
    bridgeState.target === "flutter"
      ? `Flutter FFI [${bridgeState.dspLib}]`
      : bridgeState.target === "rn"
      ? `RN JSI [${bridgeState.dspLib}]`
      : `DSP [${bridgeState.dspLib}]`;

  logEl.textContent = `[${prefix}] ${method}(${JSON.stringify(payload)})`;
}

document.getElementById("ui-target-select").addEventListener("change", (e) => {
  bridgeState.target = e.target.value;
  updateBridgeBadge();
  emitNativeBridgeCommand("initAudioEngine", { sampleRate: 48000, bufferFrames: 128 });
});

document.getElementById("dsp-lib-select").addEventListener("change", (e) => {
  bridgeState.dspLib = e.target.value;
  updateBridgeBadge();
  emitNativeBridgeCommand("configureDspPipeline", { library: bridgeState.dspLib, topology: "IIR_Biquad_Gain" });
});

document.getElementById("stem-model-select").addEventListener("change", (e) => {
  bridgeState.stemModel = e.target.value;
  updateBridgeBadge();
  emitNativeBridgeCommand("loadSourceSeparationModel", { model: bridgeState.stemModel });
});

document.getElementById("btn-toggle-mobile").addEventListener("click", (e) => {
  const isMobile = document.body.classList.toggle("mobile-preview");
  e.target.classList.toggle("active", isMobile);
  e.target.textContent = isMobile ? "🖥️ Vista Escritorio" : "📱 Vista Móvil";
  drawRuler();
  drawAllTrackLanes();
  drawPianoRoll();
});

// =========================================================
// MOTOR DE AUDIO DE BAJA LATENCIA Y MASTER DSP (EQ + COMP + REVERB + GAIN)
// =========================================================
let audioCtx = null;
let masterBus = null;
let masterLowEq = null;
let masterMidEq = null;
let masterHighEq = null;
let compressorNode = null;
let convolverNode = null;
let dryGain = null;
let wetGain = null;
let masterOutGain = null;
let currentLatencyHint = "interactive";

function getLatencyReport() {
  if (!audioCtx) return "Latencia: -- ms";
  const baseMs = ((audioCtx.baseLatency || 0) * 1000).toFixed(1);
  const outMs = ((audioCtx.outputLatency || 0) * 1000).toFixed(1);
  const totalMs = (((audioCtx.baseLatency || 0) + (audioCtx.outputLatency || 0)) * 1000).toFixed(1);
  return `Latencia: ~${totalMs} ms (${baseMs}/${outMs} ms)`;
}

function updateLatencyReadout() {
  const readout = document.getElementById("latency-readout");
  if (readout) {
    readout.textContent = `${getLatencyReport()}`;
  }
}

async function initAudioEngine(hint = currentLatencyHint) {
  currentLatencyHint = hint;

  if (!audioCtx) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    audioCtx = new AudioCtx({ latencyHint: currentLatencyHint });

    masterBus = audioCtx.createGain();

    // EQ Master de 3 bandas (Biquad / IIR)
    masterLowEq = audioCtx.createBiquadFilter();
    masterLowEq.type = "lowshelf";
    masterLowEq.frequency.value = 180;
    masterLowEq.gain.value = parseFloat(document.getElementById("master-low").value);

    masterMidEq = audioCtx.createBiquadFilter();
    masterMidEq.type = "peaking";
    masterMidEq.frequency.value = 1200;
    masterMidEq.Q.value = 1.0;
    masterMidEq.gain.value = parseFloat(document.getElementById("master-mid").value);

    masterHighEq = audioCtx.createBiquadFilter();
    masterHighEq.type = "highshelf";
    masterHighEq.frequency.value = 3500;
    masterHighEq.gain.value = parseFloat(document.getElementById("master-high").value);

    // Compresor Dinámico
    compressorNode = audioCtx.createDynamicsCompressor();
    compressorNode.threshold.value = parseFloat(document.getElementById("comp-thresh").value);
    compressorNode.knee.value = 12;
    compressorNode.ratio.value = parseFloat(document.getElementById("comp-ratio").value);
    compressorNode.attack.value = 0.005;
    compressorNode.release.value = 0.2;

    // Reverb Algorítmica
    convolverNode = audioCtx.createConvolver();
    convolverNode.buffer = createImpulseResponse(2.2, 2.5);

    const revMix = parseFloat(document.getElementById("rev-mix").value);
    dryGain = audioCtx.createGain();
    wetGain = audioCtx.createGain();
    wetGain.gain.value = revMix;
    dryGain.gain.value = 1 - revMix * 0.5;

    // Ganancia Master
    masterOutGain = audioCtx.createGain();
    masterOutGain.gain.value = parseFloat(document.getElementById("master-vol").value);

    masterBus.connect(masterLowEq);
    masterLowEq.connect(masterMidEq);
    masterMidEq.connect(masterHighEq);
    masterHighEq.connect(compressorNode);

    compressorNode.connect(dryGain);
    compressorNode.connect(convolverNode);
    convolverNode.connect(wetGain);

    dryGain.connect(masterOutGain);
    wetGain.connect(masterOutGain);
    masterOutGain.connect(audioCtx.destination);

    state.tracks.forEach((t) => {
      t.inputNode = null;
      t.lowFilter = null;
      t.midFilter = null;
      t.highFilter = null;
      t.stemGain = null;
      t.gainNode = null;
      t.panNode = null;
      t.ensureNodes();
    });

    emitNativeBridgeCommand("createAudioStream", {
      latencyHint: currentLatencyHint,
      sampleRate: audioCtx.sampleRate
    });
  }

  if (audioCtx.state === "suspended") {
    await audioCtx.resume();
  }
  updateLatencyReadout();
}

async function setLatencyMode(newHint) {
  const wasPlaying = state.isPlaying;
  if (wasPlaying) pausePlayback();

  if (audioCtx) {
    await audioCtx.close();
    audioCtx = null;
  }
  await initAudioEngine(newHint);
  if (wasPlaying) startPlayback();
}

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

document.getElementById("btn-audio-init").addEventListener("click", async (e) => {
  await initAudioEngine("interactive");
  e.target.textContent = "Low-Latency Activo";
  e.target.style.opacity = "0.85";
});

document.getElementById("btn-toggle-latency").addEventListener("click", async (e) => {
  const nextHint = currentLatencyHint === "interactive" ? "balanced" : "interactive";
  await setLatencyMode(nextHint);
  e.target.textContent = nextHint === "interactive" ? "⚡ Baja Latencia" : "⚖️ Balanceado";
});

// Controles EQ Master & Rack FX
document.getElementById("master-low").addEventListener("input", (e) => {
  const val = parseFloat(e.target.value);
  document.getElementById("master-low-val").textContent = `${val.toFixed(1)} dB`;
  if (masterLowEq) masterLowEq.gain.value = val;
  emitNativeBridgeCommand("setBiquadGain", { stage: "masterLow", gainDb: val });
});

document.getElementById("master-mid").addEventListener("input", (e) => {
  const val = parseFloat(e.target.value);
  document.getElementById("master-mid-val").textContent = `${val.toFixed(1)} dB`;
  if (masterMidEq) masterMidEq.gain.value = val;
  emitNativeBridgeCommand("setBiquadGain", { stage: "masterMid", gainDb: val });
});

document.getElementById("master-high").addEventListener("input", (e) => {
  const val = parseFloat(e.target.value);
  document.getElementById("master-high-val").textContent = `${val.toFixed(1)} dB`;
  if (masterHighEq) masterHighEq.gain.value = val;
  emitNativeBridgeCommand("setBiquadGain", { stage: "masterHigh", gainDb: val });
});

document.getElementById("comp-thresh").addEventListener("input", (e) => {
  const val = parseFloat(e.target.value);
  document.getElementById("comp-thresh-val").textContent = `${val} dB`;
  if (compressorNode) compressorNode.threshold.value = val;
  emitNativeBridgeCommand("setCompressorThreshold", { db: val });
});

document.getElementById("comp-ratio").addEventListener("input", (e) => {
  const val = parseFloat(e.target.value);
  document.getElementById("comp-ratio-val").textContent = `${val}:1`;
  if (compressorNode) compressorNode.ratio.value = val;
  emitNativeBridgeCommand("setCompressorRatio", { ratio: val });
});

document.getElementById("rev-mix").addEventListener("input", (e) => {
  const wet = parseFloat(e.target.value);
  document.getElementById("rev-mix-val").textContent = `${Math.round(wet * 100)}%`;
  if (dryGain && wetGain) {
    wetGain.gain.value = wet;
    dryGain.gain.value = 1 - wet * 0.5;
  }
  emitNativeBridgeCommand("setReverbWet", { wet });
});

document.getElementById("master-vol").addEventListener("input", (e) => {
  const val = parseFloat(e.target.value);
  document.getElementById("master-vol-val").textContent = `${Math.round(val * 100)}%`;
  if (masterOutGain) masterOutGain.gain.value = val;
  emitNativeBridgeCommand("setMasterGain", { gain: val });
});

// =========================================================
// ESTADO GLOBAL DEL PROYECTO, ARCHIVOS LOCALES Y LOOPS LIBRES DE REGALÍAS
// =========================================================
const state = {
  bpm: 120,
  loopBars: 4,
  loopEnabled: true,
  isPlaying: false,
  isRecording: false,
  playheadBeat: 0,
  lastFrameTime: 0,
  lastTriggeredStep: -1,
  tracks: [],
  localFiles: [], // { id, name, buffer }
  selectedTrackId: null,
  armedTrackId: null,
  mediaRecorder: null,
  recordedChunks: [],
  autoMix: {
    active: false,
    fromId: null,
    toId: null,
    durationSec: 4.0,
    elapsedSec: 0
  }
};

function getTotalLoopBeats() {
  return state.loopBars * 4;
}

function beatsToSeconds(beats) {
  return (beats * 60) / state.bpm;
}

function secondsToBeats(seconds) {
  return (seconds * state.bpm) / 60;
}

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
// GENERADOR DE LOOPS Y SAMPLES LIBRES DE REGALÍAS (SÍNTESIS LOCAL)
// =========================================================
const ROYALTY_FREE_PACK = [
  { id: "rf-drum-loop", name: "Beat Loop 120 BPM (CC0)", kind: "loop" },
  { id: "rf-bass-loop", name: "Sub Bass Groove Am (CC0)", kind: "loop" },
  { id: "rf-arp-loop", name: "Synth Arp Pluck (CC0)", kind: "loop" },
  { id: "rf-kick-hit", name: "Punch Kick Sample", kind: "sample" },
  { id: "rf-snare-hit", name: "Crisp Snare Sample", kind: "sample" },
  { id: "rf-pad-chord", name: "Warm Pad Chord", kind: "sample" }
];

function synthesizeRoyaltyFreeBuffer(packId) {
  if (!audioCtx) return null;
  const sr = audioCtx.sampleRate;
  const bpm = state.bpm;
  const beatDur = 60 / bpm;
  const loopDur = beatDur * 4; // 1 compás 4/4
  const isSample = packId.endsWith("-hit") || packId === "rf-pad-chord";
  const totalDur = isSample ? Math.max(0.8, beatDur * 2) : loopDur;
  const length = Math.floor(sr * totalDur);
  const buf = audioCtx.createBuffer(1, length, sr);
  const out = buf.getChannelData(0);

  if (packId === "rf-drum-loop") {
    // Bombo en 1 y 3, caja en 2 y 4, hi-hat en semicorcheas
    for (let step = 0; step < 16; step++) {
      const startSample = Math.floor((step * beatDur / 4) * sr);
      if (step % 4 === 0) {
        // Kick
        for (let i = 0; i < Math.floor(0.22 * sr) && startSample + i < length; i++) {
          const t = i / sr;
          const freq = 135 * Math.exp(-t * 22) + 45;
          out[startSample + i] += Math.sin(2 * Math.PI * freq * t) * Math.exp(-t * 11) * 0.85;
        }
      }
      if (step % 8 === 4) {
        // Snare noise + body
        for (let i = 0; i < Math.floor(0.18 * sr) && startSample + i < length; i++) {
          const t = i / sr;
          const noise = Math.random() * 2 - 1;
          out[startSample + i] += (noise * 0.55 + Math.sin(2 * Math.PI * 190 * t) * 0.3) * Math.exp(-t * 18);
        }
      }
      // Hi-hat
      for (let i = 0; i < Math.floor(0.05 * sr) && startSample + i < length; i++) {
        const t = i / sr;
        out[startSample + i] += (Math.random() * 2 - 1) * Math.exp(-t * 65) * 0.22;
      }
    }
  } else if (packId === "rf-bass-loop") {
    const notes = [110, 110, 130.81, 146.83]; // A2, A2, C3, D3
    for (let b = 0; b < 4; b++) {
      const startSample = Math.floor(b * beatDur * sr);
      const len = Math.floor(beatDur * 0.85 * sr);
      const freq = notes[b];
      for (let i = 0; i < len && startSample + i < length; i++) {
        const t = i / sr;
        const env = Math.min(1, t / 0.015) * Math.exp(-t * 3.2);
        const saw = 2 * ((freq * t) - Math.floor(0.5 + freq * t));
        out[startSample + i] += (saw * 0.45 + Math.sin(2 * Math.PI * freq * t) * 0.45) * env;
      }
    }
  } else if (packId === "rf-arp-loop") {
    const freqs = [440, 523.25, 659.25, 783.99, 659.25, 523.25, 440, 392];
    const stepDur = beatDur / 2;
    for (let iStep = 0; iStep < 8; iStep++) {
      const startSample = Math.floor(iStep * stepDur * sr);
      const len = Math.floor(stepDur * 0.9 * sr);
      const f = freqs[iStep];
      for (let i = 0; i < len && startSample + i < length; i++) {
        const t = i / sr;
        const env = Math.exp(-t * 9);
        out[startSample + i] += Math.sin(2 * Math.PI * f * t) * env * 0.45;
      }
    }
  } else if (packId === "rf-kick-hit") {
    for (let i = 0; i < Math.floor(0.3 * sr) && i < length; i++) {
      const t = i / sr;
      const freq = 145 * Math.exp(-t * 20) + 42;
      out[i] = Math.sin(2 * Math.PI * freq * t) * Math.exp(-t * 10) * 0.9;
    }
  } else if (packId === "rf-snare-hit") {
    for (let i = 0; i < Math.floor(0.22 * sr) && i < length; i++) {
      const t = i / sr;
      out[i] = ((Math.random() * 2 - 1) * 0.65 + Math.sin(2 * Math.PI * 200 * t) * 0.35) * Math.exp(-t * 16);
    }
  } else if (packId === "rf-pad-chord") {
    const chord = [220, 261.63, 329.63, 392.0]; // Am7
    for (let i = 0; i < length; i++) {
      const t = i / sr;
      const env = Math.min(1, t / 0.12) * Math.exp(-t * 1.1);
      let sum = 0;
      chord.forEach((f) => {
        sum += Math.sin(2 * Math.PI * f * t) * 0.22;
      });
      out[i] = sum * env;
    }
  }

  return buf;
}

function renderRoyaltyFreeList() {
  const container = document.getElementById("royalty-free-list");
  if (!container) return;
  container.innerHTML = "";

  ROYALTY_FREE_PACK.forEach((item) => {
    const row = document.createElement("div");
    row.className = "sample-item";
    row.innerHTML = `
      <span class="sample-name" title="${item.name}">${item.name}</span>
      <div class="sample-actions">
        <button class="t-btn preview-btn" title="Escuchar sample/loop">▶</button>
        <button class="t-btn load-pack-btn" title="Cargar en pista seleccionada">+ Pista</button>
      </div>
    `;

    row.querySelector(".preview-btn").addEventListener("click", async () => {
      await initAudioEngine();
      const buf = synthesizeRoyaltyFreeBuffer(item.id);
      if (!buf) return;
      const src = audioCtx.createBufferSource();
      src.buffer = buf;
      src.connect(masterBus);
      src.start();
    });

    row.querySelector(".load-pack-btn").addEventListener("click", async () => {
      await initAudioEngine();
      const buf = synthesizeRoyaltyFreeBuffer(item.id);
      if (!buf) return;
      assignBufferToTrack(buf, item.name);
    });

    container.appendChild(row);
  });
}

function renderLocalFilesList() {
  const container = document.getElementById("local-files-list");
  const countEl = document.getElementById("local-files-count");
  if (!container) return;
  if (countEl) countEl.textContent = String(state.localFiles.length);

  if (state.localFiles.length === 0) {
    container.innerHTML = `<div class="empty-lib">Selecciona o arrastra archivos WAV, MP3, OGG o FLAC.</div>`;
    return;
  }

  container.innerHTML = "";
  state.localFiles.forEach((fileItem) => {
    const row = document.createElement("div");
    row.className = "sample-item";
    row.innerHTML = `
      <span class="sample-name" title="${fileItem.name}">${fileItem.name}</span>
      <div class="sample-actions">
        <button class="t-btn use-local-btn" title="Cargar en pista">+ Pista</button>
      </div>
    `;
    row.querySelector(".use-local-btn").addEventListener("click", async () => {
      await initAudioEngine();
      assignBufferToTrack(fileItem.buffer, fileItem.name);
    });
    container.appendChild(row);
  });
}

function assignBufferToTrack(buffer, titleName) {
  let target = state.tracks.find((t) => t.id === state.selectedTrackId && t.type === "audio");
  if (!target) {
    target = state.tracks.find((t) => t.type === "audio");
  }
  if (!target) {
    addTrack("audio");
    target = state.tracks[state.tracks.length - 1];
  }

  target.ensureNodes();
  target.audioBuffer = buffer;
  target.name = titleName.replace(/\.[^/.]+$/, "");
  target.analyzeAudio();
  selectTrack(target.id);
  renderTracks();
  refreshAutoMixSelectors();
  emitNativeBridgeCommand("assignAudioBuffer", { trackId: target.id, name: target.name });
}

async function handleDeviceFiles(fileList) {
  if (!fileList || fileList.length === 0) return;
  await initAudioEngine();

  for (const file of Array.from(fileList)) {
    try {
      const arrayBuffer = await file.arrayBuffer();
      const decoded = await audioCtx.decodeAudioData(arrayBuffer);
      const entry = {
        id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: file.name,
        buffer: decoded
      };
      state.localFiles.unshift(entry);

      if (pendingAudioTrack) {
        pendingAudioTrack.ensureNodes();
        pendingAudioTrack.audioBuffer = decoded;
        pendingAudioTrack.name = file.name.replace(/\.[^/.]+$/, "");
        pendingAudioTrack.analyzeAudio();
        pendingAudioTrack = null;
      } else {
        assignBufferToTrack(decoded, file.name);
      }
    } catch (err) {
      document.getElementById("ai-status-text").textContent = `Error al decodificar ${file.name}`;
    }
  }

  renderLocalFilesList();
  renderTracks();
  refreshAutoMixSelectors();
}

// =========================================================
// CLASE PISTA (DSP BIQUAD/IIR + SEPARACIÓN DE FUENTES STEMS)
// =========================================================
let trackCounter = 1;

class Track {
  constructor(type, name) {
    this.id = `track-${trackCounter++}`;
    this.type = type;
    this.name = name;
    this.volume = 0.85;
    this.pan = 0;
    this.muted = false;
    this.solo = false;

    this.stemMode = "full";
    this.stemIntensity = 1.0;
    this.analysis = null;

    this.audioBuffer = null;
    this.activeSource = null;

    this.waveType = "triangle";
    this.midiNotes = [];

    this.inputNode = null;
    this.lowFilter = null;
    this.midFilter = null;
    this.highFilter = null;
    this.stemGain = null;
    this.gainNode = null;
    this.panNode = null;
  }

  ensureNodes() {
    if (!audioCtx) return;
    if (!this.inputNode) {
      this.inputNode = audioCtx.createGain();

      this.lowFilter = audioCtx.createBiquadFilter();
      this.lowFilter.type = "lowshelf";
      this.lowFilter.frequency.value = 160;
      this.lowFilter.gain.value = 0;

      this.midFilter = audioCtx.createBiquadFilter();
      this.midFilter.type = "peaking";
      this.midFilter.frequency.value = 1200;
      this.midFilter.Q.value = 1.1;
      this.midFilter.gain.value = 0;

      this.highFilter = audioCtx.createBiquadFilter();
      this.highFilter.type = "highshelf";
      this.highFilter.frequency.value = 3400;
      this.highFilter.gain.value = 0;

      this.stemGain = audioCtx.createGain();
      this.stemGain.gain.value = 1.0;

      this.gainNode = audioCtx.createGain();
      this.gainNode.gain.value = this.isAudible() ? this.volume : 0;

      this.panNode = audioCtx.createStereoPanner();
      this.panNode.pan.value = this.pan;

      this.inputNode.connect(this.lowFilter);
      this.lowFilter.connect(this.midFilter);
      this.midFilter.connect(this.highFilter);
      this.highFilter.connect(this.stemGain);
      this.stemGain.connect(this.gainNode);
      this.gainNode.connect(this.panNode);
      this.panNode.connect(masterBus);

      this.applyStemProfile();
    }
  }

  applyStemProfile() {
    if (!this.lowFilter || !audioCtx || state.autoMix.active) return;
    const t = this.stemIntensity;

    let lowDb = 0;
    let midDb = 0;
    let highDb = 0;
    let stemMul = 1.0;

    if (this.stemMode === "vocal") {
      lowDb = -24 * t;
      midDb = 10 * t;
      highDb = -8 * t;
      stemMul = 1 - 0.35 * t;
    } else if (this.stemMode === "drums") {
      lowDb = 9 * t;
      midDb = -22 * t;
      highDb = 9 * t;
      stemMul = 1 - 0.25 * t;
    } else if (this.stemMode === "bass") {
      lowDb = 11 * t;
      midDb = -24 * t;
      highDb = -24 * t;
      stemMul = 1 - 0.2 * t;
    } else if (this.stemMode === "instrumental") {
      lowDb = 3 * t;
      midDb = -24 * t;
      highDb = 4 * t;
      stemMul = 1 - 0.2 * t;
    }

    this.lowFilter.gain.setTargetAtTime(lowDb, audioCtx.currentTime, 0.02);
    this.midFilter.gain.setTargetAtTime(midDb, audioCtx.currentTime, 0.02);
    this.highFilter.gain.setTargetAtTime(highDb, audioCtx.currentTime, 0.02);
    this.stemGain.gain.setTargetAtTime(Math.max(0.05, stemMul), audioCtx.currentTime, 0.02);
  }

  renderStemBuffer(targetStem) {
    if (!audioCtx || !this.audioBuffer) return null;

    const srcData = this.audioBuffer.getChannelData(0);
    const outBuffer = audioCtx.createBuffer(1, srcData.length, this.audioBuffer.sampleRate);
    const outData = outBuffer.getChannelData(0);

    let prev = 0;
    const alphaLow = 0.08;

    for (let i = 0; i < srcData.length; i++) {
      const x = srcData[i];
      const low = prev + alphaLow * (x - prev);
      prev = low;
      const high = x - low;

      if (targetStem === "bass") {
        outData[i] = low * 1.4;
      } else if (targetStem === "drums") {
        outData[i] = (low * 0.9 + high * 1.2) * (Math.abs(x) > 0.04 ? 1.15 : 0.45);
      } else if (targetStem === "vocal") {
        outData[i] = (x - low * 0.85) * 1.2;
      } else if (targetStem === "instrumental") {
        outData[i] = low * 1.1 + high * 0.95;
      } else {
        outData[i] = x;
      }
    }

    return outBuffer;
  }

  analyzeAudio() {
    if (!this.audioBuffer) {
      this.analysis = { peakSec: 0, rmsEnergy: 0.4, energyProfile: [] };
      return this.analysis;
    }

    const data = this.audioBuffer.getChannelData(0);
    const segments = 32;
    const blockSize = Math.max(1, Math.floor(data.length / segments));
    const profile = [];
    let maxRms = 0;
    let peakBlock = 0;
    let sumRms = 0;

    for (let i = 0; i < segments; i++) {
      let sumSq = 0;
      const start = i * blockSize;
      const end = Math.min(data.length, start + blockSize);
      for (let j = start; j < end; j++) {
        sumSq += data[j] * data[j];
      }
      const rms = Math.sqrt(sumSq / Math.max(1, end - start));
      profile.push(rms);
      sumRms += rms;
      if (rms > maxRms) {
        maxRms = rms;
        peakBlock = i;
      }
    }

    const peakSec = (peakBlock / segments) * this.audioBuffer.duration;
    this.analysis = {
      peakSec,
      rmsEnergy: sumRms / segments,
      energyProfile: profile.map((v) => (maxRms > 0 ? v / maxRms : 0))
    };
    return this.analysis;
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
    if (!audioCtx || this.type !== "audio" || !this.audioBuffer || !this.isAudible()) return;

    this.ensureNodes();
    const offsetSec = beatsToSeconds(offsetBeat);
    if (offsetSec >= this.audioBuffer.duration) return;

    this.activeSource = audioCtx.createBufferSource();
    this.activeSource.buffer = this.audioBuffer;
    this.activeSource.connect(this.inputNode);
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
    if (!audioCtx || !this.isAudible()) return;
    this.ensureNodes();

    const osc = audioCtx.createOscillator();
    const env = audioCtx.createGain();
    const note = MIDI_NOTES[noteIdx];

    osc.type = this.waveType;
    osc.frequency.setValueAtTime(note.freq, audioCtx.currentTime);

    const now = audioCtx.currentTime;
    env.gain.setValueAtTime(0.001, now);
    env.gain.linearRampToValueAtTime(0.35, now + 0.012);
    env.gain.exponentialRampToValueAtTime(0.001, now + durationSec);

    osc.connect(env);
    env.connect(this.inputNode);

    osc.start(now);
    osc.stop(now + durationSec + 0.015);
  }
}

// =========================================================
// GESTIÓN DE PISTAS Y UI
// =========================================================
const tracksContainer = document.getElementById("tracks-container");
const globalFileInput = document.getElementById("global-file-input");
let pendingAudioTrack = null;

function addTrack(type) {
  const count = state.tracks.filter((t) => t.type === type).length + 1;
  const label = type === "audio" ? `Audio ${count}` : `Sinte MIDI ${count}`;
  const track = new Track(type, label);

  if (type === "midi" && count === 1) {
    track.midiNotes = [
      { step: 0, noteIdx: 12, lengthSteps: 2 },
      { step: 4, noteIdx: 8, lengthSteps: 2 },
      { step: 8, noteIdx: 5, lengthSteps: 2 },
      { step: 12, noteIdx: 8, lengthSteps: 2 }
    ];
  }

  track.ensureNodes();
  state.tracks.push(track);
  selectTrack(track.id);
  renderTracks();
  refreshAutoMixSelectors();
  emitNativeBridgeCommand("addTrack", { id: track.id, type });
}

function selectTrack(id) {
  state.selectedTrackId = id;
  const track = state.tracks.find((t) => t.id === id);
  const titleEl = document.getElementById("midi-editor-title");
  const waveSelect = document.getElementById("midi-wave-type");
  const stemLabel = document.getElementById("stem-target-label");
  const stemSlider = document.getElementById("stem-intensity");

  if (track) {
    stemLabel.textContent = `Pista: ${track.name} (${track.type.toUpperCase()})`;
    stemSlider.value = track.stemIntensity;
    document.getElementById("stem-intensity-val").textContent = `${Math.round(track.stemIntensity * 100)}%`;
    document.querySelectorAll(".stem-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.stem === track.stemMode);
    });
  }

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
    const stemTag = track.stemMode !== "full" ? ` [${track.stemMode.toUpperCase()}]` : "";

    row.innerHTML = `
      <div class="track-header">
        <div class="track-top">
          <span class="track-title">${track.name}${stemTag}</span>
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

    row.querySelector(".mute").addEventListener("click", (e) => {
      e.stopPropagation();
      track.muted = !track.muted;
      state.tracks.forEach((t) => t.updateGain());
      emitNativeBridgeCommand("setTrackMute", { trackId: track.id, muted: track.muted });
      renderTracks();
    });

    row.querySelector(".solo").addEventListener("click", (e) => {
      e.stopPropagation();
      track.solo = !track.solo;
      state.tracks.forEach((t) => t.updateGain());
      emitNativeBridgeCommand("setTrackSolo", { trackId: track.id, solo: track.solo });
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
      track