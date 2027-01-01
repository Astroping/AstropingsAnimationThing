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
let baseImageData = null;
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
let wavePeaks = [];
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
  if (fontSelect) fontSelect.value = chosenKey;
  try {
    localStorage.setItem("appFont", chosenKey);
  } catch (_) {}
}

fontSelect?.addEventListener("change", () => applyFontFamily(fontSelect.value));
applyFontFamily(localStorage.getItem("appFont") || "Poppins");

themeBtn?.addEventListener("click", () => {
  isDark = !isDark;
  if (isDark) localStorage.setItem("theme", "dark-mode");
  else localStorage.removeItem("theme");
  setMode("mode1");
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
    requestAnimationFrame(() => settingsDiv.classList.add("is-open"));
  } else {
    settingsDiv.classList.remove("is-open");
    settingsHideTimeout = setTimeout(() => {
      settingsHideTimeout = null;
      if (!settingsDiv.classList.contains("is-open")) settingsDiv.hidden = true;
    }, 220);
  }
}

settingsBtn?.addEventListener("click", () => {
  if (!settingsDiv) return;
  const isCurrentlyOpen = !settingsDiv.hidden && settingsDiv.classList.contains("is-open");
  setSettingsOpen(!isCurrentlyOpen);
});

closeSettingsBtn?.addEventListener("click", () => setSettingsOpen(false));
mode1Btn?.addEventListener("click", () => setMode("mode1"));
mode2Btn?.addEventListener("click", () => setMode("mode2"));
bgColorPicker?.addEventListener("input", () => {
  if (currentMode === "mode2") applyColors(bgColorPicker.value, textColorPicker?.value || "#111111");
});
textColorPicker?.addEventListener("input", () => {
  if (currentMode === "mode2") applyColors(bgColorPicker?.value || "#ffffff", textColorPicker.value);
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

document.getElementById("undoBtn")?.addEventListener("click", () => restoreHistory(undoStack, redoStack));
document.getElementById("redoBtn")?.addEventListener("click", () => restoreHistory(redoStack, undoStack));

document.addEventListener("keydown", (event) => {
  if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
  if (event.target instanceof HTMLElement && (event.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName))) {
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

// --- 1. Drawing Logic ---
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
  const stabilizer = tool === "pen" ? Math.max(0, Math.min(100, Number(penStabilizerInput?.value) || 0)) : 0;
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
      if (tool === "pen") ropeTip = { x: raw.x, y: raw.y };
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
  frames[currentFrame][activeLayer] = layerWorkCtx.getImageData(0, 0, layerWorkCanvas.width, layerWorkCanvas.height);
  saveCurrentFrame();
  updateSingleThumbnail(currentFrame);
});

function renderSmoothStroke() {
  renderActiveLayerWorkCanvas(currentFrame, activeLayer);
  if (points.length >= 2) {
    let segmentStart = points[0];
    for (let i = 1; i < points.length - 1; i++) {
      const midpoint = { x: (points[i].x + points[i + 1].x) / 2, y: (points[i].y + points[i + 1].y) / 2 };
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

// --- Selection Tool (Box & Lasso) ---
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
  for (let i = 1; i < pointsList.length; i++) lassoCtx.lineTo(pointsList[i].x, pointsList[i].y);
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
    if (baseImageData) layerWorkCtx.putImageData(baseImageData, 0, 0);
    layerWorkCtx.drawImage(floatCanvas, selRect.x, selRect.y, selRect.w, selRect.h);
    layerWorkCtx.restore();

    frames[currentFrame] = ensureFrameHasAllLayers(frames[currentFrame]);
    frames[currentFrame][activeLayer] = layerWorkCtx.getImageData(0, 0, layerWorkCanvas.width, layerWorkCanvas.height);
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
    if (selectionMode === "lasso" && lassoPoints.length >= 3) clearLassoOverlay();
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
    if (baseImageData) layerWorkCtx.putImageData(baseImageData, 0, 0);
    layerWorkCtx.drawImage(floatCanvas, selRect.x, selRect.y, selRect.w, selRect.h);
    layerWorkCtx.restore();
    compositeActiveCanvasWithWork(currentFrame);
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
    if (baseImageData) layerWorkCtx.putImageData(baseImageData, 0, 0);
    layerWorkCtx.drawImage(floatCanvas, selRect.x, selRect.y, selRect.w, selRect.h);
    layerWorkCtx.restore();
    compositeActiveCanvasWithWork(currentFrame);
  }
});

window.addEventListener("pointerup", () => {
  if (tool !== "select" && tool !== "lasso") return;

  if (selState === "selecting") {
    if (selectionMode === "lasso") {
      if (lassoPoints.length < 3) { commitSelection(); return; }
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
      if (w < 3 || h < 3) { commitSelection(); return; }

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
      for (let i = 1; i < lassoPoints.length; i++) lassoMaskCtx.lineTo(lassoPoints[i].x, lassoPoints[i].y);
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

    if (selRect.w < 3 || selRect.h < 3) { commitSelection(); return; }
    renderActiveLayerWorkCanvas(currentFrame, activeLayer);
    floatCanvas.width = selRect.w;
    floatCanvas.height = selRect.h;
    floatCtx.putImageData(layerWorkCtx.getImageData(selRect.x, selRect.y, selRect.w, selRect.h), 0, 0);
    layerWorkCtx.clearRect(selRect.x, selRect.y, selRect.w, selRect.h);
    baseImageData = layerWorkCtx.getImageData(0, 0, layerWorkCanvas.width, layerWorkCanvas.height);
    layerWorkCtx.drawImage(floatCanvas, selRect.x, selRect.y);
    compositeActiveCanvasWithWork(currentFrame);
    selState = "selected";
    selectionBox?.classList.add("ready-to-move");
  } else if (selState === "moving" || selState === "resizing") {
    activeHandle = null;
    resizeStartRect = null;
    resizeStartPos = null;
    resizeStartLassoPoints = null;
    selState = "selected";
    frames[currentFrame] = ensureFrameHasAllLayers(frames[currentFrame]);
    frames[currentFrame][activeLayer] = layerWorkCtx.getImageData(0, 0, layerWorkCanvas.width, layerWorkCanvas.height);
    saveCurrentFrame();
    updateSingleThumbnail(currentFrame);
  }
});

// --- 2. Layers & Timeline ---
function addLayer(customName) {
  if (playTimer || activeProjectIsCommunity) return;
  commitSelection();
  saveCurrentFrame();
  recordHistory();
  layers.push({ name: customName || `Layer ${layers.length + 1}`, visible: true });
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
  if (input) { input.focus(); input.select(); }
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

function renderLayerBar() {
  if (!layerTimelineBar) return;
  layerTimelineBar.innerHTML = "";
  const grid = document.createElement("div");
  grid.className = "layer-frame-grid";
  const safeLayers = Array.isArray(layers) && layers.length > 0 ? layers : [{ name: "Layer 1", visible: true }];

  safeLayers.forEach((layer, layerIdx) => {
    const row = document.createElement("div");
    row.className = "layer-grid-row";

    const labelCard = document.createElement("div");
    labelCard.className = "layer-label-card" + (layerIdx === activeLayer ? " active" : "") + (layer.visible === false ? " hidden-layer" : "");

    if (renamingLayerIndex === layerIdx) {
      const renameInput = document.createElement("input");
      renameInput.type = "text";
      renameInput.className = "layer-rename-input";
      renameInput.dataset.layerIndex = String(layerIdx);
      renameInput.value = layer.name || `Layer ${layerIdx + 1}`;
      renameInput.maxLength = 32;
      renameInput.onkeydown = (e) => {
        e.stopPropagation();
        if (e.key === "Enter") { e.preventDefault(); finishRenameLayer(layerIdx, renameInput.value, true); }
        else if (e.key === "Escape") { e.preventDefault(); finishRenameLayer(layerIdx, renameInput.value, false); }
      };
      renameInput.onblur = () => finishRenameLayer(layerIdx, renameInput.value, true);
      labelCard.appendChild(renameInput);
    } else {
      const selectBtnChip = document.createElement("button");
      selectBtnChip.type = "button";
      selectBtnChip.className = "layer-label-select";
      selectBtnChip.textContent = (layer.name || `Layer ${layerIdx + 1}`).toLowerCase();
      selectBtnChip.onclick = () => selectLayer(layerIdx);
      selectBtnChip.ondblclick = (e) => { e.stopPropagation(); startRenameLayer(layerIdx); };
      labelCard.appendChild(selectBtnChip);
    }

    const renameBtn = document.createElement("button");
    renameBtn.type = "button";
    renameBtn.className = "layer-label-rename";
    renameBtn.innerHTML = '<i class="fa-solid fa-pen"></i>';
    renameBtn.disabled = Boolean(playTimer) || activeProjectIsCommunity;
    renameBtn.onclick = (e) => { e.stopPropagation(); startRenameLayer(layerIdx); };

    const visBtn = document.createElement("button");
    visBtn.type = "button";
    visBtn.className = "layer-label-vis";
    visBtn.innerHTML = layer.visible !== false ? '<i class="fa-solid fa-eye"></i>' : '<i class="fa-solid fa-eye-slash"></i>';
    visBtn.onclick = (e) => { e.stopPropagation(); toggleLayerVisibility(layerIdx); };

    labelCard.append(renameBtn, visBtn);
    row.appendChild(labelCard);

    frames.forEach((frameLayers, frameIdx) => {
      const normalized = ensureFrameHasAllLayers(frameLayers);
      const cell = document.createElement("button");
      cell.type = "button";
      cell.className = "layer-frame-cell" + (frameIdx === currentFrame ? " active-frame" : "") + (frameIdx === currentFrame && layerIdx === activeLayer ? " active-cell" : "");
      cell.dataset.frameIndex = String(frameIdx);
      cell.dataset.layerIndex = String(layerIdx);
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
  addLayerChipBtn.disabled = Boolean(playTimer) || activeProjectIsCommunity;
  addLayerChipBtn.onclick = () => addLayer();
  footerRow.appendChild(addLayerChipBtn);
  grid.appendChild(footerRow);
  layerTimelineBar.appendChild(grid);
}

function saveCurrentFrame() {
  if (!frames[currentFrame]) frames[currentFrame] = createFrameLayers();
  frames[currentFrame] = ensureFrameHasAllLayers(frames[currentFrame]);
  scheduleProjectSave();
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
    card.append(thumb, badge);
    card.onclick = () => {
      if (playTimer) return;
      commitSelection();
      saveCurrentFrame();
      loadFrame(index);
    };
    timelineStrip.appendChild(card);
  });
}

function updateSingleThumbnail(index) {
  if (timelineStrip) {
    const card = timelineStrip.querySelector(`.frame-card[data-index="${index}"]`);
    if (card) drawThumbImage(card.querySelector("canvas"), frames[index]);
  }
  if (layerTimelineBar && frames[index]) {
    const normalized = ensureFrameHasAllLayers(frames[index]);
    layerTimelineBar.querySelectorAll(`.layer-frame-cell[data-frame-index="${index}"]`).forEach((cell) => {
      const lIdx = Number(cell.dataset.layerIndex);
      const thumb = cell.querySelector("canvas");
      if (thumb && Number.isFinite(lIdx)) drawSingleLayerThumb(thumb, normalized[lIdx]);
    });
  }
}

function drawThumbImage(thumbCanvas, frameLayers) {
  const tCtx = thumbCanvas.getContext("2d");
  compositeFrame(helperCtx, frameLayers);
  tCtx.clearRect(0, 0, thumbCanvas.width, thumbCanvas.height);
  tCtx.drawImage(helperCanvas, 0, 0, thumbCanvas.width, thumbCanvas.height);
}

function loadFrame(index, rebuildStrip = false) {
  currentFrame = Math.min(Math.max(0, index), frames.length - 1);
  frames[currentFrame] = ensureFrameHasAllLayers(frames[currentFrame]);
  renderActiveLayerWorkCanvas(currentFrame, activeLayer);
  compositeFrame(ctx, frames[currentFrame]);
  onionCtx.clearRect(0, 0, onionCanvas.width, onionCanvas.height);
  if (onionEnabled && currentFrame > 0 && !playTimer) compositeFrame(onionCtx, frames[currentFrame - 1]);
  const frameIndicator = document.getElementById("frameIndicator");
  if (frameIndicator) frameIndicator.textContent = `Frame ${currentFrame + 1} / ${frames.length}`;
  if (rebuildStrip) renderTimeline();
  else renderLayerBar();
}

// --- 3. Timeline & Tool Actions ---
function updatePenStabilizerUI() {
  if (penStabilizerControl) penStabilizerControl.hidden = tool !== "pen";
  if (penStabilizerValue && penStabilizerInput) penStabilizerValue.textContent = `${Number(penStabilizerInput.value) || 0}%`;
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

document.getElementById("penBtn")?.addEventListener("click", () => { commitSelection(); setTool("pen"); });
document.getElementById("eraserBtn")?.addEventListener("click", () => { commitSelection(); setTool("eraser"); });
document.getElementById("onionBtn")?.addEventListener("click", (e) => {
  onionEnabled = !onionEnabled;
  e.target.textContent = `Onion Skin: ${onionEnabled ? "ON" : "OFF"}`;
  e.target.classList.toggle("active", onionEnabled);
  loadFrame(currentFrame);
});
document.getElementById("clearBtn")?.addEventListener("click", () => {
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
});
document.getElementById("prevBtn")?.addEventListener("click", () => {
  if (currentFrame > 0) { commitSelection(); saveCurrentFrame(); loadFrame(currentFrame - 1); }
});
document.getElementById("nextBtn")?.addEventListener("click", () => {
  if (currentFrame < frames.length - 1) { commitSelection(); saveCurrentFrame(); loadFrame(currentFrame + 1); }
});
document.getElementById("dupFrameBtn")?.addEventListener("click", () => {
  if (playTimer || activeProjectIsCommunity) return;
  commitSelection();
  saveCurrentFrame();
  recordHistory();
  const copy = ensureFrameHasAllLayers(frames[currentFrame]).map((imgData) => cloneImageData(imgData));
  frames.splice(currentFrame + 1, 0, copy);
  loadFrame(currentFrame + 1, true);
  scheduleProjectSave();
});
document.getElementById("delFrameBtn")?.addEventListener("click", () => {
  if (playTimer || frames.length === 1 || activeProjectIsCommunity) return;
  commitSelection();
  saveCurrentFrame();
  recordHistory();
  frames.splice(currentFrame, 1);
  loadFrame(Math.max(0, currentFrame - 1), true);
  scheduleProjectSave();
});

// --- 4. Playback Loop ---
document.getElementById("playBtn")?.addEventListener("click", (e) => {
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
    playTimer = setInterval(() => loadFrame((currentFrame + 1) % frames.length), 1000 / fps);
    updateHistoryButtons();
  }
});

renderTimeline();
updateHistoryButtons();

// --- 5. Brush Cursor Ring ---
function updateBrushCursor(e) {
  if (!brushCursor || !brushSizeInput) return;
  if (playTimer || activeProjectIsCommunity) { brushCursor.hidden = true; return; }
  const rect = drawCanvas.getBoundingClientRect();
  const scale = rect.width / drawCanvas.width;
  const diameter = (tool === "select" || tool === "lasso") ? 18 : Math.max(2, Number(brushSizeInput.value) * scale);
  brushCursor.style.width = `${diameter}px`;
  brushCursor.style.height = `${diameter}px`;
  if (e) {
    brushCursor.style.left = `${e.clientX - rect.left}px`;
    brushCursor.style.top = `${e.clientY - rect.top}px`;
  }
  brushCursor.style.backgroundColor = tool === "eraser" ? "rgba(255, 255, 255, 0.35)" : "transparent";
  brushCursor.hidden = false;
}

drawCanvas.addEventListener("pointerenter", updateBrushCursor);
drawCanvas.addEventListener("pointermove", updateBrushCursor);
brushSizeInput?.addEventListener("input", () => updateBrushCursor());
drawCanvas.addEventListener("wheel", (e) => {
  if (!brushSizeInput) return;
  e.preventDefault();
  brushSizeInput.value = Math.min(30, Math.max(1, Number(brushSizeInput.value) + (e.deltaY < 0 ? 1 : -1)));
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
      const classWorkerURL = URL.createObjectURL(new Blob([`import "${ffmpegBaseURL}/worker.js";`], { type: "text/javascript" }));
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
      if (!blob) return reject(new Error("Could not encode an animation frame."));
      try { resolve(new Uint8Array(await blob.arrayBuffer())); } catch (error) { reject(error); }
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
    const args = ["-framerate", String(fps), "-start_number", "0", "-i", framePattern, "-frames:v", String(frames.length)];
    if (format.extension === "gif") {
      args.push("-filter_complex", "[0:v]split[s0][s1];[s0]palettegen[p];[s1][p]paletteuse", "-loop", "0", "-f", format.muxer, outputPath);
    } else {
      const codecArguments = format.extension === "webm"
        ? ["-c:v", "libvpx-vp9", "-deadline", "realtime", "-cpu-used", "8", "-b:v", "0", "-crf", "32"]
        : format.extension === "avi" ? ["-c:v", "mpeg4", "-q:v", "5"] : ["-c:v", "libx264", "-preset", "ultrafast", "-crf", "23"];
      args.push("-pix_fmt", "yuv420p", ...codecArguments, "-f", format.muxer, outputPath);
    }
    filesToClean.push(outputPath);
    if (exportStatus) exportStatus.textContent = "Encoding animation...";
    const exitCode = await ffmpeg.exec(args);
    if (exitCode !== 0) throw new Error(`Encoder exited with code ${exitCode}.`);
    const output = await ffmpeg.readFile(outputPath);
    return { blob: new Blob([output], { type: format.mimeType }), extension: format.extension, mimeType: format.mimeType };
  } finally {
    for (const path of filesToClean) {
      try { await ffmpeg.deleteFile(path); } catch (_) {}
    }
  }
}

exportBtn?.addEventListener("click", () => {
  if (playTimer || isExporting || !exportDialog) return;
  commitSelection();
  saveCurrentFrame();
  if (exportStatus) { exportStatus.textContent = ""; delete exportStatus.dataset.error; }
  exportDialog.showModal();
});
cancelExportBtn?.addEventListener("click", () => { if (!isExporting && exportDialog) exportDialog.close(); });
confirmExportBtn?.addEventListener("click", async () => {
  if (isExporting || frames.length === 0 || !exportFormatInput || !exportResolutionInput) return;
  const format = exportFormats[exportFormatInput.value];
  if (!format) return;
  isExporting = true;
  confirmExportBtn.disabled = true;
  try {
    const dimensions = getExportDimensions(exportResolutionInput.value);
    const fps = Math.min(60, Math.max(1, Number(document.getElementById("fpsInput")?.value) || 12));
    const ffmpeg = await getFFmpeg();
    const exported = await encodeAnimationWithFFmpeg(ffmpeg, format, dimensions, fps);
    const url = URL.createObjectURL(exported.blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `animation.${exported.extension}`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    if (exportStatus) exportStatus.textContent = `Saved ${exported.extension.toUpperCase()}.`;
  } catch (error) {
    if (exportStatus) { exportStatus.textContent = `Export failed: ${error.message}`; exportStatus.dataset.error = "true"; }
  } finally {
    isExporting = false;
    confirmExportBtn.disabled = false;
  }
});
// --- 7. Project Import / Export & Audio ---
function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error || new Error("Unable to read file."));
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
        data: await blobToDataUrl(await fetch(bgAudio.src).then((response) => response.blob()))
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
    const projectFile = await createProjectFile();
    const url = URL.createObjectURL(projectFile);
    const link = document.createElement("a");
    link.href = url;
    link.download = "animation.astroproj";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (error) {
    alert(`Could not export project: ${error.message}`);
  }
});

function decodeProjectAudio(audio) {
  if (!audio || typeof audio.data !== "string") return null;
  const match = /^data:([^;,]+);base64,([A-Za-z0-9+/=\s]+)$/.exec(audio.data);
  if (!match) return null;
  try {
    const mimeType = match[1] || "audio/mpeg";
    const binary = atob(match[2].replace(/\s+/g, ""));
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    return new File([bytes], audio.name || "audio", { type: mimeType });
  } catch { return null; }
}

async function decodeProjectFrame(dataUrl) {
  if (typeof dataUrl !== "string" || !dataUrl.startsWith("data:image/")) return blankImageData();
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
  } catch { return blankImageData(); }
}

async function parseProjectFile(file) {
  const rawText = typeof file === "string" ? file : await file.text();
  const project = JSON.parse(rawText);
  if (!project || typeof project !== "object") throw new Error("This project file could not be read.");
  if (project.format && project.format !== "astroproj") throw new Error("This is not a supported .astroproj file.");
  const fps = Math.min(60, Math.max(1, Number(project.fps) || 12));
  const rawFrames = Array.isArray(project.frames) && project.frames.length > 0 ? project.frames : [blankImageData()];
  const parsedLayers = cloneLayers(project.layers);
  let loadedFrames;
  if (Array.isArray(project.layerFrames) && project.layerFrames.length === rawFrames.length) {
    loadedFrames = await Promise.all(project.layerFrames.map(async (layerUrls) => {
      const imgs = await Promise.all((Array.isArray(layerUrls) ? layerUrls : []).map(decodeProjectFrame));
      while (imgs.length < parsedLayers.length) imgs.push(blankImageData());
      return imgs.slice(0, parsedLayers.length);
    }));
  } else {
    const flatFrames = await Promise.all(rawFrames.map(decodeProjectFrame));
    loadedFrames = flatFrames.map((imgData) => {
      const frameLayers = parsedLayers.map(() => blankImageData());
      frameLayers[0] = imgData;
      return frameLayers;
    });
  }
  return { fps, layers: parsedLayers, frames: loadedFrames, audioFile: decodeProjectAudio(project.audio) };
}

importProjectBtn?.addEventListener("click", () => {
  if (playTimer || activeProjectIsCommunity) return;
  projectInput?.click();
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
    if (project.audioFile) await loadAudioFile(project.audioFile);
    else clearAudioFile();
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
    try { audioBuffer = await tempCtx.decodeAudioData(arrayBuffer); } finally { await tempCtx.close(); }
    decodedAudioBuffer = audioBuffer;
    extractPeaks(audioBuffer);
    drawWaveform(0);
  } catch {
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
  const textColor = getComputedStyle(document.documentElement).getPropertyValue("--text-color").trim() || "#3b82f6";
  const centerY = height / 2;
  wavePeaks.forEach((peak, i) => {
    const barHeight = Math.max(2, peak * (height - 8));
    waveCtx.globalAlpha = (i / wavePeaks.length) <= progress ? 1.0 : 0.35;
    waveCtx.fillStyle = textColor;
    waveCtx.fillRect(i * 3, centerY - barHeight / 2, 2, barHeight);
  });
  waveCtx.globalAlpha = 1.0;
  waveCtx.fillStyle = "#ef4444";
  waveCtx.fillRect(progress * width, 0, 2, height);
}

(function updateWaveformPlayhead() {
  if (bgAudio.duration && !bgAudio.paused) drawWaveform(bgAudio.currentTime / bgAudio.duration);
  requestAnimationFrame(updateWaveformPlayhead);
})();

waveCanvas.addEventListener("click", (e) => {
  if (!bgAudio.duration) return;
  const rect = waveCanvas.getBoundingClientRect();
  bgAudio.currentTime = ((e.clientX - rect.left) / rect.width) * bgAudio.duration;
  drawWaveform(bgAudio.currentTime / bgAudio.duration);
});

// --- 8. Sidebar Tabs, Auth, Local Library & Submissions ---
const AUTH_STORAGE_KEY = "astroping-auth-session";
let currentAuthSession = (() => {
  try { return JSON.parse(localStorage.getItem(AUTH_STORAGE_KEY) || "null"); } catch { return null; }
})();

let activeSeriesForEpisode = null;

const tabMyProjectsBtn = document.getElementById("tabMyProjectsBtn");
const tabSubmissionsBtn = document.getElementById("tabSubmissionsBtn");
const panelMyProjects = document.getElementById("panelMyProjects");
const panelSubmissions = document.getElementById("panelSubmissions");

const authDialog = document.getElementById("authDialog");
const authForm = document.getElementById("authForm");
const authStatusText = document.getElementById("authStatusText");
const openAuthDialogBtn = document.getElementById("openAuthDialogBtn");
const signOutBtn = document.getElementById("signOutBtn");
const authErrorStatus = document.getElementById("authErrorStatus");

const submissionTypeInput = document.getElementById("submissionTypeInput");
const submissionTypeRow = document.getElementById("submissionTypeRow");
const episodeTitleRow = document.getElementById("episodeTitleRow");
const seriesAuthWarning = document.getElementById("seriesAuthWarning");
const submissionTitleInput = document.getElementById("submissionTitleInput");

const videoPlayerDialog = document.getElementById("videoPlayerDialog");
const communityVideoPlayer = document.getElementById("communityVideoPlayer");

function switchHomeTab(tab) {
  const showProjects = tab === "projects";
  tabMyProjectsBtn?.classList.toggle("active", showProjects);
  tabMyProjectsBtn?.setAttribute("aria-selected", String(showProjects));
  tabSubmissionsBtn?.classList.toggle("active", !showProjects);
  tabSubmissionsBtn?.setAttribute("aria-selected", String(!showProjects));
  if (panelMyProjects) panelMyProjects.hidden = !showProjects;
  if (panelSubmissions) panelSubmissions.hidden = showProjects;
}

tabMyProjectsBtn?.addEventListener("click", () => switchHomeTab("projects"));
tabSubmissionsBtn?.addEventListener("click", () => switchHomeTab("submissions"));

function getActiveAuthToken() {
  return currentAuthSession?.access_token || communityDatabaseAnonKey;
}

function syncSubmissionTypeUI() {
  const isEpisodeMode = Boolean(activeSeriesForEpisode);
  const type = isEpisodeMode ? "series" : (submissionTypeInput?.value || "movie");
  const isSignedIn = Boolean(currentAuthSession?.user);

  if (submissionTypeRow) submissionTypeRow.hidden = isEpisodeMode;
  if (episodeTitleRow) episodeTitleRow.hidden = type !== "series";
  if (seriesAuthWarning) seriesAuthWarning.hidden = type !== "series" || isSignedIn;
  if (submitProjectBtn) submitProjectBtn.disabled = type === "series" && !isSignedIn;

  if (submissionTitleInput) {
    if (isEpisodeMode) {
      submissionTitleInput.value = activeSeriesForEpisode.title;
      submissionTitleInput.readOnly = true;
    } else {
      submissionTitleInput.readOnly = false;
    }
  }
}

function syncAuthUI() {
  const user = currentAuthSession?.user;
  if (authStatusText) authStatusText.textContent = user ? `Signed in: ${user.email}` : "Not signed in";
  if (openAuthDialogBtn) openAuthDialogBtn.hidden = Boolean(user);
  if (signOutBtn) signOutBtn.hidden = !user;
  syncSubmissionTypeUI();
}

async function authRequest(endpoint, email, password) {
  if (!isCommunityDatabaseConfigured()) throw new Error("Community database is not configured.");
  const res = await fetch(`${communityDatabaseUrl}/auth/v1/${endpoint}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: communityDatabaseAnonKey },
    body: JSON.stringify({ email, password })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error_description || data.msg || "Authentication failed.");
  return data;
}

openAuthDialogBtn?.addEventListener("click", () => {
  if (authErrorStatus) { authErrorStatus.textContent = ""; delete authErrorStatus.dataset.error; }
  authDialog?.showModal();
});
document.getElementById("cancelAuthBtn")?.addEventListener("click", () => authDialog?.close());
signOutBtn?.addEventListener("click", () => {
  currentAuthSession = null;
  localStorage.removeItem(AUTH_STORAGE_KEY);
  syncAuthUI();
  loadCommunityProjects();
});

authForm?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const email = document.getElementById("authEmailInput")?.value.trim() || "";
  const password = document.getElementById("authPasswordInput")?.value || "";
  try {
    const data = await authRequest("token?grant_type=password", email, password);
    currentAuthSession = data;
    localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(data));
    authDialog?.close();
    syncAuthUI();
    loadCommunityProjects();
  } catch (err) {
    if (authErrorStatus) { authErrorStatus.textContent = err.message; authErrorStatus.dataset.error = "true"; }
  }
});

document.getElementById("signUpBtn")?.addEventListener("click", async () => {
  const email = document.getElementById("authEmailInput")?.value.trim() || "";
  const password = document.getElementById("authPasswordInput")?.value || "";
  if (!email || !password || password.length < 6) {
    if (authErrorStatus) {
      authErrorStatus.textContent = "Enter an email and a password of at least 6 characters.";
      authErrorStatus.dataset.error = "true";
    }
    return;
  }
  try {
    const data = await authRequest("signup", email, password);
    if (data.access_token) {
      currentAuthSession = data;
      localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(data));
      authDialog?.close();
      syncAuthUI();
      loadCommunityProjects();
    } else if (authErrorStatus) {
      authErrorStatus.textContent = "Account created! Confirm your email if required, then sign in.";
      authErrorStatus.dataset.error = "false";
    }
  } catch (err) {
    if (authErrorStatus) { authErrorStatus.textContent = err.message; authErrorStatus.dataset.error = "true"; }
  }
});

submissionTypeInput?.addEventListener("change", syncSubmissionTypeUI);
document.getElementById("inlineSignInBtn")?.addEventListener("click", () => {
  communitySubmissionDialog?.close();
  authDialog?.showModal();
});

function openAddEpisodeDialog(series) {
  if (!currentAuthSession?.user) { authDialog?.showModal(); return; }
  activeSeriesForEpisode = series;
  communitySubmissionForm?.reset();
  setSubmissionStatus("");
  const heading = document.getElementById("communitySubmissionTitle");
  if (heading) heading.textContent = `Add episode to "${series.title}"`;
  syncSubmissionTypeUI();
  communitySubmissionDialog?.showModal();
}

document.getElementById("closeVideoPlayerBtn")?.addEventListener("click", () => {
  communityVideoPlayer?.pause();
  videoPlayerDialog?.close();
});

function openCommunitySubmission(project) {
  if (project.file_type === "mp4" && project.video_data) {
    const titleEl = document.getElementById("videoPlayerTitle");
    if (titleEl) titleEl.textContent = project.episode_title ? `${project.title} — ${project.episode_title}` : project.title;
    if (communityVideoPlayer) communityVideoPlayer.src = project.video_data;
    videoPlayerDialog?.showModal();
    return;
  }
  openCommunityProject(project);
}

function isCommunityDatabaseConfigured() {
  if (!communityDatabaseUrl || !communityDatabaseAnonKey) return false;
  try { return new URL(communityDatabaseUrl).protocol === "https:"; } catch { return false; }
}

function communityDatabaseRequest(path, options = {}) {
  const headers = {
    apikey: communityDatabaseAnonKey,
    ...(communityDatabaseAnonKey.startsWith("eyJ") ? { Authorization: `Bearer ${communityDatabaseAnonKey}` } : {}),
    ...(options.headers || {})
  };
  return fetch(`${communityDatabaseUrl}/rest/v1/${path}`, { ...options, headers });
}

function openProjectDatabase() {
  if (!("indexedDB" in window)) return Promise.reject(new Error("This browser does not support local project storage."));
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
  }).catch((error) => { projectDatabasePromise = null; throw error; });
  return projectDatabasePromise;
}

function runProjectTransaction(mode, operation) {
  return openProjectDatabase().then((database) => new Promise((resolve, reject) => {
    const transaction = database.transaction(PROJECT_STORE, mode);
    let result;
    const request = operation(transaction.objectStore(PROJECT_STORE));
    request.onsuccess = () => { result = request.result; };
    request.onerror = () => reject(request.error);
    transaction.oncomplete = () => resolve(result);
    transaction.onerror = () => reject(transaction.error);
  }));
}

const getStoredProjects = () => runProjectTransaction("readonly", (s) => s.getAll());
const getStoredProject = (id) => runProjectTransaction("readonly", (s) => s.get(id));
const putStoredProject = (p) => runProjectTransaction("readwrite", (s) => s.put(p));
const deleteStoredProject = (id) => runProjectTransaction("readwrite", (s) => s.delete(id));
const createProjectId = () => (typeof crypto.randomUUID === "function" ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`);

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

  if (isCommunity) {
    const badge = document.createElement("span");
    badge.className = "submission-badge";
    badge.textContent = `${project.submission_type === "series" ? "Series" : "Movie"} · ${(project.file_type || "astroproj").toUpperCase()}`;
    openButton.appendChild(badge);
  }

  const title = document.createElement("strong");
  title.textContent = project.episode_title ? `${project.title} — ${project.episode_title}` : (project.title || project.name);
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
  } else if (project.submission_type === "series" && currentAuthSession?.user?.id && project.creator_id === currentAuthSession.user.id) {
    const actions = document.createElement("div");
    actions.className = "project-card-actions";
    const addEpBtn = document.createElement("button");
    addEpBtn.type = "button";
    addEpBtn.textContent = "+ Add episode";
    addEpBtn.addEventListener("click", () => openAddEpisodeDialog(project));
    actions.appendChild(addEpBtn);
    card.appendChild(actions);
  }
  return card;
}

async function refreshLocalProjects() {
  try {
    const projects = (await getStoredProjects()).sort((a, b) => b.updatedAt - a.updatedAt);
    projectGrid?.replaceChildren(...projects.map((p) => createProjectCard(p, { onOpen: () => openStoredProject(p.id) })));
    const projectCount = document.getElementById("projectCount");
    if (projectCount) projectCount.textContent = `${projects.length} ${projects.length === 1 ? "project" : "projects"}`;
    setHomeStatus(libraryStatus, projects.length ? "" : "No projects yet. Create a new project or import an .astroproj file.");
  } catch (error) {
    setHomeStatus(libraryStatus, `Could not load projects: ${error.message}`, true);
  }
}

async function renameStoredProject(project) {
  const name = window.prompt("Rename project", project.name);
  if (name === null) return;
  const trimmedName = name.trim();
  if (!trimmedName) { setHomeStatus(libraryStatus, "Project names cannot be empty.", true); return; }
  await putStoredProject({ ...project, name: trimmedName, updatedAt: Date.now() });
  await refreshLocalProjects();
}

async function removeStoredProject(project) {
  if (!window.confirm(`Delete "${project.name}" from this browser?`)) return;
  await deleteStoredProject(project.id);
  await refreshLocalProjects();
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
  if (projectSaveStatus) projectSaveStatus.textContent = activeProjectIsCommunity ? "Community project · View only" : "Saved in this browser";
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
  if (project.audioFile) await loadAudioFile(project.audioFile);
  else clearAudioFile();
  showProjectEditor();
}

async function openStoredProject(id) {
  const record = await getStoredProject(id);
  if (!record) return setHomeStatus(libraryStatus, "Project not found.", true);
  const payload = typeof record.data === "string" ? record.data : JSON.stringify(record.data);
  const file = new File([payload], `${record.name || "Untitled"}.astroproj`, { type: "application/json" });
  await loadProjectIntoEditor(await parseProjectFile(file), record.id, record.name || "Untitled project");
}

async function persistActiveProject() {
  if (activeProjectIsCommunity || !activeProjectId) return;
  if (projectPersistPromise) { saveRequestedDuringPersist = true; return projectPersistPromise; }
  projectPersistPromise = (async () => {
    do {
      saveRequestedDuringPersist = false;
      isPersistingProject = true;
      try {
        suppressProjectAutosave = true;
        commitSelection();
        saveCurrentFrame();
        suppressProjectAutosave = false;
        const data = await (await createProjectFile()).text();
        await putStoredProject({ id: activeProjectId, name: activeProjectName, data, updatedAt: Date.now() });
        if (projectSaveStatus) projectSaveStatus.textContent = "Saved in this browser";
      } finally {
        suppressProjectAutosave = false;
        isPersistingProject = false;
      }
    } while (saveRequestedDuringPersist && activeProjectId);
  })();
  try { await projectPersistPromise; } finally { projectPersistPromise = null; }
}

function scheduleProjectSave() {
  if (!activeProjectId || activeProjectIsCommunity || suppressProjectAutosave) return;
  if (isPersistingProject) { saveRequestedDuringPersist = true; return; }
  if (projectSaveTimer !== null) clearTimeout(projectSaveTimer);
  projectSaveTimer = setTimeout(() => { projectSaveTimer = null; persistActiveProject().catch(console.error); }, 800);
}

async function startNewProject(name = "Untitled project") {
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
  clearAudioFile();
  loadFrame(0, true);
  showProjectEditor();
  await persistActiveProject();
  await refreshLocalProjects();
}

async function returnToProjects() {
  stopPlaybackForNavigation();
  if (!activeProjectIsCommunity) await persistActiveProject().catch(console.error);
  activeProjectId = null;
  activeProjectIsCommunity = false;
  editorView?.classList.remove("community-view");
  if (homeView) homeView.hidden = false;
  if (editorView) editorView.hidden = true;
  document.title = "Astroping's Animation Thing";
  await refreshLocalProjects();
}

async function loadCommunityProjects() {
  try {
    const response = await fetch(new URL(COMMUNITY_INDEX_URL, document.baseURI));
    const entries = response.ok ? await response.json() : [];
    const projects = (Array.isArray(entries) ? entries : []).map((e) => ({
      file: e.file,
      title: e.title,
      author: e.author,
      description: e.description || "",
      submission_type: "movie",
      file_type: "astroproj"
    }));
    if (isCommunityDatabaseConfigured()) {
      const dbRes = await communityDatabaseRequest(
        "community_projects?select=id,title,author,description,project,video_data,submission_type,file_type,series_id,episode_title,creator_id&is_published=eq.true&order=created_at.desc&limit=100"
      );
      if (dbRes.ok) {
        const dbProjects = await dbRes.json();
        if (Array.isArray(dbProjects)) projects.unshift(...dbProjects);
      }
    }
    communityGrid?.replaceChildren(...projects.map((p) => createProjectCard(p, {
      isCommunity: true,
      onOpen: () => openCommunitySubmission(p)
    })));
    setHomeStatus(communityStatus, projects.length ? "" : "No submissions yet. Click Add submission to post a movie or series.");
  } catch (error) {
    setHomeStatus(communityStatus, `Could not load submissions: ${error.message}`, true);
  }
}

async function openCommunityProject(project) {
  try {
    const file = project.project
      ? new File([JSON.stringify(project.project)], `${project.id}.astroproj`, { type: "application/json" })
      : new File([await (await fetch(new URL(`${COMMUNITY_PROJECTS_BASE_URL}${encodeURIComponent(project.file)}`, document.baseURI))).blob()], project.file, { type: "application/json" });
    await loadProjectIntoEditor(await parseProjectFile(file), createProjectId(), project.title, true);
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
    activeSeriesForEpisode = null;
    communitySubmissionForm?.reset();
    setSubmissionStatus("");
    const heading = document.getElementById("communitySubmissionTitle");
    if (heading) heading.textContent = "Add submission";
    syncSubmissionTypeUI();
    communitySubmissionDialog?.showModal();
  });
}

document.getElementById("cancelSubmissionBtn")?.addEventListener("click", () => communitySubmissionDialog?.close());

communitySubmissionForm?.addEventListener("submit", async (event) => {
  event.preventDefault();
  const file = document.getElementById("submissionFileInput")?.files?.[0];
  const title = document.getElementById("submissionTitleInput")?.value.trim() || "";
  const author = document.getElementById("submissionAuthorInput")?.value.trim() || "";
  const description = document.getElementById("submissionDescriptionInput")?.value.trim() || "";
  const episodeTitle = document.getElementById("episodeTitleInput")?.value.trim() || "";
  const submissionType = activeSeriesForEpisode ? "series" : (submissionTypeInput?.value === "series" ? "series" : "movie");

  if (!isCommunityDatabaseConfigured()) return setSubmissionStatus("Website submissions are not configured yet.", true);
  if (submissionType === "series" && !currentAuthSession?.user) return setSubmissionStatus("You must sign in to create or add episodes to a series.", true);
  if (!file || file.size > COMMUNITY_PROJECT_MAX_BYTES) return setSubmissionStatus("Choose an .astroproj or .mp4 file smaller than 8 MB.", true);

  const fileType = (file.name.toLowerCase().endsWith(".mp4") || file.type === "video/mp4") ? "mp4" : "astroproj";
  if (submitProjectBtn) submitProjectBtn.disabled = true;
  setSubmissionStatus("Validating and submitting...");
  try {
    let projectPayload = null;
    let videoDataUrl = null;
    if (fileType === "astroproj") {
      await parseProjectFile(file);
      projectPayload = JSON.parse(await file.text());
    } else {
      videoDataUrl = await blobToDataUrl(file);
    }
    const response = await fetch(`${communityDatabaseUrl}/rest/v1/community_projects`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: communityDatabaseAnonKey,
        Authorization: `Bearer ${getActiveAuthToken()}`,
        Prefer: "return=minimal"
      },
      body: JSON.stringify({
        title,
        author,
        description,
        project: projectPayload,
        video_data: videoDataUrl,
        submission_type: submissionType,
        file_type: fileType,
        series_id: activeSeriesForEpisode ? activeSeriesForEpisode.id : null,
        episode_title: submissionType === "series" ? (episodeTitle || "Episode 1") : null,
        creator_id: currentAuthSession?.user?.id || null
      })
    });
    if (!response.ok) throw new Error(`Submission failed (${response.status})`);
    activeSeriesForEpisode = null;
    communitySubmissionDialog?.close();
    setHomeStatus(communityStatus, "Submission received. It will appear in the gallery after review.");
  } catch (error) {
    setSubmissionStatus(`Could not submit: ${error.message}`, true);
  } finally {
    if (submitProjectBtn) submitProjectBtn.disabled = false;
    syncSubmissionTypeUI();
  }
});

document.getElementById("newProjectBtn")?.addEventListener("click", () => startNewProject());
document.getElementById("backToProjectsBtn")?.addEventListener("click", returnToProjects);
document.getElementById("renameActiveProjectBtn")?.addEventListener("click", async () => {
  const name = window.prompt("Rename project", activeProjectName);
  if (!name || !name.trim()) return;
  activeProjectName = name.trim();
  updateProjectTitle();
  await persistActiveProject();
  await refreshLocalProjects();
});
document.getElementById("importProjectHomeBtn")?.addEventListener("click", () => document.getElementById("homeProjectInput")?.click());
document.getElementById("homeProjectInput")?.addEventListener("change", async (event) => {
  const file = event.target.files?.[0];
  event.target.value = "";
  if (!file) return;
  const project = await parseProjectFile(file);
  await loadProjectIntoEditor(project, createProjectId(), file.name.replace(/\.astroproj$/i, "") || "Imported project");
  await persistActiveProject();
  await refreshLocalProjects();
});
document.getElementById("fpsInput")?.addEventListener("change", scheduleProjectSave);

syncAuthUI();
refreshLocalProjects();
loadCommunityProjects();
