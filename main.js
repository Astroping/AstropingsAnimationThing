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
const penStabilizerControl = document.getElementById("penStabilizerControl");
const penStabilizerInput = document.getElementById("penStabilizer");
const penStabilizerValue = document.getElementById("penStabilizerValue");
const selectionBox = document.getElementById("selectionBox");
const selectBtn = document.getElementById("selectBtn");
const lassoBtn = document.getElementById("lassoBtn");
const lassoCanvas = document.getElementById("lassoCanvas");
const lassoCtx = lassoCanvas ? lassoCanvas.getContext("2d") : null;

const settingsBtn = document.getElementById("settingsBtn");
const settingsDiv = document.getElementById("settings-header");
const closeSettingsBtn = document.getElementById("closeSettingsBtn");

const mode1Btn = document.getElementById("mode1Btn");
const mode2Btn = document.getElementById("mode2Btn");
const bgColorPicker = document.getElementById("bgColorPicker");
const textColorPicker = document.getElementById("textColorPicker");
const themeBtn = document.getElementById("themeBtn");
const fontSelect = document.getElementById("fontSelect");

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

const PROJECT_DATABASE = "astroping-animation-projects";
const PROJECT_STORE = "projects";
const COMMUNITY_INDEX_URL = "community-projects/index.json";
const COMMUNITY_PROJECTS_BASE_URL = "community-projects/";
const COMMUNITY_PROJECT_MAX_BYTES = 8 * 1024 * 1024;
const communityDatabaseUrl = (window.COMMUNITY_DATABASE_URL || "").trim().replace(/\/+$/, "");
const communityDatabaseAnonKey = (window.COMMUNITY_DATABASE_ANON_KEY || "").trim();

const homeView = document.getElementById("homeView");
const editorView = document.getElementById("editorView");
const projectGrid = document.getElementById("projectGrid");
const communityGrid = document.getElementById("communityGrid");
const libraryStatus = document.getElementById("libraryStatus");
const communityStatus = document.getElementById("communityStatus");
const projectSaveStatus = document.getElementById("projectSaveStatus");
const communitySubmissionDialog = document.getElementById("communitySubmissionDialog");
const communitySubmissionForm = document.getElementById("communitySubmissionForm");
const submissionStatus = document.getElementById("submissionStatus");
const submitProjectBtn = document.getElementById("submitProjectBtn");

// Layer bar inside timeline container (auto-created if not present in HTML)
let layerTimelineBar = document.getElementById("layerTimelineBar");
if (!layerTimelineBar && timelineStrip?.parentElement) {
  layerTimelineBar = document.createElement("div");
  layerTimelineBar.id = "layerTimelineBar";
  layerTimelineBar.className = "layer-timeline-bar";
  timelineStrip.parentElement.insertBefore(layerTimelineBar, timelineStrip);
}
if (timelineStrip) {
  timelineStrip.hidden = true;
}

// App State
let layers = [{ name: "Layer 1", visible: true }];
let activeLayer = 0;
let renamingLayerIndex = null;

// Each entry in `frames` is an array of ImageData objects (one per layer)
let frames = [];
let currentFrame = 0;
let isDrawing = false;
let tool = "pen";
let onionEnabled = true;
let playTimer = null;
let points = [];
let ropeTip = null;

let activeProjectId = null;
let activeProjectName = "Untitled project";
let activeProjectIsCommunity = false;
let projectSaveTimer = null;
let isPersistingProject = false;
let saveRequestedDuringPersist = false;
let suppressProjectAutosave = false;
let projectPersistPromise = null;
let projectDatabasePromise = null;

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
let selectionMode = "box"; // "box" | "lasso"
let lassoPoints = [];
let lassoMaskCanvas = null;
let lassoMaskCtx = null;
let activeHandle = null;
let resizeStartRect = null;
let resizeStartPos = null;
let resizeStartLassoPoints = null;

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
  const safeFrame = Array.isArray(frameLayers) ? frameLayers : [];
  while (safeFrame.length < layers.length) {
    safeFrame.push(blankImageData());
  }
  if (safeFrame.length > layers.length) {
    safeFrame.length = layers.length;
  }
  for (let i = 0; i < safeFrame.length; i++) {
    if (!safeFrame[i]) {
      safeFrame[i] = blankImageData();
    }
  }
  return safeFrame;
}

frames = [createFrameLayers()];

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
  const normalized = ensureFrameHasAllLayers(frames[frameIndex]);
  frames[frameIndex] = normalized;
  const layerImg = normalized[layerIndex];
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
  frames[frameIndex] = frameLayers;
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

  mode1Btn?.classList.toggle("active", selected === "mode1");
  mode2Btn?.classList.toggle("active", selected === "mode2");

  if (selected === "mode1") {
    if (themeBtn) themeBtn.hidden = false;
    if (bgColorPicker) bgColorPicker.hidden = true;
    if (textColorPicker) textColorPicker.hidden = true;
    document.body.classList.toggle("dark-mode", isDark);
    syncThemeIcon();
    applyColors(isDark ? "#18181b" : "#ffffff", isDark ? "#f4f4f5" : "#111111");
  } else {
    if (themeBtn) themeBtn.hidden = true;
    if (bgColorPicker) bgColorPicker.hidden = false;
    if (textColorPicker) textColorPicker.hidden = false;
    document.body.classList.remove("dark-mode");
    applyColors(bgColorPicker?.value || "#ffffff", textColorPicker?.value || "#111111");
  }

  if (wavePeaks.length > 0) {
    const progress = bgAudio.duration ? bgAudio.currentTime / bgAudio.duration : 0;
    drawWaveform(progress);
  }
}

themeBtn?.addEventListener("click", () => {
  isDark = !isDark;
  if (isDark) {
    localStorage.setItem("theme", "dark-mode");
  } else {
    localStorage.removeItem("theme");
  }
  setMode("mode1");

const FONT_FAMILIES = {
  "Poppins": '"Poppins", sans-serif',
  "Inter": '"Inter", sans-serif',
  "Lora": '"Lora", Georgia, serif',
  "JetBrains Mono": '"JetBrains Mono", monospace',
  "Josefin Sans": '"Josefin Sans", sans-serif',
  "Cera Round Pro": '"Cera Round Pro", sans-serif',
  "System": 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif'
};

function applyFontFamily(fontKey) {
  const chosenKey = Object.prototype.hasOwnProperty.call(FONT_FAMILIES, fontKey) ? fontKey : "Poppins";
  document.documentElement.style.setProperty("--app-font", FONT_FAMILIES[chosenKey]);
  if (fontSelect) {
    fontSelect.value = chosenKey;
  }
  try {
    localStorage.setItem("appFont", chosenKey);
  } catch (_) {}
}

fontSelect?.addEventListener("change", () => {
  applyFontFamily(fontSelect.value);
});

applyFontFamily(localStorage.getItem("appFont") || "Poppins");

});

let settingsHideTimeout = null;

function setSettingsOpen(open) {
  if (!settingsDiv) return;
  if (settingsHideTimeout !== null) {
    clearTimeout(settingsHideTimeout);
    settingsHideTimeout = null;
  }
  if (open) {
    settingsDiv.hidden = false;
    settingsDiv.classList.remove("is-open");
    void settingsDiv.offsetWidth;
    requestAnimationFrame(() => {
      settingsDiv.classList.add("is-open");
    });
  } else {
    settingsDiv.classList.remove("is-open");
    settingsHideTimeout = setTimeout(() => {
      settingsHideTimeout = null;
      if (!settingsDiv.classList.contains("is-open")) {
        settingsDiv.hidden = true;
      }
    }, 220);
  }
}

settingsBtn?.addEventListener("click", () => {
  if (!settingsDiv) return;
  const isCurrentlyOpen = !settingsDiv.hidden && settingsDiv.classList.contains("is-open");
  setSettingsOpen(!isCurrentlyOpen);
});

closeSettingsBtn?.addEventListener("click", () => {
  setSettingsOpen(false);
});

mode1Btn?.addEventListener("click", () => setMode("mode1"));
mode2Btn?.addEventListener("click", () => setMode("mode2"));

bgColorPicker?.addEventListener("input", () => {
  if (currentMode === "mode2") {
    applyColors(bgColorPicker.value, textColorPicker?.value || "#111111");
  }
});

textColorPicker?.addEventListener("input", () => {
  if (currentMode === "mode2") {
    applyColors(bgColorPicker?.value || "#ffffff", textColorPicker.value);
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
  return (Array.isArray(sourceLayers) && sourceLayers.length > 0
    ? sourceLayers
    : [{ name: "Layer 1", visible: true }]
  ).map((layer, idx) => ({
    name: typeof layer?.name === "string" && layer.name.trim() ? layer.name : `Layer ${idx + 1}`,
    visible: layer?.visible !== false
  }));
}

function updateHistoryButtons() {
  const undoBtn = document.getElementById("undoBtn");
  const redoBtn = document.getElementById("redoBtn");
  if (undoBtn) undoBtn.disabled = playTimer !== null || undoStack.length === 0;
  if (redoBtn) redoBtn.disabled = playTimer !== null || redoStack.length === 0;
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

document.getElementById("undoBtn")?.addEventListener("click", () => {
  restoreHistory(undoStack, redoStack);
});

document.getElementById("redoBtn")?.addEventListener("click", () => {
  restoreHistory(redoStack, undoStack);
});

document.addEventListener("keydown", (event) => {
  if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
  if (
    event.target instanceof HTMLElement &&
    (event.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName))
  ) {
    return;
  }
  if (event.key.toLowerCase() === "z") {
    event.preventDefault();
    restoreHistory(event.shiftKey ? redoStack : undoStack, event.shiftKey ? undoStack : redoStack);
  } else if (event.key.toLowerCase() === "y") {
    event.preventDefault();
    restoreHistory(redoStack, undoStack);
  }
});

// --- 1. Drawing Logic (Mouse, Touch & Stylus) ---
function getCoords(e) {
  const rect = drawCanvas.getBoundingClientRect();
  return {
    x: (e.clientX - rect.left) * (drawCanvas.width / rect.width),
    y: (e.clientY - rect.top) * (drawCanvas.height / rect.height)
  };
}

function getCanvasCoords(e) {
  const rect = drawCanvas.getBoundingClientRect();
  return {
    x: Math.round((e.clientX - rect.left) * (drawCanvas.width / rect.width)),
    y: Math.round((e.clientY - rect.top) * (drawCanvas.height / rect.height))
  };
}

drawCanvas.addEventListener("pointerdown", (e) => {
  if (playTimer || tool === "select" || tool === "lasso" || activeProjectIsCommunity) return;
  if (!layers[activeLayer]?.visible) return;

  recordHistory();
  isDrawing = true;
  drawCanvas.setPointerCapture(e.pointerId);

  const pt = getCoords(e);
  const size = Number(brushSizeInput?.value) || 4;
  ropeTip = tool === "pen" ? { x: pt.x, y: pt.y } : null;
  points = [{ ...pt, size }, { ...pt, size }];

  layerWorkCtx.lineCap = "round";
  layerWorkCtx.lineJoin = "round";

  if (tool === "eraser") {
    layerWorkCtx.globalCompositeOperation = "destination-out";
  } else {
    layerWorkCtx.globalCompositeOperation = "source-over";
    layerWorkCtx.strokeStyle = document.getElementById("colorPicker")?.value || "#000000";
  }

  renderSmoothStroke();
});

drawCanvas.addEventListener("pointermove", (e) => {
  if (!isDrawing || tool === "select" || tool === "lasso") return;

  const events = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
  const stabilizer = tool === "pen"
    ? Math.max(0, Math.min(100, Number(penStabilizerInput?.value) || 0))
    : 0;
  const ropeSlack = (stabilizer / 100) * 65;
  const ropePull = 1 - (stabilizer / 100) * 0.85;

  for (const ev of events) {
    const raw = getCoords(ev);
    const size = Number(brushSizeInput?.value) || 4;

    if (tool === "pen" && stabilizer > 0 && ropeTip) {
      const dx = raw.x - ropeTip.x;
      const dy = raw.y - ropeTip.y;
      const dist = Math.hypot(dx, dy);
      if (dist > ropeSlack) {
        const excess = dist - ropeSlack;
        ropeTip = {
          x: ropeTip.x + (dx / dist) * excess * ropePull,
          y: ropeTip.y + (dy / dist) * excess * ropePull
        };
      }
      points.push({ x: ropeTip.x, y: ropeTip.y, size });
    } else {
      if (tool === "pen") {
        ropeTip = { x: raw.x, y: raw.y };
      }
      const prev = points[points.length - 1];
      const smoothFactor = tool === "pen" ? 1 : 0.55;
      points.push({
        x: prev.x + (raw.x - prev.x) * smoothFactor,
        y: prev.y + (raw.y - prev.y) * smoothFactor,
        size
      });
    }
  }

  renderSmoothStroke();
});

drawCanvas.addEventListener("pointerup", () => {
  if (!isDrawing) return;
  isDrawing = false;
  ropeTip = null;
  points = [];
  layerWorkCtx.globalCompositeOperation = "source-over";
  frames[currentFrame] = ensureFrameHasAllLayers(frames[currentFrame]);
  frames[currentFrame][activeLayer] = layerWorkCtx.getImageData(
    0,
    0,
    layerWorkCanvas.width,
    layerWorkCanvas.height
  );
  saveCurrentFrame();
  updateSingleThumbnail(currentFrame);
});

function renderSmoothStroke() {
  renderActiveLayerWorkCanvas(currentFrame, activeLayer);

  if (points.length >= 2) {
    let segmentStart = points[0];

    for (let i = 1; i < points.length - 1; i++) {
      const midpoint = {
        x: (points[i].x + points[i + 1].x) / 2,
        y: (points[i].y + points[i + 1].y) / 2
      };
      layerWorkCtx.beginPath();
      layerWorkCtx.moveTo(segmentStart.x, segmentStart.y);
      layerWorkCtx.quadraticCurveTo(points[i].x, points[i].y, midpoint.x, midpoint.y);
      layerWorkCtx.lineWidth = points[i].size;
      layerWorkCtx.stroke();
      segmentStart = midpoint;
    }

    const last = points[points.length - 1];
    layerWorkCtx.beginPath();
    layerWorkCtx.moveTo(segmentStart.x, segmentStart.y);
    layerWorkCtx.lineTo(last.x, last.y);
    layerWorkCtx.lineWidth = last.size;
    layerWorkCtx.stroke();
  }

  compositeActiveCanvasWithWork(currentFrame);
}

// --- Selection Tool (Box & Lasso on the active layer) ---
function clearLassoOverlay() {
  if (!lassoCtx || !lassoCanvas) return;
  lassoCtx.clearRect(0, 0, lassoCanvas.width, lassoCanvas.height);
}

function drawLassoPathOverlay(pointsList, closed = false) {
  if (!lassoCtx || !lassoCanvas) return;
  clearLassoOverlay();
  if (!Array.isArray(pointsList) || pointsList.length === 0) return;

  lassoCtx.save();
  lassoCtx.beginPath();
  lassoCtx.moveTo(pointsList[0].x, pointsList[0].y);
  for (let i = 1; i < pointsList.length; i++) {
    lassoCtx.lineTo(pointsList[i].x, pointsList[i].y);
  }
  if (closed) {
    lassoCtx.closePath();
    lassoCtx.fillStyle = "rgba(59, 130, 246, 0.14)";
    lassoCtx.fill();
  }
  lassoCtx.lineWidth = 2;
  lassoCtx.setLineDash([6, 4]);
  lassoCtx.strokeStyle = "#2563eb";
  lassoCtx.stroke();
  lassoCtx.restore();
}

function updateBoxUI() {
  if (!selectionBox) return;
  const rect = drawCanvas.getBoundingClientRect();
  const scaleX = rect.width / drawCanvas.width;
  const scaleY = rect.height / drawCanvas.height;
  selectionBox.style.left = `${selRect.x * scaleX}px`;
  selectionBox.style.top = `${selRect.y * scaleY}px`;
  selectionBox.style.width = `${selRect.w * scaleX}px`;
  selectionBox.style.height = `${selRect.h * scaleY}px`;
}

function commitSelection() {
  if (selState === "selected" || selState === "moving") {
    layerWorkCtx.save();
    layerWorkCtx.globalCompositeOperation = "source-over";
    if (baseImageData) {
      layerWorkCtx.putImageData(baseImageData, 0, 0);
    }
    layerWorkCtx.drawImage(floatCanvas, selRect.x, selRect.y, selRect.w, selRect.h);
    layerWorkCtx.restore();

    frames[currentFrame] = ensureFrameHasAllLayers(frames[currentFrame]);
    frames[currentFrame][activeLayer] = layerWorkCtx.getImageData(
      0,
      0,
      layerWorkCanvas.width,
      layerWorkCanvas.height
    );
    saveCurrentFrame();
    updateSingleThumbnail(currentFrame);
  }
  selState = "idle";
  activeHandle = null;
  resizeStartRect = null;
  resizeStartPos = null;
  resizeStartLassoPoints = null;
  lassoPoints = [];
  clearLassoOverlay();
  if (selectionBox) {
    selectionBox.hidden = true;
    selectionBox.classList.remove("ready-to-move");
  }
  baseImageData = null;
  selectionHistoryRecorded = false;
}

selectBtn?.addEventListener("click", () => {
  commitSelection();
  selectionMode = "box";
  setTool("select");
  if (brushCursor && !activeProjectIsCommunity) updateBrushCursor();
});

lassoBtn?.addEventListener("click", () => {
  commitSelection();
  selectionMode = "lasso";
  setTool("lasso");
  if (brushCursor && !activeProjectIsCommunity) updateBrushCursor();
});

selectionBox?.addEventListener("pointerdown", (e) => {
  const handleEl = e.target.closest(".transform-handle");
  if (!handleEl || selState !== "selected" || playTimer || activeProjectIsCommunity) return;
  e.preventDefault();
  e.stopPropagation();

  activeHandle = handleEl.dataset.handle;
  resizeStartRect = { ...selRect };
  resizeStartPos = getCanvasCoords(e);
  resizeStartLassoPoints = lassoPoints.length >= 3 ? lassoPoints.map((pt) => ({ ...pt })) : null;
  selState = "resizing";
  if (!selectionHistoryRecorded) {
    recordHistory();
    selectionHistoryRecorded = true;
  }
});

drawCanvas.addEventListener("pointerdown", (e) => {
  if ((tool !== "select" && tool !== "lasso") || playTimer || activeProjectIsCommunity) return;
  if (!layers[activeLayer]?.visible) return;
  const pos = getCanvasCoords(e);

  if (
    selState === "selected" &&
    pos.x >= selRect.x && pos.x <= selRect.x + selRect.w &&
    pos.y >= selRect.y && pos.y <= selRect.y + selRect.h
  ) {
    recordHistory();
    selState = "moving";
    selectionHistoryRecorded = true;
    dragStart = { x: pos.x - selRect.x, y: pos.y - selRect.y };
    if (selectionMode === "lasso" && lassoPoints.length >= 3) {
      clearLassoOverlay();
    }
    return;
  }

  commitSelection();
  if (tool === "lasso") {
    selectionMode = "lasso";
    selState = "selecting";
    lassoPoints = [pos];
    drawLassoPathOverlay(lassoPoints, false);
  } else {
    selectionMode = "box";
    selState = "selecting";
    dragStart = pos;
    selRect = { x: pos.x, y: pos.y, w: 0, h: 0 };
    updateBoxUI();
    if (selectionBox) selectionBox.hidden = false;
  }
});

window.addEventListener("pointermove", (e) => {
  if (tool !== "select" && tool !== "lasso") return;
  const pos = getCanvasCoords(e);

  if (selState === "selecting") {
    if (selectionMode === "lasso") {
      const last = lassoPoints[lassoPoints.length - 1];
      if (!last || Math.hypot(pos.x - last.x, pos.y - last.y) >= 2) {
        lassoPoints.push(pos);
        drawLassoPathOverlay(lassoPoints, false);
      }
    } else {
      selRect.x = Math.min(dragStart.x, pos.x);
      selRect.y = Math.min(dragStart.y, pos.y);
      selRect.w = Math.abs(pos.x - dragStart.x);
      selRect.h = Math.abs(pos.y - dragStart.y);
      updateBoxUI();
    }
  } else if (selState === "resizing" && activeHandle && resizeStartRect && resizeStartPos) {
    const dx = pos.x - resizeStartPos.x;
    const dy = pos.y - resizeStartPos.y;
    const minSize = 6;

    let { x, y, w, h } = resizeStartRect;
    if (activeHandle.includes("e")) w = Math.max(minSize, resizeStartRect.w + dx);
    if (activeHandle.includes("s")) h = Math.max(minSize, resizeStartRect.h + dy);
    if (activeHandle.includes("w")) {
      const nextW = Math.max(minSize, resizeStartRect.w - dx);
      x = resizeStartRect.x + (resizeStartRect.w - nextW);
      w = nextW;
    }
    if (activeHandle.includes("n")) {
      const nextH = Math.max(minSize, resizeStartRect.h - dy);
      y = resizeStartRect.y + (resizeStartRect.h - nextH);
      h = nextH;
    }

    selRect = { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) };
    updateBoxUI();

    if (selectionMode === "lasso" && resizeStartLassoPoints && resizeStartRect.w > 0 && resizeStartRect.h > 0) {
      lassoPoints = resizeStartLassoPoints.map((pt) => ({
        x: selRect.x + ((pt.x - resizeStartRect.x) / resizeStartRect.w) * selRect.w,
        y: selRect.y + ((pt.y - resizeStartRect.y) / resizeStartRect.h) * selRect.h
      }));
      drawLassoPathOverlay(lassoPoints, true);
    }

    layerWorkCtx.save();
    layerWorkCtx.globalCompositeOperation = "source-over";
    if (baseImageData) {
      layerWorkCtx.putImageData(baseImageData, 0, 0);
    }
    layerWorkCtx.drawImage(floatCanvas, selRect.x, selRect.y, selRect.w, selRect.h);
    layerWorkCtx.restore();

    compositeActiveCanvasWithWork(currentFrame);
  } else if (selState === "resizing") {
    activeHandle = null;
    resizeStartRect = null;
    resizeStartPos = null;
    resizeStartLassoPoints = null;
    selState = "selected";
    frames[currentFrame] = ensureFrameHasAllLayers(frames[currentFrame]);
    frames[currentFrame][activeLayer] = layerWorkCtx.getImageData(
      0,
      0,
      layerWorkCanvas.width,
      layerWorkCanvas.height
    );
    saveCurrentFrame();
    updateSingleThumbnail(currentFrame);
  } else if (selState === "moving") {
    if (!selectionHistoryRecorded) {
      recordHistory();
      selectionHistoryRecorded = true;
    }
    const dx = pos.x - dragStart.x - selRect.x;
    const dy = pos.y - dragStart.y - selRect.y;
    selRect.x = pos.x - dragStart.x;
    selRect.y = pos.y - dragStart.y;
    updateBoxUI();

    if (selectionMode === "lasso" && lassoPoints.length >= 3) {
      lassoPoints = lassoPoints.map((pt) => ({ x: pt.x + dx, y: pt.y + dy }));
      drawLassoPathOverlay(lassoPoints, true);
    }

    layerWorkCtx.save();
    layerWorkCtx.globalCompositeOperation = "source-over";
    if (baseImageData) {
      layerWorkCtx.putImageData(baseImageData, 0, 0);
    }
    layerWorkCtx.drawImage(floatCanvas, selRect.x, selRect.y, selRect.w, selRect.h);
    layerWorkCtx.restore();

    compositeActiveCanvasWithWork(currentFrame);
  }
});

window.addEventListener("pointerup", () => {
  if (tool !== "select" && tool !== "lasso") return;

  if (selState === "selecting") {
    if (selectionMode === "lasso") {
      if (lassoPoints.length < 3) {
        commitSelection();
        return;
      }

      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const pt of lassoPoints) {
        if (pt.x < minX) minX = pt.x;
        if (pt.y < minY) minY = pt.y;
        if (pt.x > maxX) maxX = pt.x;
        if (pt.y > maxY) maxY = pt.y;
      }

      const x0 = Math.max(0, Math.floor(minX));
      const y0 = Math.max(0, Math.floor(minY));
      const x1 = Math.min(layerWorkCanvas.width, Math.ceil(maxX));
      const y1 = Math.min(layerWorkCanvas.height, Math.ceil(maxY));
      const w = x1 - x0;
      const h = y1 - y0;

      if (w < 3 || h < 3) {
        commitSelection();
        return;
      }

      renderActiveLayerWorkCanvas(currentFrame, activeLayer);

      if (!lassoMaskCanvas) {
        lassoMaskCanvas = document.createElement("canvas");
        lassoMaskCtx = lassoMaskCanvas.getContext("2d");
      }
      lassoMaskCanvas.width = layerWorkCanvas.width;
      lassoMaskCanvas.height = layerWorkCanvas.height;
      lassoMaskCtx.clearRect(0, 0, lassoMaskCanvas.width, lassoMaskCanvas.height);
      lassoMaskCtx.save();
      lassoMaskCtx.beginPath();
      lassoMaskCtx.moveTo(lassoPoints[0].x, lassoPoints[0].y);
      for (let i = 1; i < lassoPoints.length; i++) {
        lassoMaskCtx.lineTo(lassoPoints[i].x, lassoPoints[i].y);
      }
      lassoMaskCtx.closePath();
      lassoMaskCtx.fillStyle = "#000000";
      lassoMaskCtx.fill();
      lassoMaskCtx.restore();

      const tempClipCanvas = document.createElement("canvas");
      tempClipCanvas.width = layerWorkCanvas.width;
      tempClipCanvas.height = layerWorkCanvas.height;
      const tempClipCtx = tempClipCanvas.getContext("2d");
      tempClipCtx.drawImage(layerWorkCanvas, 0, 0);
      tempClipCtx.globalCompositeOperation = "destination-in";
      tempClipCtx.drawImage(lassoMaskCanvas, 0, 0);

      floatCanvas.width = w;
      floatCanvas.height = h;
      floatCtx.clearRect(0, 0, w, h);
      floatCtx.drawImage(tempClipCanvas, x0, y0, w, h, 0, 0, w, h);

      // Erase clipped lasso region from active layer so it can be moved cleanly
      layerWorkCtx.save();
      layerWorkCtx.globalCompositeOperation = "destination-out";
      layerWorkCtx.drawImage(lassoMaskCanvas, 0, 0);
      layerWorkCtx.restore();
      baseImageData = layerWorkCtx.getImageData(0, 0, layerWorkCanvas.width, layerWorkCanvas.height);

      layerWorkCtx.save();
      layerWorkCtx.globalCompositeOperation = "source-over";
      layerWorkCtx.drawImage(floatCanvas, x0, y0);
      layerWorkCtx.restore();
      compositeActiveCanvasWithWork(currentFrame);

      selRect = { x: x0, y: y0, w, h };
      updateBoxUI();
      if (selectionBox) {
        selectionBox.hidden = false;
        selectionBox.classList.add("ready-to-move");
      }
      drawLassoPathOverlay(lassoPoints, true);
      selState = "selected";
      return;
    }

    if (selRect.w < 3 || selRect.h < 3) {
      commitSelection();
      return;
    }

    renderActiveLayerWorkCanvas(currentFrame, activeLayer);
    floatCanvas.width = selRect.w;
    floatCanvas.height = selRect.h;
    const pickedPixels = layerWorkCtx.getImageData(selRect.x, selRect.y, selRect.w, selRect.h);
    floatCtx.putImageData(pickedPixels, 0, 0);

    layerWorkCtx.clearRect(selRect.x, selRect.y, selRect.w, selRect.h);
    baseImageData = layerWorkCtx.getImageData(0, 0, layerWorkCanvas.width, layerWorkCanvas.height);

    layerWorkCtx.drawImage(floatCanvas, selRect.x, selRect.y);
    compositeActiveCanvasWithWork(currentFrame);

    selState = "selected";
    selectionBox?.classList.add("ready-to-move");
  } else if (selState === "moving") {
    selState = "selected";
    frames[currentFrame] = ensureFrameHasAllLayers(frames[currentFrame]);
    frames[currentFrame][activeLayer] = layerWorkCtx.getImageData(
      0,
      0,
      layerWorkCanvas.width,
      layerWorkCanvas.height
    );
    saveCurrentFrame();
    updateSingleThumbnail(currentFrame);
  }
});

// --- 2. Layers, Frame Storage, Onion Skin & Visible Timeline ---
function addLayer(customName) {
  if (playTimer || activeProjectIsCommunity) return;
  commitSelection();
  saveCurrentFrame();
  recordHistory();

  const nextIndex = layers.length + 1;
  const layerName = customName || `Layer ${nextIndex}`;
  layers.push({ name: layerName, visible: true });

  frames.forEach((frameLayers, idx) => {
    const normalized = ensureFrameHasAllLayers(frameLayers);
    normalized[layers.length - 1] = blankImageData();
    frames[idx] = normalized;
  });

  activeLayer = layers.length - 1;
  loadFrame(currentFrame, true);
  scheduleProjectSave();
}

function selectLayer(index) {
  if (playTimer || index < 0 || index >= layers.length) return;
  commitSelection();
  saveCurrentFrame();
  activeLayer = index;
  renderActiveLayerWorkCanvas(currentFrame, activeLayer);
  renderLayerBar();
}

function toggleLayerVisibility(index) {
  if (playTimer || index < 0 || index >= layers.length) return;
  commitSelection();
  saveCurrentFrame();
  recordHistory();
  layers[index].visible = !layers[index].visible;
  loadFrame(currentFrame, true);
  scheduleProjectSave();
}

function drawSingleLayerThumb(thumbCanvas, imgData) {
  const tCtx = thumbCanvas.getContext("2d");
  tCtx.clearRect(0, 0, thumbCanvas.width, thumbCanvas.height);
  if (!imgData) return;
  helperCtx.putImageData(imgData, 0, 0);
  tCtx.drawImage(helperCanvas, 0, 0, thumbCanvas.width, thumbCanvas.height);
}

function startRenameLayer(index) {
  if (playTimer || activeProjectIsCommunity || index < 0 || index >= layers.length) return;
  commitSelection();
  saveCurrentFrame();
  renamingLayerIndex = index;
  renderLayerBar();
  const input = layerTimelineBar?.querySelector(`.layer-rename-input[data-layer-index="${index}"]`);
  if (input) {
    input.focus();
    input.select();
  }
}

function finishRenameLayer(index, nextValue, commit = true) {
  if (renamingLayerIndex !== index) return;
  renamingLayerIndex = null;
  if (commit && index >= 0 && index < layers.length) {
    const trimmed = String(nextValue ?? "").trim();
    if (trimmed && trimmed !== layers[index].name) {
      recordHistory();
      layers[index].name = trimmed;
      scheduleProjectSave();
    }
  }
  renderLayerBar();
}

function renameLayer(index) {
  startRenameLayer(index);
}

function drawSingleLayerThumb(thumbCanvas, imgData) {
  const tCtx = thumbCanvas.getContext("2d");
  tCtx.clearRect(0, 0, thumbCanvas.width, thumbCanvas.height);
  if (!imgData) return;
  helperCtx.putImageData(imgData, 0, 0);
  tCtx.drawImage(helperCanvas, 0, 0, thumbCanvas.width, thumbCanvas.height);
}

function renderLayerBar() {
  if (!layerTimelineBar) return;
  layerTimelineBar.innerHTML = "";

  const grid = document.createElement("div");
  grid.className = "layer-frame-grid";

  const safeLayers = Array.isArray(layers) && layers.length > 0
    ? layers
    : [{ name: "Layer 1", visible: true }];

  safeLayers.forEach((layer, layerIdx) => {
    const row = document.createElement("div");
    row.className = "layer-grid-row";

    const labelCard = document.createElement("div");
    labelCard.className =
      "layer-label-card" +
      (layerIdx === activeLayer ? " active" : "") +
      (layer.visible === false ? " hidden-layer" : "");

    if (renamingLayerIndex === layerIdx) {
      const renameInput = document.createElement("input");
      renameInput.type = "text";
      renameInput.className = "layer-rename-input";
      renameInput.dataset.layerIndex = String(layerIdx);
      renameInput.value = layer.name || `Layer ${layerIdx + 1}`;
      renameInput.maxLength = 32;
      renameInput.setAttribute("aria-label", `Rename ${layer.name || `Layer ${layerIdx + 1}`}`);
      renameInput.onkeydown = (e) => {
        e.stopPropagation();
        if (e.key === "Enter") {
          e.preventDefault();
          finishRenameLayer(layerIdx, renameInput.value, true);
        } else if (e.key === "Escape") {
          e.preventDefault();
          finishRenameLayer(layerIdx, renameInput.value, false);
        }
      };
      renameInput.onblur = () => {
        finishRenameLayer(layerIdx, renameInput.value, true);
      };
      labelCard.appendChild(renameInput);
    } else {
      const selectBtnChip = document.createElement("button");
      selectBtnChip.type = "button";
      selectBtnChip.className = "layer-label-select";
      selectBtnChip.textContent = (layer.name || `Layer ${layerIdx + 1}`).toLowerCase();
      selectBtnChip.title = `Select ${layer.name || `Layer ${layerIdx + 1}`} (double-click to rename)`;
      selectBtnChip.onclick = () => selectLayer(layerIdx);
      selectBtnChip.ondblclick = (e) => {
        e.stopPropagation();
        startRenameLayer(layerIdx);
      };
      labelCard.appendChild(selectBtnChip);
    }

    const renameBtn = document.createElement("button");
    renameBtn.type = "button";
    renameBtn.className = "layer-label-rename";
    renameBtn.innerHTML = '<i class="fa-solid fa-pen"></i>';
    renameBtn.title = `Rename ${layer.name || `Layer ${layerIdx + 1}`}`;
    renameBtn.setAttribute("aria-label", renameBtn.title);
    renameBtn.disabled = Boolean(playTimer) || activeProjectIsCommunity;
    renameBtn.onclick = (e) => {
      e.stopPropagation();
      startRenameLayer(layerIdx);
    };

    const visBtn = document.createElement("button");
    visBtn.type = "button";
    visBtn.className = "layer-label-vis";
    visBtn.innerHTML = layer.visible !== false
      ? '<i class="fa-solid fa-eye"></i>'
      : '<i class="fa-solid fa-eye-slash"></i>';
    visBtn.title = layer.visible !== false
      ? `Hide ${layer.name || `Layer ${layerIdx + 1}`}`
      : `Show ${layer.name || `Layer ${layerIdx + 1}`}`;
    visBtn.setAttribute("aria-label", visBtn.title);
    visBtn.onclick = (e) => {
      e.stopPropagation();
      toggleLayerVisibility(layerIdx);
    };

    labelCard.append(renameBtn, visBtn);
    row.appendChild(labelCard);

    frames.forEach((frameLayers, frameIdx) => {
      const normalized = ensureFrameHasAllLayers(frameLayers);
      const cell = document.createElement("button");
      cell.type = "button";
      cell.className =
        "layer-frame-cell" +
        (frameIdx === currentFrame ? " active-frame" : "") +
        (frameIdx === currentFrame && layerIdx === activeLayer ? " active-cell" : "");
      cell.dataset.frameIndex = String(frameIdx);
      cell.dataset.layerIndex = String(layerIdx);
      cell.title = `${layer.name || `Layer ${layerIdx + 1}`} · Frame ${frameIdx + 1}`;

      const thumb = document.createElement("canvas");
      thumb.width = 104;
      thumb.height = 62;
      drawSingleLayerThumb(thumb, normalized[layerIdx]);
      cell.appendChild(thumb);

      cell.onclick = () => {
        if (playTimer) return;
        commitSelection();
        saveCurrentFrame();
        activeLayer = layerIdx;
        loadFrame(frameIdx, true);
      };

      row.appendChild(cell);
    });

    if (layerIdx === safeLayers.length - 1) {
      const addFrameCell = document.createElement("button");
      addFrameCell.type = "button";
      addFrameCell.className = "grid-add-frame-btn";
      addFrameCell.textContent = "+";
      addFrameCell.title = "Add Blank Frame";
      addFrameCell.setAttribute("aria-label", "Add Blank Frame");
      addFrameCell.disabled = Boolean(playTimer) || activeProjectIsCommunity;
      addFrameCell.onclick = () => addBlankFrame();
      row.appendChild(addFrameCell);
    }

    grid.appendChild(row);
  });

  const footerRow = document.createElement("div");
  footerRow.className = "layer-grid-footer";

  const addLayerChipBtn = document.createElement("button");
  addLayerChipBtn.type = "button";
  addLayerChipBtn.id = "addLayerBtn";
  addLayerChipBtn.className = "layer-add-btn";
  addLayerChipBtn.textContent = "+";
  addLayerChipBtn.title = "Add Layer";
  addLayerChipBtn.setAttribute("aria-label", "Add Layer");
  addLayerChipBtn.disabled = Boolean(playTimer) || activeProjectIsCommunity;
  addLayerChipBtn.onclick = () => addLayer();

  footerRow.appendChild(addLayerChipBtn);
  grid.appendChild(footerRow);

  layerTimelineBar.appendChild(grid);
}

document.getElementById("addLayerBtn")?.addEventListener("click", () => addLayer());

function saveCurrentFrame() {
  if (!frames[currentFrame]) {
    frames[currentFrame] = createFrameLayers();
  }
  frames[currentFrame] = ensureFrameHasAllLayers(frames[currentFrame]);
  scheduleProjectSave();
}

function setTimelineStripHidden(hidden = true) {
  if (timelineStrip) {
    timelineStrip.hidden = Boolean(hidden);
  }
}

function renderTimeline() {
  renderLayerBar();
  if (!timelineStrip || timelineStrip.hidden) return;
  timelineStrip.innerHTML = "";

  frames.forEach((frameLayers, index) => {
    const card = document.createElement("div");
    card.className = "frame-card" + (index === currentFrame ? " active" : "");
    card.dataset.index = index;

    const thumb = document.createElement("canvas");
    thumb.width = 104;
    thumb.height = 62;
    drawThumbImage(thumb, frameLayers);

    const badge = document.createElement("span");
    badge.className = "frame-number";
    badge.textContent = index + 1;

    const layerTag = document.createElement("span");
    layerTag.className = "frame-layer-count";
    layerTag.textContent = `${layers.length}L`;
    layerTag.title = `${layers.length} ${layers.length === 1 ? "layer" : "layers"}`;

    card.append(thumb, badge, layerTag);
    card.onclick = () => {
      if (playTimer) return;
      commitSelection();
      saveCurrentFrame();
      loadFrame(index);
    };

    timelineStrip.appendChild(card);
  });

  const addCard = document.createElement("button");
  addCard.className = "add-card";
  addCard.title = "Add Blank Frame";
  addCard.textContent = "+";
  addCard.onclick = addBlankFrame;
  timelineStrip.appendChild(addCard);

  scrollToActiveFrame();
}

function updateSingleThumbnail(index) {
  if (timelineStrip) {
    const card = timelineStrip.querySelector(`.frame-card[data-index="${index}"]`);
    if (card) {
      const thumb = card.querySelector("canvas");
      drawThumbImage(thumb, frames[index]);
    }
  }
  if (layerTimelineBar && frames[index]) {
    const normalized = ensureFrameHasAllLayers(frames[index]);
    layerTimelineBar.querySelectorAll(`.layer-frame-cell[data-frame-index="${index}"]`).forEach((cell) => {
      const lIdx = Number(cell.dataset.layerIndex);
      const thumb = cell.querySelector("canvas");
      if (thumb && Number.isFinite(lIdx)) {
        drawSingleLayerThumb(thumb, normalized[lIdx]);
      }
    });
  }
}

function drawThumbImage(thumbCanvas, frameLayers) {
  const tCtx = thumbCanvas.getContext("2d");
  compositeFrame(helperCtx, frameLayers);
  tCtx.clearRect(0, 0, thumbCanvas.width, thumbCanvas.height);
  tCtx.drawImage(helperCanvas, 0, 0, thumbCanvas.width, thumbCanvas.height);
}

function scrollToActiveFrame() {
  if (!timelineStrip) return;
  const activeCard = timelineStrip.querySelector(".frame-card.active");
  if (activeCard) {
    activeCard.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "center" });
  }
}

function loadFrame(index, rebuildStrip = false) {
  currentFrame = Math.min(Math.max(0, index), frames.length - 1);
  frames[currentFrame] = ensureFrameHasAllLayers(frames[currentFrame]);
  renderActiveLayerWorkCanvas(currentFrame, activeLayer);
  compositeFrame(ctx, frames[currentFrame]);

  onionCtx.clearRect(0, 0, onionCanvas.width, onionCanvas.height);
  if (onionEnabled && currentFrame > 0 && !playTimer) {
    compositeFrame(onionCtx, frames[currentFrame - 1]);
  }

  const frameIndicator = document.getElementById("frameIndicator");
  if (frameIndicator) {
    frameIndicator.textContent = `Frame ${currentFrame + 1} / ${frames.length}`;
  }

  if (rebuildStrip) {
    renderTimeline();
  } else {
    renderLayerBar();
    timelineStrip?.querySelectorAll(".frame-card").forEach((card, i) => {
      card.classList.toggle("active", i === currentFrame);
    });
    scrollToActiveFrame();
  }
}

// --- 3. Timeline & Tool Actions ---
function updatePenStabilizerUI() {
  if (penStabilizerControl) {
    penStabilizerControl.hidden = tool !== "pen";
  }
  if (penStabilizerValue && penStabilizerInput) {
    penStabilizerValue.textContent = `${Number(penStabilizerInput.value) || 0}%`;
  }
}

function setTool(selected) {
  tool = selected;
  document.getElementById("penBtn")?.classList.toggle("active", tool === "pen");
  document.getElementById("eraserBtn")?.classList.toggle("active", tool === "eraser");
  selectBtn?.classList.toggle("active", tool === "select");
  lassoBtn?.classList.toggle("active", tool === "lasso");
  updatePenStabilizerUI();
}

penStabilizerInput?.addEventListener("input", updatePenStabilizerUI);
updatePenStabilizerUI();

function addBlankFrame() {
  if (playTimer || activeProjectIsCommunity) return;
  commitSelection();
  saveCurrentFrame();
  recordHistory();
  frames.splice(currentFrame + 1, 0, createFrameLayers());
  loadFrame(currentFrame + 1, true);
  scheduleProjectSave();
}

const penBtn = document.getElementById("penBtn");
if (penBtn) {
  penBtn.onclick = () => {
    commitSelection();
    setTool("pen");
  };
}

const eraserBtn = document.getElementById("eraserBtn");
if (eraserBtn) {
  eraserBtn.onclick = () => {
    commitSelection();
    setTool("eraser");
  };
}

const onionBtn = document.getElementById("onionBtn");
if (onionBtn) {
  onionBtn.onclick = (e) => {
    onionEnabled = !onionEnabled;
    e.target.textContent = `Onion Skin: ${onionEnabled ? "ON" : "OFF"}`;
    e.target.classList.toggle("active", onionEnabled);
    loadFrame(currentFrame);
  };
}

const clearBtn = document.getElementById("clearBtn");
if (clearBtn) {
  clearBtn.onclick = () => {
    if (playTimer || activeProjectIsCommunity) return;
    commitSelection();
    saveCurrentFrame();
    recordHistory();
    frames[currentFrame] = ensureFrameHasAllLayers(frames[currentFrame]);
    frames[currentFrame][activeLayer] = blankImageData();
    renderActiveLayerWorkCanvas(currentFrame, activeLayer);
    compositeFrame(ctx, frames[currentFrame]);
    saveCurrentFrame();
    updateSingleThumbnail(currentFrame);
  };
}

const prevBtn = document.getElementById("prevBtn");
if (prevBtn) {
  prevBtn.onclick = () => {
    if (currentFrame > 0) {
      commitSelection();
      saveCurrentFrame();
      loadFrame(currentFrame - 1);
    }
  };
}

const nextBtn = document.getElementById("nextBtn");
if (nextBtn) {
  nextBtn.onclick = () => {
    if (currentFrame < frames.length - 1) {
      commitSelection();
      saveCurrentFrame();
      loadFrame(currentFrame + 1);
    }
  };
}

const dupFrameBtn = document.getElementById("dupFrameBtn");
if (dupFrameBtn) {
  dupFrameBtn.onclick = () => {
    if (playTimer || activeProjectIsCommunity) return;
    commitSelection();
    saveCurrentFrame();
    recordHistory();
    const copy = ensureFrameHasAllLayers(frames[currentFrame]).map((imgData) => cloneImageData(imgData));
    frames.splice(currentFrame + 1, 0, copy);
    loadFrame(currentFrame + 1, true);
    scheduleProjectSave();
  };
}

const delFrameBtn = document.getElementById("delFrameBtn");
if (delFrameBtn) {
  delFrameBtn.onclick = () => {
    if (playTimer || frames.length === 1 || activeProjectIsCommunity) return;
    commitSelection();
    saveCurrentFrame();
    recordHistory();
    frames.splice(currentFrame, 1);
    loadFrame(Math.max(0, currentFrame - 1), true);
    scheduleProjectSave();
  };
}

// --- 4. Playback Loop ---
const playBtn = document.getElementById("playBtn");
if (playBtn) {
  playBtn.onclick = (e) => {
    if (playTimer) {
      clearInterval(playTimer);
      playTimer = null;
      bgAudio?.pause();
      e.target.textContent = "Play";
      loadFrame(currentFrame);
      updateHistoryButtons();
    } else {
      commitSelection();
      saveCurrentFrame();
      onionCtx.clearRect(0, 0, onionCanvas.width, onionCanvas.height);
      e.target.textContent = "Stop";
      if (bgAudio?.src) {
        if (bgAudio.ended) bgAudio.currentTime = 0;
        bgAudio.play().catch(() => {});
      }
      const fps = Math.max(1, Number(document.getElementById("fpsInput")?.value) || 12);
      playTimer = setInterval(() => {
        loadFrame((currentFrame + 1) % frames.length);
      }, 1000 / fps);
      updateHistoryButtons();
    }
  };
}

renderTimeline();
updateHistoryButtons();

// --- 5. Brush Cursor Ring ---
function updateBrushCursor(e) {
  if (!brushCursor || !brushSizeInput) return;
  if (playTimer || activeProjectIsCommunity) {
    brushCursor.hidden = true;
    return;
  }

  const rect = drawCanvas.getBoundingClientRect();
  const scale = rect.width / drawCanvas.width;
  const isToolSelection = tool === "select" || tool === "lasso";
  const diameter = isToolSelection ? 18 : Math.max(2, Number(brushSizeInput.value) * scale);

  brushCursor.style.width = `${diameter}px`;
  brushCursor.style.height = `${diameter}px`;

  if (e) {
    brushCursor.style.left = `${e.clientX - rect.left}px`;
    brushCursor.style.top = `${e.clientY - rect.top}px`;
  }

  brushCursor.style.backgroundColor =
    tool === "eraser" ? "rgba(255, 255, 255, 0.35)" : "transparent";

  brushCursor.hidden = false;
}

drawCanvas.addEventListener("pointerenter", updateBrushCursor);
drawCanvas.addEventListener("pointermove", updateBrushCursor);
drawCanvas.addEventListener("pointerleave", () => {
  if (brushCursor && !activeProjectIsCommunity) updateBrushCursor();
});

brushSizeInput?.addEventListener("input", () => {
  updateBrushCursor();
});

drawCanvas.addEventListener("wheel", (e) => {
  if (!brushSizeInput) return;
  e.preventDefault();
  const step = e.deltaY < 0 ? 1 : -1;
  brushSizeInput.value = Math.min(30, Math.max(1, Number(brushSizeInput.value) + step));
  updateBrushCursor(e);
}, { passive: false });

// --- 6. Export Animation ---
const FFMPEG_VERSION = "0.12.10";
const FFMPEG_UTIL_VERSION = "0.12.2";
const FFMPEG_CORE_VERSION = "0.12.10";
const FFMPEG_CDN = "https://cdn.jsdelivr.net/npm";

const exportFormats = {
  webm: { extension: "webm", mimeType: "video/webm", muxer: "webm" },
  mp4: { extension: "mp4", mimeType: "video/mp4", muxer: "mp4" },
  gif: { extension: "gif", mimeType: "image/gif", muxer: "gif" },
  mov: { extension: "mov", mimeType: "video/quicktime", muxer: "mov" },
  mkv: { extension: "mkv", mimeType: "video/x-matroska", muxer: "matroska" },
  avi: { extension: "avi", mimeType: "video/x-msvideo", muxer: "avi" }
};

let ffmpegInstance = null;
let ffmpegLoadPromise = null;
let isExporting = false;

async function getFFmpeg() {
  if (ffmpegInstance) return ffmpegInstance;
  if (!ffmpegLoadPromise) {
    ffmpegLoadPromise = (async () => {
      const [{ FFmpeg }, { toBlobURL }] = await Promise.all([
        import(`${FFMPEG_CDN}/@ffmpeg/ffmpeg@${FFMPEG_VERSION}/dist/esm/index.js`),
        import(`${FFMPEG_CDN}/@ffmpeg/util@${FFMPEG_UTIL_VERSION}/dist/esm/index.js`)
      ]);
      const ffmpeg = new FFmpeg();
      const ffmpegBaseURL = `${FFMPEG_CDN}/@ffmpeg/ffmpeg@${FFMPEG_VERSION}/dist/esm`;
      const coreURL = `${FFMPEG_CDN}/@ffmpeg/core@${FFMPEG_CORE_VERSION}/dist/umd`;
      const classWorkerURL = URL.createObjectURL(new Blob([
        `import "${ffmpegBaseURL}/worker.js";`
      ], { type: "text/javascript" }));
      try {
        await ffmpeg.load({
          classWorkerURL,
          coreURL: await toBlobURL(`${coreURL}/ffmpeg-core.js`, "text/javascript"),
          wasmURL: await toBlobURL(`${coreURL}/ffmpeg-core.wasm`, "application/wasm")
        });
      } catch (error) {
        ffmpeg.terminate();
        throw error;
      } finally {
        URL.revokeObjectURL(classWorkerURL);
      }
      ffmpeg.on("progress", ({ progress }) => {
        if (isExporting && Number.isFinite(progress) && exportStatus) {
          exportStatus.textContent = `Encoding... ${Math.round(Math.min(1, progress) * 100)}%`;
        }
      });
      return ffmpeg;
    })();
  }

  try {
    ffmpegInstance = await ffmpegLoadPromise;
    return ffmpegInstance;
  } catch (error) {
    ffmpegLoadPromise = null;
    throw error;
  }
}

function canvasToPngBytes(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(async (blob) => {
      if (!blob) {
        reject(new Error("Could not encode an animation frame."));
        return;
      }
      try {
        resolve(new Uint8Array(await blob.arrayBuffer()));
      } catch (error) {
        reject(error);
      }
    }, "image/png");
  });
}

function getExportDimensions(resolution) {
  const maxWidth = resolution === "source" ? drawCanvas.width : Number(resolution);
  const scale = Math.min(1, maxWidth / drawCanvas.width);
  return {
    width: Math.max(2, Math.floor(drawCanvas.width * scale / 2) * 2),
    height: Math.max(2, Math.floor(drawCanvas.height * scale / 2) * 2)
  };
}

function renderExportFrame(targetCtx, frameLayers, width, height) {
  targetCtx.fillStyle = "#ffffff";
  targetCtx.fillRect(0, 0, width, height);
  compositeFrame(helperCtx, frameLayers);
  targetCtx.drawImage(helperCanvas, 0, 0, width, height);
}

async function encodeAnimationWithFFmpeg(ffmpeg, format, dimensions, fps) {
  const jobId = Date.now().toString(36);
  const filesToClean = [];
  const exportCanvas = document.createElement("canvas");
  exportCanvas.width = dimensions.width;
  exportCanvas.height = dimensions.height;
  const exportCtx = exportCanvas.getContext("2d");
  const framePattern = `frame-${jobId}-%06d.png`;
  const outputPath = `animation-${jobId}.${format.extension}`;

  try {
    for (let index = 0; index < frames.length; index++) {
      if (exportStatus) exportStatus.textContent = `Preparing frames ${index + 1}/${frames.length}...`;
      renderExportFrame(exportCtx, frames[index], exportCanvas.width, exportCanvas.height);

      const framePath = `frame-${jobId}-${String(index).padStart(6, "0")}.png`;
      await ffmpeg.writeFile(framePath, await canvasToPngBytes(exportCanvas));
      filesToClean.push(framePath);
    }

    const args = [
      "-framerate", String(fps),
      "-start_number", "0",
      "-i", framePattern,
      "-frames:v", String(frames.length)
    ];

    if (format.extension === "gif") {
      args.push(
        "-filter_complex", "[0:v]split[s0][s1];[s0]palettegen[p];[s1][p]paletteuse",
        "-loop", "0",
        "-f", format.muxer,
        outputPath
      );
    } else {
      const codecArguments = format.extension === "webm"
        ? ["-c:v", "libvpx-vp9", "-deadline", "realtime", "-cpu-used", "8", "-b:v", "0", "-crf", "32"]
        : format.extension === "avi"
          ? ["-c:v", "mpeg4", "-q:v", "5"]
          : ["-c:v", "libx264", "-preset", "ultrafast", "-crf", "23"];
      args.push("-pix_fmt", "yuv420p", ...codecArguments, "-f", format.muxer, outputPath);
    }

    filesToClean.push(outputPath);
    if (exportStatus) exportStatus.textContent = "Encoding animation...";
    const exitCode = await ffmpeg.exec(args);
    if (exitCode !== 0) throw new Error(`Encoder exited with code ${exitCode}.`);

    const output = await ffmpeg.readFile(outputPath);
    if (!(output instanceof Uint8Array)) throw new Error("The encoder returned an invalid file.");
    return { blob: new Blob([output], { type: format.mimeType }), extension: format.extension, mimeType: format.mimeType };
  } finally {
    for (const path of filesToClean) {
      try {
        await ffmpeg.deleteFile(path);
      } catch (error) {
        console.warn(`Could not remove temporary encoder file ${path}.`, error);
      }
    }
  }
}

function pickSupportedRecorderMime(preferredExt) {
  if (typeof MediaRecorder === "undefined") return null;
  const candidates = preferredExt === "mp4"
    ? ["video/mp4;codecs=avc1", "video/mp4", "video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"]
    : ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm", "video/mp4"];
  for (const mime of candidates) {
    if (typeof MediaRecorder.isTypeSupported === "function" && MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return "";
}

async function encodeAnimationFallback(format, dimensions, fps) {
  const exportCanvas = document.createElement("canvas");
  exportCanvas.width = dimensions.width;
  exportCanvas.height = dimensions.height;
  const exportCtx = exportCanvas.getContext("2d");

  const mimeType = pickSupportedRecorderMime(format.extension);
  if (typeof exportCanvas.captureStream === "function" && mimeType !== null) {
    if (exportStatus) exportStatus.textContent = "Recording animation in browser...";
    const stream = exportCanvas.captureStream(fps);
    const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
    const chunks = [];

    const blob = await new Promise((resolve, reject) => {
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunks.push(e.data);
      };
      recorder.onerror = () => reject(new Error("Browser recording failed."));
      recorder.onstop = () => {
        const finalMime = recorder.mimeType || mimeType || "video/webm";
        resolve(new Blob(chunks, { type: finalMime }));
      };

      recorder.start();
      const frameIntervalMs = 1000 / fps;
      let idx = 0;

      const drawNext = () => {
        if (idx >= frames.length) {
          setTimeout(() => recorder.stop(), Math.max(50, frameIntervalMs));
          return;
        }
        if (exportStatus) exportStatus.textContent = `Rendering frame ${idx + 1}/${frames.length}...`;
        renderExportFrame(exportCtx, frames[idx], exportCanvas.width, exportCanvas.height);
        idx++;
        setTimeout(drawNext, frameIntervalMs);
      };

      drawNext();
    });

    const outExt = (recorder.mimeType || mimeType || "").includes("mp4") ? "mp4" : "webm";
    return { blob, extension: outExt, mimeType: blob.type || "video/webm" };
  }

  if (exportStatus) exportStatus.textContent = "Video encoder unavailable; exporting frame 1 as PNG...";
  renderExportFrame(exportCtx, frames[0], exportCanvas.width, exportCanvas.height);
  const pngBlob = await new Promise((resolve, reject) => {
    exportCanvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not export PNG."))), "image/png");
  });
  return { blob: pngBlob, extension: "png", mimeType: "image/png" };
}

async function encodeAnimation(format, dimensions, fps) {
  try {
    if (exportStatus) exportStatus.textContent = "Loading encoder (about 35 MB on the first export)...";
    const ffmpeg = await getFFmpeg();
    return await encodeAnimationWithFFmpeg(ffmpeg, format, dimensions, fps);
  } catch (ffmpegError) {
    console.warn("FFmpeg core unavailable, falling back to browser recorder:", ffmpegError);
    return await encodeAnimationFallback(format, dimensions, fps);
  }
}

exportBtn?.addEventListener("click", () => {
  if (playTimer || isExporting || !exportDialog) return;
  commitSelection();
  saveCurrentFrame();
  if (exportStatus) {
    exportStatus.textContent = "";
    delete exportStatus.dataset.error;
  }
  exportDialog.showModal();
});

cancelExportBtn?.addEventListener("click", () => {
  if (!isExporting && exportDialog) exportDialog.close();
});

exportDialog?.addEventListener("cancel", (event) => {
  if (isExporting) event.preventDefault();
});

confirmExportBtn?.addEventListener("click", async () => {
  if (isExporting || frames.length === 0 || !exportFormatInput || !exportResolutionInput) return;

  const format = exportFormats[exportFormatInput.value];
  if (!format) {
    if (exportStatus) {
      exportStatus.textContent = "Choose a supported file type.";
      exportStatus.dataset.error = "true";
    }
    return;
  }

  isExporting = true;
  confirmExportBtn.disabled = true;
  if (cancelExportBtn) cancelExportBtn.disabled = true;
  exportFormatInput.disabled = true;
  exportResolutionInput.disabled = true;
  if (exportStatus) {
    exportStatus.textContent = "Choose where to save the animation...";
    delete exportStatus.dataset.error;
  }

  try {
    let fileHandle = null;
    if (typeof window.showSaveFilePicker === "function") {
      try {
        fileHandle = await window.showSaveFilePicker({
          suggestedName: `animation.${format.extension}`,
          types: [{
            description: `${format.extension.toUpperCase()} Animation`,
            accept: { [format.mimeType]: [`.${format.extension}`] }
          }]
        });
      } catch (error) {
        if (error.name === "AbortError") {
          if (exportStatus) exportStatus.textContent = "Export cancelled.";
          return;
        }
        throw error;
      }
    }

    const dimensions = getExportDimensions(exportResolutionInput.value);
    const fps = Math.min(60, Math.max(1, Number(document.getElementById("fpsInput")?.value) || 12));
    const exported = await encodeAnimation(format, dimensions, fps);

    if (fileHandle) {
      const writable = await fileHandle.createWritable();
      await writable.write(exported.blob);
      await writable.close();
    } else {
      const url = URL.createObjectURL(exported.blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `animation.${exported.extension}`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    if (exportStatus) {
      exportStatus.textContent =
        `Saved ${exported.extension.toUpperCase()} at ${dimensions.width} x ${dimensions.height}.`;
    }
  } catch (error) {
    console.error("Animation export error:", error);
    const message = error instanceof Error
      ? error.message
      : (typeof error === "string" ? error : (error && error.message) || JSON.stringify(error) || "Unknown error");
    if (exportStatus) {
      exportStatus.textContent = `Export failed: ${message}`;
      exportStatus.dataset.error = "true";
    }
  } finally {
    isExporting = false;
    confirmExportBtn.disabled = false;
    if (cancelExportBtn) cancelExportBtn.disabled = false;
    exportFormatInput.disabled = false;
    exportResolutionInput.disabled = false;
  }
});

// --- 7. Project Import / Export & Audio ---
function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error || new Error("Unable to read project audio."));
    reader.readAsDataURL(blob);
  });
}

function imageDataToDataUrl(imageData) {
  helperCtx.putImageData(imageData, 0, 0);
  return helperCanvas.toDataURL("image/png");
}

function frameLayersToDataUrl(frameLayers) {
  compositeFrame(helperCtx, frameLayers);
  return helperCanvas.toDataURL("image/png");
}

async function createProjectFile() {
  const projectFrames = frames.map((frameLayers) => frameLayersToDataUrl(frameLayers));
  const serializedLayers = frames.map((frameLayers) =>
    ensureFrameHasAllLayers(frameLayers).map((imgData) => imageDataToDataUrl(imgData))
  );
  const audio = bgAudio.src
    ? {
        name: bgAudioFileName,
        data: await blobToDataUrl(await fetch(bgAudio.src).then((response) => {
          if (!response.ok) throw new Error("Unable to read the project's audio.");
          return response.blob();
        }))
      }
    : null;

  return new Blob([JSON.stringify({
    format: "astroproj",
    version: 1,
    width: drawCanvas.width,
    height: drawCanvas.height,
    fps: Number(document.getElementById("fpsInput")?.value) || 12,
    layers: cloneLayers(layers),
    layerFrames: serializedLayers,
    frames: projectFrames,
    audio
  })], { type: "application/json" });
}

exportProjectBtn?.addEventListener("click", async () => {
  if (playTimer) return;

  commitSelection();
  saveCurrentFrame();

  try {
    let fileHandle = null;
    if (typeof window.showSaveFilePicker === "function") {
      try {
        fileHandle = await window.showSaveFilePicker({
          suggestedName: "animation.astroproj",
          types: [{
            description: "Astroping Project",
            accept: { "application/json": [".astroproj"] }
          }]
        });
      } catch (error) {
        if (error.name === "AbortError") return;
        throw error;
      }
    }

    const projectFile = await createProjectFile();
    if (fileHandle) {
      const writable = await fileHandle.createWritable();
      await writable.write(projectFile);
      await writable.close();
    } else {
      const url = URL.createObjectURL(projectFile);
      const link = document.createElement("a");
      link.href = url;
      link.download = "animation.astroproj";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  } catch (error) {
    alert(`Could not export project: ${error.message}`);
  }
});

function decodeProjectAudio(audio) {
  if (audio === null || audio === undefined) return null;
  if (!audio || typeof audio.data !== "string") return null;
  const match = /^data:([^;,]+);base64,([A-Za-z0-9+/=\s]+)$/.exec(audio.data);
  if (!match) return null;
  try {
    const mimeType = match[1] || "audio/mpeg";
    const binary = atob(match[2].replace(/\s+/g, ""));
    const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
    const safeName = typeof audio.name === "string" && audio.name.trim() ? audio.name : "audio";
    return new File([bytes], safeName, { type: mimeType });
  } catch {
    return null;
  }
}

async function decodeProjectFrame(dataUrl) {
  if (typeof dataUrl !== "string" || !dataUrl.startsWith("data:image/")) {
    return blankImageData();
  }

  try {
    const image = new Image();
    image.src = dataUrl;
    await image.decode();

    const frameCanvas = document.createElement("canvas");
    frameCanvas.width = drawCanvas.width;
    frameCanvas.height = drawCanvas.height;
    const frameCtx = frameCanvas.getContext("2d", { willReadFrequently: true });
    frameCtx.drawImage(image, 0, 0, drawCanvas.width, drawCanvas.height);
    return frameCtx.getImageData(0, 0, drawCanvas.width, drawCanvas.height);
  } catch {
    return blankImageData();
  }
}

async function parseProjectFile(file) {
  const rawText = typeof file === "string" ? file : await file.text();
  const project = JSON.parse(rawText);
  if (!project || typeof project !== "object") {
    throw new Error("This project file could not be read.");
  }
  if (project.format && project.format !== "astroproj") {
    throw new Error("This is not a supported .astroproj file.");
  }

  const rawFps = Number(project.fps);
  const fps = Number.isFinite(rawFps) && rawFps >= 1 && rawFps <= 60 ? rawFps : 12;

  const rawFrames = Array.isArray(project.frames) && project.frames.length > 0
    ? project.frames
    : [blankImageData()];

  const audioFile = decodeProjectAudio(project.audio);
  const parsedLayers = cloneLayers(project.layers);

  let loadedFrames;
  if (Array.isArray(project.layerFrames) && project.layerFrames.length === rawFrames.length) {
    loadedFrames = await Promise.all(
      project.layerFrames.map(async (layerUrls) => {
        const imgs = await Promise.all(
          (Array.isArray(layerUrls) ? layerUrls : []).map(decodeProjectFrame)
        );
        while (imgs.length < parsedLayers.length) {
          imgs.push(blankImageData());
        }
        return imgs.slice(0, parsedLayers.length);
      })
    );
  } else {
    const flatFrames = await Promise.all(rawFrames.map(decodeProjectFrame));
    loadedFrames = flatFrames.map((imgData) => {
      const frameLayers = parsedLayers.map(() => blankImageData());
      frameLayers[0] = imgData;
      return frameLayers;
    });
  }

  return { fps, layers: parsedLayers, frames: loadedFrames, audioFile };
}

const importMenuDialog = document.getElementById("importMenuDialog");
const closeImportMenuBtn = document.getElementById("closeImportMenuBtn");
const importProjectChoiceBtn = document.getElementById("importProjectChoiceBtn");
const importImageChoiceBtn = document.getElementById("importImageChoiceBtn");
const imageImportInput = document.getElementById("imageImportInput");

importProjectBtn?.addEventListener("click", () => {
  if (playTimer || activeProjectIsCommunity) return;
  if (importMenuDialog) {
    importMenuDialog.showModal();
  } else if (projectInput) {
    projectInput.click();
  }
});

closeImportMenuBtn?.addEventListener("click", () => {
  importMenuDialog?.close();
});

importProjectChoiceBtn?.addEventListener("click", () => {
  importMenuDialog?.close();
  if (!playTimer && projectInput) projectInput.click();
});

importImageChoiceBtn?.addEventListener("click", () => {
  importMenuDialog?.close();
  if (!playTimer && !activeProjectIsCommunity && imageImportInput) imageImportInput.click();
});

imageImportInput?.addEventListener("change", async () => {
  const file = imageImportInput.files?.[0];
  imageImportInput.value = "";
  if (!file || playTimer || activeProjectIsCommunity) return;

  try {
    const objectUrl = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = objectUrl;
      await img.decode();

      commitSelection();
      recordHistory();
      renderActiveLayerWorkCanvas(currentFrame, activeLayer);

      // Fit image inside the canvas while preserving aspect ratio
      const scale = Math.min(1, drawCanvas.width / img.naturalWidth, drawCanvas.height / img.naturalHeight);
      const drawW = Math.round(img.naturalWidth * scale);
      const drawH = Math.round(img.naturalHeight * scale);
      const drawX = Math.round((drawCanvas.width - drawW) / 2);
      const drawY = Math.round((drawCanvas.height - drawH) / 2);

      // Place imported image as a floating, free-transformable selection on the active layer
      floatCanvas.width = drawW;
      floatCanvas.height = drawH;
      floatCtx.clearRect(0, 0, drawW, drawH);
      floatCtx.drawImage(img, 0, 0, drawW, drawH);

      baseImageData = layerWorkCtx.getImageData(0, 0, layerWorkCanvas.width, layerWorkCanvas.height);
      layerWorkCtx.save();
      layerWorkCtx.globalCompositeOperation = "source-over";
      layerWorkCtx.drawImage(floatCanvas, drawX, drawY, drawW, drawH);
      layerWorkCtx.restore();
      compositeActiveCanvasWithWork(currentFrame);

      selectionMode = "box";
      setTool("select");
      selRect = { x: drawX, y: drawY, w: drawW, h: drawH };
      updateBoxUI();
      if (selectionBox) {
        selectionBox.hidden = false;
        selectionBox.classList.add("ready-to-move");
      }
      selState = "selected";
      selectionHistoryRecorded = true;
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  } catch (error) {
    alert(`Could not import image: ${error.message}`);
  }
});

projectInput?.addEventListener("change", async () => {
  const file = projectInput.files[0];
  projectInput.value = "";
  if (!file) return;

  try {
    const project = await parseProjectFile(file);
    commitSelection();
    saveCurrentFrame();
    layers = cloneLayers(project.layers);
    activeLayer = 0;
    frames = project.frames;
    currentFrame = 0;
    clearHistory();
    const fpsInput = document.getElementById("fpsInput");
    if (fpsInput) fpsInput.value = project.fps;
    loadFrame(0, true);

    if (project.audioFile) {
      await loadAudioFile(project.audioFile);
    } else {
      clearAudioFile();
    }
    scheduleProjectSave();
  } catch (error) {
    alert(`Could not import project: ${error.message}`);
  }
});

audioUploadBtn?.addEventListener("click", () => audioInput?.click());

bgAudio.addEventListener("ended", () => {
  if (!playTimer) return;
  clearInterval(playTimer);
  playTimer = null;
  const playBtnEl = document.getElementById("playBtn");
  if (playBtnEl) playBtnEl.textContent = "Play";
  drawWaveform(1);
  updateHistoryButtons();
});

async function loadAudioFile(file) {
  bgAudio.pause();
  if (bgAudioUrl) URL.revokeObjectURL(bgAudioUrl);
  bgAudioUrl = URL.createObjectURL(file);
  bgAudio.currentTime = 0;
  bgAudio.src = bgAudioUrl;
  bgAudioFileName = file.name;
  if (audioFileName) audioFileName.textContent = file.name;
  decodedAudioBuffer = null;
  wavePeaks = [];
  drawWaveform(0);

  try {
    const arrayBuffer = await file.arrayBuffer();
    const tempCtx = new (window.AudioContext || window.webkitAudioContext)();
    let audioBuffer;
    try {
      audioBuffer = await tempCtx.decodeAudioData(arrayBuffer);
    } finally {
      await tempCtx.close();
    }
    decodedAudioBuffer = audioBuffer;
    extractPeaks(audioBuffer);
    drawWaveform(0);
  } catch (error) {
    wavePeaks = [];
    drawWaveform(0);
    if (audioFileName) audioFileName.textContent = `${file.name} (could not decode)`;
  }
  scheduleProjectSave();
}

function clearAudioFile() {
  bgAudio.pause();
  if (bgAudioUrl) URL.revokeObjectURL(bgAudioUrl);
  bgAudioUrl = null;
  bgAudio.removeAttribute("src");
  bgAudio.load();
  bgAudioFileName = null;
  decodedAudioBuffer = null;
  wavePeaks = [];
  if (audioFileName) audioFileName.textContent = "No audio";
  drawWaveform(0);
  scheduleProjectSave();
}

audioInput?.addEventListener("change", async (e) => {
  const file = e.target.files[0];
  if (file) await loadAudioFile(file);
});

function extractPeaks(audioBuffer) {
  waveCanvas.width = Math.max(160, waveCanvas.clientWidth || 720);

  const channelData = audioBuffer.getChannelData(0);
  const totalBars = Math.floor(waveCanvas.width / 3);
  const samplesPerBar = Math.floor(channelData.length / totalBars);

  wavePeaks = [];
  for (let i = 0; i < totalBars; i++) {
    let max = 0;
    const start = i * samplesPerBar;
    for (let j = 0; j < samplesPerBar; j++) {
      const val = Math.abs(channelData[start + j] || 0);
      if (val > max) max = val;
    }
    wavePeaks.push(max);
  }
}

function drawWaveform(progress = 0) {
  const width = waveCanvas.width;
  const height = waveCanvas.height;
  waveCtx.clearRect(0, 0, width, height);

  if (wavePeaks.length === 0) return;

  const textColor = getComputedStyle(document.documentElement)
    .getPropertyValue("--text-color")
    .trim() || "#3b82f6";

  const centerY = height / 2;

  wavePeaks.forEach((peak, i) => {
    const x = i * 3;
    const barProgress = i / wavePeaks.length;
    const barHeight = Math.max(2, peak * (height - 8));

    waveCtx.globalAlpha = barProgress <= progress ? 1.0 : 0.35;
    waveCtx.fillStyle = textColor;
    waveCtx.fillRect(x, centerY - barHeight / 2, 2, barHeight);
  });

  waveCtx.globalAlpha = 1.0;
  waveCtx.fillStyle = "#ef4444";
  waveCtx.fillRect(progress * width, 0, 2, height);
}

function updateWaveformPlayhead() {
  if (bgAudio.duration && !bgAudio.paused) {
    drawWaveform(bgAudio.currentTime / bgAudio.duration);
  }
  requestAnimationFrame(updateWaveformPlayhead);
}
updateWaveformPlayhead();

waveCanvas.addEventListener("click", (e) => {
  if (!bgAudio.duration) return;
  const rect = waveCanvas.getBoundingClientRect();
  const clickProgress = (e.clientX - rect.left) / rect.width;
  bgAudio.currentTime = clickProgress * bgAudio.duration;
  drawWaveform(clickProgress);
});

if ("ResizeObserver" in window) {
  new ResizeObserver(() => {
    if (!decodedAudioBuffer) return;
    extractPeaks(decodedAudioBuffer);
    const progress = bgAudio.duration ? bgAudio.currentTime / bgAudio.duration : 0;
    drawWaveform(progress);
  }).observe(waveCanvas);
}

// --- 8. Local Library & Community Gallery ---
function isCommunityDatabaseConfigured() {
  if (!communityDatabaseUrl || !communityDatabaseAnonKey) return false;
  try {
    return new URL(communityDatabaseUrl).protocol === "https:";
  } catch {
    return false;
  }
}

function communityDatabaseRequest(path, options = {}) {
  const headers = {
    apikey: communityDatabaseAnonKey,
    ...(communityDatabaseAnonKey.startsWith("eyJ")
      ? { Authorization: `Bearer ${communityDatabaseAnonKey}` }
      : {}),
    ...(options.headers || {})
  };
  return fetch(`${communityDatabaseUrl}/rest/v1/${path}`, {
    ...options,
    headers
  });
}

function openProjectDatabase() {
  if (!("indexedDB" in window)) {
    return Promise.reject(new Error("This browser does not support local project storage."));
  }
  if (projectDatabasePromise) return projectDatabasePromise;

  projectDatabasePromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(PROJECT_DATABASE, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(PROJECT_STORE)) {
        request.result.createObjectStore(PROJECT_STORE, { keyPath: "id" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("Could not open project storage."));
  }).catch((error) => {
    projectDatabasePromise = null;
    throw error;
  });

  return projectDatabasePromise;
}

function runProjectTransaction(mode, operation) {
  return openProjectDatabase().then((database) => new Promise((resolve, reject) => {
    const transaction = database.transaction(PROJECT_STORE, mode);
    let result;
    let settled = false;
    const fail = (error) => {
      if (settled) return;
      settled = true;
      reject(error || new Error("Could not access local project storage."));
    };

    try {
      const request = operation(transaction.objectStore(PROJECT_STORE));
      request.onsuccess = () => { result = request.result; };
      request.onerror = () => fail(request.error);
      transaction.oncomplete = () => {
        if (settled) return;
        settled = true;
        resolve(result);
      };
      transaction.onerror = () => fail(transaction.error);
      transaction.onabort = () => fail(transaction.error);
    } catch (error) {
      fail(error);
    }
  }));
}

function getStoredProjects() {
  return runProjectTransaction("readonly", (store) => store.getAll());
}

function getStoredProject(id) {
  return runProjectTransaction("readonly", (store) => store.get(id));
}

function putStoredProject(project) {
  return runProjectTransaction("readwrite", (store) => store.put(project));
}

function deleteStoredProject(id) {
  return runProjectTransaction("readwrite", (store) => store.delete(id));
}

function createProjectId() {
  return typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

function setHomeStatus(element, message, isError = false) {
  if (!element) return;
  element.textContent = message;
  element.dataset.error = String(isError);
}

function createProjectCard(project, { onOpen, isCommunity = false }) {
  const card = document.createElement("article");
  card.className = "project-card";

  const openButton = document.createElement("button");
  openButton.type = "button";
  openButton.className = "project-card-open";
  openButton.addEventListener("click", onOpen);

  const title = document.createElement("strong");
  title.textContent = project.title || project.name;
  const details = document.createElement("span");
  details.textContent = isCommunity
    ? `Watch · By ${project.author}${project.description ? ` · ${project.description}` : ""}`
    : `Updated ${new Date(project.updatedAt).toLocaleDateString()}`;
  openButton.append(title, details);
  card.appendChild(openButton);

  if (!isCommunity) {
    const actions = document.createElement("div");
    actions.className = "project-card-actions";
    const renameButton = document.createElement("button");
    renameButton.type = "button";
    renameButton.textContent = "Rename";
    renameButton.addEventListener("click", () => renameStoredProject(project));
    const deleteButton = document.createElement("button");
    deleteButton.type = "button";
    deleteButton.textContent = "Delete";
    deleteButton.addEventListener("click", () => removeStoredProject(project));
    actions.append(renameButton, deleteButton);
    card.appendChild(actions);
  }

  return card;
}

async function refreshLocalProjects() {
  try {
    const projects = (await getStoredProjects())
      .sort((left, right) => right.updatedAt - left.updatedAt);
    projectGrid?.replaceChildren(...projects.map((project) => createProjectCard(project, {
      onOpen: () => openStoredProject(project.id)
    })));
    const projectCount = document.getElementById("projectCount");
    if (projectCount) {
      projectCount.textContent = `${projects.length} ${projects.length === 1 ? "project" : "projects"}`;
    }
    setHomeStatus(libraryStatus, projects.length
      ? ""
      : "No projects yet. Create a new project or import an .astroproj file.");
  } catch (error) {
    setHomeStatus(libraryStatus, `Could not load projects: ${error.message}`, true);
  }
}

async function renameStoredProject(project) {
  const name = window.prompt("Rename project", project.name);
  if (name === null) return;
  const trimmedName = name.trim();
  if (!trimmedName) {
    setHomeStatus(libraryStatus, "Project names cannot be empty.", true);
    return;
  }

  try {
    await putStoredProject({ ...project, name: trimmedName, updatedAt: Date.now() });
    await refreshLocalProjects();
  } catch (error) {
    setHomeStatus(libraryStatus, `Could not rename project: ${error.message}`, true);
  }
}

async function removeStoredProject(project) {
  if (!window.confirm(`Delete "${project.name}" from this browser? This cannot be undone.`)) return;
  try {
    await deleteStoredProject(project.id);
    await refreshLocalProjects();
  } catch (error) {
    setHomeStatus(libraryStatus, `Could not delete project: ${error.message}`, true);
  }
}

function updateProjectTitle() {
  const activeTitle = document.getElementById("activeProjectTitle");
  if (activeTitle) activeTitle.textContent = activeProjectName;
  document.title = `${activeProjectName} - Astroping's Animation Thing`;
}

function showProjectEditor() {
  if (homeView) homeView.hidden = true;
  if (editorView) {
    editorView.hidden = false;
    editorView.classList.toggle("community-view", activeProjectIsCommunity);
  }
  const renameBtn = document.getElementById("renameActiveProjectBtn");
  if (renameBtn) renameBtn.hidden = activeProjectIsCommunity;
  drawCanvas.style.pointerEvents = activeProjectIsCommunity ? "none" : "";
  drawCanvas.style.cursor = activeProjectIsCommunity ? "default" : "none";
  if (projectSaveStatus) {
    projectSaveStatus.textContent = activeProjectIsCommunity
      ? "Community project · View only"
      : "Saved in this browser";
  }
  updateProjectTitle();
}

function stopPlaybackForNavigation() {
  if (!playTimer) return;
  clearInterval(playTimer);
  playTimer = null;
  bgAudio.pause();
  const playBtnEl = document.getElementById("playBtn");
  if (playBtnEl) playBtnEl.textContent = "Play";
  updateHistoryButtons();
}

async function loadProjectIntoEditor(project, id, name, isCommunityCopy = false) {
  stopPlaybackForNavigation();
  commitSelection();
  activeProjectId = id;
  activeProjectName = name;
  activeProjectIsCommunity = isCommunityCopy;
  layers = cloneLayers(project.layers);
  activeLayer = 0;
  frames = project.frames;
  currentFrame = 0;
  clearHistory();
  const fpsInput = document.getElementById("fpsInput");
  if (fpsInput) fpsInput.value = project.fps;
  loadFrame(0, true);

  if (project.audioFile) {
    await loadAudioFile(project.audioFile);
  } else {
    clearAudioFile();
  }

  if (projectSaveStatus) {
    projectSaveStatus.textContent = isCommunityCopy
      ? "Community project · View only"
      : "Saved in this browser";
  }
  showProjectEditor();
}

async function openStoredProject(id) {
  setHomeStatus(libraryStatus, "Opening project...");
  try {
    const record = await getStoredProject(id);
    if (!record) throw new Error("This project no longer exists in local storage.");
    const payload = typeof record.data === "string"
      ? record.data
      : (record.data instanceof Blob ? await record.data.text() : JSON.stringify(record.data));
    const projectName = record.name || record.title || "Untitled project";
    const file = new File([payload], `${projectName}.astroproj`, { type: "application/json" });
    const project = await parseProjectFile(file);
    await loadProjectIntoEditor(project, record.id, projectName);
    setHomeStatus(libraryStatus, "");
  } catch (error) {
    setHomeStatus(libraryStatus, `Could not open project: ${error.message}`, true);
  }
}

async function persistActiveProject() {
  if (activeProjectIsCommunity || !activeProjectId) return;
  if (projectPersistPromise) {
    saveRequestedDuringPersist = true;
    return projectPersistPromise;
  }

  if (projectSaveTimer !== null) {
    clearTimeout(projectSaveTimer);
    projectSaveTimer = null;
  }

  projectPersistPromise = (async () => {
    do {
      saveRequestedDuringPersist = false;
      isPersistingProject = true;
      if (projectSaveStatus) projectSaveStatus.textContent = "Saving...";
      const projectId = activeProjectId;
      const projectName = activeProjectName;
      try {
        suppressProjectAutosave = true;
        try {
          commitSelection();
          saveCurrentFrame();
        } finally {
          suppressProjectAutosave = false;
        }

        const data = await (await createProjectFile()).text();
        await putStoredProject({
          id: projectId,
          name: projectName,
          data,
          updatedAt: Date.now()
        });
        if (activeProjectId === projectId && projectSaveStatus) {
          projectSaveStatus.textContent = "Saved in this browser";
        }
      } catch (error) {
        if (activeProjectId === projectId && projectSaveStatus) {
          projectSaveStatus.textContent = `Save failed: ${error.message}`;
        }
        throw error;
      } finally {
        isPersistingProject = false;
      }
    } while (saveRequestedDuringPersist && activeProjectId);
  })();

  try {
    await projectPersistPromise;
  } finally {
    projectPersistPromise = null;
  }
}

function scheduleProjectSave() {
  if (!activeProjectId || activeProjectIsCommunity || suppressProjectAutosave) return;
  if (isPersistingProject) {
    saveRequestedDuringPersist = true;
    return;
  }
  if (projectSaveTimer !== null) clearTimeout(projectSaveTimer);
  projectSaveTimer = setTimeout(() => {
    projectSaveTimer = null;
    persistActiveProject().catch((error) => {
      console.error("Could not save project.", error);
    });
  }, 800);
}

async function startNewProject(name = "Untitled project") {
  try {
    stopPlaybackForNavigation();
    commitSelection();
    activeProjectId = createProjectId();
    activeProjectName = name;
    activeProjectIsCommunity = false;
    layers = [{ name: "Layer 1", visible: true }];
    activeLayer = 0;
    frames = [createFrameLayers()];
    currentFrame = 0;
    clearHistory();
    const fpsInput = document.getElementById("fpsInput");
    if (fpsInput) fpsInput.value = "12";
    clearAudioFile();
    loadFrame(0, true);
    showProjectEditor();
    try {
      await persistActiveProject();
      await refreshLocalProjects();
    } catch (storageError) {
      if (projectSaveStatus) {
        projectSaveStatus.textContent = `Local save issue: ${storageError.message}`;
      }
    }
  } catch (error) {
    setHomeStatus(libraryStatus, `Could not create project: ${error.message}`, true);
  }
}

async function returnToProjects() {
  stopPlaybackForNavigation();
  try {
    if (!activeProjectIsCommunity) {
      await persistActiveProject();
    }
  } catch (error) {
    console.error("Could not save project before leaving.", error);
  }
  activeProjectId = null;
  activeProjectIsCommunity = false;
  editorView?.classList.remove("community-view");
  if (homeView) homeView.hidden = false;
  if (editorView) editorView.hidden = true;
  document.title = "Astroping's Animation Thing";
  await refreshLocalProjects();
}

async function importProjectToLibrary(file, name = file.name.replace(/\.astroproj$/i, "")) {
  const project = await parseProjectFile(file);
  const id = createProjectId();
  await loadProjectIntoEditor(project, id, name || "Imported project");
  try {
    await persistActiveProject();
    await refreshLocalProjects();
  } catch (storageError) {
    if (projectSaveStatus) {
      projectSaveStatus.textContent = `Local save issue: ${storageError.message}`;
    }
  }
}

async function loadCommunityProjects() {
  try {
    const response = await fetch(new URL(COMMUNITY_INDEX_URL, document.baseURI));
    if (!response.ok) throw new Error(`Gallery request failed (${response.status}).`);
    const entries = await response.json();
    if (!Array.isArray(entries)) throw new Error("The community project index is not a list.");

    const projects = entries.map((entry) => {
      if (!entry || typeof entry.file !== "string" ||
          !/^[a-zA-Z0-9][a-zA-Z0-9._-]*\.astroproj$/.test(entry.file) ||
          typeof entry.title !== "string" || typeof entry.author !== "string" ||
          (entry.description !== undefined && typeof entry.description !== "string")) {
        throw new Error("The community project index contains an invalid entry.");
      }
      return {
        file: entry.file,
        title: entry.title,
        author: entry.author,
        description: entry.description || ""
      };
    });

    if (isCommunityDatabaseConfigured()) {
      const databaseResponse = await communityDatabaseRequest(
        "community_projects?select=id,title,author,description,project&is_published=eq.true&order=created_at.desc&limit=100"
      );
      if (!databaseResponse.ok) {
        throw new Error(`Community database request failed (${databaseResponse.status}).`);
      }
      const databaseProjects = await databaseResponse.json();
      if (!Array.isArray(databaseProjects)) {
        throw new Error("The community database returned an invalid project list.");
      }
      projects.unshift(...databaseProjects.map((project) => {
        if (!project || typeof project.id !== "string" ||
            typeof project.title !== "string" || typeof project.author !== "string" ||
            typeof project.description !== "string" ||
            !project.project || typeof project.project !== "object" || Array.isArray(project.project)) {
          throw new Error("The community database contains an invalid project.");
        }
        return {
          id: project.id,
          title: project.title,
          author: project.author,
          description: project.description,
          project: project.project
        };
      }));
    }

    communityGrid?.replaceChildren(...projects.map((project) => createProjectCard(project, {
      isCommunity: true,
      onOpen: () => openCommunityProject(project)
    })));
    setHomeStatus(communityStatus, projects.length
      ? ""
      : isCommunityDatabaseConfigured()
        ? "No community projects yet. Submit one from the website."
        : "Community submissions are not configured yet. The site owner must connect a database first.");
  } catch (error) {
    setHomeStatus(communityStatus, `Could not load community projects: ${error.message}`, true);
  }
}

async function openCommunityProject(project) {
  setHomeStatus(communityStatus, `Opening "${project.title}"...`);
  try {
    let file;
    if (project.project) {
      file = new File([JSON.stringify(project.project)], `${project.id}.astroproj`, { type: "application/json" });
    } else {
      const url = new URL(`${COMMUNITY_PROJECTS_BASE_URL}${encodeURIComponent(project.file)}`, document.baseURI);
      const response = await fetch(url);
      if (!response.ok) throw new Error(`Project download failed (${response.status}).`);
      file = new File([await response.blob()], project.file, { type: "application/json" });
    }
    const parsedProject = await parseProjectFile(file);
    await loadProjectIntoEditor(parsedProject, createProjectId(), project.title, true);
  } catch (error) {
    setHomeStatus(communityStatus, `Could not open community project: ${error.message}`, true);
  }
}

function setSubmissionStatus(message, isError = false) {
  if (!submissionStatus) return;
  submissionStatus.textContent = message;
  submissionStatus.dataset.error = String(isError);
}

const openSubmissionBtn = document.getElementById("openSubmissionDialogBtn");
if (openSubmissionBtn) {
  openSubmissionBtn.disabled = !isCommunityDatabaseConfigured();
  openSubmissionBtn.addEventListener("click", () => {
    communitySubmissionForm?.reset();
    setSubmissionStatus("");
    communitySubmissionDialog?.showModal();
  });
}

document.getElementById("cancelSubmissionBtn")?.addEventListener("click", () => {
  communitySubmissionDialog?.close();
});

communitySubmissionForm?.addEventListener("submit", async (event) => {
  event.preventDefault();
  const file = document.getElementById("submissionFileInput")?.files?.[0];
  const title = document.getElementById("submissionTitleInput")?.value.trim() || "";
  const author = document.getElementById("submissionAuthorInput")?.value.trim() || "";
  const description = document.getElementById("submissionDescriptionInput")?.value.trim() || "";

  if (!isCommunityDatabaseConfigured()) {
    setSubmissionStatus("Website submissions are not configured yet.", true);
    return;
  }
  if (!file || file.size > COMMUNITY_PROJECT_MAX_BYTES) {
    setSubmissionStatus("Choose a project file smaller than 8 MB.", true);
    return;
  }
  if (!title || title.length > 80 || !author || author.length > 60 || description.length > 280) {
    setSubmissionStatus("Check the title, name, and description lengths.", true);
    return;
  }

  if (submitProjectBtn) submitProjectBtn.disabled = true;
  setSubmissionStatus("Validating and submitting your project...");
  try {
    await parseProjectFile(file);
    const project = JSON.parse(await file.text());
    const response = await communityDatabaseRequest("community_projects", {
      method: "POST",
      headers: { "Content-Type": "application/json", Prefer: "return=minimal" },
      body: JSON.stringify({ title, author, description, project })
    });
    if (!response.ok) {
      const errorDetails = (await response.text()).trim().slice(0, 500);
      throw new Error(
        `Submission failed (${response.status})${errorDetails ? `: ${errorDetails}` : "."}`
      );
    }
    communitySubmissionDialog?.close();
    setHomeStatus(communityStatus, "Submission received. It will appear in the gallery after review.");
  } catch (error) {
    setSubmissionStatus(`Could not submit project: ${error.message}`, true);
  } finally {
    if (submitProjectBtn) submitProjectBtn.disabled = false;
  }
});

document.getElementById("newProjectBtn")?.addEventListener("click", () => startNewProject());
document.getElementById("backToProjectsBtn")?.addEventListener("click", returnToProjects);
document.getElementById("renameActiveProjectBtn")?.addEventListener("click", async () => {
  const name = window.prompt("Rename project", activeProjectName);
  if (name === null) return;
  const trimmedName = name.trim();
  if (!trimmedName) {
    if (projectSaveStatus) projectSaveStatus.textContent = "Project names cannot be empty.";
    return;
  }
  activeProjectName = trimmedName;
  updateProjectTitle();
  try {
    await persistActiveProject();
    await refreshLocalProjects();
  } catch (error) {
    console.error("Could not rename project.", error);
  }
});

document.getElementById("importProjectHomeBtn")?.addEventListener("click", () => {
  document.getElementById("homeProjectInput")?.click();
});

document.getElementById("homeProjectInput")?.addEventListener("change", async (event) => {
  const file = event.target.files?.[0];
  event.target.value = "";
  if (!file) return;
  try {
    await importProjectToLibrary(file);
  } catch (error) {
    setHomeStatus(libraryStatus, `Could not import project: ${error.message}`, true);
  }
});

document.getElementById("fpsInput")?.addEventListener("change", scheduleProjectSave);

refreshLocalProjects();
loadCommunityProjects();
