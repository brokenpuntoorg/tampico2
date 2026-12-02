// =========================================================
// MOTOR DE AUDIO DE BAJA LATENCIA (WEB AUDIO API)
// =========================================================
let audioCtx = null;
let masterBus = null;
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
  return `Latencia: ~${totalMs} ms (base ${baseMs} ms / out ${outMs} ms)`;
}

function updateLatencyBadge() {
  const statusEl = document.getElementById("ai-status-text");
  if (statusEl && audioCtx) {
    statusEl.textContent = `${getLatencyReport()} • Modo: ${currentLatencyHint.toUpperCase()}`;
  }
}

async function initAudioEngine(hint = currentLatencyHint) {
  currentLatencyHint = hint;

  if (!audioCtx) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    // latencyHint: "interactive" solicita la latencia más baja posible para respuesta en vivo
    audioCtx = new AudioCtx({ latencyHint: currentLatencyHint });

    masterBus = audioCtx.createGain();

    // 1. Compresor Dinámico
    compressorNode = audioCtx.createDynamicsCompressor();
    compressorNode.threshold.value = -18;
    compressorNode.knee.value = 12;
    compressorNode.ratio.value = 4;
    compressorNode.attack.value = 0.005;
    compressorNode.release.value = 0.2;

    // 2. Reverb Algorítmica
    convolverNode = audioCtx.createConvolver();
    convolverNode.buffer = createImpulseResponse(2.2, 2.5);

    dryGain = audioCtx.createGain();
    wetGain = audioCtx.createGain();
    dryGain.gain.value = 0.8;
    wetGain.gain.value = 0.2;

    // 3. Salida Master
    masterOutGain = audioCtx.createGain();
    masterOutGain.gain.value = 0.9;

    masterBus.connect(compressorNode);
    compressorNode.connect(dryGain);
    compressorNode.connect(convolverNode);
    convolverNode.connect(wetGain);

    dryGain.connect(masterOutGain);
    wetGain.connect(masterOutGain);
    masterOutGain.connect(audioCtx.destination);

    // Reconstruye nodos de pistas si el contexto ya existía
    state.tracks.forEach((t) => {
      t.inputNode = null;
      t.gainNode = null;
      t.ensureNodes();
    });
  }

  if (audioCtx.state === "suspended") {
    await audioCtx.resume();
  }
  updateLatencyBadge();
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

// Atajo en barra de herramientas para alternar entre Baja Latencia ("interactive") y Estable ("balanced")
(function injectLatencyControl() {
  const toolbarRight = document.querySelector(".toolbar-right");
  if (!toolbarRight) return;
  const btn = document.createElement("button");
  btn.id = "btn-toggle-latency";
  btn.className = "btn-small";
  btn.textContent = "⚡ Modo: Baja Latencia";
  btn.addEventListener("click", async () => {
    const nextHint = currentLatencyHint === "interactive" ? "balanced" : "interactive";
    await setLatencyMode(nextHint);
    btn.textContent = nextHint === "interactive" ? "⚡ Modo: Baja Latencia" : "⚖️ Modo: Balanceado";
  });
  toolbarRight.prepend(btn);
})();