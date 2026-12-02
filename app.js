let audioCtx = null;
let masterGain = null;

function ensureAudioContext() {
  if (!audioCtx) {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    audioCtx = new AudioContextClass();
    masterGain = audioCtx.createGain();
    masterGain.gain.value = 0.9;
    masterGain.connect(audioCtx.destination);
  }
  if (audioCtx.state === "suspended") {
    audioCtx.resume();
  }
}

document.getElementById("btn-audio-init").addEventListener("click", (e) => {
  ensureAudioContext();
  e.target.textContent = "Motor Activo";
  e.target.style.opacity = "0.75";
});

class DJDeck {
  constructor(id, color) {
    this.id = id;
    this.color = color;
    this.buffer = null;
    this.source = null;
    this.isPlaying = false;
    this.startTime = 0;
    this.pauseOffset = 0;
    this.playbackRate = 1.0;

    // Nodos de audio
    this.lowFilter = null;
    this.midFilter = null;
    this.highFilter = null;
    this.channelGain = null;
    this.crossfadeGain = null;

    // Referencias DOM
    this.fileInput = document.getElementById(`file-${id}`);
    this.titleEl = document.getElementById(`title-${id}`);
    this.canvas = document.getElementById(`wave-${id}`);
    this.ctx2d = this.canvas.getContext("2d");
    this.timeEl = document.getElementById(`time-${id}`);
    this.pitchValEl = document.getElementById(`pitch-val-${id}`);
    this.playBtn = document.getElementById(`play-${id}`);
    this.cueBtn = document.getElementById(`cue-${id}`);
    this.rateSlider = document.getElementById(`rate-${id}`);

    this.lowSlider = document.getElementById(`low-${id}`);
    this.midSlider = document.getElementById(`mid-${id}`);
    this.highSlider = document.getElementById(`high-${id}`);
    this.volSlider = document.getElementById(`vol-${id}`);
    this.assignSelect = document.getElementById(`assign-${id}`);

    this.bindEvents();
  }

  initNodes() {
    ensureAudioContext();
    if (this.channelGain) return;

    this.lowFilter = audioCtx.createBiquadFilter();
    this.lowFilter.type = "lowshelf";
    this.lowFilter.frequency.value = 320;

    this.midFilter = audioCtx.createBiquadFilter();
    this.midFilter.type = "peaking";
    this.midFilter.frequency.value = 1000;
    this.midFilter.Q.value = 0.7;

    this.highFilter = audioCtx.createBiquadFilter();
    this.highFilter.type = "highshelf";
    this.highFilter.frequency.value = 3200;

    this.channelGain = audioCtx.createGain();
    this.channelGain.gain.value = parseFloat(this.volSlider.value);

    this.crossfadeGain = audioCtx.createGain();
    this.crossfadeGain.gain.value = 1.0;

    // Cadena: Source -> Low -> Mid -> High -> ChannelGain -> CrossfadeGain -> Master
    this.lowFilter.connect(this.midFilter);
    this.midFilter.connect(this.highFilter);
    this.highFilter.connect(this.channelGain);
    this.channelGain.connect(this.crossfadeGain);
    this.crossfadeGain.connect(masterGain);

    updateCrossfader();
  }

  bindEvents() {
    this.fileInput.addEventListener("change", async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      this.initNodes();
      this.stop();
      this.pauseOffset = 0;
      this.titleEl.textContent = file.name;

      const arrayBuffer = await file.arrayBuffer();
      this.buffer = await audioCtx.decodeAudioData(arrayBuffer);
      this.drawWaveform(0);
      this.updateTimeDisplay(0);
    });

    this.playBtn.addEventListener("click", () => {
      if (!this.buffer) return;
      this.initNodes();
      if (this.isPlaying) {
        this.pause();
      } else {
        this.play();
      }
    });

    this.cueBtn.addEventListener("click", () => {
      if (!this.buffer) return;
      this.stop();
      this.pauseOffset = 0;
      this.drawWaveform(0);
      this.updateTimeDisplay(0);
    });

    this.rateSlider.addEventListener("input", (e) => {
      const newRate = parseFloat(e.target.value);
      if (this.isPlaying) {
        this.pauseOffset = this.getCurrentPosition();
        this.startTime = audioCtx.currentTime;
      }
      this.playbackRate = newRate;
      if (this.source) {
        this.source.playbackRate.value = newRate;
      }
      this.pitchValEl.textContent = `${newRate.toFixed(2)}x`;
    });

    this.lowSlider.addEventListener("input", (e) => {
      if (this.lowFilter) this.lowFilter.gain.value = parseFloat(e.target.value);
    });

    this.midSlider.addEventListener("input", (e) => {
      if (this.midFilter) this.midFilter.gain.value = parseFloat(e.target.value);
    });

    this.highSlider.addEventListener("input", (e) => {
      if (this.highFilter) this.highFilter.gain.value = parseFloat(e.target.value);
    });

    this.volSlider.addEventListener("input", (e) => {
      if (this.channelGain) this.channelGain.gain.value = parseFloat(e.target.value);
    });

    this.assignSelect.addEventListener("change", updateCrossfader);

    this.canvas.addEventListener("click", (e) => {
      if (!this.buffer) return;
      const rect = this.canvas.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      const wasPlaying = this.isPlaying;
      this.stop();
      this.pauseOffset = ratio * this.buffer.duration;
      if (wasPlaying) {
        this.play();
      } else {
        this.drawWaveform(ratio);
        this.updateTimeDisplay(this.pauseOffset);
      }
    });
  }

  play() {
    if (this.isPlaying || !this.buffer) return;
    this.source = audioCtx.createBufferSource();
    this.source.buffer = this.buffer;
    this.source.playbackRate.value = this.playbackRate;
    this.source.connect(this.lowFilter);

    this.startTime = audioCtx.currentTime;
    this.source.start(0, this.pauseOffset);
    this.isPlaying = true;
    this.playBtn.classList.add("active");
  }

  pause() {
    if (!this.isPlaying) return;
    this.pauseOffset = this.getCurrentPosition();
    this.stop();
  }

  stop() {
    if (this.source) {
      try {
        this.source.stop();
        this.source.disconnect();
      } catch (_) {}
      this.source = null;
    }
    this.isPlaying = false;
    this.playBtn.classList.remove("active");
  }

  getCurrentPosition() {
    if (!this.isPlaying) return this.pauseOffset;
    const elapsed = (audioCtx.currentTime - this.startTime) * this.playbackRate;
    return Math.min(this.buffer.duration, this.pauseOffset + elapsed);
  }

  formatTime(sec) {
    const m = Math.floor(sec / 60).toString().padStart(2, "0");
    const s = Math.floor(sec % 60).toString().padStart(2, "0");
    return `${m}:${s}`;
  }

  updateTimeDisplay(pos) {
    const total = this.buffer ? this.buffer.duration : 0;
    this.timeEl.textContent = `${this.formatTime(pos)} / ${this.formatTime(total)}`;
  }

  drawWaveform(progressRatio) {
    const { width, height } = this.canvas;
    this.ctx2d.clearRect(0, 0, width, height);
    if (!this.buffer) return;

    const data = this.buffer.getChannelData(0);
    const step = Math.ceil(data.length / width);
    const amp = height / 2;

    for (let i = 0; i < width; i++) {
      let min = 1.0;
      let max = -1.0;
      for (let j = 0; j < step; j++) {
        const datum = data[i * step + j];
        if (datum < min) min = datum;
        if (datum > max) max = datum;
      }
      const played = i / width <= progressRatio;
      this.ctx2d.fillStyle = played ? this.color : "#33333d";
      this.ctx2d.fillRect(i, (1 + min) * amp, 1, Math.max(1, (max - min) * amp));
    }
  }

  tick() {
    if (!this.buffer) return;
    const pos = this.getCurrentPosition();
    if (pos >= this.buffer.duration && this.isPlaying) {
      this.stop();
      this.pauseOffset = 0;
    }
    this.updateTimeDisplay(pos);
    this.drawWaveform(pos / this.buffer.duration);
  }
}

const decks = [
  new DJDeck("a", "#00d2ff"),
  new DJDeck("b", "#ff5e3a"),
  new DJDeck("c", "#a855f7")
];

// Crossfader de 3 canales con asignación A / THRU / B
const crossfader = document.getElementById("crossfader");

function updateCrossfader() {
  const val = parseFloat(crossfader.value);
  const gainBusA = Math.cos(val * 0.5 * Math.PI);
  const gainBusB = Math.cos((1.0 - val) * 0.5 * Math.PI);

  decks.forEach((deck) => {
    if (!deck.crossfadeGain) return;
    const bus = deck.assignSelect.value;
    if (bus === "A") {
      deck.crossfadeGain.gain.value = gainBusA;
    } else if (bus === "B") {
      deck.crossfadeGain.gain.value = gainBusB;
    } else {
      deck.crossfadeGain.gain.value = 1.0; // Directo (THRU)
    }
  });
}

crossfader.addEventListener("input", updateCrossfader);

// Volumen Master
document.getElementById("master-vol").addEventListener("input", (e) => {
  ensureAudioContext();
  masterGain.gain.value = parseFloat(e.target.value);
});

// Bucle de actualización visual
function renderLoop() {
  decks.forEach((deck) => deck.tick());
  requestAnimationFrame(renderLoop);
}
requestAnimationFrame(renderLoop);