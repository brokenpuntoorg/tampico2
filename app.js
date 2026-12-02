// =========================================================
// CAPA DE ABSTRACCIÓN MULTIPLATAFORMA & DSP (C++ JUCE / BIQUAD / WEB AUDIO)
// =========================================================
const bridgeState = {
  target: "web", // "web" | "flutter" | "rn"
  dspLib: "juce", // "juce" | "biquad-cpp" | "webaudio"
  stemModel: "spectral-dsp" // "spectral-dsp" | "demucs-onnx" | "spleeter-coreml"
};

let isWarmTone = false;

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

document.getElementById("btn-toggle-temp").addEventListener("click", (e) => {
  isWarmTone = document.body.classList.toggle("warm-tone");
  e.target.classList.toggle("active", isWarmTone);
  e.target.textContent = isWarmTone ? "🌡️ Fondo: Cálido" : "🌡️ Fondo: Frío";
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

    compressorNode = audioCtx.createDynamicsCompressor();
    compressorNode.threshold.value = parseFloat(document.getElementById("comp-thresh").value);
    compressorNode.knee.value = 12;
    compressorNode.ratio.value = parseFloat(document.getElementById("comp-ratio").value);
    compressorNode.attack.value = 0.005;
    compressorNode.release.value = 0.2;

    convolverNode = audioCtx.createConvolver();
    convolverNode.buffer = createImpulseResponse(2.2, 2.5);

    const revMix = parseFloat(document.getElementById("rev-mix").value);
    dryGain = audioCtx.createGain();
    wetGain = audioCtx.createGain();
    wetGain.gain.value = revMix;
    dryGain.gain.value = 1 - revMix * 0.5;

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
  localFiles: [],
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
  const loopDur = beatDur * 4;
  const isSample = packId.endsWith("-hit") || packId === "rf-pad-chord";
  const totalDur = isSample ? Math.max(0.8, beatDur * 2) : loopDur;
  const length = Math.floor(sr * totalDur);
  const buf = audioCtx.createBuffer(1, length, sr);
  const out = buf.getChannelData(0);

  if (packId === "rf-drum-loop") {
    for (let step = 0; step < 16; step++) {
      const startSample = Math.floor((step * beatDur / 4) * sr);
      if (step % 4 === 0) {
        for (let i = 0; i < Math.floor(0.22 * sr) && startSample + i < length; i++) {
          const t = i / sr;
          const freq = 135 * Math.exp(-t * 22) + 45;
          out[startSample + i] += Math.sin(2 * Math.PI * freq * t) * Math.exp(-t * 11) * 0.85;
        }
      }
      if (step % 8 === 4) {
        for (let i = 0; i < Math.floor(0.18 * sr) && startSample + i < length; i++) {
          const t = i / sr;
          const noise = Math.random() * 2 - 1;
          out[startSample + i] += (noise * 0.55 + Math.sin(2 * Math.PI * 190 * t) * 0.3) * Math.exp(-t * 18);
        }
      }
      for (let i = 0; i < Math.floor(0.05 * sr) && startSample + i < length; i++) {
        const t = i / sr;
        out[startSample + i] += (Math.random() * 2 - 1) * Math.exp(-t * 65) * 0.22;
      }
    }
  } else if (packId === "rf-bass-loop") {
    const notes = [110, 110, 130.81, 146.83];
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
    const chord = [220, 261.63, 329.63, 392.0];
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
      track.updateGain();
      emitNativeBridgeCommand("setTrackGain", { trackId: track.id, gain: track.volume });
    });

    row.querySelector(".pan-slider").addEventListener("input", (e) => {
      track.pan = parseFloat(e.target.value);
      if (track.panNode) track.panNode.pan.value = track.pan;
      emitNativeBridgeCommand("setTrackPan", { trackId: track.id, pan: track.pan });
    });

    tracksContainer.appendChild(row);
  });

  drawAllTrackLanes();
}

globalFileInput.addEventListener("change", async (e) => {
  await handleDeviceFiles(e.target.files);
  e.target.value = "";
});

document.getElementById("btn-load-local-pack").addEventListener("click", () => {
  pendingAudioTrack = null;
  globalFileInput.click();
});

document.getElementById("btn-browse-files").addEventListener("click", () => {
  pendingAudioTrack = null;
  globalFileInput.click();
});

tracksContainer.addEventListener("dragover", (e) => {
  e.preventDefault();
  tracksContainer.classList.add("drag-over");
});

tracksContainer.addEventListener("dragleave", () => {
  tracksContainer.classList.remove("drag-over");
});

tracksContainer.addEventListener("drop", async (e) => {
  e.preventDefault();
  tracksContainer.classList.remove("drag-over");
  if (e.dataTransfer && e.dataTransfer.files) {
    await handleDeviceFiles(e.dataTransfer.files);
  }
});

document.getElementById("btn-add-audio").addEventListener("click", () => addTrack("audio"));
document.getElementById("btn-add-midi").addEventListener("click", () => addTrack("midi"));

// =========================================================
// SEPARACIÓN DE FUENTES (STEMS) Y TRANSICIONES AUTOMÁTICAS
// =========================================================
document.querySelectorAll(".stem-btn").forEach((btn) => {
  btn.addEventListener("click", async () => {
    await initAudioEngine();
    const track = state.tracks.find((t) => t.id === state.selectedTrackId);
    if (!track) return;
    track.ensureNodes();
    track.stemMode = btn.dataset.stem;
    track.applyStemProfile();
    document.querySelectorAll(".stem-btn").forEach((b) => b.classList.toggle("active", b === btn));
    emitNativeBridgeCommand("setStemIsolation", {
      trackId: track.id,
      stem: track.stemMode,
      model: bridgeState.stemModel
    });
    renderTracks();
  });
});

document.getElementById("stem-intensity").addEventListener("input", async (e) => {
  const val = parseFloat(e.target.value);
  document.getElementById("stem-intensity-val").textContent = `${Math.round(val * 100)}%`;
  const track = state.tracks.find((t) => t.id === state.selectedTrackId);
  if (!track) return;
  await initAudioEngine();
  track.ensureNodes();
  track.stemIntensity = val;
  track.applyStemProfile();
});

document.getElementById("btn-render-stem").addEventListener("click", async () => {
  await initAudioEngine();
  const track = state.tracks.find((t) => t.id === state.selectedTrackId && t.type === "audio");
  if (!track || !track.audioBuffer) {
    document.getElementById("ai-status-text").textContent = "Selecciona una pista de audio con archivo cargado.";
    return;
  }

  const stemName = track.stemMode === "full" ? "vocal" : track.stemMode;
  const renderedBuf = track.renderStemBuffer(stemName);
  if (!renderedBuf) return;

  const newTrack = new Track("audio", `${track.name} [${stemName.toUpperCase()}]`);
  newTrack.audioBuffer = renderedBuf;
  newTrack.analyzeAudio();
  newTrack.ensureNodes();
  state.tracks.push(newTrack);

  emitNativeBridgeCommand("extractStemToTrack", {
    sourceTrack: track.id,
    stem: stemName,
    model: bridgeState.stemModel
  });

  selectTrack(newTrack.id);
  renderTracks();
  refreshAutoMixSelectors();
  document.getElementById("ai-status-text").textContent = `Stem '${stemName}' extraído a nueva pista (${bridgeState.stemModel}).`;
});

const fromSelect = document.getElementById("automix-from");
const toSelect = document.getElementById("automix-to");
const aiStatusEl = document.getElementById("ai-status-text");

function refreshAutoMixSelectors() {
  const prevFrom = fromSelect.value;
  const prevTo = toSelect.value;

  fromSelect.innerHTML = "";
  toSelect.innerHTML = "";

  state.tracks.forEach((t, idx) => {
    const optFrom = new Option(t.name, t.id);
    const optTo = new Option(t.name, t.id);
    fromSelect.add(optFrom);
    toSelect.add(optTo);
    if (!prevFrom && idx === 0) fromSelect.value = t.id;
    if (!prevTo && idx === 1) toSelect.value = t.id;
  });

  if (prevFrom && state.tracks.some((t) => t.id === prevFrom)) fromSelect.value = prevFrom;
  if (prevTo && state.tracks.some((t) => t.id === prevTo)) toSelect.value = prevTo;
}

document.getElementById("automix-duration").addEventListener("input", (e) => {
  const dur = parseFloat(e.target.value);
  state.autoMix.durationSec = dur;
  document.getElementById("automix-dur-val").textContent = `${dur.toFixed(1)} s`;
});

document.getElementById("btn-analyze-tracks").addEventListener("click", () => {
  if (state.tracks.length === 0) return;
  const summaries = state.tracks.map((t) => {
    const info = t.analyzeAudio();
    return `${t.name}: pico ${info.peakSec.toFixed(1)}s`;
  });
  aiStatusEl.textContent = `Análisis listo • ${summaries.join(" | ")}`;
});

document.getElementById("btn-trigger-automix").addEventListener("click", async () => {
  await initAudioEngine();
  const fromTrack = state.tracks.find((t) => t.id === fromSelect.value);
  const toTrack = state.tracks.find((t) => t.id === toSelect.value);

  if (!fromTrack || !toTrack || fromTrack.id === toTrack.id) {
    aiStatusEl.textContent = "Selecciona dos pistas distintas para la transición.";
    return;
  }

  fromTrack.ensureNodes();
  toTrack.ensureNodes();

  toTrack.muted = false;
  toTrack.solo = false;
  toTrack.updateGain();
  if (toTrack.type === "audio" && toTrack.audioBuffer) {
    toTrack.startAudioPlayback(state.playheadBeat);
  }

  state.autoMix.active = true;
  state.autoMix.fromId = fromTrack.id;
  state.autoMix.toId = toTrack.id;
  state.autoMix.elapsedSec = 0;

  aiStatusEl.textContent = `Transición activa: ${fromTrack.name} ➔ ${toTrack.name} (${state.autoMix.durationSec}s)`;
  emitNativeBridgeCommand("triggerAutoTransition", {
    from: fromTrack.id,
    to: toTrack.id,
    durationSec: state.autoMix.durationSec
  });

  if (!state.isPlaying) {
    await startPlayback();
  }
});

function processAutoMix(deltaSec) {
  if (!state.autoMix.active) return;

  state.autoMix.elapsedSec += deltaSec;
  const progress = Math.min(1, state.autoMix.elapsedSec / state.autoMix.durationSec);

  const fromTrack = state.tracks.find((t) => t.id === state.autoMix.fromId);
  const toTrack = state.tracks.find((t) => t.id === state.autoMix.toId);

  if (fromTrack && toTrack) {
    const gainFrom = Math.cos(progress * 0.5 * Math.PI);
    const gainTo = Math.cos((1 - progress) * 0.5 * Math.PI);

    if (fromTrack.gainNode) fromTrack.gainNode.gain.value = fromTrack.volume * gainFrom;
    if (toTrack.gainNode) toTrack.gainNode.gain.value = toTrack.volume * gainTo;

    if (fromTrack.lowFilter && toTrack.lowFilter) {
      fromTrack.lowFilter.gain.value = -18 * progress;
      toTrack.lowFilter.gain.value = -18 * (1 - progress);
    }
  }

  if (progress >= 1) {
    state.autoMix.active = false;
    if (fromTrack) {
      fromTrack.muted = true;
      fromTrack.updateGain();
      if (fromTrack.lowFilter) fromTrack.lowFilter.gain.value = 0;
      fromTrack.applyStemProfile();
    }
    if (toTrack) {
      if (toTrack.gainNode) toTrack.gainNode.gain.value = toTrack.volume;
      if (toTrack.lowFilter) toTrack.lowFilter.gain.value = 0;
      toTrack.applyStemProfile();
    }
    renderTracks();
    aiStatusEl.textContent = `Transición completada a ${toTrack ? toTrack.name : "destino"}.`;
  }
}

// =========================================================
// GRABACIÓN DE AUDIO EN VIVO (MICRÓFONO)
// =========================================================
const btnRecord = document.getElementById("btn-record");

btnRecord.addEventListener("click", async () => {
  await initAudioEngine();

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
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false
      }
    });
    state.recordedChunks = [];
    state.mediaRecorder = new MediaRecorder(stream);

    state.mediaRecorder.ondataavailable = (e) => {
      if (e.data.size > 0) state.recordedChunks.push(e.data);
    };

    state.mediaRecorder.onstop = async () => {
      const blob = new Blob(state.recordedChunks, { type: "audio/webm" });
      const arrayBuffer = await blob.arrayBuffer();
      targetTrack.audioBuffer = await audioCtx.decodeAudioData(arrayBuffer);
      targetTrack.analyzeAudio();
      stream.getTracks().forEach((t) => t.stop());
      renderTracks();
    };

    state.mediaRecorder.start();
    state.isRecording = true;
    btnRecord.classList.add("recording");
    btnRecord.textContent = "⏹ Detener Grabación";
    emitNativeBridgeCommand("startInputCapture", { trackId: targetTrack.id });

    if (!state.isPlaying) {
      await startPlayback();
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
    emitNativeBridgeCommand("stopInputCapture");
  }
}

// =========================================================
// TRANSPORTE, BUCLE Y RELOJ MAESTRO
// =========================================================
const btnPlay = document.getElementById("btn-play");
const btnStop = document.getElementById("btn-stop");
const btnLoop = document.getElementById("btn-loop");

async function startPlayback() {
  await initAudioEngine();
  if (state.isPlaying) return;

  state.isPlaying = true;
  state.lastFrameTime = performance.now();
  state.lastTriggeredStep = -1;
  btnPlay.classList.add("active");
  btnPlay.textContent = "⏸ Pausa";

  state.tracks.forEach((t) => t.startAudioPlayback(state.playheadBeat));
  emitNativeBridgeCommand("transportPlay", { beat: Number(state.playheadBeat.toFixed(2)) });
}

function pausePlayback() {
  state.isPlaying = false;
  state.autoMix.active = false;
  btnPlay.classList.remove("active");
  btnPlay.textContent = "▶ Play";
  state.tracks.forEach((t) => t.stopAudioPlayback());
  emitNativeBridgeCommand("transportPause");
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
  emitNativeBridgeCommand("transportStop");
}

btnPlay.addEventListener("click", async () => {
  if (state.isPlaying) pausePlayback();
  else await startPlayback();
});

btnStop.addEventListener("click", stopPlayback);

btnLoop.addEventListener("click", () => {
  state.loopEnabled = !state.loopEnabled;
  btnLoop.classList.toggle("active", state.loopEnabled);
  emitNativeBridgeCommand("setLoopEnabled", { enabled: state.loopEnabled });
});

document.getElementById("bpm-input").addEventListener("change", (e) => {
  state.bpm = Math.max(60, Math.min(200, parseInt(e.target.value, 10) || 120));
  emitNativeBridgeCommand("setTempoBPM", { bpm: state.bpm });
});

document.getElementById("loop-bars").addEventListener("change", (e) => {
  state.loopBars = Math.max(1, Math.min(16, parseInt(e.target.value, 10) || 4));
  drawRuler();
  drawAllTrackLanes();
  drawPianoRoll();
});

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
  emitNativeBridgeCommand("seekToBeat", { beat: Number(state.playheadBeat.toFixed(2)) });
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
    key.addEventListener("mousedown", async () => {
      await initAudioEngine();
      const track = state.tracks.find((t) => t.id === state.selectedTrackId && t.type === "midi");
      if (track) {
        track.triggerMidiNote(idx, 0.35);
        emitNativeBridgeCommand("sendMidiNoteOn", { note: note.name, freq: note.freq });
      }
    });
    pianoKeysEl.appendChild(key);
  });
}

pianoGridCanvas.addEventListener("click", async (e) => {
  const track = state.tracks.find((t) => t.id === state.selectedTrackId && t.type === "midi");
  if (!track) return;
  await initAudioEngine();

  const rect = pianoGridCanvas.getBoundingClientRect();
  const xRatio = (e.clientX - rect.left) / rect.width;
  const yRatio = (e.clientY - rect.top) / rect.height;

  const totalSteps = getTotalLoopBeats() * 4;
  const step = Math.floor(xRatio * totalSteps);
  const noteIdx = Math.floor(yRatio * MIDI_NOTES.length);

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

  MIDI_NOTES.forEach((note, idx) => {
    pianoCtx.fillStyle = note.black
      ? (isWarmTone ? "#0e0a07" : "#09090d")
      : (isWarmTone ? "#17110c" : "#0e0e14");
    pianoCtx.fillRect(0, idx * rowH, width, rowH);
    pianoCtx.strokeStyle = isWarmTone ? "#2b2017" : "#1a1a22";
    pianoCtx.strokeRect(0, idx * rowH, width, rowH);
  });

  for (let s = 0; s < totalSteps; s++) {
    pianoCtx.strokeStyle = s % 16 === 0
      ? (isWarmTone ? "#574332" : "#383846")
      : s % 4 === 0
      ? (isWarmTone ? "#382b20" : "#24242e")
      : (isWarmTone ? "#211913" : "#14141a");
    pianoCtx.beginPath();
    pianoCtx.moveTo(s * stepW, 0);
    pianoCtx.lineTo(s * stepW, height);
    pianoCtx.stroke();
  }

  const track = state.tracks.find((t) => t.id === state.selectedTrackId && t.type === "midi");
  if (track) {
    track.midiNotes.forEach((n) => {
      pianoCtx.fillStyle = isWarmTone ? "#f97316" : "#a855f7";
      pianoCtx.fillRect(n.step * stepW + 1, n.noteIdx * rowH + 1, n.lengthSteps * stepW - 2, rowH - 2);
    });
  }

  const playX = (state.playheadBeat / getTotalLoopBeats()) * width;
  pianoCtx.strokeStyle = isWarmTone ? "#34d399" : "#10b981";
  pianoCtx.lineWidth = 2;
  pianoCtx.beginPath();
  pianoCtx.moveTo(playX, 0);
  pianoCtx.lineTo(playX, height);
  pianoCtx.stroke();
  pianoCtx.lineWidth = 1;
}

// =========================================================
// DIBUJO DE REGLA Y FORMAS DE ONDA
// =========================================================
const rulerCanvas = document.getElementById("timeline-ruler");
const rulerCtx = rulerCanvas.getContext("2d");

function drawRuler() {
  const width = (rulerCanvas.width = rulerCanvas.parentElement.clientWidth || 900);
  const height = rulerCanvas.height;
  rulerCtx.clearRect(0, 0, width, height);

  const totalBeats = getTotalLoopBeats();
  const beatW = width / totalBeats;

  if (state.loopEnabled) {
    rulerCtx.fillStyle = isWarmTone ? "rgba(52, 211, 153, 0.12)" : "rgba(16, 185, 129, 0.12)";
    rulerCtx.fillRect(0, 0, width, height);
  }

  rulerCtx.fillStyle = isWarmTone ? "#b09e8a" : "#8a8a9b";
  rulerCtx.font = "11px monospace";

  for (let b = 0; b < totalBeats; b++) {
    const x = b * beatW;
    const isBar = b % 4 === 0;
    rulerCtx.strokeStyle = isBar
      ? (isWarmTone ? "#6b5440" : "#4b4b5c")
      : (isWarmTone ? "#382c21" : "#24242e");
    rulerCtx.beginPath();
    rulerCtx.moveTo(x, isBar ? 4 : 14);
    rulerCtx.lineTo(x, height);
    rulerCtx.stroke();

    if (isBar) {
      rulerCtx.fillText(`Compás ${b / 4 + 1}`, x + 5, 14);
    }
  }

  const playX = (state.playheadBeat / totalBeats) * width;
  rulerCtx.fillStyle = isWarmTone ? "#34d399" : "#10b981";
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

    const beatW = width / totalBeats;
    for (let b = 0; b < totalBeats; b++) {
      ctx.strokeStyle = b % 4 === 0
        ? (isWarmTone ? "#382c21" : "#24242e")
        : (isWarmTone ? "#1f1812" : "#121217");
      ctx.beginPath();
      ctx.moveTo(b * beatW, 0);
      ctx.lineTo(b * beatW, height);
      ctx.stroke();
    }

    if (track.type === "audio" && track.audioBuffer) {
      const clipRatio = Math.min(1, track.audioBuffer.duration / totalDurationSec);
      const clipWidth = width * clipRatio;
      const waveColor = isWarmTone ? "#fbbf24" : "#00d2ff";
      const clipFill = isWarmTone ? "rgba(251, 191, 36, 0.14)" : "rgba(0, 210, 255, 0.14)";

      ctx.fillStyle = clipFill;
      ctx.fillRect(0, 6, clipWidth, height - 12);
      ctx.strokeStyle = waveColor;
      ctx.strokeRect(0, 6, clipWidth, height - 12);

      const data = track.audioBuffer.getChannelData(0);
      const samplesToDraw = Math.min(data.length, Math.floor(totalDurationSec * track.audioBuffer.sampleRate));
      const step = Math.max(1, Math.floor(samplesToDraw / clipWidth));
      const amp = (height - 16) / 2;

      ctx.fillStyle = waveColor;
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

    if (track.type === "midi" && track.midiNotes.length > 0) {
      const totalSteps = totalBeats * 4;
      const stepW = width / totalSteps;
      const noteH = (height - 16) / MIDI_NOTES.length;
      const midiStroke = isWarmTone ? "#f97316" : "#a855f7";
      const midiFill = isWarmTone ? "rgba(249, 115, 22, 0.14)" : "rgba(168, 85, 247, 0.14)";
      const midiNoteColor = isWarmTone ? "#fb923c" : "#c084fc";

      ctx.fillStyle = midiFill;
      ctx.fillRect(0, 6, width, height - 12);
      ctx.strokeStyle = midiStroke;
      ctx.strokeRect(0, 6, width, height - 12);

      ctx.fillStyle = midiNoteColor;
      track.midiNotes.forEach((n) => {
        ctx.fillRect(n.step * stepW, 8 + n.noteIdx * noteH, n.lengthSteps * stepW, Math.max(3, noteH));
      });
    }

    const playX = (state.playheadBeat / totalBeats) * width;
    ctx.strokeStyle = isWarmTone ? "#34d399" : "#10b981";
    ctx.beginPath();
    ctx.moveTo(playX, 0);
    ctx.lineTo(playX, height);
    ctx.stroke();
  });
}

// =========================================================
// BUCLE PRINCIPAL DE SINCRONIZACIÓN
// =========================================================
function mainLoop(now) {
  if (state.isPlaying) {
    const deltaSec = (now - state.lastFrameTime) / 1000;
    state.lastFrameTime = now;

    processAutoMix(deltaSec);

    state.playheadBeat += secondsToBeats(deltaSec);
    const totalBeats = getTotalLoopBeats();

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
// INICIALIZACIÓN
// =========================================================
buildPianoKeys();
renderRoyaltyFreeList();
renderLocalFilesList();
updateBridgeBadge();
addTrack("audio");
addTrack("audio");
addTrack("midi");
drawRuler();
updateLatencyReadout();
requestAnimationFrame(mainLoop);