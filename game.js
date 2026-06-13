import {
  createBoardSvg,
  createEmptyState,
  renderStones,
  buildOutsideSet,
  getIntersectionFromEvent,
  loadBoards,
  getBoardById,
  saveLastBoardId,
  loadLastBoardId,
  migrateLegacyConfig,
} from "./board.js";

const RULES = {
  chinese: "中国规则（数子）",
  japanese: "日本规则（数地）",
  korean: "韩国规则（数地）",
};

const boardWrap = document.getElementById("boardWrap");
const resetGame = document.getElementById("resetGame");
const chooseBoard = document.getElementById("chooseBoard");
const reloadBoards = document.getElementById("reloadBoards");
const startMatch = document.getElementById("startMatch");
const closeOverlay = document.getElementById("closeOverlay");
const boardOverlay = document.getElementById("boardOverlay");
const presetGrid = document.getElementById("presetGrid");
const customGrid = document.getElementById("customGrid");
const controlSheet = document.getElementById("controlSheet");
const sheetHandle = document.getElementById("sheetHandle");
const openSheet = document.getElementById("openSheet");
const blackPanel = document.getElementById("blackPanel");
const whitePanel = document.getElementById("whitePanel");
const blackMain = document.getElementById("blackMain");
const whiteMain = document.getElementById("whiteMain");
const blackByo = document.getElementById("blackByo");
const whiteByo = document.getElementById("whiteByo");
const timeMode = document.getElementById("timeMode");
const mainTime = document.getElementById("mainTime");
const byoPeriods = document.getElementById("byoPeriods");
const byoSeconds = document.getElementById("byoSeconds");
const passBtn = document.getElementById("passBtn");
const undoBtn = document.getElementById("undoBtn");
const resumeBtn = document.getElementById("resumeBtn");
const clearDeadBtn = document.getElementById("clearDeadBtn");
const ruleSelect = document.getElementById("ruleSelect");
const komiInput = document.getElementById("komiInput");
const turnBadge = document.getElementById("turnBadge");
const infoLine = document.getElementById("infoLine");
const statusLine = document.getElementById("statusLine");
const scorePanel = document.getElementById("scorePanel");

let boards = [];
let selectedBoardId = null;
let config = null;
let board = [];
let deadMarks = [];
let outsideSet = new Set();
let currentPlayer = 1;
let passes = 0;
let scoringMode = false;
let boardMeta = null;
let stonesGroup = null;
let captureCount = { 1: 0, 2: 0 };
let history = [];
let outsideCount = 0;
let started = false;

const PREVIEW_SIZE = 220;
const PREVIEW_MARGIN = 24;

const timerState = {
  mode: "countdown",
  running: false,
  lastTick: 0,
  players: {
    1: {
      mainMs: 0,
      byoRemainingMs: 0,
      byoMs: 0,
      periods: 0,
      inByoyomi: false,
      elapsedMs: 0,
    },
    2: {
      mainMs: 0,
      byoRemainingMs: 0,
      byoMs: 0,
      periods: 0,
      inByoyomi: false,
      elapsedMs: 0,
    },
  },
};

function formatMs(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}

function readTimeSettings() {
  return {
    mode: timeMode.value,
    mainMinutes: Math.max(0, Number(mainTime.value) || 0),
    byoPeriods: Math.max(0, Number(byoPeriods.value) || 0),
    byoSeconds: Math.max(0, Number(byoSeconds.value) || 0),
  };
}

function initTimerFromSettings() {
  const settings = readTimeSettings();
  timerState.mode = settings.mode;
  [1, 2].forEach((player) => {
    const state = timerState.players[player];
    state.mainMs = settings.mainMinutes * 60 * 1000;
    state.byoMs = settings.byoSeconds * 1000;
    state.byoRemainingMs = settings.byoSeconds * 1000;
    state.periods = settings.byoPeriods;
    state.inByoyomi = settings.mainMinutes <= 0;
    state.elapsedMs = 0;
    if (state.inByoyomi && state.periods === 0) {
      state.byoRemainingMs = 0;
    }
  });
}

function tickTimer() {
  if (!timerState.running || !started || scoringMode) return;
  const now = performance.now();
  const delta = now - timerState.lastTick;
  timerState.lastTick = now;
  const playerState = timerState.players[currentPlayer];

  if (timerState.mode === "countup") {
    playerState.elapsedMs += delta;
    updateClockDisplay();
    return;
  }

  if (!playerState.inByoyomi) {
    playerState.mainMs -= delta;
    if (playerState.mainMs <= 0) {
      playerState.mainMs = 0;
      playerState.inByoyomi = true;
      playerState.byoRemainingMs = playerState.byoMs;
    }
  } else {
    playerState.byoRemainingMs -= delta;
    if (playerState.byoRemainingMs <= 0) {
      playerState.periods -= 1;
      if (playerState.periods <= 0) {
        playerState.periods = 0;
        playerState.byoRemainingMs = 0;
        timerState.running = false;
        statusLine.textContent = `${currentPlayer === 1 ? "黑棋" : "白棋"}超时。`;
      } else {
        playerState.byoRemainingMs = playerState.byoMs;
      }
    }
  }

  updateClockDisplay();
}

function startTimer() {
  if (timerState.running) return;
  timerState.running = true;
  timerState.lastTick = performance.now();
}

function stopTimer() {
  timerState.running = false;
}

function updateClockDisplay() {
  const black = timerState.players[1];
  const white = timerState.players[2];

  if (timerState.mode === "countup") {
    blackMain.textContent = formatMs(black.elapsedMs);
    whiteMain.textContent = formatMs(white.elapsedMs);
    blackByo.textContent = "读秒：--";
    whiteByo.textContent = "读秒：--";
    return;
  }

  blackMain.textContent = formatMs(black.mainMs);
  whiteMain.textContent = formatMs(white.mainMs);

  if (black.inByoyomi) {
    blackByo.textContent = `读秒：${black.periods} 次 × ${formatMs(black.byoRemainingMs)}`;
  } else {
    blackByo.textContent = `读秒：${black.periods} 次 × ${formatMs(black.byoMs)}`;
  }

  if (white.inByoyomi) {
    whiteByo.textContent = `读秒：${white.periods} 次 × ${formatMs(white.byoRemainingMs)}`;
  } else {
    whiteByo.textContent = `读秒：${white.periods} 次 × ${formatMs(white.byoMs)}`;
  }
}

function refreshActivePanel() {
  blackPanel.classList.toggle("active", started && currentPlayer === 1);
  whitePanel.classList.toggle("active", started && currentPlayer === 2);
}

setInterval(tickTimer, 200);

function getPreviewCellSize(config) {
  const maxCells = Math.max(config.width - 1, config.height - 1, 1);
  const cell = (PREVIEW_SIZE - PREVIEW_MARGIN * 2) / maxCells;
  return Math.max(8, Math.min(32, cell));
}

function cloneBoard(src) {
  return src.map((row) => row.slice());
}

function cloneDead(src) {
  return src.map((row) => row.slice());
}

function serializeBoard(src) {
  return src.map((row) => row.join("")).join("|");
}

function snapshotState() {
  return {
    board: cloneBoard(board),
    deadMarks: cloneDead(deadMarks),
    currentPlayer,
    passes,
    scoringMode,
    captureCount: { ...captureCount },
    boardString: serializeBoard(board),
    timerState: JSON.parse(JSON.stringify(timerState)),
    started,
  };
}

function pushHistory() {
  history.push(snapshotState());
}

function restoreState(state) {
  board = cloneBoard(state.board);
  deadMarks = cloneDead(state.deadMarks);
  currentPlayer = state.currentPlayer;
  passes = state.passes;
  scoringMode = state.scoringMode;
  captureCount = { ...state.captureCount };
  if (state.timerState) {
    timerState.mode = state.timerState.mode;
    timerState.running = state.timerState.running;
    timerState.players = state.timerState.players;
  }
  started = state.started ?? started;
}

function inBounds(row, col) {
  return config && row >= 0 && row < config.height && col >= 0 && col < config.width;
}

function getNeighbors(row, col) {
  return [
    [row - 1, col],
    [row + 1, col],
    [row, col - 1],
    [row, col + 1],
  ].filter(([r, c]) => inBounds(r, c));
}

function isOutside(row, col) {
  return outsideSet.has(`${row},${col}`);
}

function cellValue(src, row, col) {
  if (isOutside(row, col)) return -1;
  return src[row][col];
}

function collectGroup(startRow, startCol, src) {
  const color = cellValue(src, startRow, startCol);
  if (color <= 0) return [];
  const stack = [[startRow, startCol]];
  const group = [];
  const visited = new Set();

  while (stack.length) {
    const [row, col] = stack.pop();
    const key = `${row},${col}`;
    if (visited.has(key)) continue;
    visited.add(key);
    group.push([row, col]);
    getNeighbors(row, col).forEach(([nr, nc]) => {
      if (cellValue(src, nr, nc) === color) {
        stack.push([nr, nc]);
      }
    });
  }

  return group;
}

function countLiberties(group, src) {
  const liberties = new Set();
  group.forEach(([row, col]) => {
    getNeighbors(row, col).forEach(([nr, nc]) => {
      if (cellValue(src, nr, nc) === 0) {
        liberties.add(`${nr},${nc}`);
      }
    });
  });
  return liberties.size;
}

function removeGroup(group, src) {
  group.forEach(([row, col]) => {
    src[row][col] = 0;
  });
}

function tryPlayMove(row, col) {
  if (isOutside(row, col)) return { ok: false, reason: "outside" };
  if (board[row][col] !== 0) return { ok: false, reason: "occupied" };

  const working = cloneBoard(board);
  working[row][col] = currentPlayer;

  let captured = 0;
  getNeighbors(row, col).forEach(([nr, nc]) => {
    if (cellValue(working, nr, nc) === 0 || cellValue(working, nr, nc) === currentPlayer) return;
    const group = collectGroup(nr, nc, working);
    if (group.length && countLiberties(group, working) === 0) {
      captured += group.length;
      removeGroup(group, working);
    }
  });

  const ownGroup = collectGroup(row, col, working);
  if (!ownGroup.length || (countLiberties(ownGroup, working) === 0 && captured === 0)) {
    return { ok: false, reason: "suicide" };
  }

  const previousPosition = history.length >= 1 ? history[history.length - 1].boardString : null;
  const newBoardString = serializeBoard(working);
  if (previousPosition && newBoardString === previousPosition) {
    return { ok: false, reason: "ko" };
  }

  return { ok: true, board: working, captured };
}

function handleMove(row, col) {
  if (!started) return;
  const result = tryPlayMove(row, col);
  if (!result.ok) {
    statusLine.textContent =
      result.reason === "outside"
        ? "此处为外界点，无法落子。"
        : result.reason === "ko"
        ? "此处为劫，暂不可打回。"
        : result.reason === "suicide"
          ? "此处为自杀棋，恕难落子。"
          : "此处已有棋子。";
    return;
  }

  pushHistory();
  board = result.board;
  if (result.captured > 0) {
    captureCount[currentPlayer] += result.captured;
  }

  passes = 0;
  scoringMode = false;
  deadMarks = createEmptyState(config.width, config.height).map((row) => row.map(() => false));
  currentPlayer = currentPlayer === 1 ? 2 : 1;
  if (timerState.mode === "countdown") {
    const nextPlayer = timerState.players[currentPlayer];
    if (nextPlayer.inByoyomi && nextPlayer.periods > 0) {
      nextPlayer.byoRemainingMs = nextPlayer.byoMs;
    }
  }
  statusLine.textContent = "";
  updateStatus();
  renderStones(stonesGroup, board, boardMeta, { deadMarks: scoringMode ? deadMarks : null });
}

function handlePass() {
  if (!started) return;
  pushHistory();
  passes += 1;
  currentPlayer = currentPlayer === 1 ? 2 : 1;
  if (timerState.mode === "countdown") {
    const nextPlayer = timerState.players[currentPlayer];
    if (nextPlayer.inByoyomi && nextPlayer.periods > 0) {
      nextPlayer.byoRemainingMs = nextPlayer.byoMs;
    }
  }
  statusLine.textContent = "停一手。";
  if (passes >= 2) {
    scoringMode = true;
    statusLine.textContent = "双方停子，进入计分。";
    stopTimer();
  }
  updateStatus();
  renderStones(stonesGroup, board, boardMeta, { deadMarks: scoringMode ? deadMarks : null });
}

function toggleDead(row, col) {
  if (!started) return;
  if (!scoringMode) return;
  if (board[row][col] === 0) return;
  pushHistory();
  deadMarks[row][col] = !deadMarks[row][col];
  updateStatus();
  renderStones(stonesGroup, board, boardMeta, { deadMarks: scoringMode ? deadMarks : null });
}

function clearDeadMarks() {
  if (!started) return;
  pushHistory();
  deadMarks = createEmptyState(config.width, config.height).map((row) => row.map(() => false));
  updateStatus();
  renderStones(stonesGroup, board, boardMeta, { deadMarks: scoringMode ? deadMarks : null });
}

function handleBoardClick(event) {
  if (!started) return;
  const spot = getIntersectionFromEvent(event, boardMeta);
  if (!spot) return;
  if (scoringMode) {
    toggleDead(spot.row, spot.col);
    return;
  }
  handleMove(spot.row, spot.col);
}

function undoAction() {
  if (!started) return;
  if (!history.length) return;
  const prev = history.pop();
  restoreState(prev);
  statusLine.textContent = "已悔棋。";
  updateStatus();
  updateClockDisplay();
  if (timerState.running && !scoringMode) {
    timerState.lastTick = performance.now();
  }
  renderStones(stonesGroup, board, boardMeta, { deadMarks: scoringMode ? deadMarks : null });
}

function resumePlay() {
  if (!started) return;
  if (!scoringMode) return;
  pushHistory();
  scoringMode = false;
  passes = 0;
  statusLine.textContent = "继续对弈。";
  updateStatus();
  if (timerState.running) {
    timerState.lastTick = performance.now();
  }
  if (!timerState.running) {
    startTimer();
  }
  renderStones(stonesGroup, board, boardMeta, { deadMarks: scoringMode ? deadMarks : null });
}

function renderBoard() {
  if (!config) return;
  boardWrap.innerHTML = "";
  const { svg, stonesGroup: stones, meta } = createBoardSvg(config);
  boardMeta = meta;
  stonesGroup = stones;
  svg.addEventListener("click", handleBoardClick);
  boardWrap.appendChild(svg);
  renderStones(stonesGroup, board, boardMeta, { deadMarks: scoringMode ? deadMarks : null });
}

function renderBoardCard(boardItem) {
  const card = document.createElement("div");
  card.className = "board-card";
  card.dataset.boardId = boardItem.id;

  const preview = document.createElement("div");
  preview.className = "board-preview";
  const cellSize = getPreviewCellSize(boardItem.config);
  const { svg } = createBoardSvg(boardItem.config, { cellSize, margin: PREVIEW_MARGIN });
  svg.classList.remove("fade-in");
  preview.appendChild(svg);

  const meta = document.createElement("div");
  meta.className = "board-meta";
  const title = document.createElement("div");
  title.className = "board-title";
  title.textContent = boardItem.name;
  const size = document.createElement("div");
  size.className = "board-size";
  size.textContent = `${boardItem.config.width}×${boardItem.config.height} • Outside ${boardItem.config.outside.length}`;
  meta.appendChild(title);
  meta.appendChild(size);

  card.appendChild(preview);
  card.appendChild(meta);

  card.addEventListener("click", () => {
    selectedBoardId = boardItem.id;
    highlightSelectedCard();
    updateStatus();
  });

  return card;
}

function highlightSelectedCard() {
  const cards = document.querySelectorAll(".board-card");
  cards.forEach((card) => {
    card.classList.toggle("selected", card.dataset.boardId === selectedBoardId);
  });
}

function computeScore() {
  if (!config) return null;
  const width = config.width;
  const height = config.height;
  const working = cloneBoard(board);
  let deadBlack = 0;
  let deadWhite = 0;

  for (let r = 0; r < height; r += 1) {
    for (let c = 0; c < width; c += 1) {
      if (!deadMarks[r][c]) continue;
      if (working[r][c] === 1) deadBlack += 1;
      if (working[r][c] === 2) deadWhite += 1;
      working[r][c] = 0;
    }
  }

  const territory = { 1: 0, 2: 0 };
  const visited = new Set();

  for (let r = 0; r < height; r += 1) {
    for (let c = 0; c < width; c += 1) {
      if (isOutside(r, c)) continue;
      if (working[r][c] !== 0) continue;
      const key = `${r},${c}`;
      if (visited.has(key)) continue;

      const stack = [[r, c]];
      const region = [];
      const borders = new Set();

      while (stack.length) {
        const [row, col] = stack.pop();
        const cellKey = `${row},${col}`;
        if (visited.has(cellKey)) continue;
        visited.add(cellKey);
        region.push([row, col]);

        getNeighbors(row, col).forEach(([nr, nc]) => {
          if (isOutside(nr, nc)) return;
          const value = working[nr][nc];
          if (value === 0) {
            stack.push([nr, nc]);
          } else {
            borders.add(value);
          }
        });
      }

      if (borders.size === 1) {
        const owner = Array.from(borders)[0];
        territory[owner] += region.length;
      }
    }
  }

  const stonesAlive = { 1: 0, 2: 0 };
  for (let r = 0; r < height; r += 1) {
    for (let c = 0; c < width; c += 1) {
      if (isOutside(r, c)) continue;
      if (working[r][c] === 1) stonesAlive[1] += 1;
      if (working[r][c] === 2) stonesAlive[2] += 1;
    }
  }

  const rule = ruleSelect.value;
  const komi = Number(komiInput.value) || 0;

  const captureTotals = {
    1: captureCount[1] + deadWhite,
    2: captureCount[2] + deadBlack,
  };

  if (rule === "chinese") {
    const blackScore = stonesAlive[1] + territory[1];
    const whiteScore = stonesAlive[2] + territory[2] + komi;
    return {
      mode: RULES.chinese,
      blackScore,
      whiteScore,
      territory,
      stonesAlive,
      captureTotals,
      deadBlack,
      deadWhite,
      komi,
    };
  }

  const blackScore = territory[1] + captureTotals[1];
  const whiteScore = territory[2] + captureTotals[2] + komi;
  return {
    mode: rule === "korean" ? RULES.korean : RULES.japanese,
    blackScore,
    whiteScore,
    territory,
    stonesAlive,
    captureTotals,
    deadBlack,
    deadWhite,
    komi,
  };
}

function updateScorePanel() {
  if (!started || !scoringMode) {
    scorePanel.classList.add("hidden");
    scorePanel.innerHTML = "";
    return;
  }

  const score = computeScore();
  if (!score) return;
  const winner = score.blackScore === score.whiteScore
    ? "当前持平"
    : score.blackScore > score.whiteScore
      ? "黑棋领先"
      : "白棋领先";

  scorePanel.classList.remove("hidden");
  scorePanel.innerHTML = `
    <div class="score-header">${score.mode} • ${winner}</div>
    <div class="score-grid">
      <div>黑棋地</div><div>${score.territory[1]}</div>
      <div>白棋地</div><div>${score.territory[2]}</div>
      <div>黑棋活子</div><div>${score.stonesAlive[1]}</div>
      <div>白棋活子</div><div>${score.stonesAlive[2]}</div>
      <div>黑棋提子 + 死子</div><div>${score.captureTotals[1]}</div>
      <div>白棋提子 + 死子</div><div>${score.captureTotals[2]}</div>
      <div>黑棋死子</div><div>${score.deadBlack}</div>
      <div>白棋死子</div><div>${score.deadWhite}</div>
      <div>黑棋总分</div><div>${score.blackScore.toFixed(1)}</div>
      <div>白棋总分</div><div>${score.whiteScore.toFixed(1)}</div>
      <div>贴目（白）</div><div>${score.komi.toFixed(1)}</div>
    </div>
    <div class="score-note">计分时点击棋子可标记死子，死子将计入提子。</div>
  `;
}

function updateStatus() {
  turnBadge.textContent = currentPlayer === 1 ? "黑棋执子" : "白棋执子";
  infoLine.textContent = config
    ? `棋盘 ${config.width}×${config.height} · 外界 ${outsideCount}`
    : "请先择一方正之盘。";
  passBtn.disabled = !started || scoringMode;
  resumeBtn.disabled = !started || !scoringMode;
  clearDeadBtn.disabled = !started || !scoringMode;
  resetGame.disabled = !started;
  undoBtn.disabled = !started;
  startMatch.disabled = !selectedBoardId;
  closeOverlay.disabled = !started;
  refreshActivePanel();
  updateScorePanel();
}

function resetMatch() {
  if (!config) return;
  board = createEmptyState(config.width, config.height);
  deadMarks = createEmptyState(config.width, config.height).map((row) => row.map(() => false));
  captureCount = { 1: 0, 2: 0 };
  currentPlayer = 1;
  passes = 0;
  scoringMode = false;
  history = [];
  statusLine.textContent = "已清空棋盘。";
  initTimerFromSettings();
  updateClockDisplay();
  startTimer();
  updateStatus();
  renderStones(stonesGroup, board, boardMeta, { deadMarks: scoringMode ? deadMarks : null });
}

function loadBoardsList() {
  boards = loadBoards();
  presetGrid.innerHTML = "";
  customGrid.innerHTML = "";

  boards.forEach((boardItem) => {
    const card = renderBoardCard(boardItem);
    if (boardItem.preset) {
      presetGrid.appendChild(card);
    } else {
      customGrid.appendChild(card);
    }
  });

  if (presetGrid.children.length > 3) {
    const items = Array.from(presetGrid.children);
    items.sort((a, b) => a.textContent.localeCompare(b.textContent));
    items.forEach((item) => presetGrid.appendChild(item));
  }

  if (!customGrid.children.length) {
    const empty = document.createElement("div");
    empty.className = "board-card empty";
    empty.textContent = "尚无自定义棋盘，请先前往棋盘工坊。";
    customGrid.appendChild(empty);
  }

  if (!selectedBoardId && boards.length) {
    const firstPreset = boards.find((board) => board.preset);
    selectedBoardId = (firstPreset && firstPreset.id) || boards[0].id;
  }
  if (selectedBoardId && !boards.some((board) => board.id === selectedBoardId)) {
    const firstPreset = boards.find((board) => board.preset);
    selectedBoardId = (firstPreset && firstPreset.id) || (boards[0] && boards[0].id) || null;
  }
  highlightSelectedCard();
}

function selectBoard(id) {
  const boardItem = getBoardById(boards, id);
  if (!boardItem) return false;
  selectedBoardId = boardItem.id;
  config = boardItem.config;
  outsideSet = buildOutsideSet(config.outside);
  outsideCount = config.outside.length;
  saveLastBoardId(boardItem.id);
  return true;
}

function startMatchWithSelectedBoard() {
  if (!selectedBoardId) return;
  const ok = selectBoard(selectedBoardId);
  if (!ok) {
    statusLine.textContent = "未能找到棋盘，请刷新列表。";
    updateStatus();
    return;
  }
  board = createEmptyState(config.width, config.height);
  deadMarks = createEmptyState(config.width, config.height).map((row) => row.map(() => false));
  captureCount = { 1: 0, 2: 0 };
  currentPlayer = 1;
  passes = 0;
  scoringMode = false;
  history = [];
  started = true;
  statusLine.textContent = "对局开始。";
  initTimerFromSettings();
  updateClockDisplay();
  startTimer();
  renderBoard();
  closeBoardOverlay();
  updateStatus();
}

function openBoardOverlay() {
  boardOverlay.classList.add("active");
}

function closeBoardOverlay() {
  boardOverlay.classList.remove("active");
}

function toggleSheet(forceOpen = null) {
  const shouldOpen = forceOpen === null ? controlSheet.classList.contains("collapsed") : forceOpen;
  controlSheet.classList.toggle("collapsed", !shouldOpen);
}

resetGame.addEventListener("click", resetMatch);
chooseBoard.addEventListener("click", () => {
  started = false;
  stopTimer();
  openBoardOverlay();
  updateStatus();
});
reloadBoards.addEventListener("click", () => {
  loadBoardsList();
  statusLine.textContent = "棋盘已刷新。";
  updateStatus();
});
startMatch.addEventListener("click", startMatchWithSelectedBoard);
closeOverlay.addEventListener("click", () => {
  if (started) {
    closeBoardOverlay();
  }
});

openSheet.addEventListener("click", () => toggleSheet(true));
sheetHandle.addEventListener("click", () => toggleSheet());

timeMode.addEventListener("change", () => {
  if (!started) return;
  initTimerFromSettings();
  updateClockDisplay();
  startTimer();
});

mainTime.addEventListener("change", () => {
  if (!started) return;
  initTimerFromSettings();
  updateClockDisplay();
});

byoPeriods.addEventListener("change", () => {
  if (!started) return;
  initTimerFromSettings();
  updateClockDisplay();
});

byoSeconds.addEventListener("change", () => {
  if (!started) return;
  initTimerFromSettings();
  updateClockDisplay();
});

passBtn.addEventListener("click", handlePass);
undoBtn.addEventListener("click", undoAction);
resumeBtn.addEventListener("click", resumePlay);
clearDeadBtn.addEventListener("click", clearDeadMarks);
ruleSelect.addEventListener("change", updateStatus);
komiInput.addEventListener("input", updateStatus);

migrateLegacyConfig();
const lastId = loadLastBoardId();
if (lastId) {
  selectedBoardId = lastId;
}
loadBoardsList();
updateStatus();
openBoardOverlay();
