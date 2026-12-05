// =======================================================
//  Space Shooter — Converted from C++ Console to Web App
// =======================================================

// Core game constants (matching the original C++ code)
const WIDTH = 30;
const HEIGHT = 20;
const TOTAL_ENEMIES = 3;
const MAX_BULLETS = 5;
const TICK_MS = 30; // Matches Sleep(30)
const MOVE_HOLD_DELAY_TICKS = 7; // ~210ms hold before repeating so taps move 1 cell
const MOVE_REPEAT_TICKS = 3; // ~90ms per step while holding

// Canvas cell geometry (32x22 includes the 1-cell border on each side)
const CELL_SIZE = 20;
const CANVAS_COLS = WIDTH + 2;
const CANVAS_ROWS = HEIGHT + 2;
const BEST_SCORE_KEY = "spaceShooterBestScore";

// DOM elements
const canvas = document.getElementById("gameCanvas");
const ctx = canvas.getContext("2d");
const scoreEl = document.getElementById("scoreValue");
const bestScoreEl = document.getElementById("bestScoreValue");
const finalScoreEl = document.getElementById("finalScoreValue");
const overlayEl = document.getElementById("overlay");
const overlayTitleEl = document.getElementById("overlayTitle");
const homeOverlayEl = document.getElementById("homeOverlay");
const homeStatusBadgeEl = document.getElementById("homeStatusBadge");
const homeSubtitleEl = document.getElementById("homeSubtitle");
const homeBtn = document.getElementById("homeBtn");
const modeToggleBtn = document.getElementById("modeToggleBtn");
const soundToggleBtn = document.getElementById("soundToggleBtn");
const stopBtn = document.getElementById("stopBtn");
const restartBtn = document.getElementById("restartBtn");
const resumeBtn = document.getElementById("resumeBtn");
const newGameBtn = document.getElementById("newGameBtn");
const playAgainBtn = document.getElementById("playAgainBtn");
const gameOverHomeBtn = document.getElementById("gameOverHomeBtn");
const installBtn = document.getElementById("installBtn");
const installTip = document.getElementById("installTip");
const btnLeft = document.getElementById("btnLeft");
const btnRight = document.getElementById("btnRight");
const btnFire = document.getElementById("btnFire");


let deferredInstallPrompt = null;

// Game state
let currentScreen = "home"; // "home" | "playing" | "gameover"
let hasActiveGame = false;
let isPaused = false;
let gameOver = false;
let playerX = Math.floor(WIDTH / 2);
let score = 0;
let bestScore = loadBestScore();
let enemies = [];
let bullets = [];
let particles = [];
let stars = [];

// Modes & audio
let renderMode = "arcade"; // "arcade" | "console"
let soundEnabled = true;
let audioCtx = null;

// Input state
const keys = {
  left: false,
  right: false,
  space: false,
};
const moveHoldTicks = {
  left: 0,
  right: 0,
};
let spacePressedLastFrame = false;
let loopTimer = null;

function randInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function loadBestScore() {
  try {
    const saved = Number(localStorage.getItem(BEST_SCORE_KEY));
    return Number.isFinite(saved) && saved > 0 ? saved : 0;
  } catch {
    return 0;
  }
}

function saveBestScore(value) {
  try {
    localStorage.setItem(BEST_SCORE_KEY, String(value));
  } catch {
    // Ignore storage failures in restricted browsing contexts
  }
}

function ensureAudioContext() {
  if (!soundEnabled) return null;
  if (!audioCtx) {
    const AudioContextCtor = window.AudioContext || window.webkitAudioContext;
    if (AudioContextCtor) {
      audioCtx = new AudioContextCtor();
    }
  }
  if (audioCtx && audioCtx.state === "suspended") {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playTone(freqStart, freqEnd, durationSec, type = "square", volume = 0.06) {
  const ctxAudio = ensureAudioContext();
  if (!ctxAudio) return;

  const now = ctxAudio.currentTime;
  const osc = ctxAudio.createOscillator();
  const gain = ctxAudio.createGain();

  osc.type = type;
  osc.frequency.setValueAtTime(freqStart, now);
  osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), now + durationSec);

  gain.gain.setValueAtTime(volume, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + durationSec);

  osc.connect(gain);
  gain.connect(ctxAudio.destination);

  osc.start(now);
  osc.stop(now + durationSec);
}

function initStars() {
  stars = Array.from({ length: 48 }, () => ({
    x: Math.random() * canvas.width,
    y: Math.random() * canvas.height,
    size: Math.random() < 0.7 ? 1.5 : 2.5,
    speed: 0.4 + Math.random() * 1.1,
    alpha: 0.25 + Math.random() * 0.6,
  }));
}

function spawnExplosion(gridX, gridY) {
  if (renderMode !== "arcade") return;
  const cx = (gridX + 1.5) * CELL_SIZE;
  const cy = (gridY + 1.5) * CELL_SIZE;
  const colors = ["#f43f5e", "#fb923c", "#facc15", "#ffffff"];

  for (let i = 0; i < 12; i++) {
    const angle = (Math.PI * 2 * i) / 12 + Math.random() * 0.4;
    const speed = 1.2 + Math.random() * 2.8;
    particles.push({
      x: cx,
      y: cy,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      life: 1,
      color: colors[i % colors.length],
    });
  }
}

function clearInputKeys() {
  keys.left = false;
  keys.right = false;
  keys.space = false;
  moveHoldTicks.left = 0;
  moveHoldTicks.right = 0;
  spacePressedLastFrame = false;
  btnLeft.classList.remove("is-pressed");
  btnRight.classList.remove("is-pressed");
  btnFire.classList.remove("is-pressed");
}

function syncUiState() {
  const canResume = hasActiveGame && !gameOver;

  homeOverlayEl.classList.toggle("visible", currentScreen === "home");
  overlayEl.classList.toggle("visible", currentScreen === "gameover");

  stopBtn.disabled = !canResume;
  resumeBtn.disabled = !canResume;
  homeBtn.disabled = currentScreen === "home";

  if (canResume) {
    homeStatusBadgeEl.textContent = `PAUSED • SCORE ${score}`;
    homeSubtitleEl.textContent = "Resume your current mission or start a brand new game.";
    resumeBtn.classList.add("btn-primary");
    resumeBtn.classList.remove("btn-secondary");
    newGameBtn.classList.add("btn-secondary");
    newGameBtn.classList.remove("btn-primary");
  } else {
    homeStatusBadgeEl.textContent = "READY TO PLAY";
    homeSubtitleEl.textContent = "Start a new mission or resume once a game is in progress.";
    resumeBtn.classList.remove("btn-primary");
    resumeBtn.classList.add("btn-secondary");
    newGameBtn.classList.add("btn-primary");
    newGameBtn.classList.remove("btn-secondary");
  }
}

function ensureLoopRunning() {
  if (loopTimer === null) {
    loopTimer = setInterval(tick, TICK_MS);
  }
}

function setup() {
  gameOver = false;
  isPaused = false;
  hasActiveGame = true;
  playerX = Math.floor(WIDTH / 2);
  score = 0;
  clearInputKeys();
  particles = [];

  enemies = Array.from({ length: TOTAL_ENEMIES }, (_, i) => ({
    x: randInt(0, WIDTH - 1),
    y: -i * 4,
    speed: randInt(2, 3), // (rand() % 2) + 2
    speedCounter: 0,
  }));

  bullets = Array.from({ length: MAX_BULLETS }, () => ({
    active: false,
    x: 0,
    y: 0,
  }));

  if (stars.length === 0) {
    initStars();
  }

  updateHud();
}

function updateHud() {
  scoreEl.textContent = String(score);
  if (score > bestScore) {
    bestScore = score;
    saveBestScore(bestScore);
  }
  bestScoreEl.textContent = String(bestScore);
}

function fireBullet() {
  for (let i = 0; i < MAX_BULLETS; i++) {
    if (!bullets[i].active) {
      bullets[i].active = true;
      bullets[i].x = playerX;
      bullets[i].y = HEIGHT - 2;
      playTone(760, 240, 0.08, "square", 0.05);
      return true;
    }
  }
  return false;
}

function stepPlayer(dir) {
  if (currentScreen !== "playing" || isPaused || gameOver) return;
  if (dir === "left" && playerX > 0) {
    playerX--;
    draw();
  } else if (dir === "right" && playerX < WIDTH - 1) {
    playerX++;
    draw();
  }
}

function pressDirection(dir) {
  if (keys[dir]) return;
  keys[dir] = true;
  moveHoldTicks[dir] = 0;
  stepPlayer(dir);
}

function releaseDirection(dir) {
  keys[dir] = false;
  moveHoldTicks[dir] = 0;
}

function handleDirectionHold(dir) {
  if (!keys[dir]) {
    moveHoldTicks[dir] = 0;
    return;
  }
  moveHoldTicks[dir]++;
  if (moveHoldTicks[dir] >= MOVE_HOLD_DELAY_TICKS) {
    const extra = moveHoldTicks[dir] - MOVE_HOLD_DELAY_TICKS;
    if (extra % MOVE_REPEAT_TICKS === 0) {
      stepPlayer(dir);
    }
  }
}

function handleInput() {
  handleDirectionHold("left");
  handleDirectionHold("right");

  if (keys.space) {
    if (!spacePressedLastFrame) {
      fireBullet();
      spacePressedLastFrame = true;
    }
  } else {
    spacePressedLastFrame = false;
  }
}

function triggerGameOver(title = "GAME OVER!") {
  gameOver = true;
  isPaused = false;
  hasActiveGame = false;
  currentScreen = "gameover";
  clearInputKeys();
  finalScoreEl.textContent = String(score);
  overlayTitleEl.textContent = title;
  syncUiState();
  playTone(260, 70, 0.35, "sawtooth", 0.07);
}

function openHome() {
  if (hasActiveGame && !gameOver) {
    isPaused = true;
  }
  clearInputKeys();
  currentScreen = "home";
  syncUiState();
  draw();
}
function resumeGame() {
  if (!hasActiveGame || gameOver) return;
  clearInputKeys();
  isPaused = false;
  currentScreen = "playing";
  syncUiState();
  draw();
  ensureLoopRunning();
}

function stopGame(title = "GAME STOPPED") {
  if (!hasActiveGame || gameOver) return;
  triggerGameOver(title);
}

function updateLogic() {
  // Move active bullets up
  for (let i = 0; i < MAX_BULLETS; i++) {
    if (bullets[i].active) {
      bullets[i].y--;
      if (bullets[i].y < 0) {
        bullets[i].active = false;
      }
    }
  }

  // Update enemies
  for (let i = 0; i < TOTAL_ENEMIES; i++) {
    const enemy = enemies[i];
    enemy.speedCounter++;

    if (enemy.speedCounter >= enemy.speed) {
      enemy.y++;
      enemy.speedCounter = 0;
    }

    // Wrap enemy to top with horizontal overlap avoidance
    if (enemy.y >= HEIGHT) {
      enemy.y = 0;
      let nextX = randInt(0, WIDTH - 1);
      for (let check = 0; check < TOTAL_ENEMIES; check++) {
        if (check !== i && enemies[check].x === nextX && enemies[check].y <= 3) {
          nextX = (nextX + 5) % WIDTH;
        }
      }
      enemy.x = nextX;
    }

    // Check bullet collisions
    for (let b = 0; b < MAX_BULLETS; b++) {
      const bullet = bullets[b];
      if (
        bullet.active &&
        bullet.x === enemy.x &&
        bullet.y === enemy.y &&
        bullet.y >= enemy.y - 1
      ) {
        score += 10;
        bullet.active = false;
        spawnExplosion(enemy.x, enemy.y);
        playTone(320, 110, 0.12, "triangle", 0.07);
        enemy.y = 0;
        enemy.x = randInt(0, WIDTH - 1);
        updateHud();
      }
    }

    // Check player collision
    if (enemy.x === playerX && enemy.y === HEIGHT - 1) {
      spawnExplosion(playerX, HEIGHT - 1);
      triggerGameOver("GAME OVER!");
      return;
    }
  }

  // Update visual effects
  for (const star of stars) {
    star.y += star.speed;
    if (star.y > canvas.height) {
      star.y = 0;
      star.x = Math.random() * canvas.width;
    }
  }

  particles = particles.filter((p) => {
    p.x += p.vx;
    p.y += p.vy;
    p.life -= 0.08;
    return p.life > 0;
  });
}

function drawArcade() {
  ctx.fillStyle = "#04070f";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Starfield
  for (const star of stars) {
    ctx.fillStyle = `rgba(226, 232, 240, ${star.alpha})`;
    ctx.fillRect(star.x, star.y, star.size, star.size);
  }

  // Subtle playfield grid
  ctx.strokeStyle = "rgba(56, 189, 248, 0.06)";
  ctx.lineWidth = 1;
  for (let c = 1; c <= WIDTH + 1; c++) {
    ctx.beginPath();
    ctx.moveTo(c * CELL_SIZE, CELL_SIZE);
    ctx.lineTo(c * CELL_SIZE, (HEIGHT + 1) * CELL_SIZE);
    ctx.stroke();
  }
  for (let r = 1; r <= HEIGHT + 1; r++) {
    ctx.beginPath();
    ctx.moveTo(CELL_SIZE, r * CELL_SIZE);
    ctx.lineTo((WIDTH + 1) * CELL_SIZE, r * CELL_SIZE);
    ctx.stroke();
  }

  // Border frame (corresponding to the # walls)
  ctx.strokeStyle = "#38bdf8";
  ctx.lineWidth = 3;
  ctx.strokeRect(
    CELL_SIZE - 2,
    CELL_SIZE - 2,
    WIDTH * CELL_SIZE + 4,
    HEIGHT * CELL_SIZE + 4
  );

  // Bullets (|)
  for (const bullet of bullets) {
    if (!bullet.active) continue;
    const x = (bullet.x + 1.5) * CELL_SIZE;
    const y = (bullet.y + 1) * CELL_SIZE;

    ctx.save();
    ctx.shadowColor = "#38bdf8";
    ctx.shadowBlur = 10;
    ctx.fillStyle = "#7dd3fc";
    ctx.fillRect(x - 2, y + 2, 4, CELL_SIZE - 4);
    ctx.restore();
  }

  // Enemies (*)
  for (const enemy of enemies) {
    if (enemy.y < 0 || enemy.y >= HEIGHT) continue;
    const cx = (enemy.x + 1.5) * CELL_SIZE;
    const cy = (enemy.y + 1.5) * CELL_SIZE;

    ctx.save();
    ctx.shadowColor = "#f43f5e";
    ctx.shadowBlur = 10;
    ctx.fillStyle = "#fb7185";
    ctx.beginPath();
    ctx.moveTo(cx, cy - 8);
    ctx.lineTo(cx + 8, cy);
    ctx.lineTo(cx + 4, cy + 7);
    ctx.lineTo(cx - 4, cy + 7);
    ctx.lineTo(cx - 8, cy);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = "#04070f";
    ctx.fillRect(cx - 4, cy - 2, 2.5, 2.5);
    ctx.fillRect(cx + 1.5, cy - 2, 2.5, 2.5);
    ctx.restore();
  }

  // Player spaceship (^)
  const px = (playerX + 1.5) * CELL_SIZE;
  const py = (HEIGHT + 0.5) * CELL_SIZE;

  ctx.save();
  ctx.shadowColor = "#22c55e";
  ctx.shadowBlur = 12;
  ctx.fillStyle = "#4ade80";
  ctx.beginPath();
  ctx.moveTo(px, py - 9);
  ctx.lineTo(px + 9, py + 8);
  ctx.lineTo(px + 2, py + 5);
  ctx.lineTo(px - 2, py + 5);
  ctx.lineTo(px - 9, py + 8);
  ctx.closePath();
  ctx.fill();

  // Thruster flame
  ctx.fillStyle = "#facc15";
  ctx.beginPath();
  ctx.moveTo(px - 3, py + 6);
  ctx.lineTo(px + 3, py + 6);
  ctx.lineTo(px, py + 11);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Explosion particles
  for (const p of particles) {
    ctx.globalAlpha = Math.max(0, p.life);
    ctx.fillStyle = p.color;
    ctx.fillRect(p.x - 2, p.y - 2, 4, 4);
  }
  ctx.globalAlpha = 1;
}

function drawConsole() {
  ctx.fillStyle = "#041008";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.font = "bold 17px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  const drawChar = (ch, col, row, color) => {
    ctx.fillStyle = color;
    ctx.fillText(ch, (col + 0.5) * CELL_SIZE, (row + 0.5) * CELL_SIZE);
  };

  // Top and bottom # borders
  for (let c = 0; c < CANVAS_COLS; c++) {
    drawChar("#", c, 0, "#22c55e");
    drawChar("#", c, CANVAS_ROWS - 1, "#22c55e");
  }

  // Side # borders and playfield
  for (let r = 0; r < HEIGHT; r++) {
    drawChar("#", 0, r + 1, "#22c55e");
    drawChar("#", CANVAS_COLS - 1, r + 1, "#22c55e");

    for (let c = 0; c < WIDTH; c++) {
      if (r === HEIGHT - 1 && c === playerX) {
        drawChar("^", c + 1, r + 1, "#86efac");
        continue;
      }

      const hasBullet = bullets.some((b) => b.active && b.y === r && b.x === c);
      if (hasBullet) {
        drawChar("|", c + 1, r + 1, "#38bdf8");
        continue;
      }

      const hasEnemy = enemies.some((e) => e.y === r && e.x === c);
      if (hasEnemy) {
        drawChar("*", c + 1, r + 1, "#fb7185");
      }
    }
  }
}

function draw() {
  if (renderMode === "console") {
    drawConsole();
  } else {
    drawArcade();
  }
}

function tick() {
  if (currentScreen === "playing" && !isPaused && !gameOver) {
    handleInput();
    if (!gameOver) {
      updateLogic();
    }
    draw();
  }
}

function startGame() {
  setup();
  currentScreen = "playing";
  syncUiState();
  draw();
  ensureLoopRunning();
}

// Keyboard controls
window.addEventListener("keydown", (e) => {
  const key = e.key.toLowerCase();

  if (key === "escape" || key === "h") {
    if (currentScreen === "playing") {
      e.preventDefault();
      openHome();
    } else if (currentScreen === "home" && hasActiveGame && !gameOver && key === "escape") {
      e.preventDefault();
      resumeGame();
    }
    return;
  }

  if (key === "x" && hasActiveGame && !gameOver) {
    stopGame("GAME STOPPED");
    return;
  }

  if ((key === "enter" || key === "r") && currentScreen === "gameover") {
    startGame();
    return;
  }

  if (currentScreen !== "playing" || isPaused || gameOver) {
    return;
  }

  if (key === "arrowleft" || key === "a") {
    e.preventDefault();
    if (!e.repeat) {
      pressDirection("left");
    }
  } else if (key === "arrowright" || key === "d") {
    e.preventDefault();
    if (!e.repeat) {
      pressDirection("right");
    }
  } else if (e.code === "Space") {
    e.preventDefault();
    keys.space = true;
  }
});

window.addEventListener("keyup", (e) => {
  const key = e.key.toLowerCase();

  if (key === "arrowleft" || key === "a") {
    releaseDirection("left");
  } else if (key === "arrowright" || key === "d") {
    releaseDirection("right");
  } else if (e.code === "Space") {
    keys.space = false;
  }
});

window.addEventListener("blur", clearInputKeys);

document.addEventListener("visibilitychange", () => {
  if (document.hidden && currentScreen === "playing" && hasActiveGame && !gameOver) {
    openHome();
  }
});

// Touch / pointer buttons for mobile play
function bindHoldButton(button, keyName) {
  let activePointerId = null;

  const press = (e) => {
    e.preventDefault();
    ensureAudioContext();
    activePointerId = e.pointerId;
    pressDirection(keyName);
    button.classList.add("is-pressed");
    try {
      button.setPointerCapture(e.pointerId);
    } catch {
      // Ignore if pointer capture is unavailable
    }
  };

  const release = (e) => {
    if (activePointerId !== null && e.pointerId !== undefined && e.pointerId !== activePointerId) {
      return;
    }
    activePointerId = null;
    releaseDirection(keyName);
    button.classList.remove("is-pressed");
  };

  button.addEventListener("pointerdown", press);
  button.addEventListener("pointerup", release);
  button.addEventListener("pointercancel", release);
  button.addEventListener("lostpointercapture", release);
}

bindHoldButton(btnLeft, "left");
bindHoldButton(btnRight, "right");

btnFire.addEventListener("pointerdown", (e) => {
  e.preventDefault();
  ensureAudioContext();
  btnFire.classList.add("is-pressed");
  if (currentScreen === "playing" && !isPaused && !gameOver) {
    fireBullet();
  }
});

const releaseFire = () => btnFire.classList.remove("is-pressed");
btnFire.addEventListener("pointerup", releaseFire);
btnFire.addEventListener("pointercancel", releaseFire);
btnFire.addEventListener("pointerleave", releaseFire);

// PWA installation and offline service worker
function isStandaloneApp() {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    window.navigator.standalone === true
  );
}

function isIosDevice() {
  return (
    /iphone|ipad|ipod/i.test(window.navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  );
}

if (!isStandaloneApp() && isIosDevice() && installBtn) {
  installBtn.hidden = false;
}

window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  if (installBtn && !isStandaloneApp()) {
    installBtn.hidden = false;
  }
});

if (installBtn) {
  installBtn.addEventListener("click", async () => {
    installBtn.blur();
    if (deferredInstallPrompt) {
      deferredInstallPrompt.prompt();
      const { outcome } = await deferredInstallPrompt.userChoice;
      deferredInstallPrompt = null;
      if (outcome === "accepted") {
        installBtn.hidden = true;
      }
      return;
    }

    if (isIosDevice() && installTip) {
      installTip.hidden = !installTip.hidden;
    }
  });
}

window.addEventListener("appinstalled", () => {
  deferredInstallPrompt = null;
  if (installBtn) installBtn.hidden = true;
  if (installTip) installTip.hidden = true;
});

if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1")) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  });
}

// Toolbar & overlay actions
homeBtn.addEventListener("click", () => {
  homeBtn.blur();
  openHome();
});

modeToggleBtn.addEventListener("click", () => {
  renderMode = renderMode === "arcade" ? "console" : "arcade";
  modeToggleBtn.textContent =
    renderMode === "arcade" ? "Mode: Arcade" : "Mode: Console";
  modeToggleBtn.blur();
  draw();
});

soundToggleBtn.addEventListener("click", () => {
  soundEnabled = !soundEnabled;
  soundToggleBtn.textContent = soundEnabled ? "Sound: On" : "Sound: Off";
  soundToggleBtn.blur();
});

stopBtn.addEventListener("click", () => {
  stopBtn.blur();
  stopGame("GAME STOPPED");
});

restartBtn.addEventListener("click", () => {
  restartBtn.blur();
  startGame();
});

resumeBtn.addEventListener("click", () => {
  resumeBtn.blur();
  resumeGame();
});

newGameBtn.addEventListener("click", () => {
  newGameBtn.blur();
  startGame();
});

playAgainBtn.addEventListener("click", () => {
  playAgainBtn.blur();
  startGame();
});

gameOverHomeBtn.addEventListener("click", () => {
  gameOverHomeBtn.blur();
  openHome();
});

// Initialize canvas dimensions and open Home screen
canvas.width = CANVAS_COLS * CELL_SIZE;
canvas.height = CANVAS_ROWS * CELL_SIZE;
setup();
hasActiveGame = false;
isPaused = false;
currentScreen = "home";
syncUiState();
draw();
