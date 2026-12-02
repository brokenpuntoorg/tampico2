<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Consola DJ 3 Decks // Web Audio</title>
  <link rel="stylesheet" href="styles.css" />
</head>
<body>
  <header class="topbar">
    <h1>CONSOLA DJ // 3 DECKS</h1>
    <button id="btn-audio-init" class="btn-accent">Activar Motor de Audio</button>
  </header>

  <main class="console">
    <!-- DECKS -->
    <section class="decks-grid">
      <!-- DECK A -->
      <article class="deck" id="deck-a">
        <div class="deck-header">
          <span class="deck-badge">DECK A</span>
          <label class="file-btn">
            Cargar Pista
            <input type="file" id="file-a" accept="audio/*" hidden />
          </label>
        </div>

        <div class="track-info" id="title-a">Sin pista cargada</div>
        <canvas id="wave-a" class="waveform" width="400" height="65"></canvas>

        <div class="time-row">
          <span id="time-a">00:00 / 00:00</span>
          <span id="pitch-val-a">1.00x</span>
        </div>

        <div class="transport">
          <button id="play-a" class="btn-control">Play / Pausa</button>
          <button id="cue-a" class="btn-control">Cue (Inicio)</button>
        </div>

        <div class="slider-group">
          <label>Velocidad / Pitch</label>
          <input type="range" id="rate-a" min="0.8" max="1.2" step="0.01" value="1" />
        </div>
      </article>

      <!-- DECK B -->
      <article class="deck" id="deck-b">
        <div class="deck-header">
          <span class="deck-badge">DECK B</span>
          <label class="file-btn">
            Cargar Pista
            <input type="file" id="file-b" accept="audio/*" hidden />
          </label>
        </div>

        <div class="track-info" id="title-b">Sin pista cargada</div>
        <canvas id="wave-b" class="waveform" width="400" height="65"></canvas>

        <div class="time-row">
          <span id="time-b">00:00 / 00:00</span>
          <span id="pitch-val-b">1.00x</span>
        </div>

        <div class="transport">
          <button id="play-b" class="btn-control">Play / Pausa</button>
          <button id="cue-b" class="btn-control">Cue (Inicio)</button>
        </div>

        <div class="slider-group">
          <label>Velocidad / Pitch</label>
          <input type="range" id="rate-b" min="0.8" max="1.2" step="0.01" value="1" />
        </div>
      </article>

      <!-- DECK C -->
      <article class="deck" id="deck-c">
        <div class="deck-header">
          <span class="deck-badge">DECK C</span>
          <label class="file-btn">
            Cargar Pista
            <input type="file" id="file-c" accept="audio/*" hidden />
          </label>
        </div>

        <div class="track-info" id="title-c">Sin pista cargada</div>
        <canvas id="wave-c" class="waveform" width="400" height="65"></canvas>

        <div class="time-row">
          <span id="time-c">00:00 / 00:00</span>
          <span id="pitch-val-c">1.00x</span>
        </div>

        <div class="transport">
          <button id="play-c" class="btn-control">Play / Pausa</button>
          <button id="cue-c" class="btn-control">Cue (Inicio)</button>
        </div>

        <div class="slider-group">
          <label>Velocidad / Pitch</label>
          <input type="range" id="rate-c" min="0.8" max="1.2" step="0.01" value="1" />
        </div>
      </article>
    </section>

    <!-- MIXER CENTRAL 3 CANALES -->
    <section class="mixer">
      <div class="mixer-channels">
        <!-- Canal A -->
        <div class="channel">
          <h3 class="ch-title-a">CH A</h3>
          <label>Agudos <input type="range" id="high-a" min="-24" max="12" step="0.5" value="0" /></label>
          <label>Medios <input type="range" id="mid-a" min="-24" max="12" step="0.5" value="0" /></label>
          <label>Graves <input type="range" id="low-a" min="-24" max="12" step="0.5" value="0" /></label>
          <label>Volumen <input type="range" id="vol-a" min="0" max="1" step="0.01" value="0.85" /></label>
          <label>Asignación XF
            <select id="assign-a" class="xf-select">
              <option value="A" selected>Lado A</option>
              <option value="THRU">Directo (Thru)</option>
              <option value="B">Lado B</option>
            </select>
          </label>
        </div>

        <!-- Canal B -->
        <div class="channel">
          <h3 class="ch-title-b">CH B</h3>
          <label>Agudos <input type="range" id="high-b" min="-24" max="12" step="0.5" value="0" /></label>
          <label>Medios <input type="range" id="mid-b" min="-24" max="12" step="0.5" value="0" /></label>
          <label>Graves <input type="range" id="low-b" min="-24" max="12" step="0.5" value="0" /></label>
          <label>Volumen <input type="range" id="vol-b" min="0" max="1" step="0.01" value="0.85" /></label>
          <label>Asignación XF
            <select id="assign-b" class="xf-select">
              <option value="A">Lado A</option>
              <option value="THRU">Directo (Thru)</option>
              <option value="B" selected>Lado B</option>
            </select>
          </label>
        </div>

        <!-- Canal C -->
        <div class="channel">
          <h3 class="ch-title-c">CH C</h3>
          <label>Agudos <input type="range" id="high-c" min="-24" max="12" step="0.5" value="0" /></label>
          <label>Medios <input type="range" id="mid-c" min="-24" max="12" step="0.5" value="0" /></label>
          <label>Graves <input type="range" id="low-c" min="-24" max="12" step="0.5" value="0" /></label>
          <label>Volumen <input type="range" id="vol-c" min="0" max="1" step="0.01" value="0.85" /></label>
          <label>Asignación XF
            <select id="assign-c" class="xf-select">
              <option value="A">Lado A</option>
              <option value="THRU" selected>Directo (Thru)</option>
              <option value="B">Lado B</option>
            </select>
          </label>
        </div>
      </div>

      <div class="mixer-bottom">
        <div class="master-section">
          <label>Master Out</label>
          <input type="range" id="master-vol" min="0" max="1" step="0.01" value="0.9" />
        </div>

        <div class="crossfader-section">
          <div class="cf-labels">
            <span>BUS A</span>
            <span>CROSSFADER</span>
            <span>BUS B</span>
          </div>
          <input type="range" id="crossfader" min="0" max="1" step="0.01" value="0.5" />
        </div>
      </div>
    </section>
  </main>

  <script src="app.js"></script>
</body>
</html>