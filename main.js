const drawCanvas = document.getElementById("drawCanvas");
const ctx = drawCanvas.getContext("2d", { willReadFrequently: true });
const onionCanvas = document.getElementById("onionCanvas");
const onionCtx = onionCanvas.getContext("2d");
const compositeCanvas = document.getElementById("compositeCanvas");
const compositeCtx = compositeCanvas.getContext("2d", { willReadFrequently: true });
const layerOverlayCanvas = document.getElementById("layerOverlayCanvas");
const layerOverlayCtx = layerOverlayCanvas.getContext("2d", { willReadFrequently: true });
const timelineStrip = document.getElementById("timelineStrip");
const layerList = document.getElementById("layerList");
const flattenCanvas = document.createElement("canvas");
flattenCanvas.width = drawCanvas.width;
flattenCanvas.height = drawCanvas.height;
const flattenCtx = flattenCanvas.getContext("2d", { willReadFrequently: true });

// Offscreen helper canvas used to scale full-size ImageData down to thumbnails
const helperCanvas = document.createElement("canvas");
helperCanvas.width = drawCanvas.width;
helperCanvas.height = drawCanvas.height;
const helperCtx = helperCanvas.getContext("2d");
const themeToggle = document.getElementById('themeBtn');

themeToggle.addEventListener('click', () => {
    document.body.classList.toggle('dark-mode');
    const icon = themeToggle.querySelector('i');
    icon.classList.toggle('fa-moon');
    icon.classList.toggle('fa-sun');

    if (document.body.classList.contains('dark-mode')) {
        localStorage.setItem('theme', 'dark-mode');
    } else { 
        localStorage.removeItem('theme');
    }
});

if (localStorage.getItem('theme') === 'dark-mode') {
    document.body.classList.add('dark-mode');
    themeToggle.querySelector('i').classList.replace('fa-moon', 'fa-sun');
};

// App State
let frames = [ctx.createImageData(drawCanvas.width, drawCanvas.height)];
let layers = [{
  id: "layer-1",
  name: "Layer 1",
  visible: true,
  frames: [ctx.createImageData(drawCanvas.width, drawCanvas.height)]
}];
let activeLayerId = layers[0].id;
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

function getActiveLayer() {
  return layers.find((layer) => layer.id === activeLayerId) || layers[0];
}

function cloneLayers(source = layers) {
  return source.map((layer) => ({ ...layer, frames: layer.frames.slice() }));
}

function getLayerId() {
  return typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `layer-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

function drawLayers(targetCtx, frameIndex, predicate = () => true) {
  targetCtx.clearRect(0, 0, drawCanvas.width, drawCanvas.height);
  for (const layer of layers) {
    if (!layer.visible || !predicate(layer)) continue;
    helperCtx.putImageData(layer.frames[frameIndex], 0, 0);
    targetCtx.drawImage(helperCanvas, 0, 0);
  }
}

function refreshCompositeFrames() {
  for (let index = 0; index < frames.length; index++) {
    drawLayers(flattenCtx, index);
    frames[index] = flattenCtx.getImageData(0, 0, drawCanvas.width, drawCanvas.height);
  }
}

function renderLayerScene(index) {
  const activeLayer = getActiveLayer();
  const activeIndex = layers.indexOf(activeLayer);
  const isEditing = !activeProjectIsCommunity && !playTimer;

  if (isEditing) {
    drawLayers(compositeCtx, index, (layer) => layers.indexOf(layer) < activeIndex);
    drawLayers(layerOverlayCtx, index, (layer) => layers.indexOf(layer) > activeIndex);
    ctx.clearRect(0, 0, drawCanvas.width, drawCanvas.height);
    if (activeLayer.visible) ctx.putImageData(activeLayer.frames[index], 0, 0);
  } else {
    compositeCtx.clearRect(0, 0, drawCanvas.width, drawCanvas.height);
    compositeCtx.putImageData(frames[index], 0, 0);
    layerOverlayCtx.clearRect(0, 0, drawCanvas.width, drawCanvas.height);
    ctx.clearRect(0, 0, drawCanvas.width, drawCanvas.height);
  }
}

function updateHistoryButtons() {
  document.getElementById("undoBtn").disabled =
    activeProjectIsCommunity || playTimer !== null || undoStack.length === 0;
  document.getElementById("redoBtn").disabled =
    activeProjectIsCommunity || playTimer !== null || redoStack.length === 0;
}

function recordHistory() {
  undoStack.push({ frames: frames.slice(), layers: cloneLayers(), activeLayerId, currentFrame });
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
  if (activeProjectIsCommunity || playTimer || source.length === 0) return;
  commitSelection();
  destination.push({ frames: frames.slice(), layers: cloneLayers(), activeLayerId, currentFrame });
  const state = source.pop();
  frames = state.frames.slice();
  layers = cloneLayers(state.layers);
  activeLayerId = state.activeLayerId;
  currentFrame = Math.min(state.currentFrame, frames.length - 1);
  loadFrame(currentFrame, true);
  updateHistoryButtons();
}

document.getElementById("undoBtn").addEventListener("click", () => {
  restoreHistory(undoStack, redoStack);
});
document.getElementById("redoBtn").addEventListener("click", () => {
  restoreHistory(redoStack, undoStack);
});

document.addEventListener("keydown", (event) => {
  if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
  if (event.target instanceof HTMLElement &&
      (event.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName))) return;
  if (event.key.toLowerCase() === "z") {
    event.preventDefault();
    restoreHistory(event.shiftKey ? redoStack : undoStack, event.shiftKey ? undoStack : redoStack);
  } else if (event.key.toLowerCase() === "y") {
    event.preventDefault();
    restoreHistory(redoStack, undoStack);
  }
});

ctx.lineCap = "round";
ctx.lineJoin = "round";

// --- 1. Drawing Logic (Mouse, Touch & Stylus) ---
drawCanvas.addEventListener("pointerdown", (e) => {
  if (activeProjectIsCommunity || playTimer || !getActiveLayer().visible) return;
  if (tool === "select" || tool === "lasso") return;

  recordHistory();
  isDrawing = true;
  drawCanvas.setPointerCapture(e.pointerId);

  const pt = getCoords(e);
  const size = Number(brushSizeInput.value);
  points = [{ ...pt, size }, { ...pt, size }];

  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  if (tool === "eraser") {
    ctx.globalCompositeOperation = "destination-out";
  } else {
    ctx.globalCompositeOperation = "source-over";
    ctx.strokeStyle = document.getElementById("colorPicker").value;
  }

  renderSmoothStroke();
});

drawCanvas.addEventListener("pointermove", (e) => {
  if (!isDrawing) return;
  if (tool === "select" || tool === "lasso") return;

  // Use coalesced events if available for higher-precision stylus/mouse tracking
  const events = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
  for (const ev of events) {
    const raw = getCoords(ev);
    const prev = points[points.length - 1];

    // Light input stabilization (0.55 = balanced smoothing, lower = stronger pull)
    const smoothFactor = 0.55;
    points.push({
      x: prev.x + (raw.x - prev.x) * smoothFactor,
      y: prev.y + (raw.y - prev.y) * smoothFactor,
      size: Number(brushSizeInput.value)
    });
  }

  renderSmoothStroke();
});

drawCanvas.addEventListener("pointerup", () => {
  if (!isDrawing) return;
  isDrawing = false;
  points = [];
  saveCurrentFrame();
  updateSingleThumbnail(currentFrame);
});

function renderSmoothStroke() {
  // Restore clean frame state so the stroke doesn't layer over itself
  ctx.save();
  ctx.globalCompositeOperation = "source-over";
  ctx.clearRect(0, 0, drawCanvas.width, drawCanvas.height);
  ctx.putImageData(getActiveLayer().frames[currentFrame], 0, 0);
  ctx.restore();

  if (points.length < 2) return;

  let segmentStart = points[0];

  for (let i = 1; i < points.length - 1; i++) {
    const midpoint = {
      x: (points[i].x + points[i + 1].x) / 2,
      y: (points[i].y + points[i + 1].y) / 2
    };
    ctx.beginPath();
    ctx.moveTo(segmentStart.x, segmentStart.y);
    ctx.quadraticCurveTo(points[i].x, points[i].y, midpoint.x, midpoint.y);
    ctx.lineWidth = points[i].size;
    ctx.stroke();
    segmentStart = midpoint;
  }

  const last = points[points.length - 1];
  ctx.beginPath();
  ctx.moveTo(segmentStart.x, segmentStart.y);
  ctx.lineTo(last.x, last.y);
  ctx.lineWidth = last.size;
  ctx.stroke();
}

function getCoords(e) {
  const rect = drawCanvas.getBoundingClientRect();
  return {
    x: (e.clientX - rect.left) * (drawCanvas.width / rect.width),
    y: (e.clientY - rect.top) * (drawCanvas.height / rect.height)
  };
}

// --- 2. Frame Storage, Onion Skin & Visible Timeline ---
function saveCurrentFrame() {
  const activeLayer = getActiveLayer();
  if (activeProjectIsCommunity || !activeLayer.visible) return;
  activeLayer.frames[currentFrame] = ctx.getImageData(0, 0, drawCanvas.width, drawCanvas.height);
  drawLayers(flattenCtx, currentFrame);
  frames[currentFrame] = flattenCtx.getImageData(0, 0, drawCanvas.width, drawCanvas.height);
  renderLayerScene(currentFrame);
  scheduleProjectSave();
}

function renderTimeline() {
  timelineStrip.innerHTML = "";

  frames.forEach((frameData, index) => {
    const card = document.createElement("div");
    card.className = "frame-card" + (index === currentFrame ? " active" : "");
    card.dataset.index = index;

    const thumb = document.createElement("canvas");
    thumb.width = 104;
    thumb.height = 62;
    drawThumbImage(thumb, frameData);

    const badge = document.createElement("span");
    badge.className = "frame-number";
    badge.textContent = index + 1;

    card.appendChild(thumb);
    card.appendChild(badge);
    card.onclick = () => {
      if (playTimer) return;
      commitSelection();
      saveCurrentFrame();
      loadFrame(index);
    };

    timelineStrip.appendChild(card);
  });

  if (!activeProjectIsCommunity) {
    const addCard = document.createElement("button");
    addCard.className = "add-card";
    addCard.title = "Add Blank Frame";
    addCard.textContent = "+";
    addCard.onclick = addBlankFrame;
    timelineStrip.appendChild(addCard);
  }

  scrollToActiveFrame();
}

function updateSingleThumbnail(index) {
  const card = timelineStrip.querySelector(`.frame-card[data-index="${index}"]`);
  if (!card) return;
  const thumb = card.querySelector("canvas");
  drawThumbImage(thumb, frames[index]);
}

function drawThumbImage(thumbCanvas, imageData) {
  const tCtx = thumbCanvas.getContext("2d");
  helperCtx.putImageData(imageData, 0, 0);
  tCtx.clearRect(0, 0, thumbCanvas.width, thumbCanvas.height);
  tCtx.drawImage(helperCanvas, 0, 0, thumbCanvas.width, thumbCanvas.height);
}

function scrollToActiveFrame() {
  const activeCard = timelineStrip.querySelector(".frame-card.active");
  if (activeCard) {
    activeCard.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "center" });
  }
}

function loadFrame(index, rebuildStrip = false) {
  currentFrame = index;
  renderLayerScene(currentFrame);

  onionCtx.clearRect(0, 0, onionCanvas.width, onionCanvas.height);
  if (onionEnabled && currentFrame > 0 && !playTimer) {
    onionCtx.putImageData(frames[currentFrame - 1], 0, 0);
  }

  document.getElementById("frameIndicator").textContent =
    `Frame ${currentFrame + 1} / ${frames.length}`;

  if (rebuildStrip) {
    renderTimeline();
    renderLayerPanel();
  } else {
    timelineStrip.querySelectorAll(".frame-card").forEach((card, i) => {
      card.classList.toggle("active", i === currentFrame);
    });
    scrollToActiveFrame();
  }
}

function renderLayerPanel() {
  document.getElementById("addLayerBtn").disabled = layers.length >= 32;
  layerList.replaceChildren(...layers.slice().reverse().map((layer) => {
    const row = document.createElement("div");
    row.className = "layer-row";
    row.classList.toggle("active", layer.id === activeLayerId);

    const selectButton = document.createElement("button");
    selectButton.type = "button";
    selectButton.className = "layer-select";
    selectButton.textContent = layer.name;
    selectButton.setAttribute("aria-pressed", String(layer.id === activeLayerId));
    selectButton.disabled = !layer.visible;
    selectButton.addEventListener("click", () => {
      if (activeProjectIsCommunity || layer.id === activeLayerId) return;
      commitSelection();
      saveCurrentFrame();
      activeLayerId = layer.id;
      loadFrame(currentFrame, true);
    });

    const visibility = document.createElement("input");
    visibility.type = "checkbox";
    visibility.checked = layer.visible;
    visibility.title = `${layer.visible ? "Hide" : "Show"} ${layer.name}`;
    visibility.setAttribute("aria-label", `${layer.visible ? "Hide" : "Show"} ${layer.name}`);
    visibility.addEventListener("change", () => {
      if (activeProjectIsCommunity) return;
      commitSelection();
      saveCurrentFrame();
      recordHistory();
      layer.visible = visibility.checked;
      refreshCompositeFrames();
      loadFrame(currentFrame, true);
      scheduleProjectSave();
    });

    const renameButton = document.createElement("button");
    renameButton.type = "button";
    renameButton.textContent = "Rename";
    renameButton.addEventListener("click", () => {
      if (activeProjectIsCommunity) return;
      const name = window.prompt("Rename layer", layer.name);
      if (name === null) return;
      const trimmedName = name.trim();
      if (!trimmedName || trimmedName.length > 40) {
        window.alert("Layer names must be between 1 and 40 characters.");
        return;
      }
      recordHistory();
      layer.name = trimmedName;
      renderLayerPanel();
      scheduleProjectSave();
    });

    const deleteButton = document.createElement("button");
    deleteButton.type = "button";
    deleteButton.textContent = "Delete";
    deleteButton.disabled = layers.length === 1;
    deleteButton.addEventListener("click", () => {
      if (activeProjectIsCommunity || layers.length === 1) return;
      commitSelection();
      saveCurrentFrame();
      recordHistory();
      const deletedIndex = layers.indexOf(layer);
      layers.splice(deletedIndex, 1);
      if (activeLayerId === layer.id) {
        activeLayerId = layers[Math.min(deletedIndex, layers.length - 1)].id;
      }
      refreshCompositeFrames();
      loadFrame(currentFrame, true);
      scheduleProjectSave();
    });

    row.append(visibility, selectButton, renameButton, deleteButton);
    return row;
  }));
}

document.getElementById("addLayerBtn").addEventListener("click", () => {
  if (activeProjectIsCommunity || playTimer) return;
  if (layers.length >= 32) {
    window.alert("Projects can contain up to 32 layers.");
    return;
  }
  commitSelection();
  saveCurrentFrame();
  recordHistory();
  const layerNumber = layers.length + 1;
  const newLayer = {
    id: getLayerId(),
    name: `Layer ${layerNumber}`,
    visible: true,
    frames: frames.map(() => ctx.createImageData(drawCanvas.width, drawCanvas.height))
  };
  layers.push(newLayer);
  activeLayerId = newLayer.id;
  loadFrame(currentFrame, true);
  scheduleProjectSave();
});

// --- 3. Timeline & Tool Actions ---
function addBlankFrame() {
  if (activeProjectIsCommunity || playTimer) return;
  commitSelection();
  saveCurrentFrame();
  recordHistory();
  for (const layer of layers) {
    layer.frames.splice(currentFrame + 1, 0, ctx.createImageData(drawCanvas.width, drawCanvas.height));
  }
  frames.splice(currentFrame + 1, 0, ctx.createImageData(drawCanvas.width, drawCanvas.height));
  loadFrame(currentFrame + 1, true);
}

document.getElementById("penBtn").onclick = () => setTool("pen");
document.getElementById("eraserBtn").onclick = () => setTool("eraser");

function setTool(selected) {
  tool = selected;
  document.getElementById("penBtn").classList.toggle("active", tool === "pen");
  document.getElementById("eraserBtn").classList.toggle("active", tool === "eraser");
  document.getElementById("selectBtn").classList.toggle("active", tool === "select");
  document.getElementById("lassoBtn").classList.toggle("active", tool === "lasso");
}

document.getElementById("onionBtn").onclick = (e) => {
  commitSelection();
  onionEnabled = !onionEnabled;
  e.target.textContent = `Onion Skin: ${onionEnabled ? "ON" : "OFF"}`;
  e.target.classList.toggle("active", onionEnabled);
  loadFrame(currentFrame);
};

document.getElementById("clearBtn").onclick = () => {
  if (activeProjectIsCommunity || playTimer || !getActiveLayer().visible) return;
  commitSelection();
  saveCurrentFrame();
  recordHistory();
  ctx.clearRect(0, 0, drawCanvas.width, drawCanvas.height);
  saveCurrentFrame();
  updateSingleThumbnail(currentFrame);
};

document.getElementById("prevBtn").onclick = () => {
  if (currentFrame > 0) { commitSelection(); saveCurrentFrame(); loadFrame(currentFrame - 1); }
};

document.getElementById("nextBtn").onclick = () => {
  if (currentFrame < frames.length - 1) { commitSelection(); saveCurrentFrame(); loadFrame(currentFrame + 1); }
};

document.getElementById("dupFrameBtn").onclick = () => {
  if (activeProjectIsCommunity || playTimer) return;
  commitSelection();
  saveCurrentFrame();
  recordHistory();
  for (const layer of layers) {
    const source = layer.frames[currentFrame];
    layer.frames.splice(currentFrame + 1, 0, new ImageData(
      new Uint8ClampedArray(source.data), drawCanvas.width, drawCanvas.height
    ));
  }
  frames.splice(currentFrame + 1, 0, frames[currentFrame]);
  loadFrame(currentFrame + 1, true);
};

document.getElementById("delFrameBtn").onclick = () => {
  if (activeProjectIsCommunity || playTimer || frames.length === 1) return;
  commitSelection();
  saveCurrentFrame();
  recordHistory();
  for (const layer of layers) layer.frames.splice(currentFrame, 1);
  frames.splice(currentFrame, 1);
  loadFrame(Math.max(0, currentFrame - 1), true);
};

// --- 4. Playback Loop ---
document.getElementById("playBtn").onclick = (e) => {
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
    const fps = Math.max(1, Number(document.getElementById("fpsInput").value) || 12);
    playTimer = setInterval(() => {
      loadFrame((currentFrame + 1) % frames.length);
    }, 1000 / fps);
    updateHistoryButtons();
  }
};

// Initialize timeline on load
renderTimeline();
renderLayerPanel();
updateHistoryButtons();

// --- 5. Brush Cursor Ring ---
const brushCursor = document.getElementById("brushCursor");
const brushSizeInput = document.getElementById("brushSize");

function updateBrushCursor(e) {
  if (playTimer || tool === "select" || tool === "lasso" || !getActiveLayer().visible) {
    brushCursor.hidden = true;
    return;
  }

  const rect = drawCanvas.getBoundingClientRect();
  const scale = rect.width / drawCanvas.width;
  const diameter = Math.max(2, Number(brushSizeInput.value) * scale);

  brushCursor.style.width = `${diameter}px`;
  brushCursor.style.height = `${diameter}px`;

  if (e) {
    brushCursor.style.left = `${e.clientX - rect.left}px`;
    brushCursor.style.top = `${e.clientY - rect.top}px`;
  }

  // Optional: tint the ring lightly to match the active brush or eraser
  brushCursor.style.backgroundColor =
    tool === "eraser" ? "rgba(255, 255, 255, 0.35)" : "transparent";

  brushCursor.hidden = false;
}

drawCanvas.addEventListener("pointerenter", updateBrushCursor);
drawCanvas.addEventListener("pointermove", updateBrushCursor);
drawCanvas.addEventListener("pointerleave", () => {
  brushCursor.hidden = true;
});

// Resize the ring immediately if you adjust the slider or use the scroll wheel
brushSizeInput.addEventListener("input", () => {
  updateBrushCursor();
});
drawCanvas.addEventListener("wheel", (e) => {
  e.preventDefault();
  const step = e.deltaY < 0 ? 1 : -1;
  brushSizeInput.value = Math.min(30, Math.max(1, Number(brushSizeInput.value) + step));
  updateBrushCursor(e);
}, { passive: false });

// --- 6. Export Animation ---
const exportBtn = document.getElementById("exportBtn");
const exportDialog = document.getElementById("exportDialog");
const exportFormatInput = document.getElementById("exportFormatInput");
const exportResolutionInput = document.getElementById("exportResolutionInput");
const exportStatus = document.getElementById("exportStatus");
const confirmExportBtn = document.getElementById("confirmExportBtn");
const cancelExportBtn = document.getElementById("cancelExportBtn");

const FFMPEG_VERSION = "0.13.0";
const FFMPEG_UTIL_VERSION = "0.13.0";
const FFMPEG_CORE_VERSION = "0.13.0";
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
        if (isExporting && Number.isFinite(progress)) {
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

async function encodeAnimation(ffmpeg, format, dimensions, fps) {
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
      exportStatus.textContent = `Preparing frames ${index + 1}/${frames.length}...`;
      exportCtx.fillStyle = "#ffffff";
      exportCtx.fillRect(0, 0, exportCanvas.width, exportCanvas.height);
      helperCtx.putImageData(frames[index], 0, 0);
      exportCtx.drawImage(helperCanvas, 0, 0, exportCanvas.width, exportCanvas.height);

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
    exportStatus.textContent = "Encoding animation...";
    const exitCode = await ffmpeg.exec(args);
    if (exitCode !== 0) throw new Error(`Encoder exited with code ${exitCode}.`);

    const output = await ffmpeg.readFile(outputPath);
    if (!(output instanceof Uint8Array)) throw new Error("The encoder returned an invalid file.");
    return new Blob([output], { type: format.mimeType });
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

exportBtn.addEventListener("click", () => {
  if (playTimer || isExporting) return;
  commitSelection();
  saveCurrentFrame();
  exportStatus.textContent = "";
  delete exportStatus.dataset.error;
  exportDialog.showModal();
});

cancelExportBtn.addEventListener("click", () => {
  if (!isExporting) exportDialog.close();
});

exportDialog.addEventListener("cancel", (event) => {
  if (isExporting) event.preventDefault();
});

confirmExportBtn.addEventListener("click", async () => {
  if (isExporting || frames.length === 0) return;

  const format = exportFormats[exportFormatInput.value];
  if (!format) {
    exportStatus.textContent = "Choose a supported file type.";
    exportStatus.dataset.error = "true";
    return;
  }

  isExporting = true;
  confirmExportBtn.disabled = true;
  cancelExportBtn.disabled = true;
  exportFormatInput.disabled = true;
  exportResolutionInput.disabled = true;
  exportStatus.textContent = "Choose where to save the animation...";
  delete exportStatus.dataset.error;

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
          exportStatus.textContent = "Export cancelled.";
          return;
        }
        throw error;
      }
    }

    const dimensions = getExportDimensions(exportResolutionInput.value);
    const fps = Math.min(60, Math.max(1, Number(document.getElementById("fpsInput").value) || 12));
    exportStatus.textContent = "Loading encoder (about 35 MB on the first export)...";
    const ffmpeg = await getFFmpeg();
    const blob = await encodeAnimation(ffmpeg, format, dimensions, fps);

    if (fileHandle) {
      const writable = await fileHandle.createWritable();
      await writable.write(blob);
      await writable.close();
    } else {
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `animation.${format.extension}`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    exportStatus.textContent =
      `Saved ${format.extension.toUpperCase()} at ${dimensions.width} x ${dimensions.height}.`;
  } catch (error) {
    exportStatus.textContent = `Export failed: ${error.message}`;
    exportStatus.dataset.error = "true";
  } finally {
    isExporting = false;
    confirmExportBtn.disabled = false;
    cancelExportBtn.disabled = false;
    exportFormatInput.disabled = false;
    exportResolutionInput.disabled = false;
  }
});

const selectionBox = document.getElementById('selectionBox');
const selectBtn = document.getElementById('selectBtn');
const lassoBtn = document.getElementById('lassoBtn');

// Offscreen canvas to hold cut pixels with transparency intact
const floatCanvas = document.createElement('canvas');
const floatCtx = floatCanvas.getContext('2d');

// Remove currentTool; use 'tool' as the single source of truth
let selState = 'idle';
let selRect = { x: 0, y: 0, w: 0, h: 0 };
let dragStart = { x: 0, y: 0 };
let baseImageData = null; // Stores canvas state behind the floating selection
let selectionHistoryRecorded = false;
let selectionRotation = 0;
let lassoPoints = [];
let transformStart = null;

for (const handleName of ["nw", "n", "ne", "e", "se", "s", "sw", "w", "rotate"]) {
  const handle = document.createElement("span");
  handle.className = "transform-handle";
  handle.dataset.handle = handleName;
  handle.setAttribute("aria-hidden", "true");
  selectionBox.appendChild(handle);
}

// Activate Select Tool
selectBtn.addEventListener('click', () => {
  commitSelection();
  setTool('select');
  document.querySelectorAll('.toolbar button').forEach(b => b.classList.remove('active'));
  selectBtn.classList.add('active');
  document.getElementById('brushCursor').hidden = true;
});

lassoBtn.addEventListener('click', () => {
  commitSelection();
  setTool('lasso');
  document.querySelectorAll('.toolbar button').forEach(b => b.classList.remove('active'));
  lassoBtn.classList.add('active');
  document.getElementById('brushCursor').hidden = true;
});

// Call commitSelection() whenever switching tools or changing frames.
document.getElementById('penBtn').addEventListener('click', () => { commitSelection(); setTool('pen'); });
document.getElementById('eraserBtn').addEventListener('click', () => { commitSelection(); setTool('eraser'); });

function getCanvasCoords(e) {
  const rect = drawCanvas.getBoundingClientRect();
  return {
    x: Math.round((e.clientX - rect.left) * (drawCanvas.width / rect.width)),
    y: Math.round((e.clientY - rect.top) * (drawCanvas.height / rect.height))
  };
}

function updateBoxUI() {
  const rect = drawCanvas.getBoundingClientRect();
  const scaleX = rect.width / drawCanvas.width;
  const scaleY = rect.height / drawCanvas.height;
  selectionBox.style.left = `${selRect.x * scaleX}px`;
  selectionBox.style.top = `${selRect.y * scaleY}px`;
  selectionBox.style.width = `${selRect.w * scaleX}px`;
  selectionBox.style.height = `${selRect.h * scaleY}px`;
  selectionBox.style.transform = `rotate(${selectionRotation}rad)`;
}

function drawFloatingSelection() {
  const centerX = selRect.x + selRect.w / 2;
  const centerY = selRect.y + selRect.h / 2;
  ctx.save();
  ctx.translate(centerX, centerY);
  ctx.rotate(selectionRotation);
  ctx.drawImage(floatCanvas, -selRect.w / 2, -selRect.h / 2, selRect.w, selRect.h);
  ctx.restore();
}

function extractSelection(polygon) {
  const x = Math.max(0, Math.floor(Math.min(...polygon.map((point) => point.x))));
  const y = Math.max(0, Math.floor(Math.min(...polygon.map((point) => point.y))));
  const right = Math.min(drawCanvas.width, Math.ceil(Math.max(...polygon.map((point) => point.x))));
  const bottom = Math.min(drawCanvas.height, Math.ceil(Math.max(...polygon.map((point) => point.y))));
  const width = right - x;
  const height = bottom - y;
  if (width < 3 || height < 3) {
    commitSelection();
    return;
  }

  selRect = { x, y, w: width, h: height };
  selectionRotation = 0;
  floatCanvas.width = width;
  floatCanvas.height = height;
  helperCtx.putImageData(getActiveLayer().frames[currentFrame], 0, 0);
  floatCtx.clearRect(0, 0, width, height);
  floatCtx.drawImage(helperCanvas, -x, -y);
  floatCtx.globalCompositeOperation = "destination-in";
  floatCtx.beginPath();
  polygon.forEach((point, index) => {
    const localX = point.x - x;
    const localY = point.y - y;
    if (index === 0) floatCtx.moveTo(localX, localY);
    else floatCtx.lineTo(localX, localY);
  });
  floatCtx.closePath();
  floatCtx.fillStyle = "#fff";
  floatCtx.fill();
  floatCtx.globalCompositeOperation = "source-over";

  ctx.save();
  ctx.globalCompositeOperation = "destination-out";
  ctx.beginPath();
  polygon.forEach((point, index) => {
    if (index === 0) ctx.moveTo(point.x, point.y);
    else ctx.lineTo(point.x, point.y);
  });
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  baseImageData = ctx.getImageData(0, 0, drawCanvas.width, drawCanvas.height);
  drawFloatingSelection();
  selState = "selected";
  selectionBox.classList.add("ready-to-move");
  selectionBox.hidden = false;
  updateBoxUI();
}

drawCanvas.addEventListener('pointerdown', (e) => {
  if (activeProjectIsCommunity || !getActiveLayer().visible ||
      (tool !== 'select' && tool !== 'lasso')) return;
  const pos = getCanvasCoords(e);

  if (
    tool === "select" &&
    selState === 'selected' &&
    pos.x >= selRect.x && pos.x <= selRect.x + selRect.w &&
    pos.y >= selRect.y && pos.y <= selRect.y + selRect.h
  ) {
    selState = 'moving';
    selectionHistoryRecorded = false;
    dragStart = { x: pos.x - selRect.x, y: pos.y - selRect.y };
    return;
  }

  commitSelection();
  selState = tool === "lasso" ? "lassoing" : "selecting";
  dragStart = pos;
  selRect = { x: pos.x, y: pos.y, w: 0, h: 0 };
  lassoPoints = [pos];
  updateBoxUI();
  selectionBox.hidden = false;
});

selectionBox.addEventListener("pointerdown", (event) => {
  if (activeProjectIsCommunity || selState !== "selected") return;
  const handle = event.target.closest(".transform-handle");
  if (!handle) return;
  event.preventDefault();
  event.stopPropagation();
  const pos = getCanvasCoords(event);
  const centerX = selRect.x + selRect.w / 2;
  const centerY = selRect.y + selRect.h / 2;
  transformStart = {
    handle: handle.dataset.handle,
    rect: { ...selRect },
    rotation: selectionRotation,
    centerX,
    centerY,
    pointerAngle: Math.atan2(pos.y - centerY, pos.x - centerX)
  };
  recordHistory();
  selState = "transforming";
});

window.addEventListener('pointermove', (e) => {
  if (activeProjectIsCommunity || (tool !== 'select' && tool !== 'lasso')) return;
  const pos = getCanvasCoords(e);

  if (selState === 'selecting') {
    selRect.x = Math.min(dragStart.x, pos.x);
    selRect.y = Math.min(dragStart.y, pos.y);
    selRect.w = Math.abs(pos.x - dragStart.x);
    selRect.h = Math.abs(pos.y - dragStart.y);
    updateBoxUI();
  } else if (selState === "lassoing") {
    const last = lassoPoints[lassoPoints.length - 1];
    if (Math.hypot(pos.x - last.x, pos.y - last.y) >= 2) lassoPoints.push(pos);
    const xs = lassoPoints.map((point) => point.x);
    const ys = lassoPoints.map((point) => point.y);
    selRect = {
      x: Math.min(...xs),
      y: Math.min(...ys),
      w: Math.max(...xs) - Math.min(...xs),
      h: Math.max(...ys) - Math.min(...ys)
    };
    updateBoxUI();
  } else if (selState === 'moving') {
    if (!selectionHistoryRecorded) {
      recordHistory();
      selectionHistoryRecorded = true;
    }
    selRect.x = pos.x - dragStart.x;
    selRect.y = pos.y - dragStart.y;
    updateBoxUI();

    ctx.putImageData(baseImageData, 0, 0);
    drawFloatingSelection();
  } else if (selState === "transforming" && transformStart) {
    const transform = transformStart;
    if (transform.handle === "rotate") {
      const pointerAngle = Math.atan2(pos.y - transform.centerY, pos.x - transform.centerX);
      selectionRotation = transform.rotation + pointerAngle - transform.pointerAngle;
    } else {
      const radians = transform.rotation;
      const dx = pos.x - transform.centerX;
      const dy = pos.y - transform.centerY;
      const localX = dx * Math.cos(radians) + dy * Math.sin(radians);
      const localY = -dx * Math.sin(radians) + dy * Math.cos(radians);
      const handle = transform.handle;
      const fixedX = handle.includes("w") ? transform.rect.w / 2
        : handle.includes("e") ? -transform.rect.w / 2 : 0;
      const fixedY = handle.includes("n") ? transform.rect.h / 2
        : handle.includes("s") ? -transform.rect.h / 2 : 0;
      const movingX = handle.includes("w") || handle.includes("e") ? localX : 0;
      const movingY = handle.includes("n") || handle.includes("s") ? localY : 0;
      const width = handle.includes("w") || handle.includes("e")
        ? Math.max(3, Math.abs(fixedX - movingX)) : transform.rect.w;
      const height = handle.includes("n") || handle.includes("s")
        ? Math.max(3, Math.abs(fixedY - movingY)) : transform.rect.h;
      const centerLocalX = handle.includes("w") || handle.includes("e")
        ? (fixedX + movingX) / 2 : 0;
      const centerLocalY = handle.includes("n") || handle.includes("s")
        ? (fixedY + movingY) / 2 : 0;
      const centerX = transform.centerX + centerLocalX * Math.cos(radians) - centerLocalY * Math.sin(radians);
      const centerY = transform.centerY + centerLocalX * Math.sin(radians) + centerLocalY * Math.cos(radians);
      selRect = { x: centerX - width / 2, y: centerY - height / 2, w: width, h: height };
    }
    updateBoxUI();
    ctx.putImageData(baseImageData, 0, 0);
    drawFloatingSelection();
  }
});

window.addEventListener('pointerup', () => {
  if (activeProjectIsCommunity || (tool !== 'select' && tool !== 'lasso')) return;

  if (selState === 'selecting') {
    extractSelection([
      { x: selRect.x, y: selRect.y },
      { x: selRect.x + selRect.w, y: selRect.y },
      { x: selRect.x + selRect.w, y: selRect.y + selRect.h },
      { x: selRect.x, y: selRect.y + selRect.h }
    ]);
  } else if (selState === "lassoing") {
    if (lassoPoints.length < 3) {
      commitSelection();
      return;
    }
    extractSelection(lassoPoints);
  } else if (selState === 'moving') {
    selState = 'selected';
  } else if (selState === "transforming") {
    selState = "selected";
    transformStart = null;
  }
});

function commitSelection() {
  if (selState === "selected" || selState === "moving" || selState === "transforming") {
    ctx.globalCompositeOperation = "source-over";
    ctx.putImageData(baseImageData, 0, 0);
    drawFloatingSelection();
    saveCurrentFrame();
    updateSingleThumbnail(currentFrame);
  }
  selState = "idle";
  selectionBox.hidden = true;
  selectionBox.classList.remove("ready-to-move");
  selectionBox.style.transform = "";
  selectionBox.style.clipPath = "";
  selectionRotation = 0;
  transformStart = null;
  baseImageData = null;
}

const settingsBtn = document.getElementById('settingsBtn');
const settingsDiv = document.getElementById('settings-header');
const closeSettingsBtn = document.getElementById('closeSettingsBtn');

const mode1Btn = document.getElementById('mode1Btn');
const mode2Btn = document.getElementById('mode2Btn');
const bgColorPicker = document.getElementById('bgColorPicker');
const textColorPicker = document.getElementById('textColorPicker');
const themeBtn = document.getElementById('themeBtn');

let currentMode = 'mode1';
let isDark = false;

function applyColors(bg, text) {
  document.documentElement.style.setProperty('--bg-color', bg);
  document.documentElement.style.setProperty('--text-color', text);
  document.body.style.backgroundColor = bg;
  document.body.style.color = text;
}

// Show / Hide settings div
settingsBtn.addEventListener('click', () => {
  settingsDiv.hidden = !settingsDiv.hidden;
});

closeSettingsBtn.addEventListener('click', () => {
  settingsDiv.hidden = true;
});

// Switch between Mode 1 and Mode 2
function setMode(selected) {
  currentMode = selected;

  mode1Btn.classList.toggle('active', selected === 'mode1');
  mode2Btn.classList.toggle('active', selected === 'mode2');

  if (selected === 'mode1') {
    // Show moon button, hide custom pickers
    themeBtn.hidden = false;
    bgColorPicker.hidden = true;
    textColorPicker.hidden = true;
    applyColors(isDark ? '#18181b' : '#ffffff', isDark ? '#f4f4f5' : '#111111');
  } else {
    // Hide moon button, show custom pickers
    themeBtn.hidden = true;
    bgColorPicker.hidden = false;
    textColorPicker.hidden = false;
    applyColors(bgColorPicker.value, textColorPicker.value);
  }
}

mode1Btn.addEventListener('click', () => setMode('mode1'));
mode2Btn.addEventListener('click', () => setMode('mode2'));

// Make sure you ONLY have this one click listener for themeBtn!
themeBtn.addEventListener('click', () => {
  isDark = !isDark;
  setMode('mode1');
});

// Live updates for Mode 2 color pickers
bgColorPicker.addEventListener('input', () => {
  if (currentMode === 'mode2') {
    applyColors(bgColorPicker.value, textColorPicker.value);
  }
});

textColorPicker.addEventListener('input', () => {
  if (currentMode === 'mode2') {
    applyColors(bgColorPicker.value, textColorPicker.value);
  }
});

const audioUploadBtn = document.getElementById('audioUploadBtn');
const audioInput = document.getElementById('audioInput');
const audioFileName = document.getElementById('audioFileName');

let bgAudio = new Audio();
const waveCanvas = document.getElementById('waveformCanvas');
const waveCtx = waveCanvas.getContext('2d');

let wavePeaks = []; // Stores normalized peak heights (0 to 1)
let decodedAudioBuffer = null;
let bgAudioUrl = null;
let bgAudioFileName = null;

const exportProjectBtn = document.getElementById("exportProjectBtn");
const importProjectBtn = document.getElementById("importProjectBtn");
const projectInput = document.getElementById("projectInput");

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

async function createProjectFile() {
  const projectFrames = frames.map(imageDataToDataUrl);
  const projectLayers = layers.map((layer) => ({
    id: layer.id,
    name: layer.name,
    visible: layer.visible,
    frames: layer.frames.map(imageDataToDataUrl)
  }));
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
    fps: Number(document.getElementById("fpsInput").value) || 12,
    frames: projectFrames,
    layers: projectLayers,
    audio
  })], { type: "application/json" });
}

exportProjectBtn.addEventListener("click", async () => {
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
  if (audio === null) return null;
  if (!audio || typeof audio.name !== "string" || !audio.name ||
      typeof audio.data !== "string" ||
      !/^data:(?:audio\/[a-zA-Z0-9.+-]+|application\/octet-stream);base64,[A-Za-z0-9+/]*={0,2}$/.test(audio.data)) {
    throw new Error("The project contains invalid audio data.");
  }

  const [header, encoded] = audio.data.split(",", 2);
  const mimeType = header.slice(5, header.indexOf(";"));
  const binary = atob(encoded);
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  return new File([bytes], audio.name, { type: mimeType });
}

async function decodeProjectFrame(dataUrl) {
  if (typeof dataUrl !== "string" || !dataUrl.startsWith("data:image/png;base64,")) {
    throw new Error("The project contains an invalid frame.");
  }

  const image = new Image();
  image.src = dataUrl;
  await image.decode();
  if (image.width !== drawCanvas.width || image.height !== drawCanvas.height) {
    throw new Error("The project frame dimensions do not match this canvas.");
  }

  const frameCanvas = document.createElement("canvas");
  frameCanvas.width = drawCanvas.width;
  frameCanvas.height = drawCanvas.height;
  const frameCtx = frameCanvas.getContext("2d", { willReadFrequently: true });
  frameCtx.drawImage(image, 0, 0);
  return frameCtx.getImageData(0, 0, drawCanvas.width, drawCanvas.height);
}

async function parseProjectFile(file) {
  const project = JSON.parse(await file.text());
  if (!project || project.format !== "astroproj" || project.version !== 1) {
    throw new Error("This is not a supported .astroproj file.");
  }
  if (project.width !== drawCanvas.width || project.height !== drawCanvas.height) {
    throw new Error("This project uses canvas dimensions that are not supported.");
  }
  if (!Number.isFinite(project.fps) || project.fps < 1 || project.fps > 60) {
    throw new Error("The project contains an invalid frame rate.");
  }
  if (!Array.isArray(project.frames) || project.frames.length === 0) {
    throw new Error("The project does not contain any frames.");
  }

  const audioFile = decodeProjectAudio(project.audio);
  const loadedFrames = await Promise.all(project.frames.map(decodeProjectFrame));
  let loadedLayers;
  if (project.layers === undefined) {
    loadedLayers = [{
      id: "layer-1",
      name: "Layer 1",
      visible: true,
      frames: loadedFrames
    }];
  } else {
    if (!Array.isArray(project.layers) || project.layers.length === 0 || project.layers.length > 32) {
      throw new Error("The project must contain between 1 and 32 layers.");
    }
    const layerIds = new Set();
    loadedLayers = await Promise.all(project.layers.map(async (layer) => {
      if (!layer || typeof layer.id !== "string" || !layer.id ||
          layerIds.has(layer.id) || typeof layer.name !== "string" ||
          !layer.name.trim() || layer.name.length > 40 || typeof layer.visible !== "boolean" ||
          !Array.isArray(layer.frames) || layer.frames.length !== loadedFrames.length) {
        throw new Error("The project contains an invalid layer.");
      }
      layerIds.add(layer.id);
      return {
        id: layer.id,
        name: layer.name,
        visible: layer.visible,
        frames: await Promise.all(layer.frames.map(decodeProjectFrame))
      };
    }));
  }
  return { fps: project.fps, frames: loadedFrames, layers: loadedLayers, audioFile };
}

importProjectBtn.addEventListener("click", () => {
  if (!playTimer) projectInput.click();
});

projectInput.addEventListener("change", async () => {
  const file = projectInput.files[0];
  projectInput.value = "";
  if (!file) return;

  try {
    const project = await parseProjectFile(file);
    commitSelection();
    saveCurrentFrame();
    frames = project.frames;
    layers = cloneLayers(project.layers);
    activeLayerId = layers[0].id;
    refreshCompositeFrames();
    currentFrame = 0;
    clearHistory();
    document.getElementById("fpsInput").value = project.fps;
    loadFrame(0, true);

    if (project.audioFile) {
      await loadAudioFile(project.audioFile);
    } else {
      clearAudioFile();
    }
  } catch (error) {
    alert(`Could not import project: ${error.message}`);
  }
});

audioUploadBtn.addEventListener('click', () => audioInput.click());

bgAudio.addEventListener('ended', () => {
  if (!playTimer) return;
  clearInterval(playTimer);
  playTimer = null;
  document.getElementById("playBtn").textContent = "Play";
  loadFrame(currentFrame);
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
  audioFileName.textContent = file.name;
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
    audioFileName.textContent = `${file.name} (could not decode)`;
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
  audioFileName.textContent = "No audio";
  drawWaveform(0);
  scheduleProjectSave();
}

audioInput.addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (file) await loadAudioFile(file);
});

// 2. Sample the audio buffer into clean bars across the canvas width
function extractPeaks(audioBuffer) {
  // Match internal canvas resolution to its displayed CSS width
  waveCanvas.width = Math.max(160, waveCanvas.clientWidth || 720);

  const channelData = audioBuffer.getChannelData(0); // First audio channel
  const totalBars = Math.floor(waveCanvas.width / 3); // 2px bar + 1px gap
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

// 3. Render the full-width waveform + moving playhead line
function drawWaveform(progress = 0) {
  const width = waveCanvas.width;
  const height = waveCanvas.height;
  waveCtx.clearRect(0, 0, width, height);

  if (wavePeaks.length === 0) return;

  const textColor = getComputedStyle(document.documentElement)
    .getPropertyValue('--text-color')
    .trim() || '#3b82f6';

  const centerY = height / 2;

  wavePeaks.forEach((peak, i) => {
    const x = i * 3;
    const barProgress = i / wavePeaks.length;
    const barHeight = Math.max(2, peak * (height - 8));

    // Highlight played section vs unplayed section
    waveCtx.globalAlpha = barProgress <= progress ? 1.0 : 0.35;
    waveCtx.fillStyle = textColor;

    // Draw mirrored top-and-bottom waveform bar
    waveCtx.fillRect(x, centerY - barHeight / 2, 2, barHeight);
  });

  // Draw vertical playhead line
  waveCtx.globalAlpha = 1.0;
  waveCtx.fillStyle = '#ef4444';
  waveCtx.fillRect(progress * width, 0, 2, height);
}

// 4. Keep the playhead moving smoothly while audio plays
function updateWaveformPlayhead() {
  if (bgAudio.duration && !bgAudio.paused) {
    drawWaveform(bgAudio.currentTime / bgAudio.duration);
  }
  requestAnimationFrame(updateWaveformPlayhead);
}
updateWaveformPlayhead();

// 5. Bonus: Click anywhere on the waveform to scrub/jump to that spot!
waveCanvas.addEventListener('click', (e) => {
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
let projectDatabasePromise = null;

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
      request.result.createObjectStore(PROJECT_STORE, { keyPath: "id" });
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
    projectGrid.replaceChildren(...projects.map((project) => createProjectCard(project, {
      onOpen: () => openStoredProject(project.id)
    })));
    document.getElementById("projectCount").textContent =
      `${projects.length} ${projects.length === 1 ? "project" : "projects"}`;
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
  document.getElementById("activeProjectTitle").textContent = activeProjectName;
  document.title = `${activeProjectName} - Astroping's Animation Thing`;
}

function showProjectEditor() {
  homeView.hidden = true;
  editorView.hidden = false;
  editorView.classList.toggle("community-view", activeProjectIsCommunity);
  document.getElementById("renameActiveProjectBtn").hidden = activeProjectIsCommunity;
  document.getElementById("drawCanvas").style.pointerEvents =
    activeProjectIsCommunity ? "none" : "";
  drawCanvas.style.cursor = activeProjectIsCommunity ? "default" : "crosshair";
  projectSaveStatus.textContent = activeProjectIsCommunity
    ? "Community project · View only"
    : "Saved in this browser";
  updateProjectTitle();
}

function stopPlaybackForNavigation() {
  if (!playTimer) return;
  clearInterval(playTimer);
  playTimer = null;
  bgAudio.pause();
  document.getElementById("playBtn").textContent = "Play";
  updateHistoryButtons();
}

async function loadProjectIntoEditor(project, id, name, isCommunityCopy = false) {
  stopPlaybackForNavigation();
  commitSelection();
  activeProjectId = id;
  activeProjectName = name;
  activeProjectIsCommunity = isCommunityCopy;
  frames = project.frames;
  layers = cloneLayers(project.layers);
  activeLayerId = layers[0].id;
  refreshCompositeFrames();
  currentFrame = 0;
  clearHistory();
  document.getElementById("fpsInput").value = project.fps;
  loadFrame(0, true);

  if (project.audioFile) {
    await loadAudioFile(project.audioFile);
  } else {
    clearAudioFile();
  }

  projectSaveStatus.textContent = isCommunityCopy
    ? "Community project · View only"
    : "Saved in this browser";
  showProjectEditor();
}

async function openStoredProject(id) {
  setHomeStatus(libraryStatus, "Opening project...");
  try {
    const record = await getStoredProject(id);
    if (!record) throw new Error("This project no longer exists in local storage.");
    const file = new File([record.data], `${record.name}.astroproj`, { type: "application/json" });
    const project = await parseProjectFile(file);
    await loadProjectIntoEditor(project, record.id, record.name);
  } catch (error) {
    setHomeStatus(libraryStatus, `Could not open project: ${error.message}`, true);
  }
}

async function persistActiveProject() {
  if (activeProjectIsCommunity) return;
  if (!activeProjectId) return;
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
      projectSaveStatus.textContent = "Saving...";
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
        if (activeProjectId === projectId) {
          projectSaveStatus.textContent = activeProjectIsCommunity
            ? "Community copy saved in this browser"
            : "Saved in this browser";
        }
      } catch (error) {
        if (activeProjectId === projectId) {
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
    frames = [ctx.createImageData(drawCanvas.width, drawCanvas.height)];
    layers = [{
      id: getLayerId(),
      name: "Layer 1",
      visible: true,
      frames: [ctx.createImageData(drawCanvas.width, drawCanvas.height)]
    }];
    activeLayerId = layers[0].id;
    currentFrame = 0;
    clearHistory();
    document.getElementById("fpsInput").value = "12";
    clearAudioFile();
    loadFrame(0, true);
    showProjectEditor();
    await persistActiveProject();
    await refreshLocalProjects();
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
    activeProjectId = null;
    activeProjectIsCommunity = false;
    editorView.classList.remove("community-view");
    homeView.hidden = false;
    editorView.hidden = true;
    document.title = "Astroping's Animation Thing";
    await refreshLocalProjects();
  } catch (error) {
    setHomeStatus(libraryStatus, `Could not save project before leaving: ${error.message}`, true);
  }
}

async function importProjectToLibrary(file, name = file.name.replace(/\.astroproj$/i, "")) {
  const project = await parseProjectFile(file);
  const id = createProjectId();
  await loadProjectIntoEditor(project, id, name || "Imported project");
  await persistActiveProject();
  await refreshLocalProjects();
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

    communityGrid.replaceChildren(...projects.map((project) => createProjectCard(project, {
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
  submissionStatus.textContent = message;
  submissionStatus.dataset.error = String(isError);
}

document.getElementById("openSubmissionDialogBtn").disabled = !isCommunityDatabaseConfigured();
document.getElementById("openSubmissionDialogBtn").addEventListener("click", () => {
  communitySubmissionForm.reset();
  setSubmissionStatus("");
  communitySubmissionDialog.showModal();
});
document.getElementById("cancelSubmissionBtn").addEventListener("click", () => {
  communitySubmissionDialog.close();
});
communitySubmissionForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const [file] = document.getElementById("submissionFileInput").files;
  const title = document.getElementById("submissionTitleInput").value.trim();
  const author = document.getElementById("submissionAuthorInput").value.trim();
  const description = document.getElementById("submissionDescriptionInput").value.trim();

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

  submitProjectBtn.disabled = true;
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
    communitySubmissionDialog.close();
    setHomeStatus(communityStatus, "Submission received. It will appear in the gallery after review.");
  } catch (error) {
    setSubmissionStatus(`Could not submit project: ${error.message}`, true);
  } finally {
    submitProjectBtn.disabled = false;
  }
});

document.getElementById("newProjectBtn").addEventListener("click", () => startNewProject());
document.getElementById("backToProjectsBtn").addEventListener("click", returnToProjects);
document.getElementById("renameActiveProjectBtn").addEventListener("click", async () => {
  const name = window.prompt("Rename project", activeProjectName);
  if (name === null) return;
  const trimmedName = name.trim();
  if (!trimmedName) {
    projectSaveStatus.textContent = "Project names cannot be empty.";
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

document.getElementById("importProjectHomeBtn").addEventListener("click", () => {
  document.getElementById("homeProjectInput").click();
});
document.getElementById("homeProjectInput").addEventListener("change", async (event) => {
  const [file] = event.target.files;
  event.target.value = "";
  if (!file) return;
  try {
    await importProjectToLibrary(file);
  } catch (error) {
    setHomeStatus(libraryStatus, `Could not import project: ${error.message}`, true);
  }
});
document.getElementById("fpsInput").addEventListener("change", scheduleProjectSave);

refreshLocalProjects();
loadCommunityProjects();
