const STORAGE_KEY = "flexgo-board";
const BOARD_LIST_KEY = "flexgo-boards";
const LAST_BOARD_KEY = "flexgo-last-board";
const BOARD_DRAFT_KEY = "flexgo-board-draft";
const MAX_SIZE = 25;
const MIN_SIZE = 5;

const DEFAULT_CONFIG = {
  width: 19,
  height: 19,
  outside: [],
};

function clampSize(size) {
  if (!Number.isFinite(size)) return MIN_SIZE;
  return Math.max(MIN_SIZE, Math.min(MAX_SIZE, Math.round(size)));
}

function normalizeConfig(input) {
  const width = clampSize(input?.width ?? DEFAULT_CONFIG.width);
  const height = clampSize(input?.height ?? DEFAULT_CONFIG.height);
  const outside = Array.isArray(input?.outside) ? input.outside : [];
  const filtered = outside
    .map((pt) => ({ row: Number(pt.row), col: Number(pt.col) }))
    .filter((pt) => Number.isFinite(pt.row) && Number.isFinite(pt.col))
    .filter((pt) => pt.row >= 0 && pt.row < height && pt.col >= 0 && pt.col < width);
  const unique = new Set(filtered.map((pt) => `${pt.row},${pt.col}`));
  return {
    width,
    height,
    outside: Array.from(unique).map((entry) => {
      const [row, col] = entry.split(",").map(Number);
      return { row, col };
    }),
  };
}

function buildBoard(id, name, config, preset = false) {
  return {
    id,
    name: String(name || "Untitled"),
    preset: Boolean(preset),
    config: normalizeConfig(config),
  };
}

function getDefaultPresets() {
  return [
    buildBoard("preset-9", "Preset 9x9", { width: 9, height: 9, outside: [] }, true),
    buildBoard("preset-13", "Preset 13x13", { width: 13, height: 13, outside: [] }, true),
    buildBoard("preset-19", "Preset 19x19", { width: 19, height: 19, outside: [] }, true),
  ];
}

function loadBoards() {
  try {
    const stored = localStorage.getItem(BOARD_LIST_KEY);
    const presets = getDefaultPresets();
    if (!stored) {
      localStorage.setItem(BOARD_LIST_KEY, JSON.stringify(presets));
      return presets;
    }
    const parsed = JSON.parse(stored);
    if (!Array.isArray(parsed)) throw new Error("Invalid board list");
    const customBoards = parsed
      .map((item) => buildBoard(item.id, item.name, item.config, item.preset))
      .filter((board) => !board.preset);
    const merged = [...presets, ...customBoards];
    localStorage.setItem(BOARD_LIST_KEY, JSON.stringify(merged));
    return merged;
  } catch (error) {
    const presets = getDefaultPresets();
    localStorage.setItem(BOARD_LIST_KEY, JSON.stringify(presets));
    return presets;
  }
}

function saveBoards(boards) {
  const normalized = Array.isArray(boards) ? boards : [];
  localStorage.setItem(BOARD_LIST_KEY, JSON.stringify(normalized));
  return normalized;
}

function upsertBoard(boards, board) {
  const normalized = buildBoard(board.id, board.name, board.config, board.preset);
  const next = boards.filter((b) => b.id !== normalized.id);
  next.push(normalized);
  return next;
}

function getBoardById(boards, id) {
  return boards.find((board) => board.id === id) || null;
}

function saveLastBoardId(id) {
  if (id) localStorage.setItem(LAST_BOARD_KEY, id);
}

function loadLastBoardId() {
  return localStorage.getItem(LAST_BOARD_KEY);
}

function saveBoardDraft(draft) {
  if (!draft) return;
  localStorage.setItem(BOARD_DRAFT_KEY, JSON.stringify(draft));
}

function loadBoardDraft() {
  try {
    const stored = localStorage.getItem(BOARD_DRAFT_KEY);
    if (!stored) return null;
    return JSON.parse(stored);
  } catch (error) {
    return null;
  }
}

function migrateLegacyConfig() {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (!stored) return;
    const legacy = normalizeConfig(JSON.parse(stored));
    const boards = loadBoards();
    const migratedId = "legacy-1";
    if (!boards.find((b) => b.id === migratedId)) {
      const updated = upsertBoard(boards, {
        id: migratedId,
        name: "Legacy Board",
        config: legacy,
        preset: false,
      });
      saveBoards(updated);
      saveLastBoardId(migratedId);
    }
  } catch (error) {
    // ignore legacy migration errors
  }
}

function createBoardSvg(config, options = {}) {
  const width = config.width;
  const height = config.height;
  const cell = options.cellSize ?? 32;
  const margin = options.margin ?? 38;
  const boardPxX = margin * 2 + cell * (width - 1);
  const boardPxY = margin * 2 + cell * (height - 1);

  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", `0 0 ${boardPxX} ${boardPxY}`);
  svg.setAttribute("width", "100%");
  svg.setAttribute("height", "100%");
  svg.classList.add("fade-in");

  const background = document.createElementNS("http://www.w3.org/2000/svg", "rect");
  background.setAttribute("x", "0");
  background.setAttribute("y", "0");
  background.setAttribute("width", boardPxX);
  background.setAttribute("height", boardPxY);
  background.setAttribute("fill", "url(#boardGradient)");
  svg.appendChild(background);

  const defs = document.createElementNS("http://www.w3.org/2000/svg", "defs");
  defs.innerHTML = `
    <linearGradient id="boardGradient" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#f7e6c3" />
      <stop offset="100%" stop-color="#e9cb95" />
    </linearGradient>
  `;
  svg.appendChild(defs);

  const gridGroup = document.createElementNS("http://www.w3.org/2000/svg", "g");
  gridGroup.setAttribute("stroke", "#3d2f22");
  gridGroup.setAttribute("stroke-width", "1.2");
  gridGroup.setAttribute("opacity", "0.7");

  for (let r = 0; r < height; r += 1) {
    const y = margin + r * cell;
    const hLine = document.createElementNS("http://www.w3.org/2000/svg", "line");
    hLine.setAttribute("x1", margin);
    hLine.setAttribute("y1", y);
    hLine.setAttribute("x2", margin + cell * (width - 1));
    hLine.setAttribute("y2", y);
    gridGroup.appendChild(hLine);
  }

  for (let c = 0; c < width; c += 1) {
    const x = margin + c * cell;
    const vLine = document.createElementNS("http://www.w3.org/2000/svg", "line");
    vLine.setAttribute("x1", x);
    vLine.setAttribute("y1", margin);
    vLine.setAttribute("x2", x);
    vLine.setAttribute("y2", margin + cell * (height - 1));
    gridGroup.appendChild(vLine);
  }

  svg.appendChild(gridGroup);

  const outsideGroup = document.createElementNS("http://www.w3.org/2000/svg", "g");
  outsideGroup.setAttribute("fill", "#e6d5bb");
  outsideGroup.setAttribute("opacity", "1");
  const maxX = margin + cell * (width - 1);
  const maxY = margin + cell * (height - 1);

  config.outside.forEach((pt) => {
    const cx = margin + pt.col * cell;
    const cy = margin + pt.row * cell;
    const x1 = Math.max(margin, cx - cell);
    const y1 = Math.max(margin, cy - cell);
    const x2 = Math.min(maxX, cx + cell);
    const y2 = Math.min(maxY, cy + cell);
    const rect = document.createElementNS("http://www.w3.org/2000/svg", "rect");
    rect.setAttribute("x", x1);
    rect.setAttribute("y", y1);
    rect.setAttribute("width", Math.max(0, x2 - x1));
    rect.setAttribute("height", Math.max(0, y2 - y1));
    outsideGroup.appendChild(rect);
  });
  svg.appendChild(outsideGroup);

  const stonesGroup = document.createElementNS("http://www.w3.org/2000/svg", "g");
  svg.appendChild(stonesGroup);

  return {
    svg,
    stonesGroup,
    meta: {
      width,
      height,
      cell,
      margin,
    },
  };
}

function renderStones(stonesGroup, state, meta, options = {}) {
  while (stonesGroup.firstChild) {
    stonesGroup.removeChild(stonesGroup.firstChild);
  }
  const { width, height, cell, margin } = meta;
  const deadMarks = options.deadMarks;

  for (let row = 0; row < height; row += 1) {
    for (let col = 0; col < width; col += 1) {
      const value = state[row][col];
      if (!value) continue;
      const isDead = deadMarks && deadMarks[row] && deadMarks[row][col];
      const circle = document.createElementNS("http://www.w3.org/2000/svg", "circle");
      circle.setAttribute("cx", margin + col * cell);
      circle.setAttribute("cy", margin + row * cell);
      circle.setAttribute("r", cell * 0.42);
      circle.setAttribute("fill", value === 1 ? "#1f1b16" : "#fdf9f2");
      circle.setAttribute("stroke", value === 1 ? "#14110d" : "#cec2b0");
      circle.setAttribute("stroke-width", "1.2");
      circle.setAttribute("filter", "drop-shadow(0 3px 4px rgba(0,0,0,0.2))");
      if (isDead) {
        circle.setAttribute("opacity", "0.35");
      }
      stonesGroup.appendChild(circle);

      if (isDead) {
        const x1 = margin + col * cell - cell * 0.28;
        const x2 = margin + col * cell + cell * 0.28;
        const y1 = margin + row * cell - cell * 0.28;
        const y2 = margin + row * cell + cell * 0.28;
        const lineA = document.createElementNS("http://www.w3.org/2000/svg", "line");
        lineA.setAttribute("x1", x1);
        lineA.setAttribute("y1", y1);
        lineA.setAttribute("x2", x2);
        lineA.setAttribute("y2", y2);
        lineA.setAttribute("stroke", "#b94d2b");
        lineA.setAttribute("stroke-width", "2");
        const lineB = document.createElementNS("http://www.w3.org/2000/svg", "line");
        lineB.setAttribute("x1", x1);
        lineB.setAttribute("y1", y2);
        lineB.setAttribute("x2", x2);
        lineB.setAttribute("y2", y1);
        lineB.setAttribute("stroke", "#b94d2b");
        lineB.setAttribute("stroke-width", "2");
        stonesGroup.appendChild(lineA);
        stonesGroup.appendChild(lineB);
      }
    }
  }
}

function createEmptyState(width, height) {
  return Array.from({ length: height }, () => Array(width).fill(0));
}

function buildOutsideSet(outside) {
  return new Set(outside.map((pt) => `${pt.row},${pt.col}`));
}

function getIntersectionFromEvent(event, meta) {
  const svg = event.currentTarget;
  const rect = svg.getBoundingClientRect();
  const viewBox = svg.viewBox.baseVal;

  const x = ((event.clientX - rect.left) / rect.width) * viewBox.width;
  const y = ((event.clientY - rect.top) / rect.height) * viewBox.height;

  const col = Math.round((x - meta.margin) / meta.cell);
  const row = Math.round((y - meta.margin) / meta.cell);

  if (row < 0 || row >= meta.height || col < 0 || col >= meta.width) {
    return null;
  }

  const snapX = meta.margin + col * meta.cell;
  const snapY = meta.margin + row * meta.cell;
  const distance = Math.hypot(x - snapX, y - snapY);
  if (distance > meta.cell * 0.45) return null;

  return { row, col };
}

export {
  DEFAULT_CONFIG,
  MAX_SIZE,
  MIN_SIZE,
  STORAGE_KEY,
  clampSize,
  normalizeConfig,
  buildBoard,
  getDefaultPresets,
  loadBoards,
  saveBoards,
  upsertBoard,
  getBoardById,
  saveLastBoardId,
  loadLastBoardId,
  saveBoardDraft,
  loadBoardDraft,
  migrateLegacyConfig,
  createBoardSvg,
  renderStones,
  createEmptyState,
  buildOutsideSet,
  getIntersectionFromEvent,
};
