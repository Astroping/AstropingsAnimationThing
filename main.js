const drawCanvas = document.getElementById("drawCanvas");
const ctx = drawCanvas.getContext("2d", { willReadFrequently: true });
const onionCanvas = document.getElementById("onionCanvas");
const onionCtx = onionCanvas.getContext("2d");
const timelineStrip = document.getElementById("timelineStrip");

// Offscreen helper canvas used to scale full-size ImageData down to thumbnails & composites
const helperCanvas = document.createElement("canvas");
helperCanvas.width = drawCanvas.width;
helperCanvas.height = drawCanvas.height;
const helperCtx = helperCanvas.getContext("2d");

const brushCursor = document.getElementById("brushCursor");
const brushSizeInput = document.getElementById("brushSize");
const selectionBox = document.getElementById("selectionBox");
const selectBtn = document.getElementById("selectBtn");

const settingsBtn = document.getElementById("settingsBtn");
const settingsDiv = document.getElementById("settings-header");
const closeSettingsBtn = document.getElementById("closeSettingsBtn");

const mode1Btn = document.getElementById("mode1Btn");
const mode2Btn = document.getElementById("mode2Btn");
const bgColorPicker = document.getElementById("bgColorPicker");
const textColorPicker = document.getElementById("textColorPicker");
const themeBtn = document.getElementById("themeBtn");

const audioUploadBtn = document.getElementById("audioUploadBtn");
const audioInput = document.getElementById("audioInput");
const audioFileName = document.getElementById("audioFileName");
const waveCanvas = document.getElementById("waveformCanvas");
const waveCtx = waveCanvas.getContext("2d");

const exportProjectBtn = document.getElementById("exportProjectBtn");
const importProjectBtn = document.getElementById("importProjectBtn");
const projectInput = document.getElementById("projectInput");

const exportBtn = document.getElementById("exportBtn");
const exportDialog = document.getElementById("exportDialog");
const exportFormatInput = document.getElementById("exportFormatInput");
const exportResolutionInput = document.getElementById("exportResolutionInput");
const exportStatus = document.getElementById("exportStatus");
const confirmExportBtn = document.getElementById("confirmExportBtn");
const cancelExportBtn = document.getElementById("cancelExportBtn");

// Layer bar inside timeline container (auto-created if not present in HTML)
let layerTimelineBar = document.getElementById("layerTimelineBar");
if (!layerTimelineBar && timelineStrip?.parentElement) {
  layerTimelineBar = document.createElement("div");
  layerTimelineBar.id = "layerTimelineBar";
  layerTimelineBar.className = "layer-timeline-bar";
  timelineStrip.parentElement.insertBefore(layerTimelineBar, timelineStrip);
}

// App State
let layers = [{ name: "Layer 1", visible: true }];
let activeLayer = 0;

// Each entry in `frames` is an array of ImageData objects (one per layer)
let frames = [createFrameLayers()];
let currentFrame = 0;
let isDrawing = false;
let tool = "pen";
let onionEnabled = true;
let playTimer = null;
let points = [];

let activeProjectId = null;
let activeProjectName = "Untitled project";
let activeProjectIsCommunity = false;
let projectSaveTimer = null;
let isPersistingProject = false;
let saveRequestedDuringPersist = false;
let suppressProjectAutosave = false;
let projectPersistPromise = null;

const undoStack = [];
const redoStack = [];
const maxHistoryEntries = 30;

// Offscreen canvas for editing only the active layer cleanly
const layerWorkCanvas = document.createElement("canvas");
layerWorkCanvas.width = drawCanvas.width;
layerWorkCanvas.height = drawCanvas.height;
const layerWorkCtx = layerWorkCanvas.getContext("2d", { willReadFrequently: true });
layerWorkCtx.lineCap = "round";
layerWorkCtx.lineJoin = "round";

// Offscreen canvas to hold cut pixels with transparency intact
const floatCanvas = document.createElement("canvas");
const floatCtx = floatCanvas.getContext("2d");

let selState = "idle"; // "idle" | "selecting" | "selected" | "moving"
let selRect = { x: 0, y: 0, w: 0, h: 0 };
let dragStart = { x: 0, y: 0 };
let baseImageData = null; // Stores active layer state behind the floating selection
let selectionHistoryRecorded = false;

let currentMode = "mode1";
let isDark = localStorage.getItem("theme") === "dark-mode";

let bgAudio = new Audio();
let wavePeaks = []; // Stores normalized peak heights (0 to 1)
let decodedAudioBuffer = null;
let bgAudioUrl = null;
let bgAudioFileName = null;

ctx.lineCap = "round";
ctx.lineJoin = "round";

function blankImageData() {
  return ctx.createImageData(drawCanvas.width, drawCanvas.height);
}

function cloneImageData(imgData) {
  return new ImageData(new Uint8ClampedArray(imgData.data), imgData.width, imgData.height);
}

function createFrameLayers() {
  return layers.map(() => blankImageData());
}

function ensureFrameHasAllLayers(frameLayers) {
  while (frameLayers.length < layers.length) {
    frameLayers.push(blankImageData());
  }
  if (frameLayers.length > layers.length) {
    frameLayers.length = layers.length;
  }
  return frameLayers;
}

function compositeFrame(targetCtx, frameLayers, { includeHidden = false } = {}) {
  const normalized = ensureFrameHasAllLayers(frameLayers);
  targetCtx.save();
  targetCtx.globalCompositeOperation = "source-over";
  targetCtx.clearRect(0, 0, targetCtx.canvas.width, targetCtx.canvas.height);

  normalized.forEach((imgData, idx) => {
    if (!imgData) return;
    if (!includeHidden && layers[idx] && !layers[idx].visible) return;
    helperCtx.putImageData(imgData, 0, 0);
    targetCtx.drawImage(helperCanvas, 0, 0);
  });

  targetCtx.restore();
}

function renderActiveLayerWorkCanvas(frameIndex = currentFrame, layerIndex = activeLayer) {
  const layerImg = frames[frameIndex]?.[layerIndex];
  layerWorkCtx.save();
  layerWorkCtx.globalCompositeOperation = "source-over";
  layerWorkCtx.clearRect(0, 0, layerWorkCanvas.width, layerWorkCanvas.height);
  if (layerImg) {
    layerWorkCtx.putImageData(layerImg, 0, 0);
  }
  layerWorkCtx.restore();
}

function compositeActiveCanvasWithWork(frameIndex = currentFrame) {
  const frameLayers = ensureFrameHasAllLayers(frames[frameIndex]);
  ctx.save();
  ctx.globalCompositeOperation = "source-over";
  ctx.clearRect(0, 0, drawCanvas.width, drawCanvas.height);

  frameLayers.forEach((imgData, idx) => {
    if (layers[idx] && !layers[idx].visible) return;
    if (idx === activeLayer) {
      ctx.drawImage(layerWorkCanvas, 0, 0);
    } else if (imgData) {
      helperCtx.putImageData(imgData, 0, 0);
      ctx.drawImage(helperCanvas, 0, 0);
    }
  });

  ctx.restore();
}

// --- Theme & Appearance ---
function syncThemeIcon() {
  const icon = themeBtn?.querySelector("i");
  if (!icon) return;
  icon.classList.toggle("fa-moon", !isDark);
  icon.classList.toggle("fa-sun", isDark);
}

function applyColors(bg, text) {
  document.documentElement.style.setProperty("--bg-color", bg);
  document.documentElement.style.setProperty("--text-color", text);
  document.body.style.backgroundColor = bg;
  document.body.style.color = text;
}

function setMode(selected) {
  currentMode = selected;

  mode1Btn.classList.toggle("active", selected === "mode1");
  mode2Btn.classList.toggle("active", selected === "mode2");

  if (selected === "mode1") {
    themeBtn.hidden = false;
    bgColorPicker.hidden = true;
    textColorPicker.hidden = true;
    document.body.classList.toggle("dark-mode", isDark);
    syncThemeIcon();
    applyColors(isDark ? "#18181b" : "#ffffff", isDark ? "#f4f4f5" : "#111111");
  } else {
    themeBtn.hidden = true;
    bgColorPicker.hidden = false;
    textColorPicker.hidden = false;
    document.body.classList.remove("dark-mode");
    applyColors(bgColorPicker.value, textColorPicker.value);
  }

  if (wavePeaks.length > 0) {
    const progress = bgAudio.duration ? bgAudio.currentTime / bgAudio.duration : 0;
    drawWaveform(progress);
  }
}

themeBtn.addEventListener("click", () => {
  isDark = !isDark;
  if (isDark) {
    localStorage.setItem("theme", "dark-mode");
  } else {
    localStorage.removeItem("theme");
  }
  setMode("mode1");
});

settingsBtn.addEventListener("click", () => {
  settingsDiv.hidden = !settingsDiv.hidden;
});

closeSettingsBtn.addEventListener("click", () => {
  settingsDiv.hidden = true;
});

mode1Btn.addEventListener("click", () => setMode("mode1"));
mode2Btn.addEventListener("click", () => setMode("mode2"));

bgColorPicker.addEventListener("input", () => {
  if (currentMode === "mode2") {
    applyColors(bgColorPicker.value, textColorPicker.value);
  }
});

textColorPicker.addEventListener("input", () => {
  if (currentMode === "mode2") {
    applyColors(bgColorPicker.value, textColorPicker.value);
  }
});

setMode("mode1");

// --- History (Undo / Redo) ---
function cloneFrames(sourceFrames) {
  return sourceFrames.map((frameLayers) =>
    ensureFrameHasAllLayers(frameLayers).map((imgData) => cloneImageData(imgData))
  );
}

function cloneLayers(sourceLayers) {
  return sourceLayers.map((layer) => ({ name: layer.name, visible: Boolean(layer.visible) }));
}

function updateHistoryButtons() {
  document.getElementById("undoBtn").disabled = playTimer !== null || undoStack.length === 0;
  document.getElementById("redoBtn").disabled = playTimer !== null || redoStack.length === 0;
}

function recordHistory() {
  undoStack.push({
    frames: cloneFrames(frames),
    layers: cloneLayers(layers),
    activeLayer,
    currentFrame
  });
  if (undoStack.length > maxHistoryEntries) undoStack.shift();
  redoStack.length = 0;
  updateHistoryButtons();
}

function clearHistory() {
  undoStack.length = 0;
  redoStack.length = 0;
  updateHistoryButtons();
}

function restoreHistory(source, destination) {
  if (playTimer || source.length === 0) return;
  commitSelection();
  destination.push({
    frames: cloneFrames(frames),
    layers: cloneLayers(layers),
    activeLayer,
    currentFrame
  });
  const state = source.pop();
  layers = cloneLayers(state.layers);
  activeLayer = Math.min(Math.max(0, state.activeLayer), layers.length - 1);
  frames = cloneFrames(state.frames);
  currentFrame = Math.min(state.currentFrame, frames.length - 1);
  loadFrame(currentFrame, true);
  updateHistoryButtons();
  scheduleProjectSave();
}

document.getElementById("undoBtn").addEventListener("click", () => {
  restoreHistory(undoStack, redoStack);
});

document.getElementById("redoBtn").addEventListener("click", () => {
  restoreHistory(redoStack, undoStack);
});

document.addEventListener("keydown", (event) => {
  if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
  if (
    event.target instanceof HTMLElement &&
    
