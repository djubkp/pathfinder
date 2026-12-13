    // ===== 설정값 =====
    let GRID_SIZE = 20;     // 격자 크기 (맵 크기 슬라이더로 바뀜, 기본 20 x 20)
    const MIN_GRID = 10, MAX_GRID = 30;
    const CELL = 40;        // 칸 한 변의 "논리" 크기(px). 화면에 보이는 크기는 캔버스 전체를 600px로 맞춰서 정해져요
    let SCALE = 1;          // 칸이 적을 때 흐려지지 않게 캔버스 해상도를 올리는 배율
    const boardPx = () => GRID_SIZE * CELL;

    const COLOR_CELL = "#1c2d3d";   // 빈 칸 색
    const COLOR_LINE = "#293e50";   // 칸 사이 선 색
    const COLOR_START = "#2fa84f";  // 시작점 색
    const COLOR_GOAL = "#d9473f";   // 도착점 색
    const MUD_COST_BASE = 4;        // 진흙 칸 기본 이동 비용 (일반 칸은 1)
    const COST_EVENTS = false;      // 진흙 비용 변동 이벤트: 끔 (진흙 비용은 항상 고정값)
    let MUD_COST = MUD_COST_BASE;   // 이벤트로 일시적으로 바뀔 수 있음

    // 이동 속도 1~10단계별로 기물이 1칸 움직이는 데 걸리는 시간(ms)
    const SPEED_MS = [600, 400, 300, 220, 150, 110, 80, 60, 40, 20];

    // 순위를 매기는 "최종 기록(ms)" = 도착 시간 + 총 계산 시간 × CALC_WEIGHT
    const CALC_WEIGHT = 1;

    // 장애물/지형 종류 (모두 1칸). terrain이 없으면 벽, 있으면 지나갈 수 있는 지형:
    //   mud   = 들어갈 때 비용 4 (3틱 더 머무름)
    //   free  = 이 칸에 들어갈 때 비용 0 (자원 소모 없음)
    const SHAPES = {
      WALL:  { label: "벽",     color: "#6b7280", cells: [[0,0]] },
      MUD:   { label: "진흙",   color: "#855832", cells: [[0,0]], terrain: "mud" },
      FREE:  { label: "무료",   color: "#3f9e6a", cells: [[0,0]], terrain: "free" },
      GATE:  { label: "게이트", color: "#a8561b", cells: [[0,0]] },   // 이벤트 전용: 닫혀 있는 동안 벽
    };
    const TOOL_KEYS = ["WALL", "MUD", "FREE", "ERASE"];   // 팔레트 순서 (ERASE = 지우개)
    const TOOL_LABELS = { WALL: "벽", MUD: `진흙(${MUD_COST_BASE})`, FREE: "무료", ERASE: "지우개" };

    // ===== 게임 상태 =====
    const state = {
      mode: "none",     // "none" | "pick"(시작/도착 고르기) | "custom"(블록 배치)
      start: null,      // { row, col } 또는 null
      goal: null,
      blocks: [],       // 놓인 블록들: { id, key, terrain, cells: [{row, col}, ...] }
      nextId: 1,
      tool: "WALL",     // 지금 고른 장애물: "WALL" | "MUD" | "ERASE"
      stroke: null,     // 마우스를 누른 채 칠하는 중: { mode: "paint"|"erase", last: {row,col}, warned }
      preview: null,    // 마우스 아래 칸 미리보기: { cells, ok, reason }
      hoverBlockId: null,

      // --- 알고리즘 레이스 ---
      selected: [],     // 레이스에 참가시킬 알고리즘 id 목록
      racers: [],       // 실행 중인 참가자들
      running: false,   // 한 명이라도 아직 이동 중인지
      tickCount: 0,     // 실행 후 경과한 틱 수
      moveClock: 0,     // 이동 시계(ms)
      showVisited: false,
      explore: false,        // 탐색 모드(탐색한 칸 체크박스): 격자판 4개, 기물이 직접 돌아다니며 탐색
      prevSelected: null,
      eventMode: false, // 이벤트 모드 활성화 여부
      scenario: null,   // 이번 실행의 사건표: { seed, events, gates, refLen }
      snapshot: null,   // 이벤트 실행 직전의 맵 (초기화 때 되돌림)
      lastSeed: null,   // 마지막으로 쓴 시드
      suspend: false,   // true면 맵이 바뀌어도 바로 재계산하지 않고 모아서 한 번에
      dirty: false,
      flashes: [],      // 사건이 일어난 칸 표시: { row, col, tick, color }
      randomKinds: { WALL: true, MUD: true, FREE: true },   // 랜덤 맵에 넣을 장애물 종류
      logs: [],         // 기물 대사 로그
      logSeq: 0,
      logView: null,    // 로그에서 보고 있는 알고리즘 id ("all"이면 전체, null이면 첫 번째 알고리즘)
      inspect: null,    // 지금 살펴보는 선택: { logId, pos, note }
      paused: false,    // 살펴보는 동안 레이스를 멈춘 상태
      replanReason: null,
      inspectCell: null, inspectCycle: 0,
      timer: null,
      speedLevel: 5,
    };

    // 칸마다 어느 블록이 있는지 (0이면 빈 칸), 그리고 지형 타입(null | "mud")
    const grid = Array.from({ length: GRID_SIZE }, () => Array(GRID_SIZE).fill(0));
    const terrainGrid = Array.from({ length: GRID_SIZE }, () => Array(GRID_SIZE).fill(null));

    // ===== 화면 요소 =====
    const canvas = document.getElementById("board");
    let ctx = canvas.getContext("2d");
    const ctxMain = ctx;
    const boardsEl = document.getElementById("boards");
    const layoutEl = document.getElementById("layout");
    const exploreHintEl = document.getElementById("exploreHint");
    let viewRacers = null;                       // 격자판 하나를 그리는 동안, 그 판에 보일 기물만 (null이면 전원)
    const vr = () => viewRacers || state.racers;
    const boardList = [{ cv: canvas, ctx: ctxMain, algoId: "" }];   // 탐색 모드에서는 4개
    const pickBtn = document.getElementById("pickBtn");
    const customBtn = document.getElementById("customBtn");
    const randomBtn = document.getElementById("randomBtn");
    const statusEl = document.getElementById("status");
    const warningEl = document.getElementById("warning");
    const customArea = document.getElementById("customArea");
    const paletteEl = document.getElementById("palette");
    const algoList = document.getElementById("algoList");
    const algoListClass = document.getElementById("algoListClass");
    const classSummaryEl = document.getElementById("classSummary");
    const algoBtns = () => [...algoList.children, ...algoListClass.children];
    const runBtn = document.getElementById("runBtn");
    const resetBtn = document.getElementById("resetBtn");
    const raceStatusEl = document.getElementById("raceStatus");
    const speedSlider = document.getElementById("speedSlider");
    const speedLabel = document.getElementById("speedLabel");
    const showVisitedBox = document.getElementById("showVisited");
    const eventBox = document.getElementById("eventMode");
    const seedRowEl = document.getElementById("seedRow");
    const seedLockBox = document.getElementById("seedLock");
    const seedTextEl = document.getElementById("seedText");
    const randOptsEl = document.getElementById("randOpts");
    const randSummaryEl = document.getElementById("randSummary");
    const randNoteEl = document.getElementById("randNote");
    const eventLogEl = document.getElementById("eventLog");
    const logChipsEl = document.getElementById("logChips");
    const logListEl = document.getElementById("logList");
    const logClearBtn = document.getElementById("logClear");
    const inspectBarEl = document.getElementById("inspectBar");
    const compareTable = document.getElementById("compareTable");
    const compareGraph = document.getElementById("compareGraph");
    const viewTableBtn = document.getElementById("viewTable");
    const viewGraphBtn = document.getElementById("viewGraph");
    const viewLineBtn = document.getElementById("viewLine");
    const compareLine = document.getElementById("compareLine");
    let compareView = "table";

    function applyCanvasSize() {
      SCALE = Math.max(1, Math.ceil(800 / boardPx()));
      for (const b of boardList) { b.cv.width = boardPx() * SCALE; b.cv.height = boardPx() * SCALE; }
    }
    applyCanvasSize();
    // 안쪽은 칸당 40(논리)px로 그리고, 화면 크기는 CSS(.boards canvas)가 정함 (맵 크기가 바뀌어도 화면 폭 유지)

    // =====================================================
    //  맵 규칙: 놓을 수 있는지, 도착할 수 있는지
    // =====================================================
    function inBounds(row, col) {
      return row >= 0 && row < GRID_SIZE && col >= 0 && col < GRID_SIZE;
    }

    function isWallCell(r, c) {
      return grid[r][c] !== 0 && terrainGrid[r][c] === null;
    }

    // (r,c)에 "들어갈" 때의 기본 비용
    function cellMoveCost(r, c) {
      const t = terrainGrid[r][c];
      return t === "mud" ? MUD_COST : t === "free" ? 0 : 1;
    }

    // from 칸에서 to 칸으로 한 걸음 가는 비용 (to 칸에 들어가는 비용)
    function stepCost(fr, fc, tr, tc) {
      return cellMoveCost(tr, tc);
    }

    function canReach(start, goal, extraWalls) {
      const blocked = (r, c) => isWallCell(r, c) || (extraWalls && extraWalls.has(r + "," + c));
      if (blocked(start.row, start.col) || blocked(goal.row, goal.col)) return false;

      const seen = Array.from({ length: GRID_SIZE }, () => Array(GRID_SIZE).fill(false));
      const queue = [[start.row, start.col]];
      seen[start.row][start.col] = true;

      for (let i = 0; i < queue.length; i++) {
        const [r, c] = queue[i];
        if (r === goal.row && c === goal.col) return true;
        for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
          const nr = r + dr, nc = c + dc;
          if (inBounds(nr, nc) && !seen[nr][nc] && !blocked(nr, nc)) {
            seen[nr][nc] = true;
            queue.push([nr, nc]);
          }
        }
      }
      return false;
    }

    function isPoint(row, col) {
      return (state.start && state.start.row === row && state.start.col === col) ||
             (state.goal && state.goal.row === row && state.goal.col === col);
    }

    function checkPlacement(cells, key = "WALL") {
      const isMud = Boolean(SHAPES[key]?.terrain);   // 지나갈 수 있는 지형이면 길을 막지 않으므로 도착 검사 생략
      for (const { row, col } of cells) {
        if (!inBounds(row, col)) return { ok: false, reason: "블록이 판 밖으로 나가요" };
      }
      for (const { row, col } of cells) {
        if (grid[row][col] !== 0) return { ok: false, reason: "다른 블록이나 지형과 겹쳐요" };
      }
      for (const { row, col } of cells) {
        if (isPoint(row, col)) return { ok: false, reason: "시작/도착 지점 위에는 놓을 수 없어요" };
      }
      if (!isMud) {
        if (state.running) {
          const onPawn = state.racers.some((r) => r.pawn &&
            [r.pawn, racerBase(r)].some((q) => cells.some(({ row, col }) => row === q.row && col === q.col)));
          if (onPawn) return { ok: false, reason: "기물이 있는 칸에는 놓을 수 없어요" };
        }
        if (state.start && state.goal) {
          const extra = new Set(cells.map(({ row, col }) => row + "," + col));
          const sources = state.running
            ? state.racers.filter((r) => r.status === "running").flatMap((r) => [r.pawn, racerBase(r)])
            : [state.start];
          for (const from of sources) {
            if (!canReach(from, state.goal, extra)) {
              return { ok: false, reason: "도착 지점으로 가는 길이 막혀서 놓을 수 없어요" };
            }
          }
        }
      }
      return { ok: true };
    }

    function addBlock(key, cells) {
      const terrain = SHAPES[key].terrain || null;
      const block = { id: state.nextId++, key, terrain, cells };
      state.blocks.push(block);
      for (const { row, col } of cells) {
        grid[row][col] = block.id;
        terrainGrid[row][col] = terrain;
      }
      onMapChanged();
    }

    function removeBlock(id) {
      const block = state.blocks.find((b) => b.id === id);
      if (!block) return;
      for (const { row, col } of block.cells) {
        grid[row][col] = 0;
        terrainGrid[row][col] = null;
      }
      state.blocks = state.blocks.filter((b) => b.id !== id);
      onMapChanged();
    }

    function clearBlocks() {
      resetRun();
      for (const row of grid) row.fill(0);
      for (const row of terrainGrid) row.fill(null);
      state.blocks = [];
    }

    // 랜덤 맵: 1칸짜리 벽(15~22%), 진흙(10~16%), 무료(2~4%)를 흩뿌립니다. 이미 놓인 같은 종류 옆에 놓일 확률을 높여 덩어리가 생기게 해요.
    // 길이 막히는 자리는 checkPlacement가 걸러내므로 도착 불가 맵은 만들어지지 않습니다.
    const RANDOM_KINDS = ["WALL", "MUD", "FREE"];
    const RANDOM_LABELS = { WALL: "벽", MUD: "진흙", FREE: "무료" };

    function generateRandomMap() {
      if (!state.start || !state.goal) {
        showWarning("랜덤 맵을 만들려면 먼저 시작/도착 지점을 지정하세요");
        return false;
      }
      clearBlocks();
      const total = GRID_SIZE * GRID_SIZE;
      const targets = {
        WALL: Math.round(total * (0.15 + Math.random() * 0.07)),
        MUD: Math.round(total * (0.10 + Math.random() * 0.06)),
        FREE: Math.round(total * (0.02 + Math.random() * 0.02)),
      };
      for (const key of RANDOM_KINDS) {
        if (!state.randomKinds[key]) continue;       // 랜덤 맵 옵션에서 끈 종류는 만들지 않음
        let filled = 0;
        const placedCells = [];
        for (let attempt = 0; attempt < Math.max(1500, total * 4) && filled < targets[key]; attempt++) {
          let cell;
          if (placedCells.length && Math.random() < 0.6) {
            const base = placedCells[Math.floor(Math.random() * placedCells.length)];
            const [dr, dc] = [[-1, 0], [1, 0], [0, -1], [0, 1]][Math.floor(Math.random() * 4)];
            cell = { row: base.row + dr, col: base.col + dc };
          } else {
            cell = { row: Math.floor(Math.random() * GRID_SIZE), col: Math.floor(Math.random() * GRID_SIZE) };
          }
          if (checkPlacement([cell], key).ok) {
            addBlock(key, [cell]);
            placedCells.push(cell);
            filled++;
          }
        }
      }
      return true;
    }

    // =====================================================
    //  경고 문구
    // =====================================================
    let warningTimer = null;
    function showWarning(text) {
      warningEl.textContent = "⚠ " + text;
      warningEl.classList.add("show");
      clearTimeout(warningTimer);
      warningTimer = setTimeout(clearWarning, 4000);
    }
    function clearWarning() {
      clearTimeout(warningTimer);
      warningEl.textContent = "";
      warningEl.classList.remove("show");
    }

    // =====================================================
    //  그리기
    // =====================================================
    function drawGrid() {
      ctx.fillStyle = COLOR_CELL;
      ctx.fillRect(0, 0, boardPx(), boardPx());

      ctx.strokeStyle = COLOR_LINE;
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let i = 0; i <= GRID_SIZE; i++) {
        const p = Math.min(i * CELL + 0.5, GRID_SIZE * CELL - 0.5);
        ctx.moveTo(p, 0);
        ctx.lineTo(p, boardPx());
        ctx.moveTo(0, p);
        ctx.lineTo(boardPx(), p);
      }
      ctx.stroke();
    }

    function drawBlocks() {
      for (const block of state.blocks) {
        const keys = new Set(block.cells.map(({ row, col }) => row + "," + col));
        const isMud = Boolean(block.terrain);   // 지나갈 수 있는 지형은 테두리를 연하게

        for (const { row, col } of block.cells) {
          const x = col * CELL, y = row * CELL;
          ctx.fillStyle = SHAPES[block.key].color;
          ctx.fillRect(x, y, CELL, CELL);

          if (block.terrain === "mud") {
            ctx.strokeStyle = "rgba(255, 235, 200, 0.38)";
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.moveTo(x + 8, y + 14);
            ctx.quadraticCurveTo(x + 14, y + 10, x + 20, y + 14);
            ctx.quadraticCurveTo(x + 26, y + 18, x + 32, y + 14);
            ctx.moveTo(x + 8, y + 26);
            ctx.quadraticCurveTo(x + 14, y + 22, x + 20, y + 26);
            ctx.quadraticCurveTo(x + 26, y + 30, x + 32, y + 26);
            ctx.stroke();
          } else if (block.terrain === "free") {
            ctx.fillStyle = "rgba(255,255,255,0.92)";
            ctx.font = "bold 22px sans-serif";
            ctx.textAlign = "center"; ctx.textBaseline = "middle";
            ctx.fillText("0", x + CELL / 2, y + CELL / 2 + 1);
          } else {
            ctx.strokeStyle = "rgba(255,255,255,0.22)";
            ctx.lineWidth = 1;
            ctx.strokeRect(x + 1.5, y + 1.5, CELL - 3, CELL - 3);
          }
        }

        ctx.strokeStyle = isMud ? "rgba(70,40,15,0.45)" : "rgba(0,0,0,0.55)";
        ctx.lineWidth = isMud ? 1.5 : 2;
        ctx.beginPath();
        for (const { row, col } of block.cells) {
          const x = col * CELL, y = row * CELL;
          if (!keys.has((row - 1) + "," + col)) { ctx.moveTo(x, y);        ctx.lineTo(x + CELL, y); }
          if (!keys.has((row + 1) + "," + col)) { ctx.moveTo(x, y + CELL); ctx.lineTo(x + CELL, y + CELL); }
          if (!keys.has(row + "," + (col - 1))) { ctx.moveTo(x, y);        ctx.lineTo(x, y + CELL); }
          if (!keys.has(row + "," + (col + 1))) { ctx.moveTo(x + CELL, y); ctx.lineTo(x + CELL, y + CELL); }
        }
        ctx.stroke();

        if (block.id === state.hoverBlockId) {
          ctx.fillStyle = "rgba(217,71,63,0.5)";
          for (const { row, col } of block.cells) ctx.fillRect(col * CELL, row * CELL, CELL, CELL);
        }
      }
    }

    function drawMarker(cell, color, label) {
      const x = cell.col * CELL;
      const y = cell.row * CELL;
      ctx.fillStyle = color;
      ctx.fillRect(x + 3, y + 3, CELL - 6, CELL - 6);

      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 20px sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(label, x + CELL / 2, y + CELL / 2 + 1);
    }

    // 이벤트 표시: 열린 게이트의 점선 테두리, 곧 일어날 사건 예고, 방금 일어난 사건 반짝임
    function dashedBox(cell, color, dash = [5, 4]) {
      ctx.strokeStyle = color; ctx.lineWidth = 2.5; ctx.setLineDash(dash);
      ctx.strokeRect(cell.col * CELL + 3, cell.row * CELL + 3, CELL - 6, CELL - 6);
      ctx.setLineDash([]);
    }
    function drawEventMarks() {
      const sc = state.scenario;
      if (!sc) return;
      const t = state.tickCount;
      for (const g of sc.gates) {
        if (!g.closed) dashedBox(g, "rgba(245,158,11,0.9)");
        else {   // 닫힌 게이트: 빗금
          ctx.strokeStyle = "rgba(255,230,180,0.55)"; ctx.lineWidth = 2;
          ctx.beginPath();
          for (let k = 8; k < CELL; k += 10) {
            ctx.moveTo(g.col * CELL + k, g.row * CELL + 3); ctx.lineTo(g.col * CELL + 3, g.row * CELL + k);
          }
          ctx.stroke();
        }
        if ([1, 2, 3].some((d) => gateClosedAt(g, t + d) !== g.closed)) {
          ctx.fillStyle = "rgba(245,158,11,0.28)"; ctx.fillRect(g.col * CELL, g.row * CELL, CELL, CELL);
        }
      }
      if (state.running) {
        for (const ev of sc.events) {
          if (ev.status !== "pending" || ev.type === "cost" || ev.tick - t > 3) continue;
          dashedBox(ev, ev.type === "build" ? "rgba(239,68,68,0.95)" : "rgba(34,197,94,0.95)", [3, 3]);
        }
      }
      state.flashes = state.flashes.filter((f) => t - f.tick <= 2);
      for (const f of state.flashes) {
        ctx.globalAlpha = 1 - (t - f.tick) * 0.3;
        ctx.strokeStyle = f.color; ctx.lineWidth = 4;
        ctx.strokeRect(f.col * CELL + 1, f.row * CELL + 1, CELL - 2, CELL - 2);
        ctx.globalAlpha = 1;
      }
    }

    function drawPoints() {
      if (state.start) drawMarker(state.start, COLOR_START, "S");
      if (state.goal) drawMarker(state.goal, COLOR_GOAL, "G");
    }

    const PIP = 7;
    const PIP_SLOTS = [
      [3, 3], [CELL - PIP - 3, 3], [3, CELL - PIP - 3], [CELL - PIP - 3, CELL - PIP - 3],
      [(CELL - PIP) / 2, 3], [(CELL - PIP) / 2, CELL - PIP - 3], [(CELL - PIP) / 2, (CELL - PIP) / 2]
    ];
    // 탐색 모드: 기물이 돌아다니며 탐색한 칸에 남기는 알고리즘 색의 반투명 흔적 (여러 번 지나갈수록 진해짐)
    function drawScoutTrace() {
      for (const r of vr()) {
        for (const [key, n] of r.scoutTrace) {
          const [row, col] = key.split(",").map(Number);
          ctx.globalAlpha = Math.min(0.6, 0.18 + 0.09 * n);
          ctx.fillStyle = r.algo.color;
          ctx.fillRect(col * CELL + 1, row * CELL + 1, CELL - 2, CELL - 2);
        }
      }
      ctx.globalAlpha = 1;
    }

    function strokeLine(cells, color, width, dash) {
      if (cells.length < 2) return;
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      ctx.setLineDash(dash);
      ctx.beginPath();
      cells.forEach(({ row, col }, i) => {
        const x = col * CELL + CELL / 2, y = row * CELL + CELL / 2;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      });
      ctx.stroke();
      ctx.setLineDash([]);
    }

    function drawRoutes() {
      const n = vr().length;
      vr().forEach((r, i) => {
        const off = (i - (n - 1) / 2) * 3.5;
        ctx.save();
        ctx.translate(off, off);
        strokeLine(r.trail, r.algo.color, 3.5, []);
        if (r.phase !== "scout") strokeLine(r.path.slice(r.runStep), r.algo.color, 2.5, [6, 5]);   // 탐색 중에는 아직 길을 모름
        ctx.restore();
      });
    }

    function drawPawns() {
      const n = vr().length;
      vr().forEach((r, i) => {
        if (!r.pawn) return;
        let x = r.pawn.col * CELL + CELL / 2;
        let y = r.pawn.row * CELL + CELL / 2;
        let radius = 12;
        if (n > 1) {
          const ring = n <= 3 ? 8 : 11;
          radius = n <= 3 ? 9 : 6;
          const angle = -Math.PI / 2 + (2 * Math.PI * i) / n;
          x += Math.cos(angle) * ring;
          y += Math.sin(angle) * ring;
        }
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        ctx.fillStyle = r.algo.color;
        ctx.fill();
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 2;
        ctx.stroke();
        if (state.logView !== "all" && currentLogView(state.racers.map((q) => q.algo)) === r.algo.id && n > 1) {   // 로그에서 보고 있는 기물은 바깥 고리로 표시
          ctx.beginPath();
          ctx.arc(x, y, radius + 5, 0, Math.PI * 2);
          ctx.strokeStyle = r.algo.color;
          ctx.lineWidth = 2.5;
          ctx.stroke();
        }
      });
    }

    function drawPreview() {
      if (!state.preview) return;
      ctx.fillStyle = state.preview.ok ? "rgba(47,168,79,0.55)" : "rgba(217,71,63,0.55)";
      for (const { row, col } of state.preview.cells) {
        if (inBounds(row, col)) ctx.fillRect(col * CELL + 1, row * CELL + 1, CELL - 2, CELL - 2);
      }
    }

    function draw() {
      if (!state.explore) { viewRacers = null; ctx = ctxMain; drawOne(); return; }
      for (const b of boardList) {          // 탐색 모드: 같은 맵을 격자판마다 그리되, 그 판의 기물만 보임
        ctx = b.ctx;
        viewRacers = state.racers.filter((r) => r.algo.id === b.algoId);
        drawOne();
      }
      viewRacers = null; ctx = ctxMain;
    }

    function drawOne() {
      ctx.setTransform(SCALE, 0, 0, SCALE, 0, 0);
      drawGrid();
      drawBlocks();
      drawScoutTrace();
      drawRoutes();
      drawEventMarks();
      drawPoints();
      drawPawns();
      drawPreview();
      drawInspect();
    }

    function drawToolIcon(targetCanvas, tool) {
      const g = targetCanvas.getContext("2d");
      const W = targetCanvas.width, H = targetCanvas.height;
      g.clearRect(0, 0, W, H);
      const x = 4, y = 4, w = W - 8, h = H - 8;
      if (tool === "ERASE") {
        g.fillStyle = "#e9e4d6"; g.fillRect(x, y, w, h);
        g.strokeStyle = "#d9473f"; g.lineWidth = 3;
        g.beginPath(); g.moveTo(x + 5, y + 5); g.lineTo(x + w - 5, y + h - 5); g.moveTo(x + w - 5, y + 5); g.lineTo(x + 5, y + h - 5); g.stroke();
        return;
      }
      g.fillStyle = SHAPES[tool].color; g.fillRect(x, y, w, h);
      if (SHAPES[tool].terrain === "mud") {
        g.strokeStyle = "rgba(255,235,200,0.55)"; g.lineWidth = 1.5;
        for (const dy of [h * 0.35, h * 0.68]) {
          g.beginPath(); g.moveTo(x + 5, y + dy); g.quadraticCurveTo(x + w * 0.3, y + dy - 5, x + w * 0.5, y + dy);
          g.quadraticCurveTo(x + w * 0.7, y + dy + 5, x + w - 5, y + dy); g.stroke();
        }
      } else if (SHAPES[tool].terrain === "free") {
        g.fillStyle = "#fff"; g.font = "bold 18px sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
        g.fillText("0", x + w / 2, y + h / 2 + 1);
      } else {
        g.strokeStyle = "rgba(255,255,255,0.3)"; g.lineWidth = 1; g.strokeRect(x + 1.5, y + 1.5, w - 3, h - 3);
      }
    }

    // 도착한 기물을 순위대로, 길을 못 찾은 기물은 맨 아래에 (팝업의 순위 탭에서도 같이 씀)
    function rankRowsHTML(racers) {
      const done = racers.filter((r) => r.status === "finished").sort((a, b) => compareRacers(a, b));
      const failed = racers.filter((r) => r.status === "failed");
      const medal = ["🥇", "🥈", "🥉"];
      return done.map((r, i) =>
        `<div class="rank-row${i === 0 ? " first" : ""}"><span class="rk">${medal[i] || (i + 1) + "위"}</span>` +
        `<span class="dot" style="background:${r.algo.color}"></span><b>${r.algo.short}</b>` +
        `<span class="rec">${recordOf(r).toFixed(0)}</span></div>`).join("") +
        failed.map((r) => `<div class="rank-row fail"><span class="rk">–</span><span class="dot" style="background:${r.algo.color}"></span><b>${r.algo.short}</b><span class="rec">길 못 찾음</span></div>`).join("");
    }

    function setBoardClass(name, on) { for (const b of boardList) b.cv.classList.toggle(name, on); }

    function updatePanel() {
      pickBtn.classList.toggle("active", state.mode === "pick");
      customBtn.classList.toggle("active", state.mode === "custom");
      setBoardClass("picking", state.mode === "pick");
      customArea.hidden = state.mode !== "custom";
      setBoardClass("painting", state.mode === "custom");
      for (const item of paletteEl.children) item.classList.toggle("active", item.dataset.tool === state.tool);
      pickBtn.textContent = state.mode === "pick" ? "고르는 중 (누르면 끄기)" : "시작/도착 지점 고르기";

      const fmt = (c) => (c ? `(${c.row + 1}행, ${c.col + 1}열)` : "미정");
      let hint = "";
      if (state.mode === "pick") {
        if (!state.start) hint = "시작 지점을 클릭하세요";
        else if (!state.goal) hint = "도착 지점을 클릭하세요";
        else hint = "한 번 더 클릭하면 초기화되고<br>새 시작 지점이 됩니다";
      }
      statusEl.innerHTML =
        `<b style="color:${COLOR_START}">시작</b> ${fmt(state.start)}<br>` +
        `<b style="color:${COLOR_GOAL}">도착</b> ${fmt(state.goal)}` +
        (hint ? `<br><br>${hint}` : "");

      updateAlgoPanel();
      renderEventLog();
      renderLogs();
      renderInspectBar();
    }

    function updateAlgoPanel() {
      {
        const extra = ALGORITHMS.filter((a) => !MAIN_ALGOS.includes(a.id));
        classSummaryEl.textContent = `${extra.filter((a) => state.selected.includes(a.id)).length}/${extra.length} 선택`;
      }
      for (const btn of algoBtns()) {
        btn.classList.toggle("active", state.selected.includes(btn.dataset.algo));
      }

      const locked = state.running;
      for (const el of [pickBtn, randomBtn, runBtn, ...algoBtns()]) el.disabled = locked;
      for (const btn of algoBtns()) {            // 탐색 모드에서는 기본 알고리즘 4개 말고는 선택할 수 없음
        const off = state.explore && !MAIN_ALGOS.includes(btn.dataset.algo);
        btn.disabled = btn.disabled || off;
        btn.classList.toggle("algo-locked", off);
      }
      showVisitedBox.disabled = locked;
      runBtn.textContent = locked ? "이동 중..." : "실행";
      resetBtn.disabled = state.racers.length === 0;
      speedSlider.value = state.speedLevel;
      speedLabel.textContent = `${state.speedLevel}단계 (${SPEED_MS[state.speedLevel - 1]}ms/칸)`;

      if (state.racers.length === 0) {
        raceStatusEl.innerHTML = "";
      } else if (state.running) {
        raceStatusEl.innerHTML = `<b>이동 중</b> · ${state.tickCount}틱째` +
          (state.eventMode && MUD_COST !== MUD_COST_BASE ? `<br><span style="color:#f59e0b">진흙 비용 ${MUD_COST}배</span>` : "");
      } else {
        const failed = state.racers.filter((r) => r.status === "failed");
        raceStatusEl.innerHTML = `<b>${failed.length ? "일부가 길을 찾지 못했어요" : "모두 도착!"}</b> · ${state.tickCount}틱째` +
          `<div class="rank-list">${rankRowsHTML(state.racers)}</div>` +
          `<div class="rank-note">숫자는 최종 기록(도착 시간 + 계산 시간)이에요. 낮을수록 빨라요.</div>`;
      }

      renderCompare();
    }

    function render() {
      draw();
      updatePanel();
      updateBoardHeads();
      maybeRecordExperiment();
    }

    // =====================================================
    //  모드 전환
    // =====================================================
    function setMode(mode) {
      if (state.running && mode !== "custom") return;
      state.mode = state.mode === mode ? "none" : mode;
      state.hoverBlockId = null;
      state.preview = null;
      state.stroke = null;
      setBoardClass("deletable", false);
      render();
    }

    function cellFromPoint(clientX, clientY, cv = canvas) {
      const rect = cv.getBoundingClientRect();
      const col = Math.floor(((clientX - rect.left) / rect.width) * GRID_SIZE);
      const row = Math.floor(((clientY - rect.top) / rect.height) * GRID_SIZE);
      if (!inBounds(row, col)) return null;
      return { row, col };
    }

    // =====================================================
    //  격자 클릭: 시작/도착 지정 또는 블록 삭제
    // =====================================================
    function handlePick(cell) {
      if (grid[cell.row][cell.col] !== 0) {
        showWarning("블록이나 지형이 있는 칸에는 지정할 수 없어요");
        return;
      }
      if (!state.start) {
        state.start = cell;
      } else if (!state.goal) {
        if (cell.row === state.start.row && cell.col === state.start.col) {
          showWarning("시작 지점과 다른 칸을 골라주세요");
          return;
        }
        if (!canReach(state.start, cell, null)) {
          showWarning("그 도착 지점으로 가는 길이 없어요 (블록에 막혀 있어요)");
          return;
        }
        state.goal = cell;
      } else {
        state.start = cell;
        state.goal = null;
      }
      resetRun();
      render();
    }

    function bindBoard(cv) {
    cv.addEventListener("click", (event) => {
      const cell = cellFromPoint(event.clientX, event.clientY, cv);
      if (!cell) return;
      if (state.mode === "pick") { handlePick(cell); return; }
      if (state.mode === "none" && state.racers.length > 0) {
        if (!inspectAtCell(cell, state.explore ? cv.dataset.algo : "")) closeInspect();      // 지나간 칸이 아니면 살펴보기를 닫음
      }
    });
    }

    // =====================================================
    //  장애물 칠하기: 종류를 고른 뒤 클릭하거나 누른 채 끌어서 설치
    // =====================================================
    function selectTool(tool) {
      state.tool = tool;
      state.preview = null;
      render();
    }

    // 한 칸에 현재 도구를 적용. 칠하는 도중에 막혀서 못 놓은 이유는 한 번만 경고
    function applyTool(cell, mode) {
      const id = grid[cell.row][cell.col];
      if (mode === "erase") {
        if (id !== 0) removeBlock(id);
        return;
      }
      const key = state.tool;
      if (id !== 0) {
        const old = state.blocks.find((b) => b.id === id);
        if (old.key === key) return;                 // 같은 종류 위는 건너뜀
        removeBlock(id);                             // 다른 종류 위에는 덮어쓰기 (막히면 되돌림)
        const res = checkPlacement([cell], key);
        if (res.ok) addBlock(key, [cell]);
        else { addBlock(old.key, old.cells); warnOnce(res.reason); }
        return;
      }
      const res = checkPlacement([cell], key);
      if (res.ok) addBlock(key, [cell]);
      else warnOnce(res.reason);
    }

    function warnOnce(reason) {
      if (state.stroke && state.stroke.warned) return;
      if (state.stroke) state.stroke.warned = true;
      showWarning(reason);
    }

    // 빠르게 끌어도 빈틈이 없도록 이전 칸과 지금 칸 사이의 칸들을 모두 처리
    function cellsBetween(a, b) {
      const out = [];
      const n = Math.max(Math.abs(b.row - a.row), Math.abs(b.col - a.col));
      for (let i = 1; i <= n; i++) {
        out.push({ row: Math.round(a.row + ((b.row - a.row) * i) / n), col: Math.round(a.col + ((b.col - a.col) * i) / n) });
      }
      return out;
    }

    function updateHover(cell) {
      let preview = null, hoverId = null;
      if (cell && !state.stroke) {
        const id = grid[cell.row][cell.col];
        const tool = state.tool;
        const old = id ? state.blocks.find((b) => b.id === id) : null;
        if (tool === "ERASE" || (old && old.key === tool)) {
          hoverId = id || null;                      // 지워질 칸을 빨갛게
        } else {
          const res = checkPlacement([cell], tool);  // 놓일 칸 미리보기 (덮어쓰기는 겹침으로 나오므로 따로 처리)
          preview = { cells: [cell], ok: old ? true : res.ok, reason: res.reason };
        }
      }
      const changed = JSON.stringify(preview) !== JSON.stringify(state.preview) || hoverId !== state.hoverBlockId;
      state.preview = preview;
      state.hoverBlockId = hoverId;
      setBoardClass("deletable", hoverId !== null);
      if (changed) draw();
    }

    let lastWheel = 0;
    function bindBoardPointer(cv) {
    cv.addEventListener("pointerdown", (event) => {
      if (state.mode !== "custom" || (event.button !== undefined && event.button !== 0)) return;
      const cell = cellFromPoint(event.clientX, event.clientY, cv);
      if (!cell) return;
      event.preventDefault();
      clearWarning();
      cv.setPointerCapture(event.pointerId);
      const id = grid[cell.row][cell.col];
      const old = id ? state.blocks.find((b) => b.id === id) : null;
      const mode = state.tool === "ERASE" || (old && old.key === state.tool) ? "erase" : "paint";
      state.stroke = { mode, last: cell, warned: false };
      state.preview = null;
      applyTool(cell, mode);
      render();
    });

    cv.addEventListener("pointermove", (event) => {
      if (state.mode !== "custom") return;
      const cell = cellFromPoint(event.clientX, event.clientY, cv);
      if (!state.stroke) { updateHover(cell); return; }
      if (!cell || (cell.row === state.stroke.last.row && cell.col === state.stroke.last.col)) return;
      for (const c of cellsBetween(state.stroke.last, cell)) applyTool(c, state.stroke.mode);
      state.stroke.last = cell;
      render();
    });

    const endStroke = () => {
      if (!state.stroke) return;
      state.stroke = null;
    };
    cv.addEventListener("pointerup", endStroke);
    cv.addEventListener("pointercancel", endStroke);
    cv.addEventListener("pointerleave", () => {
      if (!state.stroke) updateHover(null);
    });

    // 마우스 휠: 장애물 종류 바꾸기 (커스텀 모드에서만)
    cv.addEventListener("wheel", (event) => {
      if (state.mode !== "custom") return;
      event.preventDefault();
      const now = performance.now();
      if (now - lastWheel < 120) return;           // 트랙패드가 한 번에 여러 번 보내는 것 방지
      lastWheel = now;
      const i = TOOL_KEYS.indexOf(state.tool);
      const next = TOOL_KEYS[(i + (event.deltaY > 0 ? 1 : -1) + TOOL_KEYS.length) % TOOL_KEYS.length];
      selectTool(next);
    }, { passive: false });
    }
    bindBoard(canvas);
    bindBoardPointer(canvas);

    for (const tool of TOOL_KEYS) {
      const item = document.createElement("div");
      item.className = "palette-item";
      item.dataset.tool = tool;
      item.title = tool === "ERASE" ? "지우개: 칠한 칸의 장애물을 지워요"
        : tool === "MUD" ? "진흙 1칸 (이동 비용 4배)"
        : tool === "FREE" ? "무료 1칸 (밟아도 이동 비용 0)" : "벽 1칸 (지나갈 수 없음)";
      const icon = document.createElement("canvas");
      icon.width = 32; icon.height = 32;
      item.appendChild(icon);
      item.appendChild(document.createTextNode(TOOL_LABELS[tool]));
      drawToolIcon(icon, tool);
      item.addEventListener("click", () => selectTool(tool));
      paletteEl.appendChild(item);
    }

    document.addEventListener("keydown", (event) => {
      if (state.mode !== "custom") return;
      const n = { "1": "WALL", "2": "MUD", "3": "FREE", "4": "ERASE" }[event.key];
      if (n) selectTool(n);
    });

    // =====================================================
    //  길찾기 알고리즘
    // =====================================================
    const DIRS_UDLR = [[-1, 0], [1, 0], [0, -1], [0, 1]];   // 상, 하, 좌, 우
    const DIRS_RDLU = [[0, 1], [1, 0], [0, -1], [-1, 0]];   // 우, 하, 좌, 상
    const DIRS_DRUL = [[1, 0], [0, 1], [-1, 0], [0, -1]];   // 하, 우, 상, 좌
    const DIRS_LURD = [[0, -1], [-1, 0], [0, 1], [1, 0]];   // 좌, 상, 우, 하

    function makeGrid(fill) {
      return Array.from({ length: GRID_SIZE }, () => Array(GRID_SIZE).fill(fill));
    }

    function buildPath(parent, start, goal) {
      const path = [];
      let cur = goal;
      while (cur) {
        path.push({ row: cur.row, col: cur.col });
        if (cur.row === start.row && cur.col === start.col) break;
        cur = parent[cur.row][cur.col];
      }
      return path.reverse();
    }

    function priorityLess(a, b) {
      return (a.f - b.f || a.h - b.h || a.seq - b.seq) < 0;
    }

    class HeapOpenList {
      constructor() { this.items = []; this.comparisons = 0; }
      get size() { return this.items.length; }
      less(a, b) { this.comparisons++; return priorityLess(a, b); }
      push(item) {
        const a = this.items;
        a.push(item);
        let i = a.length - 1;
        while (i > 0) {
          const p = (i - 1) >> 1;
          if (!this.less(a[i], a[p])) break;
          [a[i], a[p]] = [a[p], a[i]];
          i = p;
        }
      }
      popMin() {
        const a = this.items;
        const top = a[0];
        const last = a.pop();
        if (a.length > 0) {
          a[0] = last;
          let i = 0;
          for (;;) {
            const l = 2 * i + 1, r = l + 1;
            let m = i;
            if (l < a.length && this.less(a[l], a[m])) m = l;
            if (r < a.length && this.less(a[r], a[m])) m = r;
            if (m === i) break;
            [a[i], a[m]] = [a[m], a[i]];
            i = m;
          }
        }
        return top;
      }
    }

    class SortedOpenList {
      constructor(sortFn) {
        this.items = [];
        this.comparisons = 0;
        this.sortFn = sortFn;
        this.less = (a, b) => { this.comparisons++; return priorityLess(a, b); };
      }
      get size() { return this.items.length; }
      push(item) { this.items.push(item); }
      popMin() {
        this.sortFn(this.items, this.less);
        return this.items.shift();
      }
    }

    function bubbleSort(arr, less) {
      for (let end = arr.length - 1; end > 0; end--) {
        let swapped = false;
        for (let i = 0; i < end; i++) {
          if (less(arr[i + 1], arr[i])) {
            [arr[i], arr[i + 1]] = [arr[i + 1], arr[i]];
            swapped = true;
          }
        }
        if (!swapped) break;
      }
    }

    function quickSort(arr, less) {
      function sort(lo, hi) {
        while (lo < hi) {
          const pivot = arr[(lo + hi) >> 1];
          let i = lo, j = hi;
          while (i <= j) {
            while (less(arr[i], pivot)) i++;
            while (less(pivot, arr[j])) j--;
            if (i <= j) {
              [arr[i], arr[j]] = [arr[j], arr[i]];
              i++;
              j--;
            }
          }
          if (j - lo < hi - i) { sort(lo, j); lo = i; } else { sort(i, hi); hi = j; }
        }
      }
      sort(0, arr.length - 1);
    }

    // BFS (너비 우선 탐색): 지형 비용을 무시하고 칸 수만 따짐
    function bfs(start, goal, isBlocked) {
      const seen = makeGrid(false);
      const parent = makeGrid(null);
      const queue = [start];
      const visited = [];
      seen[start.row][start.col] = true;

      let generated = 1, peakFrontier = 1, found = false;
      for (let i = 0; i < queue.length; i++) {
        const cur = queue[i];
        visited.push(cur);
        if (cur.row === goal.row && cur.col === goal.col) { found = true; break; }

        for (const [dr, dc] of DIRS_UDLR) {
          const nr = cur.row + dr, nc = cur.col + dc;
          if (!inBounds(nr, nc) || seen[nr][nc] || isBlocked(nr, nc)) continue;
          seen[nr][nc] = true;
          parent[nr][nc] = cur;
          queue.push({ row: nr, col: nc });
          generated++;
        }
        peakFrontier = Math.max(peakFrontier, queue.length - (i + 1));
      }
      return { found, path: found ? buildPath(parent, start, goal) : [], visited, generated, peakFrontier };
    }

    // DFS (깊이 우선 탐색): 한 방향으로 끝까지 파고들며 방향을 번갈아 선택
    function dfs(start, goal, isBlocked) {
      const done = makeGrid(false);
      const parent = makeGrid(null);
      const stack = [{ cell: start, from: null, depth: 0 }];
      const visited = [];

      let generated = 1, peakFrontier = 1, found = false;
      while (stack.length > 0) {
        const { cell, from, depth } = stack.pop();
        if (done[cell.row][cell.col]) continue;
        done[cell.row][cell.col] = true;
        parent[cell.row][cell.col] = from;
        visited.push(cell);
        if (cell.row === goal.row && cell.col === goal.col) { found = true; break; }

        const dirs = depth % 2 === 0 ? DIRS_DRUL : DIRS_RDLU;
        for (let d = dirs.length - 1; d >= 0; d--) {
          const nr = cell.row + dirs[d][0], nc = cell.col + dirs[d][1];
          if (!inBounds(nr, nc) || done[nr][nc] || isBlocked(nr, nc)) continue;
          stack.push({ cell: { row: nr, col: nc }, from: cell, depth: depth + 1 });
          generated++;
        }
        peakFrontier = Math.max(peakFrontier, stack.length);
      }
      return { found, path: found ? buildPath(parent, start, goal) : [], visited, generated, peakFrontier };
    }

    // ---- 최소 신장 트리(MST) 계열: 프림 / 크루스칼 ----
    // 길찾기용 알고리즘이 아니라 "모든 칸을 가장 싸게 잇는 트리"를 만드는 알고리즘이에요.
    // 트리 안에서 출발~도착을 잇는 길은 딱 하나뿐이라, 그 길을 그대로 경로로 씁니다. (최단 경로는 보장 안 됨)
    // 간선(두 칸 사이) 가중치 = 두 칸의 이동 비용 합. 같은 가중치끼리는 결정적인 잡음값으로 순서를 가려요.
    function edgeKey(r1, c1, r2, c2, salt) {
      let h = (r1 * 73856093) ^ (c1 * 19349663) ^ (r2 * 83492791) ^ (c2 * 2654435761) ^ salt;
      h = Math.imul(h ^ (h >>> 15), 2246822519); h = Math.imul(h ^ (h >>> 13), 3266489917); h ^= h >>> 16;
      return cellMoveCost(r1, c1) + cellMoveCost(r2, c2) + ((h >>> 0) / 4294967296) * 0.9;
    }

    // 프림: 출발 칸에서 트리를 키워 가며, 트리에 닿은 간선 중 가장 싼 것부터 붙임. 도착 칸이 붙으면 중단.
    function prim(start, goal, isBlocked) {
      const SALT = 0x51ed;
      const inTree = makeGrid(false);
      const parent = makeGrid(null);
      const open = new HeapOpenList();
      const visited = [{ row: start.row, col: start.col }];
      let seq = 0, generated = 1, peakFrontier = 1, found = false;

      const addEdges = (cell) => {
        for (const [dr, dc] of DIRS_DRUL) {
          const nr = cell.row + dr, nc = cell.col + dc;
          if (!inBounds(nr, nc) || inTree[nr][nc] || isBlocked(nr, nc)) continue;
          open.push({ row: nr, col: nc, f: edgeKey(cell.row, cell.col, nr, nc, SALT), h: 0, seq: seq++, from: cell });
          generated++;
        }
      };
      inTree[start.row][start.col] = true;
      if (start.row === goal.row && start.col === goal.col) found = true;
      else addEdges(start);

      while (!found && open.size > 0) {
        peakFrontier = Math.max(peakFrontier, open.size);
        const e = open.popMin();
        if (inTree[e.row][e.col]) continue;
        inTree[e.row][e.col] = true;
        parent[e.row][e.col] = e.from;
        visited.push({ row: e.row, col: e.col });
        if (e.row === goal.row && e.col === goal.col) { found = true; break; }
        addEdges(e);
      }
      return {
        found, path: found ? buildPath(parent, start, goal) : [],
        visited, generated, peakFrontier, comparisons: open.comparisons,
      };
    }

    // 크루스칼: 모든 간선을 싼 순서로 정렬해, 사이클이 안 생기면(유니온-파인드) 이어 붙임.
    // 출발 칸과 도착 칸이 같은 덩어리가 되는 순간 중단하고, 그 덩어리 안에서 길을 따라감.
    function kruskal(start, goal, isBlocked) {
      const SALT = 0x2a9d;
      const id = (r, c) => r * GRID_SIZE + c;
      const edges = [];
      for (let r = 0; r < GRID_SIZE; r++) for (let c = 0; c < GRID_SIZE; c++) {
        if (isBlocked(r, c)) continue;
        if (c + 1 < GRID_SIZE && !isBlocked(r, c + 1)) edges.push({ a: [r, c], b: [r, c + 1], w: edgeKey(r, c, r, c + 1, SALT) });
        if (r + 1 < GRID_SIZE && !isBlocked(r + 1, c)) edges.push({ a: [r, c], b: [r + 1, c], w: edgeKey(r, c, r + 1, c, SALT) });
      }
      let comparisons = 0;
      edges.sort((x, y) => { comparisons++; return x.w - y.w; });

      const uf = new Array(GRID_SIZE * GRID_SIZE).fill(0).map((_, i) => i);
      const find = (x) => { while (uf[x] !== x) { uf[x] = uf[uf[x]]; x = uf[x]; } return x; };
      const adj = new Map();
      const touched = makeGrid(false);
      const visited = [];
      const touch = (r, c) => { if (!touched[r][c]) { touched[r][c] = true; visited.push({ row: r, col: c }); } };
      const link = (u, v) => { if (!adj.has(u)) adj.set(u, []); adj.get(u).push(v); };

      const s = id(start.row, start.col), g = id(goal.row, goal.col);
      touch(start.row, start.col);
      let generated = 0;
      for (const e of edges) {
        if (find(s) === find(g)) break;
        generated++;
        const u = id(e.a[0], e.a[1]), v = id(e.b[0], e.b[1]);
        const ru = find(u), rv = find(v);
        if (ru === rv) continue;           // 사이클이 생기는 간선은 버림
        uf[ru] = rv;
        link(u, v); link(v, u);
        touch(e.a[0], e.a[1]); touch(e.b[0], e.b[1]);
      }
      const found = find(s) === find(g);

      // 만들어진 트리 안에서 출발 → 도착 길 따라가기 (트리라서 길은 하나)
      let path = [];
      if (found) {
        const prev = new Map([[s, null]]);
        const queue = [s];
        for (let qi = 0; qi < queue.length && !prev.has(g); qi++) {
          for (const v of adj.get(queue[qi]) || []) if (!prev.has(v)) { prev.set(v, queue[qi]); queue.push(v); }
        }
        for (let cur = g; cur !== null && cur !== undefined; cur = prev.get(cur)) path.push({ row: Math.floor(cur / GRID_SIZE), col: cur % GRID_SIZE });
        path.reverse();
      }
      return { found, path, visited, generated, peakFrontier: edges.length, comparisons };
    }

    // Dijkstra (다익스트라): 실제 누적 지형 비용(g)만으로 최소 비용 경로 탐색
    function dijkstra(start, goal, isBlocked) {
      const gScore = makeGrid(Infinity);
      const closed = makeGrid(false);
      const parent = makeGrid(null);
      const open = new HeapOpenList();
      const visited = [];
      let seq = 0;

      gScore[start.row][start.col] = 0;
      open.push({ row: start.row, col: start.col, g: 0, h: 0, f: 0, seq: seq++ });

      let generated = 1, peakFrontier = 1, found = false;
      while (open.size > 0) {
        const cur = open.popMin();
        if (closed[cur.row][cur.col]) continue;
        closed[cur.row][cur.col] = true;
        visited.push({ row: cur.row, col: cur.col });
        if (cur.row === goal.row && cur.col === goal.col) { found = true; break; }

        for (const [dr, dc] of DIRS_LURD) {
          const nr = cur.row + dr, nc = cur.col + dc;
          if (!inBounds(nr, nc) || closed[nr][nc] || isBlocked(nr, nc)) continue;
          const g = cur.g + stepCost(cur.row, cur.col, nr, nc);
          if (g < gScore[nr][nc]) {
            gScore[nr][nc] = g;
            parent[nr][nc] = { row: cur.row, col: cur.col };
            open.push({ row: nr, col: nc, g, h: 0, f: g, seq: seq++ });
            generated++;
          }
        }
        peakFrontier = Math.max(peakFrontier, open.size);
      }
      return {
        found, path: found ? buildPath(parent, start, goal) : [], visited, generated, peakFrontier,
        comparisons: open.comparisons,
      };
    }

    // Greedy Best-First Search (탐욕적 탐색): 누적 비용을 무시하고 도착점 직선거리만 추격
    function greedy(start, goal, isBlocked) {
      const h = (r, c) => Math.abs(r - goal.row) + Math.abs(c - goal.col);
      const seen = makeGrid(false);
      const parent = makeGrid(null);
      const open = new HeapOpenList();
      const visited = [];
      let seq = 0;

      seen[start.row][start.col] = true;
      const startH = h(start.row, start.col);
      open.push({ row: start.row, col: start.col, g: 0, h: startH, f: startH, seq: seq++ });

      let generated = 1, peakFrontier = 1, found = false;
      while (open.size > 0) {
        const cur = open.popMin();
        visited.push({ row: cur.row, col: cur.col });
        if (cur.row === goal.row && cur.col === goal.col) { found = true; break; }

        for (const [dr, dc] of DIRS_DRUL) {
          const nr = cur.row + dr, nc = cur.col + dc;
          if (!inBounds(nr, nc) || seen[nr][nc] || isBlocked(nr, nc)) continue;
          seen[nr][nc] = true;
          parent[nr][nc] = { row: cur.row, col: cur.col };
          const hh = h(nr, nc);
          open.push({ row: nr, col: nc, g: 0, h: hh, f: hh, seq: seq++ });
          generated++;
        }
        peakFrontier = Math.max(peakFrontier, open.size);
      }
      return {
        found, path: found ? buildPath(parent, start, goal) : [], visited, generated, peakFrontier,
        comparisons: open.comparisons,
      };
    }

    // A* 본체: 후보 목록 방식(makeOpenList)과 탐색 방향(dirs)을 다르게 설정
    function astarWith(makeOpenList, dirs) {
      return function (start, goal, isBlocked) {
        const h = (r, c) => Math.abs(r - goal.row) + Math.abs(c - goal.col);
        const gScore = makeGrid(Infinity);
        const closed = makeGrid(false);
        const parent = makeGrid(null);
        const open = makeOpenList();
        const visited = [];
        let seq = 0;

        gScore[start.row][start.col] = 0;
        open.push({ row: start.row, col: start.col, g: 0, h: h(start.row, start.col), f: h(start.row, start.col), seq: seq++ });

        let generated = 1, peakFrontier = 1, found = false;
        while (open.size > 0) {
          const cur = open.popMin();
          if (closed[cur.row][cur.col]) continue;
          closed[cur.row][cur.col] = true;
          visited.push({ row: cur.row, col: cur.col });
          if (cur.row === goal.row && cur.col === goal.col) { found = true; break; }

          for (const [dr, dc] of dirs) {
            const nr = cur.row + dr, nc = cur.col + dc;
            if (!inBounds(nr, nc) || closed[nr][nc] || isBlocked(nr, nc)) continue;
            const g = cur.g + stepCost(cur.row, cur.col, nr, nc);
            if (g < gScore[nr][nc]) {
              gScore[nr][nc] = g;
              parent[nr][nc] = { row: cur.row, col: cur.col };
              const hh = h(nr, nc);
              open.push({ row: nr, col: nc, g, h: hh, f: g + hh, seq: seq++ });
              generated++;
            }
          }
          peakFrontier = Math.max(peakFrontier, open.size);
        }
        return {
          found, path: found ? buildPath(parent, start, goal) : [], visited, generated, peakFrontier,
          comparisons: open.comparisons,
        };
      };
    }

    const astar = astarWith(() => new HeapOpenList(), DIRS_RDLU);
    const astarBubble = astarWith(() => new SortedOpenList(bubbleSort), DIRS_DRUL);
    const astarQuick = astarWith(() => new SortedOpenList(quickSort), DIRS_LURD);

    const ALGORITHMS = [
      { id: "bfs",          name: "BFS (너비 우선)",   short: "BFS",       color: "#1d4ed8", run: bfs },
      { id: "dijkstra",     name: "Dijkstra (비용)",   short: "Dijkstra",  color: "#0284c7", run: dijkstra },
      { id: "astar",        name: "A* (힙)",           short: "A*(힙)",    color: "#e11d74", run: astar },
      { id: "astar-bubble", name: "A* (버블 정렬)",    short: "A*(버블)",  color: "#f97316", run: astarBubble },
      { id: "astar-quick",  name: "A* (퀵 정렬)",      short: "A*(퀵)",    color: "#7c3aed", run: astarQuick },
      // Greedy(탐욕적)는 일단 뺌 — 다시 넣으려면 이 줄을 복구: { id: "greedy", name: "Greedy (탐욕적)", short: "Greedy", color: "#eab308", run: greedy },
      { id: "dfs",          name: "DFS (깊이 우선)",   short: "DFS",       color: "#0f9d8a", run: dfs },
      { id: "prim",         name: "프림 (최소 신장 트리)",     short: "프림",      color: "#16a34a", run: prim },
      { id: "kruskal",      name: "크루스칼 (최소 신장 트리)", short: "크루스칼",  color: "#b45309", run: kruskal },
    ];
    state.selected = ALGORITHMS.map((a) => a.id);
    const MAIN_ALGOS = ["bfs", "dijkstra", "astar", "dfs"];   // 위쪽에 고정, 나머지는 "수업시간에 배운 알고리즘" 탭

    for (const algo of ALGORITHMS) {
      const btn = document.createElement("button");
      btn.dataset.algo = algo.id;
      btn.innerHTML = `<span class="dot" style="background:${algo.color}"></span><span>${algo.name}</span>`;
      btn.addEventListener("click", () => {
        if (state.running) return;
        if (state.explore && !MAIN_ALGOS.includes(algo.id)) return;   // 탐색 모드: 기본 4개만
        const on = new Set(state.selected);
        if (on.has(algo.id)) on.delete(algo.id); else on.add(algo.id);
        state.selected = ALGORITHMS.filter((a) => on.has(a.id)).map((a) => a.id);
        resetRun();
        render();
      });
      (MAIN_ALGOS.includes(algo.id) ? algoList : algoListClass).appendChild(btn);
    }

    const isBlockedCell = (r, c) => isWallCell(r, c);

    function runAlgorithm(algo, start, goal) {
      const result = algo.run(start, goal, isBlockedCell);
      for (let i = 0; i < 10; i++) algo.run(start, goal, isBlockedCell);
      // 같은 탐색을 여러 묶음으로 반복해 묶음별 평균을 내고, 그중 가장 빠른 값을 씀
      // (다른 작업이 끼어들어 느려진 묶음을 버려서 실행마다 순위가 뒤바뀌는 걸 줄임)
      let best = Infinity;
      for (let batch = 0; batch < 20; batch++) {
        let reps = 0;
        const t0 = performance.now();
        let elapsed = 0;
        do {
          algo.run(start, goal, isBlockedCell);
          reps++;
          elapsed = performance.now() - t0;
        } while (elapsed < 1 && reps < 1000);
        best = Math.min(best, elapsed / reps);
      }
      result.ms = best;
      return result;
    }

    // =====================================================
    //  레이스 진행
    // =====================================================
    function makeRacer(algo, slot) {
      return {
        algo,
        slot,
        pawn: null,
        path: [],
        runStep: 0,
        waitTicks: 0,
        phase: "move",     // "scout"(탐색 중) → "move"(찾은 길로 이동)
        scout: null,       // 탐색 중일 때: { from, res, targets, ti, route, target, steps }
        scoutTrace: new Map(),   // 탐색하며 지나간 칸 → 지나간 횟수 (회색 흔적)
        visited: [],
        trail: [],
        trailTicks: [],  // trail의 각 칸에 도착한 틱
        history: [],     // 틱마다 목표 접근도(%): { t, p } (그래프용)
        replans: [],     // 다시 계산한 시점: { t, p }
        status: "ready",
        finishTick: null,
        finishClock: null,
        stats: { searches: 0, visited: 0, generated: 0, peakFrontier: 0, comparisons: null, ms: 0, moved: 0, initialPath: 0, mudHit: 0, freeHit: 0, scoutSteps: 0 },
      };
    }

    // 목표 접근도(%): 시작점에서 도착점까지의 직선거리(맨해튼) 중 얼마나 가까워졌는지. 0%에서 시작해 100%에 도착, 돌아가면 줄어듦
    function manhattan(a, b) { return Math.abs(a.row - b.row) + Math.abs(a.col - b.col); }
    function progressOf(pos) {
      const d0 = Math.max(1, manhattan(state.start, state.goal));
      return ((d0 - manhattan(pos, state.goal)) / d0) * 100;
    }

    // =====================================================
    //  기물 대사: 왜 그 길을 골랐는지 알고리즘의 성격에 맞게 말해요 (대사는 나중에 바꾸기 쉽게 한곳에 모아둠)
    // =====================================================
    const COST_AWARE = { dijkstra: true, astar: true, "astar-bubble": true, "astar-quick": true, prim: "mst", kruskal: "mst" };

    function pathCost(path) {
      let c = 0;
      for (let i = 1; i < path.length; i++) c += stepCost(path[i - 1].row, path[i - 1].col, path[i].row, path[i].col);
      return c;
    }

    // ---- 대사 (v2: 상황 수치를 넣어 구체적으로) ----
    const DIR_NAME = { "-1,0": "위", "1,0": "아래", "0,-1": "왼쪽", "0,1": "오른쪽" };

    // 경로 위 지형/꺾임 집계 (출발 칸 제외)
    function pathProfile(path) {
      let mud = 0, free = 0, turns = 0;
      for (let k = 1; k < path.length; k++) {
        const t = terrainGrid[path[k].row][path[k].col];
        if (t === "mud") mud++; else if (t === "free") free++;
        if (k >= 2) {
          const a = [path[k - 1].row - path[k - 2].row, path[k - 1].col - path[k - 2].col];
          const b = [path[k].row - path[k - 1].row, path[k].col - path[k - 1].col];
          if (a[0] !== b[0] || a[1] !== b[1]) turns++;
        }
      }
      return { mud, free, turns };
    }
    const terrainNote = (d) => (d.mud || d.free)
      ? `길에는 ${[d.mud ? `진흙 ${d.mud}칸` : "", d.free ? `무료 ${d.free}칸` : ""].filter(Boolean).join(", ")}이 있어. `
      : "길에는 진흙도 무료 칸도 없어. ";
    const optNote = (d, who) => d.cost > d.opt
      ? `(참고로 이 맵의 최저 비용은 ${d.opt}인데, ${who} ${d.cost - d.opt}만큼 더 들어.) `
      : "(참고로 비용도 이 맵의 최저야!) ";

    // 비교용 기준 실행 (시간 측정과 무관하게 알고리즘을 직접 한 번씩 돌림)
    function referenceRuns(from) {
      const b = bfs(from, state.goal, isBlockedCell);
      const dj = dijkstra(from, state.goal, isBlockedCell);
      const a = astar(from, state.goal, isBlockedCell);
      return {
        bfsLen: Math.max(0, b.path.length - 1), bfsCost: pathCost(b.path),
        opt: pathCost(dj.path), dijSeen: dj.visited.length,
        astarCmp: a.comparisons, astarSeen: a.visited.length,
      };
    }

    const SPEECH = {
      plan: {
        bfs: (d) =>
          `출발점 주변부터 한 겹씩 넓혀 가다가 ${d.len}겹째에서 도착점을 만났어. 그때까지 본 칸은 ${d.seen}칸(갈 수 있는 칸의 ${d.seenPct}%)이야. ` +
          `칸 수만 세니까 ${d.len}칸이 제일 짧은 길이지만, ` + terrainNote(d).replace(/^길에는/, "이 길에는") +
          (d.cost !== d.len ? `비용은 칸 수보다 ${d.cost > d.len ? d.cost - d.len + " 많은" : d.len - d.cost + " 적은"} ${d.cost}이야. ` : "") +
          optNote(d, "내 길은"),
        dijkstra: (d) =>
          `칸마다 드는 비용을 더해 가며 싼 쪽부터 퍼져 나갔어. ${d.seen}칸을 본 끝에 비용 ${d.cost}짜리 ${d.len}칸 길을 확정했지. ` +
          (d.bfsCost > d.cost
            ? `칸 수만 세는 길(${d.bfsLen}칸, 비용 ${d.bfsCost})보다 ${d.len > d.bfsLen ? `${d.len - d.bfsLen}칸 더 걷지만` : "칸 수는 같아도"} 비용은 ${d.bfsCost - d.cost} 싸. `
            : `지름길이 곧 싼 길이라 칸 수 최단과 똑같아. `) +
          terrainNote(d).replace(/^길에는/, "내 길에는"),
        astar: (d) =>
          `도착점까지 남은 직선거리를 어림값으로 삼아서 그쪽으로 끌려가며 찾았어. ${d.seen}칸만 보고 ${d.len}칸 길(비용 ${d.cost})을 확정했지` +
          (d.dijSeen > d.seen ? ` (다익스트라는 ${d.dijSeen}칸 봤으니 ${d.dijSeen - d.seen}칸 덜 본 셈이야). ` : `. `) +
          (d.len > d.manh ? `직선거리보다 ${d.len - d.manh}칸 돌아가는 길이야. ` : `거의 곧장 가는 길이야. `) +
          (d.cost > d.opt ? `다만 무료 칸 때문에 어림이 틀려서 최저 비용(${d.opt})보다 ${d.cost - d.opt} 비싸게 골랐어.` : ""),
        "astar-bubble": (d) =>
          `후보 목록을 버블 정렬로 매번 줄 세워서 가장 유망한 칸부터 갔어. 판단 방식은 A*와 같아서 ${d.len}칸 길(비용 ${d.cost})을 골랐고, ${d.seen}칸을 봤어. ` +
          `대신 정렬하느라 비교를 ${d.cmp}번 했어` + (d.astarCmp ? ` (힙은 ${d.astarCmp}번이면 됐으니 ${(d.cmp / Math.max(1, d.astarCmp)).toFixed(1)}배야).` : `.`),
        "astar-quick": (d) =>
          `후보 목록을 퀵 정렬(기준값 하나 잡고 작은 쪽·큰 쪽으로 나누기)로 정리하면서 가장 유망한 칸부터 갔어. ${d.seen}칸을 보고 ${d.len}칸 길(비용 ${d.cost})을 골랐지. ` +
          `비교는 ${d.cmp}번 했어` + (d.astarCmp ? ` (힙은 ${d.astarCmp}번, 버블 정렬이었다면 이보다 훨씬 많았을 거야).` : `.`),
        prim: (d) =>
          `출발 칸에서 트리를 키워 갔어. 매번 닿는 간선 중 제일 싼 걸 붙였더니 ${d.seen}칸이 트리에 들어왔고(간선 후보 ${d.gen}개 확인), 도착 칸이 붙는 순간 멈췄어. ` +
          `트리 안의 유일한 길이 ${d.len}칸(비용 ${d.cost})인데, 모든 칸을 싸게 잇는 게 목적이지 출발~도착 최단이 목적은 아니야. ` + optNote(d, "내 길은"),
        kruskal: (d) =>
          `간선 ${d.peak}개를 싼 순서로 정렬했어(비교 ${d.cmp}번). 사이클이 안 생기는 것만 이어 붙이다가, 출발과 도착이 한 덩어리가 된 ${d.gen}번째 간선에서 멈췄어. ` +
          `트리 안의 길은 ${d.len}칸(비용 ${d.cost}). ` + optNote(d, "내 길은"),
        dfs: (d) =>
          `${d.firstDir ? `처음엔 ${d.firstDir} 방향으로, ` : ""}정해진 방향 우선순위대로 끝까지 파고들었어. 도착점이 어딘지 모르니까 막다른 길에서 되돌아오기도 해서, ${d.seen}칸을 밟아 본 끝에 ${d.len}칸 길이 나왔어` +
          (d.seen - d.len - 1 > 0 ? ` (헛걸음한 칸이 ${d.seen - d.len - 1}칸). ` : `. `) +
          (d.manh > 0 ? `직선거리는 ${d.manh}칸인데 ` + (d.len > d.manh ? `${d.len - d.manh}칸이나 더 돌아가는 길(${(d.len / d.manh).toFixed(1)}배)이야. ` : `운 좋게 곧장 가는 길이야. `) : "") +
          terrainNote(d).replace(/^길에는/, "이 길에는") + `난 비용을 안 봐서 그냥 지나가. ` + optNote(d, "내 길은"),
      },
      first: (d) => `출발! 도착점까지 직선거리는 ${d.manh}칸이야. `,
      fail: (seen) => `길을 못 찾았어… ${seen}칸을 살펴봤는데 도착점으로 이어지는 길이 막혀 있어. 여기서 멈출게.`,
      // c: { mudNth, mudLeft } — 이 길에서 몇 번째 진흙인지, 남은 길의 진흙 수
      mud: (id, cost, c) => {
        const tail = ` (지금까지 ${c.mudNth}번째 진흙` + (c.mudLeft > 0 ? `, 앞으로 ${c.mudLeft}칸 더 남았어.)` : `, 이제 남은 진흙은 없어.)`);
        const m = {
          dijkstra: `진흙이야. 비용(${cost})은 길을 고를 때 이미 계산해 뒀어. 돌아가는 것보다 이쪽이 싸서 일부러 들어왔으니 ${cost}틱 감수할게.`,
          astar: `진흙이야. 비용(${cost})도 어림에 포함해서 이 길을 골랐어. ${cost}틱 감수할게.`,
          "astar-bubble": `진흙이야. 비용(${cost})도 계산에 넣고 고른 길이라 ${cost}틱 감수할게.`,
          "astar-quick": `진흙이야. 비용(${cost})도 계산에 넣고 고른 길이라 ${cost}틱 감수할게.`,
          prim: `진흙이네. 트리를 만들 땐 싼 간선부터 골랐지만 이 길이 통째로 싼 건 아니라서 ${cost}틱 걸려.`,
          kruskal: `진흙이네. 싼 간선 위주로 이었어도 출발~도착 길이 통째로 싸진 않아서 ${cost}틱 걸려.`,
          bfs: `앗, 진흙! 난 칸 수만 세서 몰랐어. 한 칸에 ${cost}틱이나 걸리네.`,
          dfs: `앗, 진흙! 한 방향으로만 파고들다 보니 몰랐어. 한 칸에 ${cost}틱이나 걸리네.`,
        };
        return (m[id] || `진흙! ${cost}틱 걸려.`) + tail;
      },
      free: (id) => ({
        dijkstra: "무료 칸이야! 비용 0인 걸 알고 이 구간을 노려서 길을 골랐지.",
        astar: "무료 칸이야! 비용 0인 걸 알고 이 구간을 노렸어. 이 칸은 시간이 안 들어.",
        "astar-bubble": "무료 칸이야! 계산에 넣어서 고른 길이라 시간이 안 들어.",
        "astar-quick": "무료 칸이야! 계산에 넣어서 고른 길이라 시간이 안 들어.",
        prim: "무료 칸이야! 트리에 싸게 붙은 칸을 지나가네. 시간이 안 들어.",
        kruskal: "무료 칸이야! 제일 먼저 이어 붙인 싼 간선 중 하나였을 거야. 시간이 안 들어.",
        bfs: "어? 여기 공짜 칸이네! 난 비용을 안 봐서 몰랐는데, 운이 좋아. 시간이 안 들어.",
        dfs: "어? 여기 공짜 칸이네! 우연히 지나가게 됐어. 시간이 안 들어.",
      })[id] || "무료 칸이야! 시간이 안 들어.",
      finish: (tick, st) =>
        `도착! ${tick}틱 만에 ${st.moved}칸을 걸었어. ` +
        (st.scoutSteps ? `(그 전에 길을 찾느라 ${st.scoutSteps}걸음을 돌아다녔어.) ` : "") +
        (st.mudHit || st.freeHit ? `진흙 ${st.mudHit}번, 무료 칸 ${st.freeHit}번을 밟았고, ` : `진흙도 무료 칸도 안 밟았고, `) +
        (st.searches > 1 ? `길은 처음 포함해 ${st.searches}번 계산했어(중간에 ${st.searches - 1}번 다시 계산).` : `길은 한 번만 계산했어.`),
    };

    function addLog(r, kind, text, pos) {
      state.logSeq++;
      state.logs.push({
        id: state.logSeq, algoId: r.algo.id, short: r.algo.short, color: r.algo.color,
        tick: state.tickCount, pos: { row: pos.row, col: pos.col }, kind, text,
        snap: { path: r.path, visited: r.visited },
      });
      if (state.logs.length > 600) state.logs.shift();
    }

    function applySearch(racer, from) {
      const res = runAlgorithm(racer.algo, from, state.goal);
      racer.path = res.path;
      racer.visited = res.visited;
      racer.runStep = 0;
      const s = racer.stats;
      s.searches++;
      s.visited += res.visited.length;
      s.generated += res.generated;
      s.peakFrontier = Math.max(s.peakFrontier, res.peakFrontier);
      if (res.comparisons !== undefined && res.comparisons !== null) s.comparisons = (s.comparisons || 0) + res.comparisons;
      s.ms += res.ms;
      if (s.searches === 1) s.initialPath = Math.max(0, res.path.length - 1);
      else racer.replans.push({ t: state.tickCount, p: progressOf(from) });
      if (!res.found) racer.status = "failed";

      racer.phase = "move";
      racer.scout = null;
      // 대사 남기기: 탐색 모드에서는 칸을 다 돌아다닌 뒤(길을 찾고 돌아온 뒤)에 남김
      if (!res.found) {
        addLog(racer, "plan", (s.searches === 1 ? "" : (state.replanReason || "맵이 바뀌어서") + " ") + SPEECH.fail(res.visited.length), from);
      } else if (state.explore) {
        startScout(racer, from, res);
      } else {
        logPlan(racer, from, res);
      }
    }

    function logPlan(racer, from, res, scoutSteps) {
      const s = racer.stats;
      const open = grid.flat().filter((v, i) => !isWallCell(Math.floor(i / GRID_SIZE), i % GRID_SIZE)).length;
      const prof = pathProfile(res.path);
      const d = {
        seen: res.visited.length, len: Math.max(0, res.path.length - 1), cost: pathCost(res.path), cmp: res.comparisons,
        gen: res.generated, peak: res.peakFrontier, manh: manhattan(from, state.goal),
        seenPct: Math.round((res.visited.length / Math.max(1, open)) * 100),
        firstDir: res.path.length > 1 ? DIR_NAME[(res.path[1].row - res.path[0].row) + "," + (res.path[1].col - res.path[0].col)] : "",
        ...prof, ...referenceRuns(from),
      };
      const head = s.searches === 1 ? SPEECH.first(d) : `${state.replanReason || "맵이 바뀌어서"} 여기서부터 다시 계산했어. (도착점까지 직선거리 ${d.manh}칸) `;
      const walk = scoutSteps ? `칸을 직접 돌아다니며 ${d.seen}곳을 확인했고(${scoutSteps}걸음), 길을 찾아서 돌아왔어. ` : "";
      addLog(racer, "plan", head + walk + SPEECH.plan[racer.algo.id](d), from);
    }

    // ---------- 탐색 모드: 기물이 탐색한 칸을 순서대로 직접 돌아다니고(갔다 오고 갔다 오고), 길을 찾으면 돌아와서 이동 시작 ----------
    const SCOUT_STEPS = 2;      // 한 틱에 탐색하는 걸음 수 (1이면 더 느리고 천천히 보임)
    const racerBase = (r) => (r.scout ? r.scout.from : r.pawn);   // 탐색 중이어도 "원래 서 있던 칸"

    // 현재 맵에서 a → b로 가는 가장 짧은 칸 목록 (a 제외). 못 가면 빈 배열
    function routeBetween(a, b) {
      if (a.row === b.row && a.col === b.col) return [];
      const prev = new Map([[cellKey(a), null]]);
      const q = [a];
      for (let qi = 0; qi < q.length; qi++) {
        const c = q[qi];
        if (c.row === b.row && c.col === b.col) break;
        for (const [dr, dc] of DIRS_DRUL) {
          const nr = c.row + dr, nc = c.col + dc;
          if (!inBounds(nr, nc) || isBlockedCell(nr, nc) || prev.has(nr + "," + nc)) continue;
          prev.set(nr + "," + nc, c);
          q.push({ row: nr, col: nc });
        }
      }
      if (!prev.has(cellKey(b))) return [];
      const out = [];
      for (let c = b; c; c = prev.get(cellKey(c))) out.push({ row: c.row, col: c.col });
      out.reverse(); out.shift();
      return out;
    }

    function markTrace(r, c) { const k = cellKey(c); r.scoutTrace.set(k, (r.scoutTrace.get(k) || 0) + 1); }

    function startScout(racer, from, res) {
      const targets = res.visited.map((c) => ({ row: c.row, col: c.col }));
      targets.push({ row: from.row, col: from.col });     // 마지막엔 출발했던 칸으로 돌아옴
      racer.scout = { from: { row: from.row, col: from.col }, res, targets, ti: 0, route: [], target: null, steps: 0 };
      racer.phase = "scout";
      racer.waitTicks = 0;
      racer.pawn = { row: racer.pawn.row, col: racer.pawn.col };
      markTrace(racer, racer.pawn);
    }

    function scoutStep(r) {
      const sc = r.scout;
      while (!sc.route.length) {
        if (sc.ti >= sc.targets.length) { finishScout(r); return; }
        sc.target = sc.targets[sc.ti++];
        sc.route = routeBetween(r.pawn, sc.target);
        if (!sc.route.length && (sc.target.row !== r.pawn.row || sc.target.col !== r.pawn.col)) {
          r.pawn = { ...sc.target };            // 맵이 바뀌어 갈 길이 없으면 건너뜀 (그 칸으로 바로 이동)
        }
      }
      let next = sc.route.shift();
      if (isBlockedCell(next.row, next.col)) {   // 가는 도중에 벽이 생겼으면 다시 길을 잡음
        sc.route = routeBetween(r.pawn, sc.target);
        if (!sc.route.length) { r.pawn = { ...sc.target }; markTrace(r, r.pawn); sc.steps++; r.stats.scoutSteps++; return; }
        next = sc.route.shift();
      }
      r.pawn = next;
      sc.steps++; r.stats.scoutSteps++;
      markTrace(r, next);
    }

    function finishScout(r) {
      const { from, res, steps } = r.scout;
      r.pawn = { row: from.row, col: from.col };
      r.scout = null;
      r.phase = "move";
      const last = r.trail[r.trail.length - 1];
      if (!last || last.row !== from.row || last.col !== from.col) { r.trail.push({ ...from }); r.trailTicks.push(state.tickCount); }
      logPlan(r, from, res, steps);
    }

    function resetRun() {
      clearTimeout(state.timer);
      state.timer = null;
      state.running = false;
      state.racers = [];
      state.tickCount = 0;
      state.moveClock = 0;
      state.scenario = null;
      state.flashes = [];
      state.logs = [];
      state.inspect = null;
      state.paused = false;
      state.replanReason = null;
      MUD_COST = MUD_COST_BASE;
    }

    // 이벤트 실행 직전 맵으로 되돌림 (이벤트가 만든/부순 블록을 원래대로)
    function restoreBaseMap() {
      if (!state.snapshot) return;
      const snap = state.snapshot;
      state.suspend = true;
      for (const row of grid) row.fill(0);
      for (const row of terrainGrid) row.fill(null);
      state.blocks = [];
      for (const b of snap) addBlock(b.key, b.cells.map((c) => ({ ...c })));
      state.suspend = false;
      state.dirty = false;
    }

    function startRun() {
      if (state.running) return;
      if (!state.start || !state.goal) {
        showWarning("먼저 시작/도착 지점을 지정하세요");
        return;
      }
      if (state.selected.length === 0) {
        showWarning("알고리즘을 하나 이상 켜주세요");
        return;
      }
      clearWarning();
      restoreBaseMap();          // 앞선 이벤트 실행이 바꿔 둔 맵을 원래대로
      resetRun();
      state.snapshot = null;
      if (state.mode === "pick") state.mode = "none";
      if (state.eventMode) setupScenario();

      state.runSeq = (state.runSeq || 0) + 1;
      state.racers = state.selected.map((id, i) => makeRacer(ALGORITHMS.find((a) => a.id === id), i));
      for (const r of state.racers) {
        r.pawn = { ...state.start };
        r.trail = [{ ...state.start }];
        r.trailTicks = [0];
        r.status = "running";
        applySearch(r, state.start);
        r.history.push({ t: 0, p: 0 });
      }

      if (state.racers.some((r) => r.status === "running")) {
        state.running = true;
        scheduleTick();
      } else {
        showWarning("길을 찾지 못했어요");
      }
      render();
    }

    function scheduleTick() {
      if (state.paused) return;
      clearTimeout(state.timer);                 // 타이머가 둘이 되어 속도가 두 배가 되는 일을 막음
      state.timer = setTimeout(tick, SPEED_MS[state.speedLevel - 1]);
    }

    // =====================================================
    //  이벤트(사건표): 실행 전에 시드로 미리 정해서 모든 기물에게 똑같이 적용
    // =====================================================
    function mulberry32(a) {
      return function () {
        a |= 0; a = (a + 0x6D2B79F5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    }

    const cellKey = (c) => c.row + "," + c.col;
    const gateClosedAt = (g, tick) => Math.floor((tick + g.offset) / g.period) % 2 === 0;
    const fmtCell = (c) => `(${c.row + 1}행,${c.col + 1}열)`;

    function setupScenario() {
      const seed = (seedLockBox.checked && state.lastSeed !== null) ? state.lastSeed : Math.floor(Math.random() * 900000) + 100000;
      state.lastSeed = seed;
      state.snapshot = state.blocks.map((b) => ({ key: b.key, cells: b.cells.map((c) => ({ ...c })) }));
      state.scenario = buildScenario(seed);

      // 틱 0 시점의 게이트 상태를 맵에 반영 (기물이 계획을 세우기 전에)
      state.suspend = true;
      for (const g of state.scenario.gates) {
        g.closed = gateClosedAt(g, 0);
        if (g.closed) addBlock("GATE", [{ row: g.row, col: g.col }]);
      }
      state.suspend = false;
      state.dirty = false;
    }

    // 사건표 생성. 기물의 위치나 순위는 전혀 보지 않고, 시작 때의 맵과 시드만 사용
    function buildScenario(seed) {
      const rnd = mulberry32(seed);
      const ri = (n) => Math.floor(rnd() * n);
      const ref = dijkstra(state.start, state.goal, isBlockedCell);        // 기준 경로 (시작 때 한 번만 계산)
      const refCells = ref.found ? ref.path.slice(2, Math.max(2, ref.path.length - 2)) : [];
      const horizon = Math.max(30, Math.min(150, Math.round((ref.path.length || 20) * 1.5)));
      const used = new Set();
      const extra = new Set();      // 닫힌 게이트와 새로 지어질 벽을 모두 막혔다고 가정한 집합 → 도착 불가 방지
      const isFree = (c) => inBounds(c.row, c.col) && grid[c.row][c.col] === 0 && !isPoint(c.row, c.col) && !used.has(cellKey(c));
      const okToBlock = (c) => { const e = new Set(extra); e.add(cellKey(c)); return canReach(state.start, state.goal, e); };
      const pickCell = (preferRef) => {
        for (let k = 0; k < 40; k++) {
          const c = (preferRef && refCells.length && k < 25)
            ? { ...refCells[ri(refCells.length)] }
            : { row: ri(GRID_SIZE), col: ri(GRID_SIZE) };
          if (isFree(c) && okToBlock(c)) return c;
        }
        return null;
      };

      const gates = [];
      const GATE_COUNT = 0;   // 깜빡이는 게이트는 일단 끔 (다시 켜려면 3으로)
      for (let i = 0; i < GATE_COUNT; i++) {
        const c = pickCell(i < 2);
        if (!c) continue;
        used.add(cellKey(c)); extra.add(cellKey(c));
        const period = 6 + ri(7);
        gates.push({ row: c.row, col: c.col, period, offset: ri(2 * period), closed: false });
      }

      const events = [];
      const n = Math.max(4, Math.min(14, Math.round(horizon / 9)));
      const mudCount = state.blocks.filter((b) => b.terrain === "mud").length;
      const walls = state.blocks.filter((b) => b.key === "WALL").map((b) => b.cells[0]);
      let costDone = false;
      for (let i = 0; i < n; i++) {
        const tick = 2 + Math.floor((i * horizon) / n + rnd() * (horizon / n) * 0.8);
        const roll = rnd();
        if (COST_EVENTS && roll < 0.12 && !costDone && mudCount >= 3) {
          costDone = true;
          const back = tick + 8 + ri(8);
          events.push({ tick, type: "cost", value: 2 * MUD_COST_BASE, status: "pending", defers: 0 });
          events.push({ tick: back, type: "cost", value: MUD_COST_BASE, status: "pending", defers: 0 });
          continue;
        }
        if (roll < 0.5 && walls.length) {
          const near = walls.filter((w) => !used.has(cellKey(w)) &&
            refCells.some((r) => Math.abs(r.row - w.row) + Math.abs(r.col - w.col) <= 2));
          const pool = near.length ? near : walls.filter((w) => !used.has(cellKey(w)));
          if (pool.length) {
            const c = { ...pool[ri(pool.length)] };
            used.add(cellKey(c));
            events.push({ tick, type: "collapse", row: c.row, col: c.col, status: "pending", defers: 0 });
            continue;
          }
        }
        const c = pickCell(rnd() < 0.6);
        if (c) {
          used.add(cellKey(c)); extra.add(cellKey(c));
          events.push({ tick, type: "build", row: c.row, col: c.col, status: "pending", defers: 0 });
        }
      }
      events.sort((a, b) => a.tick - b.tick);
      return { seed, events, gates, refLen: ref.path.length - 1 };
    }

    function flash(row, col, color) {
      state.flashes.push({ row, col, tick: state.tickCount, color });
    }

    // 이번 틱에 일어날 사건을 모두 적용하고, 맵이 바뀌었으면 재계산은 한 번만
    function applyScenarioEvents() {
      const sc = state.scenario;
      if (!sc) return;
      const tick = state.tickCount;
      state.suspend = true;
      state.dirty = false;
      const newlyBlocked = new Set();   // 이번 틱에 새로 막힌 칸
      let forceAll = false;             // 붕괴/비용 변동처럼 모두가 다시 계산해야 하는 변화
      const whyAll = [];                // 전원이 다시 계산하게 만든 사건들의 이유
      const whyBlocked = new Map();     // 새로 막힌 칸 → 이유

      for (const g of sc.gates) {
        const want = gateClosedAt(g, tick);
        if (want === g.closed) continue;
        const cell = { row: g.row, col: g.col };
        if (want) {
          if (grid[g.row][g.col] === 0 && checkPlacement([cell], "GATE").ok) {   // 기물이 있거나 길이 끊기면 닫지 않고 기다림
            addBlock("GATE", [cell]); g.closed = true; newlyBlocked.add(cellKey(g)); whyBlocked.set(cellKey(g), "게이트가 닫혀서 길이 막혀서"); flash(g.row, g.col, "#f59e0b");
          }
        } else {
          const id = grid[g.row][g.col];
          if (id !== 0) removeBlock(id);
          g.closed = false; flash(g.row, g.col, "#f59e0b");
        }
      }

      for (const ev of sc.events) {
        if (ev.status !== "pending" || ev.tick > tick) continue;
        if (ev.type === "cost") {
          MUD_COST = ev.value; ev.status = "done"; ev.doneTick = tick; forceAll = true; whyAll.push("진흙 비용이 바뀌어서");
        } else if (ev.type === "build") {
          const cell = { row: ev.row, col: ev.col };
          if (checkPlacement([cell], "WALL").ok) {
            addBlock("WALL", [cell]); ev.status = "done"; ev.doneTick = tick; newlyBlocked.add(cellKey(ev)); whyBlocked.set(cellKey(ev), "앞길에 벽이 생겨서"); flash(ev.row, ev.col, "#ef4444");
          } else if (++ev.defers > 4) ev.status = "skipped";      // 기물이 서 있거나 길이 끊기면 잠깐 미룸
        } else if (ev.type === "collapse") {
          const id = grid[ev.row][ev.col];
          const blk = id ? state.blocks.find((b) => b.id === id) : null;
          if (blk && blk.key === "WALL") { removeBlock(id); ev.status = "done"; ev.doneTick = tick; forceAll = true; whyAll.push("벽이 무너져 새 길이 열려서"); flash(ev.row, ev.col, "#22c55e"); }
          else ev.status = "skipped";
        }
      }

      state.suspend = false;
      state.dirty = false;
      // 재계산 규칙(모든 기물에게 동일): 붕괴/비용 변동은 전원 다시 계산, 새로 막힌 칸은 그 칸을 지나는 계획을 가진 기물만.
      // 게이트가 열리는 것만으로는 아무도 다시 계산하지 않아요 (열릴 때마다 계획을 바꾸면 DFS 같은 알고리즘이 제자리를 맴돌아요)
      const blockedBy = (r) => { const hit = r.path.slice(r.runStep).find((c) => newlyBlocked.has(cellKey(c))); return hit ? whyBlocked.get(cellKey(hit)) : null; };
      if (forceAll) replan(null, (r) => blockedBy(r) || [...new Set(whyAll)].join(" 그리고 "));   // 자기 길이 막힌 기물은 그 이유를 먼저 말함
      else if (newlyBlocked.size) replan((r) => blockedBy(r) !== null, blockedBy);
      state.replanReason = null;
    }

    function eventText(ev) {
      if (ev.type === "build") return `벽 생성 ${fmtCell(ev)}`;
      if (ev.type === "collapse") return `벽 붕괴 ${fmtCell(ev)}`;
      return ev.value > MUD_COST_BASE ? `진흙 비용 ${MUD_COST_BASE}→${ev.value}` : `진흙 비용 ${ev.value}로 복구`;
    }

    function renderEventLog() {
      eventLogEl.hidden = !state.eventMode;
      seedRowEl.hidden = !state.eventMode;
      if (!state.eventMode) return;
      seedTextEl.textContent = state.lastSeed !== null ? `#${state.lastSeed}` : "";
      const sc = state.scenario;
      if (!sc) {
        eventLogEl.innerHTML = `<b>이벤트 기록</b> <span class="muted">· 실행하면 사건표가 만들어지고, 모든 기물에게 똑같이 적용돼요</span>`;
        return;
      }
      const rows = sc.events.map((ev) => {
        const mark = ev.status === "done" ? "✓" : ev.status === "skipped" ? "–" : "·";
        const when = ev.status === "done" ? ev.doneTick : ev.tick;
        return `<div class="ev ${ev.status === "pending" ? "" : "done"}"><span>${mark} ${when}틱</span><span>${eventText(ev)}${ev.status === "skipped" ? " (건너뜀)" : ""}</span></div>`;
      }).join("");
      const gates = sc.gates.map((g) => `${fmtCell(g)} ${g.period}틱마다`).join(", ");
      eventLogEl.innerHTML = `<b>이벤트 기록</b> <span class="muted">· 시나리오 #${sc.seed} · 기준 경로 ${sc.refLen}칸</span>` +
        `${gates ? `<div class="muted">게이트: ${gates} (닫혀 있으면 벽)</div>` : ""}${rows}`;
    }

    function tick() {
      state.tickCount++;
      state.moveClock += SPEED_MS[state.speedLevel - 1];

      if (state.eventMode) applyScenarioEvents();

      for (const r of state.racers) {
        if (r.status !== "running") continue;

        if (r.phase === "scout") {                 // 탐색 중: 칸을 돌아다님 (길을 찾으면 돌아온 뒤 다음 틱부터 이동)
          for (let k = 0; k < SCOUT_STEPS && r.phase === "scout"; k++) scoutStep(r);
          continue;
        }

        if (r.waitTicks > 0) {
          r.waitTicks--;
          continue;
        }

        // 한 틱에 한 걸음(+ 비용 0인 걸음은 이어서). 비용이 2 이상이면 그만큼 대기
        while (true) {
          const prev = r.pawn;
          r.runStep++;
          r.pawn = r.path[r.runStep];
          r.stats.moved++;
          r.trail.push(r.pawn);
          r.trailTicks.push(state.tickCount);

          if (r.runStep >= r.path.length - 1) {
            r.status = "finished";
            r.finishTick = state.tickCount;
            r.finishClock = state.moveClock;
            addLog(r, "finish", SPEECH.finish(state.tickCount, r.stats), r.pawn);
            break;
          }
          const cost = stepCost(prev.row, prev.col, r.pawn.row, r.pawn.col);
          const terr = terrainGrid[r.pawn.row][r.pawn.col];
          if (terr === "mud" && cost > 1) {
            r.stats.mudHit++;
            let left = 0;
            for (let k = r.runStep + 1; k < r.path.length; k++) if (terrainGrid[r.path[k].row][r.path[k].col] === "mud") left++;
            addLog(r, "move", SPEECH.mud(r.algo.id, cost, { mudNth: r.stats.mudHit, mudLeft: left }), r.pawn);
          } else if (terr === "free") {
            r.stats.freeHit++;
            addLog(r, "move", SPEECH.free(r.algo.id), r.pawn);
          }
          if (cost === 0) continue;                  // 공짜 걸음: 같은 틱에 바로 다음 칸으로
          if (cost > 1) r.waitTicks = cost - 1;
          break;
        }
      }
      for (const r of state.racers) {
        if (r.status === "running") r.history.push({ t: state.tickCount, p: progressOf(racerBase(r)) });
        else if (r.status === "finished" && r.history[r.history.length - 1].p !== 100) r.history.push({ t: state.tickCount, p: 100 });
      }
      if (state.racers.some((r) => r.status === "running")) {
        scheduleTick();
      } else {
        state.timer = null;
        state.running = false;
      }
      render();
    }

    // filter가 있으면 그 조건을 만족하는 기물만 다시 계산 (없으면 전원)
    function replan(filter, reasonFor) {
      for (const r of state.racers) {
        if (r.status === "running" && (!filter || filter(r))) {
          if (reasonFor) state.replanReason = reasonFor(r);
          applySearch(r, racerBase(r));
        }
      }
      if (!state.racers.some((r) => r.status === "running")) {
        clearTimeout(state.timer);
        state.timer = null;
        state.running = false;
        showWarning("길을 찾지 못했어요");
      }
    }

    function onMapChanged() {
      if (state.suspend) { state.dirty = true; return; }   // 이벤트 처리 중: 끝난 뒤 한 번만 재계산
      state.snapshot = null;                               // 사용자가 맵을 직접 고쳤으면 되돌릴 기준 맵은 버림
      if (state.running) { state.replanReason = "네가 맵을 바꿔서"; replan(); state.replanReason = null; }
      else resetRun();
    }

    // =====================================================
    //  선택 살펴보기: 로그나 지나온 칸을 클릭하면 그 순간의 선택을 보여줌 (레이스는 잠시 멈춤)
    // =====================================================
    const DIR_WORD = { "-1,0": "위쪽", "1,0": "아래쪽", "0,-1": "왼쪽", "0,1": "오른쪽" };

    function openInspect(logId, pos, note) {
      const e = state.logs.find((l) => l.id === logId);
      if (!e) return;
      state.inspect = { logId, pos: pos || e.pos, note: note || "" };
      if (state.logView !== "all") state.logView = e.algoId;         // 격자에서 다른 기물의 칸을 눌렀으면 그 알고리즘의 로그로 이동
      if (state.running && !state.paused) {
        clearTimeout(state.timer);
        state.timer = null;
        state.paused = true;
      }
      render();
    }

    function closeInspect() {
      if (!state.inspect) return;
      state.inspect = null;
      state.inspectCell = null;
      if (state.paused) {
        state.paused = false;
        if (state.running) scheduleTick();
      }
      render();
    }

    // 격자 칸을 눌렀을 때: 그 칸을 지나간 기물(들)의 그때 선택을 보여줌. 같은 칸을 다시 누르면 다음 기물로
    function inspectAtCell(cell, algoId) {
      const hits = [];
      for (const r of state.racers) {
        if (algoId && r.algo.id !== algoId) continue;      // 탐색 모드: 눌린 격자판의 기물만
        let idx = -1;
        for (let i = r.trail.length - 1; i >= 0; i--) {
          if (r.trail[i].row === cell.row && r.trail[i].col === cell.col) { idx = i; break; }
        }
        if (idx >= 0) hits.push({ r, idx, tick: r.trailTicks[idx], leave: idx + 1 < r.trailTicks.length ? r.trailTicks[idx + 1] : Infinity });
      }
      if (!hits.length) return false;
      const same = state.inspectCell && state.inspectCell.row === cell.row && state.inspectCell.col === cell.col;
      state.inspectCycle = same ? (state.inspectCycle + 1) % hits.length : 0;
      state.inspectCell = cell;
      const { r, tick, leave } = hits[state.inspectCycle];
      let entry = null;
      // 이 칸에 서 있는 동안(도착한 뒤~떠나기 전, 진흙에서 기다리는 중 포함) 새로 계산한 선택이 있으면 그것, 없으면 그때 따르고 있던 계획
      for (const l of state.logs) {
        if (l.algoId === r.algo.id && l.kind === "plan" && ((l.tick > tick && l.tick <= leave) || (tick === 0 && l.tick === 0))) entry = l;
      }
      if (!entry) for (const l of state.logs) if (l.algoId === r.algo.id && l.kind === "plan" && l.tick <= tick) entry = l;
      if (!entry) entry = state.logs.find((l) => l.algoId === r.algo.id);
      if (!entry) return false;
      let note = "";
      const path = entry.snap.path;
      const i = path.findIndex((c) => c.row === cell.row && c.col === cell.col);
      if (i >= 0 && i < path.length - 1) {
        const w = DIR_WORD[`${path[i + 1].row - cell.row},${path[i + 1].col - cell.col}`];
        note = `${tick}틱에 ${fmtCell(cell)}에 있었어. 계획대로 다음엔 ${w}으로 가기로 했고, 남은 길은 ${path.length - 1 - i}칸이었어.`;
      } else if (i === path.length - 1 && i >= 0) {
        note = `${tick}틱에 ${fmtCell(cell)}에 도착했어. 여기가 목적지였지.`;
      } else {
        note = `${tick}틱에 ${fmtCell(cell)}를 지났어. 이 칸은 이후 계획에서 바뀐 길 위에 있었어.`;
      }
      openInspect(entry.id, cell, note);
      return true;
    }

    // 지금 로그에서 보고 있는 것: 알고리즘 id 또는 "all". 정해진 게 없거나 없는 알고리즘이면 첫 번째 알고리즘
    function currentLogView(ids) {
      if (state.logView === "all") return "all";
      return ids.some((a) => a.id === state.logView) ? state.logView : (ids[0] ? ids[0].id : "all");
    }

    let logRenderKey = "";
    function renderLogs() {
      const idsInUse = state.racers.length ? state.racers.map((r) => r.algo) : state.selected.map((id) => ALGORITHMS.find((a) => a.id === id));
      const view = currentLogView(idsInUse);
      const key = [state.logs.length, state.logs.length ? state.logs[state.logs.length - 1].id : 0,
        view, state.inspect ? state.inspect.logId : "-", idsInUse.map((a) => a.id).join(",")].join("|");
      if (key === logRenderKey) return;
      logRenderKey = key;

      const counts = {};
      for (const l of state.logs) counts[l.algoId] = (counts[l.algoId] || 0) + 1;
      const allChip = `<span class="chip${view === "all" ? " on" : ""}" data-algo="all" title="모든 알고리즘의 대사를 시간 순으로 한꺼번에 봐요">전체 <span class="cnt">${state.logs.length}</span></span>`;
      logChipsEl.innerHTML = allChip + idsInUse.map((a) =>
        `<span class="chip${view === a.id ? " on" : ""}" data-algo="${a.id}" title="누르면 ${a.short}의 대사만 보여줘요"><span class="dot" style="background:${a.color}"></span>${a.short} <span class="cnt">${counts[a.id] || 0}</span><span class="x" data-del="${a.id}" title="${a.short}의 로그 지우기">×</span></span>`).join("");

      const wasBottom = logListEl.scrollTop + logListEl.clientHeight >= logListEl.scrollHeight - 30;
      const shown = state.logs.filter((l) => view === "all" || l.algoId === view);
      if (!shown.length) {
        logListEl.innerHTML = `<div class="log-empty">${state.logs.length ? "이 알고리즘의 로그가 아직 없어요. 다른 알고리즘 이름이나 \"전체\"를 눌러 보세요." : "실행하면 기물들이 왜 그 길을 골랐는지 대사로 알려줘요. 대사나 격자에서 지나온 칸을 누르면 그 순간으로 돌아가 볼 수 있어요."}</div>`;
        return;
      }
      logListEl.innerHTML = shown.map((l) =>
        `<div class="log-item${state.inspect && state.inspect.logId === l.id ? " sel" : ""}" data-id="${l.id}">` +
        `<span class="bar" style="background:${l.color}"></span>` +
        `<span><span class="meta"><b>${l.short}</b> · ${l.tick}틱 · ${fmtCell(l.pos)}</span><br>${l.text}</span></div>`).join("");
      const sel = logListEl.querySelector(".log-item.sel");
      if (sel && state.inspect) sel.scrollIntoView({ block: "nearest" });
      else if (wasBottom) logListEl.scrollTop = logListEl.scrollHeight;
    }

    function renderInspectBar() {
      const ins = state.inspect;
      inspectBarEl.hidden = !ins;
      setBoardClass("inspectable", state.mode === "none" && state.racers.length > 0);
      if (!ins) return;
      const e = state.logs.find((l) => l.id === ins.logId);
      if (!e) { state.inspect = null; inspectBarEl.hidden = true; return; }
      inspectBarEl.innerHTML = `<span class="grow">🔍 <b style="color:${e.color}">${e.short}</b>의 ${e.tick}틱 선택을 보는 중` +
        `${state.paused ? " · 레이스 일시정지" : ""}</span>` +
        `<button type="button" data-act="close">${state.paused ? "이어서 진행" : "닫기"}</button>`;
    }

    logChipsEl.addEventListener("click", (event) => {
      const del = event.target.closest("[data-del]");
      if (del) {
        const id = del.dataset.del;
        if (state.inspect) { const e = state.logs.find((l) => l.id === state.inspect.logId); if (e && e.algoId === id) closeInspect(); }
        state.logs = state.logs.filter((l) => l.algoId !== id);
        render();
        return;
      }
      const chip = event.target.closest("[data-algo]");
      if (chip) {
        state.logView = chip.dataset.algo;
        render();
      }
    });
    logListEl.addEventListener("click", (event) => {
      const item = event.target.closest("[data-id]");
      if (item) openInspect(Number(item.dataset.id));
    });
    logClearBtn.addEventListener("click", () => { closeInspect(); state.logs = []; render(); });
    inspectBarEl.addEventListener("click", (event) => { if (event.target.closest("[data-act='close']")) closeInspect(); });
    document.addEventListener("keydown", (event) => { if (event.key === "Escape") closeInspect(); });

    // 살펴보는 선택을 격자 위에 그림: 그때 살펴본 칸, 그때 고른 길, 그 자리의 기물, 말풍선
    function wrapText(text, maxW) {
      const lines = []; let line = "";
      for (const ch of text) {
        if (ctx.measureText(line + ch).width > maxW && line) { lines.push(line); line = ch.trim() ? ch : ""; }
        else line += ch;
      }
      if (line) lines.push(line);
      return lines;
    }
    function drawInspect() {
      const ins = state.inspect;
      if (!ins) return;
      const e = state.logs.find((l) => l.id === ins.logId);
      if (!e) return;
      if (state.explore && viewRacers && !viewRacers.some((r) => r.algo.id === e.algoId)) return;   // 그 알고리즘의 격자판에만 표시
      ctx.fillStyle = "rgba(10,12,20,0.45)";
      ctx.fillRect(0, 0, boardPx(), boardPx());

      ctx.fillStyle = e.color; ctx.globalAlpha = 0.28;
      for (const c of e.snap.visited) ctx.fillRect(c.col * CELL + 2, c.row * CELL + 2, CELL - 4, CELL - 4);
      ctx.globalAlpha = 1;

      const path = e.snap.path;
      if (path.length > 1) {
        ctx.strokeStyle = "#fff"; ctx.lineWidth = 8; ctx.lineJoin = "round"; ctx.lineCap = "round";
        ctx.beginPath();
        path.forEach((c, i) => { const x = c.col * CELL + CELL / 2, y = c.row * CELL + CELL / 2; i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
        ctx.stroke();
        ctx.strokeStyle = e.color; ctx.lineWidth = 5;
        ctx.stroke();
      }

      const px = ins.pos.col * CELL + CELL / 2, py = ins.pos.row * CELL + CELL / 2;
      ctx.beginPath(); ctx.arc(px, py, 21, 0, Math.PI * 2);
      ctx.strokeStyle = "#fff"; ctx.lineWidth = 3; ctx.setLineDash([5, 4]); ctx.stroke(); ctx.setLineDash([]);
      ctx.beginPath(); ctx.arc(px, py, 14, 0, Math.PI * 2);
      ctx.fillStyle = e.color; ctx.fill(); ctx.strokeStyle = "#fff"; ctx.lineWidth = 3; ctx.stroke();

      // 말풍선
      const text = e.text + (ins.note ? "\n" + ins.note : "");
      ctx.font = "bold 17px sans-serif";
      const maxW = Math.min(440, boardPx() - 30);
      const lines = [];
      for (const part of text.split("\n")) lines.push(...wrapText(part, maxW));
      const lh = 23, padX = 12, padY = 10, nameH = 24;
      const boxW = Math.min(maxW, Math.max(...lines.map((l) => ctx.measureText(l).width), 120)) + padX * 2;
      const boxH = lines.length * lh + padY * 2 + nameH;
      let bx = Math.max(6, Math.min(boardPx() - boxW - 6, px - boxW / 2));
      const above = py - 34 - boxH > 6;
      let by = above ? py - 34 - boxH : py + 34;
      by = Math.max(6, Math.min(boardPx() - boxH - 6, by));
      ctx.fillStyle = "#fffdf5"; ctx.strokeStyle = e.color; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.roundRect(bx, by, boxW, boxH, 10); ctx.fill(); ctx.stroke();
      const tx = Math.max(bx + 16, Math.min(bx + boxW - 16, px));      // 꼬리
      ctx.beginPath();
      if (above) { ctx.moveTo(tx - 9, by + boxH); ctx.lineTo(tx, by + boxH + 14); ctx.lineTo(tx + 9, by + boxH); }
      else { ctx.moveTo(tx - 9, by); ctx.lineTo(tx, by - 14); ctx.lineTo(tx + 9, by); }
      ctx.closePath(); ctx.fillStyle = "#fffdf5"; ctx.fill(); ctx.stroke();
      ctx.fillStyle = "#fffdf5"; ctx.fillRect(tx - 8, above ? by + boxH - 3 : by - 1, 16, 4);
      ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
      ctx.fillStyle = e.color; ctx.font = "bold 16px sans-serif";
      ctx.fillText(`${e.short} · ${e.tick}틱`, bx + padX, by + padY + 14);
      ctx.fillStyle = "#222"; ctx.font = "bold 17px sans-serif";
      lines.forEach((l, i) => ctx.fillText(l, bx + padX, by + padY + nameH + 17 + i * lh));
    }

    // =====================================================
    //  비교 표
    // =====================================================
    const STATUS_TEXT = { ready: "대기", running: "이동 중", finished: "도착", failed: "실패" };

    function recordOf(r) {
      return r.finishClock + r.stats.ms * CALC_WEIGHT;
    }

    function compareRacers(a, b) {
      return recordOf(a) - recordOf(b) || a.stats.generated - b.stats.generated || a.slot - b.slot;
    }

    function rankOf(r, all) {
      if (r.status !== "finished") return null;
      return 1 + all.filter((x) => x.status === "finished" && compareRacers(x, r) < 0).length;
    }

    const METRICS = [
      { label: "상태", tip: "지금 이 알고리즘의 기물이 어떤 상태인지",
        text: (r) => (r.status === "running" && r.phase === "scout" ? "탐색 중" : STATUS_TEXT[r.status]) },
      { label: "도착 순위", tip: "최종 기록이 낮은 순서. 같은 칸 수에 도착해도 계산이 빠른 쪽이 앞서요",
        text: (r, all) => { const k = rankOf(r, all); return k === null ? "-" : k + "위"; },
        cls: (r, all) => (!state.running && rankOf(r, all) === 1 ? "best" : "") },
      { label: "최종 기록", tip: "도착 시간 + 총 계산 시간. 순위는 이 값이 낮은 순서로 매겨요",
        num: (r) => (r.status === "finished" ? recordOf(r) : null),
        fmt: (v) => v.toLocaleString("en-US", { minimumFractionDigits: 3, maximumFractionDigits: 3 }) + " ms", best: true },
      { label: "도착 시간", tip: "실행 후 도착할 때까지 이동에 걸린 시간 (진흙 감속 대기 시간 포함, 무료 칸으로 줄어든 시간 반영)",
        num: (r) => (r.status === "finished" ? r.finishClock / 1000 : null), fmt: (v) => v.toFixed(2) + "초", best: true },
      { label: "이동한 칸", tip: "실제로 걸어간 칸 수",
        num: (r) => r.stats.moved, fmt: (v) => v + "칸", best: true },
      { label: "탐색 걸음", tip: "탐색 모드에서 길을 찾느라 직접 돌아다닌 걸음 수", exploreOnly: true,
        num: (r) => r.stats.scoutSteps, fmt: (v) => v.toLocaleString() + "걸음", best: true },
      { label: "처음 경로 길이", tip: "처음 계산한 경로의 길이",
        num: (r) => r.stats.initialPath, fmt: (v) => v + "칸", best: true },
      { label: "재계산 횟수", tip: "이동 중 맵이 바뀌어서 경로를 다시 계산한 횟수",
        num: (r) => r.stats.searches - 1, fmt: (v) => v + "회", best: false },
      { label: "탐색한 칸", tip: "큐/스택에서 꺼내 실제로 살펴본 칸 수 (누적)",
        num: (r) => r.stats.visited, fmt: (v) => v.toLocaleString() + "개", best: true },
      { label: "생성한 노드", tip: "후보로 등록한 횟수 (중복 포함, 누적)",
        num: (r) => r.stats.generated, fmt: (v) => v.toLocaleString() + "개", best: true },
      { label: "최대 대기열", tip: "한 번에 가장 많이 쌓아둔 후보 수",
        num: (r) => r.stats.peakFrontier, fmt: (v) => v.toLocaleString() + "개", best: true },
      { label: "우선순위 비교 횟수", tip: "다음에 볼 후보를 고르려고 값을 비교한 횟수",
        num: (r) => r.stats.comparisons, fmt: (v) => v.toLocaleString() + "회", best: true },
      { label: "총 계산 시간", tip: "경로를 계산하는 데 쓴 시간의 합계",
        num: (r) => r.stats.ms, fmt: (v) => v.toFixed(3) + " ms", best: true },
      { label: "평균 계산 시간", tip: "한 번 계산할 때 걸리는 평균 시간",
        num: (r) => (r.stats.searches > 0 ? r.stats.ms / r.stats.searches : null), fmt: (v) => v.toFixed(3) + " ms", best: true },
    ];

    function renderGraph(cols, racing) {
      const showBest = racing && !state.running && cols.length > 1;
      if (!racing) {
        compareGraph.innerHTML = `<div class="graph-empty">실행하면 알고리즘별 막대그래프가 채워져요</div>`;
        return;
      }
      const charts = METRICS.filter((m) => m.num && m.best).map((m) => {
        const vals = cols.map((c) => m.num(c));
        const real = vals.filter((v) => v !== null && Number.isFinite(v));
        const max = real.length ? Math.max(...real) : 0;
        const min = real.length > 1 ? Math.min(...real) : null;
        const bars = cols.map((c, i) => {
          const v = vals[i];
          const has = v !== null && Number.isFinite(v);
          const pct = has && max > 0 ? Math.max(1, (v / max) * 100) : 0;
          const best = showBest && has && min !== null && v === min;
          return `<div class="bar-row${best ? " best" : ""}"><span class="bar-name">${c.algo.short}</span>` +
            `<div class="bar-track"><div class="bar-fill" style="width:${pct}%;background:${c.algo.color}${has ? "" : ";display:none"}"></div>` +
            `<span class="bar-val">${has ? m.fmt(v) : "-"}</span></div></div>`;
        }).join("");
        return `<div class="chart"><h3 title="${m.tip}">${m.label}</h3>${bars}</div>`;
      }).join("");
      compareGraph.innerHTML = charts;
    }

    // 그래프: 가로 = 틱, 세로 = 목표 접근도(%). 아래(0%)에서 시작해 위(100%)로 올라가고, 먼저 꼭대기에 닿는 쪽이 먼저 도착.
    // 선이 내려가는 곳은 도착점에서 멀어지는 구간(돌아가기), 속이 빈 동그라미는 다시 계산한 지점, 세로 점선은 이벤트가 일어난 틱.
    function renderLine(cols, racing) {
      if (!racing) {
        compareLine.innerHTML = `<div class="graph-empty">실행하면 알고리즘별 진행 상황이 그려져요</div>`;
        return;
      }
      const W = 560, H = 270, L = 40, R = 10, T = 14, B = 30;
      const maxT = Math.max(5, ...cols.map((c) => (c.history.length ? c.history[c.history.length - 1].t : 0)));
      const lowest = Math.min(0, ...cols.flatMap((c) => c.history.map((h) => h.p)), ...cols.flatMap((c) => c.replans.map((h) => h.p)));
      const yMin = lowest < 0 ? Math.floor(lowest / 25) * 25 : 0, yMax = 100;
      const niceStep = (max, n) => { const raw = max / n; const mag = Math.pow(10, Math.floor(Math.log10(raw))); const m = raw / mag; return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * mag; };
      const xStep = niceStep(maxT, 6);
      const x = (t) => L + (t / maxT) * (W - L - R);
      const y = (v) => T + (1 - (v - yMin) / (yMax - yMin)) * (H - T - B);

      let g = "";
      for (let v = yMin; v <= yMax; v += 25) {
        g += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="${v === 0 ? "#4a4f63" : "#2f3342"}"/>` +
             `<text x="${L - 6}" y="${y(v) + 4}" text-anchor="end" fill="#8b91a3" font-size="11">${v}%</text>`;
      }
      for (let t = 0; t <= maxT; t += xStep) {
        g += `<text x="${x(t)}" y="${H - B + 15}" text-anchor="middle" fill="#8b91a3" font-size="11">${t}</text>`;
      }
      g += `<text x="${(L + W - R) / 2}" y="${H - 3}" text-anchor="middle" fill="#8b91a3" font-size="11">경과 시간 (틱)</text>`;
      g += `<text x="11" y="${(T + H - B) / 2}" text-anchor="middle" fill="#8b91a3" font-size="11" transform="rotate(-90 11 ${(T + H - B) / 2})">도착점에 가까워진 정도</text>`;

      const evColor = { build: "#ef4444", collapse: "#22c55e", cost: "#f59e0b" };
      const evName = { build: "벽 생성", collapse: "벽 붕괴", cost: "진흙 비용 변동" };
      if (state.scenario) {
        for (const ev of state.scenario.events) {
          if (ev.status !== "done" || ev.doneTick > maxT) continue;
          g += `<line x1="${x(ev.doneTick)}" x2="${x(ev.doneTick)}" y1="${T}" y2="${H - B}" stroke="${evColor[ev.type]}" stroke-dasharray="3 4" opacity="0.6"><title>${ev.doneTick}틱 ${evName[ev.type]}</title></line>`;
        }
      }

      for (const c of cols) {
        if (!c.history.length) continue;
        const pts = c.history.map((h) => `${x(h.t).toFixed(1)},${y(h.p).toFixed(1)}`).join(" ");
        g += `<polyline points="${pts}" fill="none" stroke="${c.algo.color}" stroke-width="2.2" stroke-linejoin="round" opacity="0.92"/>`;
        for (const r of c.replans) {
          g += `<circle cx="${x(r.t)}" cy="${y(r.p)}" r="3" fill="#20232c" stroke="${c.algo.color}" stroke-width="1.8"><title>${c.algo.short}: ${r.t}틱에 다시 계산 (진행도 ${r.p.toFixed(0)}%)</title></circle>`;
        }
        const last = c.history[c.history.length - 1];
        if (c.status === "finished") g += `<circle cx="${x(last.t)}" cy="${y(100)}" r="4" fill="${c.algo.color}"><title>${c.algo.short}: ${last.t}틱 도착</title></circle>`;
      }

      const legend = cols.map((c) => `<span style="margin-right:10px;white-space:nowrap"><span class="dot" style="background:${c.algo.color}"></span>${c.algo.short}</span>`).join("");
      compareLine.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="알고리즘별 목표 접근도 변화">${g}</svg>` +
        `<div class="sub">${legend}</div>` +
        `<div class="sub">선이 아래(0%)에서 위(100%)로 올라가고, 먼저 꼭대기에 닿는 쪽이 먼저 도착해요. 선이 내려가면 도착점에서 멀어지는 길로 돌아가는 중이에요. ` +
        `속이 빈 동그라미는 다시 계산한 지점, 세로 점선은 이벤트가 일어난 틱이에요 ` +
        `(<span style="color:#ef4444">벽 생성</span> · <span style="color:#22c55e">붕괴</span> · <span style="color:#f59e0b">비용 변동</span>). 진흙에서 기다리는 동안은 선이 평평해져요.</div>`;
    }

    function setCompareView(v) {
      compareView = v;
      viewTableBtn.classList.toggle("active", v === "table");
      viewGraphBtn.classList.toggle("active", v === "graph");
      viewLineBtn.classList.toggle("active", v === "line");
      renderCompare();
    }

    // 비교 표 한 개를 HTML로 만듦 (본 화면과 실험 기록 팝업이 같이 씀)
    function compareTableHTML(cols, racing, showBest) {
      const head = cols.map((c) =>
        `<th><span class="dot" style="background:${c.algo.color}"></span>${c.algo.short}</th>`).join("");
      const rows = METRICS.filter((m) => !m.exploreOnly || state.explore).map((m) => {
        let bestValue = null;
        if (racing && showBest && m.best) {
          const vals = cols.map((c) => m.num(c)).filter((v) => v !== null && Number.isFinite(v));
          if (vals.length > 1) bestValue = Math.min(...vals);
        }
        const cells = cols.map((c) => {
          if (!racing) return "<td>-</td>";
          if (m.text) {
            const cls = m.cls ? m.cls(c, cols) : "";
            return `<td${cls ? ` class="${cls}"` : ""}>${m.text(c, cols)}</td>`;
          }
          const v = m.num(c);
          if (v === null || !Number.isFinite(v)) return "<td>-</td>";
          const isBest = bestValue !== null && v === bestValue;
          return `<td${isBest ? ' class="best"' : ""}>${m.fmt(v)}</td>`;
        }).join("");
        return `<tr><td title="${m.tip}">${m.label}</td>${cells}</tr>`;
      }).join("");
      return `<thead><tr><th>지표</th>${head}</tr></thead><tbody>${rows}</tbody>`;
    }

    function renderCompare() {
      compareTable.hidden = compareView !== "table";
      compareGraph.hidden = compareView !== "graph";
      compareLine.hidden = compareView !== "line";
      const racing = state.racers.length > 0;
      const cols = racing
        ? state.racers
        : state.selected.map((id, i) => ({ algo: ALGORITHMS.find((a) => a.id === id), slot: i }));

      if (cols.length === 0) {
        compareGraph.innerHTML = `<div class="graph-empty">왼쪽에서 알고리즘을 하나 이상 켜주세요</div>`;
        compareLine.innerHTML = `<div class="graph-empty">왼쪽에서 알고리즘을 하나 이상 켜주세요</div>`;
        compareTable.innerHTML = `<tbody><tr><td style="text-align:center">왼쪽에서 알고리즘을 하나 이상 켜주세요</td></tr></tbody>`;
        return;
      }

      compareTable.innerHTML = compareTableHTML(cols, racing, racing && !state.running && cols.length > 1);
      renderGraph(cols, racing);
      if (compareView === "line") renderLine(cols, racing);
    }

    // =====================================================
    //  버튼 이벤트 연결
    // =====================================================
    viewTableBtn.addEventListener("click", () => setCompareView("table"));
    viewGraphBtn.addEventListener("click", () => setCompareView("graph"));
    viewLineBtn.addEventListener("click", () => setCompareView("line"));
    pickBtn.addEventListener("click", () => setMode("pick"));
    customBtn.addEventListener("click", () => setMode("custom"));
    runBtn.addEventListener("click", startRun);
    resetBtn.addEventListener("click", () => { restoreBaseMap(); resetRun(); render(); });
    speedSlider.addEventListener("input", () => {
      state.speedLevel = Number(speedSlider.value);
      if (state.running && !state.paused) {      // 살펴보는 동안(일시정지)에는 타이머를 되살리지 않음
        clearTimeout(state.timer);
        scheduleTick();
      }
      render();
    });

    // =====================================================
    //  탐색 모드: 알고리즘마다 자기 격자판 (같은 맵·이벤트 공유), 기본 알고리즘 4개만
    // =====================================================
    function boardHead(algo) { return `<span class="dot" style="background:${algo.color}"></span><b>${algo.name}</b><span class="bstat"></span>`; }

    function setExplore(on) {
      if (on === state.explore) return;
      if (state.running) { showVisitedBox.checked = state.explore; return; }
      resetRun();
      state.explore = on;
      showVisitedBox.checked = on;
      if (on) {
        state.prevSelected = state.selected.slice();
        state.selected = ALGORITHMS.filter((a) => MAIN_ALGOS.includes(a.id)).map((a) => a.id);
        boardsEl.classList.add("explore");
        layoutEl.classList.add("explore");
        const algos = MAIN_ALGOS.map((id) => ALGORITHMS.find((a) => a.id === id));
        boardList.length = 0;
        boardsEl.innerHTML = "";
        algos.forEach((algo, i) => {
          const cell = document.createElement("div");
          cell.className = "bcell"; cell.dataset.i = i;
          const head = document.createElement("div"); head.className = "bhead"; head.innerHTML = boardHead(algo);
          const cv = i === 0 ? canvas : document.createElement("canvas");
          cv.dataset.algo = algo.id;
          cell.append(head, cv);
          boardsEl.appendChild(cell);
          boardList.push({ cv, ctx: i === 0 ? ctxMain : cv.getContext("2d"), algoId: algo.id, cell });
          if (i > 0) { bindBoard(cv); bindBoardPointer(cv); }
        });
      } else {
        if (state.prevSelected) state.selected = state.prevSelected;
        state.prevSelected = null;
        boardsEl.classList.remove("explore");
        layoutEl.classList.remove("explore");
        boardsEl.innerHTML = "";
        const cell = document.createElement("div");
        cell.className = "bcell"; cell.dataset.i = 0;
        const head = document.createElement("div"); head.className = "bhead"; head.hidden = true;
        canvas.dataset.algo = "";
        cell.append(head, canvas);
        boardsEl.appendChild(cell);
        boardList.length = 0;
        boardList.push({ cv: canvas, ctx: ctxMain, algoId: "" });
      }
      exploreHintEl.hidden = !on;
      applyCanvasSize();
      ctx = ctxMain;
      render();
    }

    // 격자판 위 제목줄: 알고리즘 이름 + 지금 하는 일
    function updateBoardHeads() {
      if (!state.explore) return;
      for (const b of boardList) {
        const r = state.racers.find((q) => q.algo.id === b.algoId);
        const on = state.selected.includes(b.algoId);
        b.cell.classList.toggle("off", !on);
        let t = on ? "대기" : "꺼짐";
        if (r) {
          if (r.status === "failed") t = "길 못 찾음";
          else if (r.status === "finished") t = `도착! ${rankOf(r, state.racers) || ""}위 · ${r.finishTick}틱`;
          else if (r.phase === "scout") t = `🔍 탐색 중 · ${r.scout.steps}걸음 (${Math.min(r.scout.ti, r.scout.res.visited.length)}/${r.scout.res.visited.length}칸)`;
          else t = `이동 중 · ${r.stats.moved}칸`;
        }
        b.cell.querySelector(".bstat").textContent = t;
      }
    }
    showVisitedBox.addEventListener("change", () => setExplore(showVisitedBox.checked));

    function updateRandomOptions() {
      const on = RANDOM_KINDS.filter((k) => state.randomKinds[k]);
      randSummaryEl.textContent = on.length === RANDOM_KINDS.length ? "전부" : on.length ? on.map((k) => RANDOM_LABELS[k]).join("·") : "없음";
      randNoteEl.hidden = on.length > 0;
    }
    randOptsEl.addEventListener("change", (event) => {
      const box = event.target.closest("input[data-kind]");
      if (!box) return;
      state.randomKinds[box.dataset.kind] = box.checked;
      updateRandomOptions();
    });
    updateRandomOptions();

    eventBox.addEventListener("change", () => {
      state.eventMode = eventBox.checked;
      render();
    });
    randomBtn.addEventListener("click", () => {
      if (state.running) return;
      clearWarning();
      if (generateRandomMap()) { mapNo++; resetExperiments(); render(); }
    });


    // =====================================================
    //  실험 기록: 원형 큐 (최대 10개, 가득 차면 가장 오래된 것부터 덮어씀) + 팝업 창
    // =====================================================
    class CircularQueue {
      constructor(capacity) { this.cap = capacity; this.buf = new Array(capacity).fill(null); this.head = 0; this.size = 0; }
      // 넣기: 자리가 남으면 뒤에 붙이고, 가득 차 있으면 가장 오래된 칸(head)을 덮어쓴 뒤 head를 한 칸 옮김. 밀려난 항목을 돌려줌
      push(item) {
        if (this.size < this.cap) { this.buf[(this.head + this.size) % this.cap] = item; this.size++; return null; }
        const evicted = this.buf[this.head];
        this.buf[this.head] = item;
        this.head = (this.head + 1) % this.cap;
        return evicted;
      }
      toArray() {   // 오래된 것 → 최신 순
        const out = [];
        for (let i = 0; i < this.size; i++) out.push(this.buf[(this.head + i) % this.cap]);
        return out;
      }
      clear() { this.buf.fill(null); this.head = 0; this.size = 0; }
    }

    const EXP_CAP = 10;
    const expQueue = new CircularQueue(EXP_CAP);
    let mapNo = 0;        // 랜덤 맵을 만들 때마다 +1
    let expNo = 0;        // 이 맵에서 몇 번째 실험인지
    const pops = new Map();   // 열려 있는 팝업: 실험 id → { el, tab, view }
    let popZ = 1;
    const expListEl = document.getElementById("expList");
    const expCountEl = document.getElementById("expCount");
    const popLayer = document.getElementById("popLayer");

    function resetExperiments() {
      for (const id of [...pops.keys()]) closePopup(id);
      expQueue.clear();
      expNo = 0;
      renderExpList();
    }

    // 레이스가 끝났을 때(모두 도착하거나 실패) 한 번만 기록
    function maybeRecordExperiment() {
      if (state.running || !state.racers.length || state.recordedRun === state.runSeq) return;
      if (!state.racers.every((r) => r.status === "finished" || r.status === "failed")) return;
      state.recordedRun = state.runSeq;
      expNo++;
      const ranked = state.racers.filter((r) => r.status === "finished").sort(compareRacers);
      const rec = {
        id: `${mapNo}-${expNo}`, no: expNo, mapNo, explore: state.explore,
        time: new Date().toLocaleTimeString("ko-KR", { hour12: false }),
        size: GRID_SIZE, ticks: state.tickCount, count: state.racers.length,
        eventSeed: state.scenario ? state.scenario.seed : null,
        route: `${fmtCell(state.start)} → ${fmtCell(state.goal)}`,
        winner: ranked[0] ? { short: ranked[0].algo.short, color: ranked[0].algo.color, rec: recordOf(ranked[0]) } : null,
        failed: state.racers.filter((r) => r.status === "failed").length,
        rankHtml: rankRowsHTML(state.racers),
        tableHtml: compareTableHTML(state.racers, true, state.racers.length > 1),
        algos: state.racers.map((r) => ({ id: r.algo.id, short: r.algo.short, color: r.algo.color })),
        logs: state.logs.map((l) => ({ algoId: l.algoId, short: l.short, color: l.color, tick: l.tick, pos: l.pos, text: l.text, snap: l.snap })),
        // 그때의 화면을 다시 그리기 위한 정보: 실행 직전 맵 + 이벤트로 바뀐 칸들(발생 틱 포함) + 시작/도착
        mapCells: (state.snapshot || state.blocks).flatMap((b) => b.cells.map((c) => ({ r: c.row, c: c.col, k: b.key }))),
        events: state.scenario ? state.scenario.events.filter((e) => e.status === "done" && (e.type === "build" || e.type === "collapse"))
          .map((e) => ({ type: e.type, r: e.row, c: e.col, t: e.doneTick })) : [],
        start: { ...state.start }, goal: { ...state.goal },
      };
      const evicted = expQueue.push(rec);
      if (evicted) closePopup(evicted.id);
      renderExpList();
    }

    function renderExpList() {
      const items = expQueue.toArray().reverse();   // 최신이 위
      expCountEl.textContent = `${expQueue.size}/${EXP_CAP}`;
      document.getElementById("expClear").disabled = expQueue.size === 0;
      expListEl.innerHTML = items.length ? items.map((r) =>
        `<div class="exp-item${pops.has(r.id) ? " on" : ""}" data-id="${r.id}" title="누르면 팝업으로 열고, 다시 누르면 닫아요">` +
        `<span class="no">#${r.no}</span>` +
        `<span>${r.winner ? `🥇 <b style="color:${r.winner.color}">${r.winner.short}</b> · ${r.winner.rec.toFixed(0)}` : "도착한 기물 없음"} <span style="color:#8b91a3">· ${r.count}명</span></span>` +
        `<span class="sub">${r.time} · ${r.size}×${r.size}${r.explore ? " · 탐색 모드" : ""}${r.eventSeed !== null ? ` · <span class="tag">이벤트 #${r.eventSeed}</span>` : ""}</span></div>`).join("")
        : `<div class="log-empty">아직 기록이 없어요. 랜덤 맵을 만들고 끝까지 실행하면 여기에 쌓여요.</div>`;
    }

    function findExp(id) { return expQueue.toArray().find((r) => r.id === id); }

    function popBody(rec, st) {
      if (st.tab === "rank") {
        return `<div class="meta">맵 #${rec.mapNo} · ${rec.size}×${rec.size} · ${rec.route}<br>` +
          `${rec.explore ? "탐색 모드 · " : ""}${rec.eventSeed !== null ? `이벤트 모드 (시나리오 #${rec.eventSeed})` : "이벤트 없음"} · 총 ${rec.ticks}틱 · 참가 ${rec.count}명${rec.failed ? ` · 길 못 찾음 ${rec.failed}명` : ""}</div>` +
          `<div class="rank-list">${rec.rankHtml}</div><div class="rank-note">숫자는 최종 기록(도착 시간 + 계산 시간)이에요. 낮을수록 빨라요.</div>`;
      }
      if (st.tab === "cmp") return `<div class="compare"><table>${rec.tableHtml}</table></div>`;
      const counts = {};
      for (const l of rec.logs) counts[l.algoId] = (counts[l.algoId] || 0) + 1;
      const chips = `<span class="chip${st.view === "all" ? " on" : ""}" data-algo="all">전체 <span class="cnt">${rec.logs.length}</span></span>` +
        rec.algos.map((a) => `<span class="chip${st.view === a.id ? " on" : ""}" data-algo="${a.id}"><span class="dot" style="background:${a.color}"></span>${a.short} <span class="cnt">${counts[a.id] || 0}</span></span>`).join("");
      const shown = rec.logs.filter((l) => st.view === "all" || l.algoId === st.view);
      const sel = st.sel !== undefined && st.sel !== null ? rec.logs[st.sel] : null;
      const viewer = sel
        ? `<div class="pop-view"><div class="vhead"><span>🔍 <b style="color:${sel.color}">${sel.short}</b>의 ${sel.tick}틱 선택 · ${fmtCell(sel.pos)}</span><button type="button" class="mini" data-vclose="1">닫기</button></div>` +
          `<canvas width="600" height="600"></canvas><div class="say">${sel.text}</div>` +
          `<div class="vnote">연한 색 = 그때 살펴본 칸, 굵은 선 = 그때 정한 경로, 점선 원 = 기물 위치</div></div>`
        : "";
      return `<div class="pop-logwrap"><div class="pop-logleft"><div class="log-chips">${chips}</div><div class="log-list">` + (shown.length ? shown.map((l) =>
        `<div class="log-item${rec.logs[st.sel] === l ? " sel" : ""}" data-li="${rec.logs.indexOf(l)}"><span class="bar" style="background:${l.color}"></span><span><span class="meta" style="margin:0"><b>${l.short}</b> · ${l.tick}틱 · ${fmtCell(l.pos)}</span><br>${l.text}</span></div>`).join("")
        : `<div class="log-empty">이 알고리즘의 로그가 없어요.</div>`) + `</div></div>${viewer}</div>`;
    }


    // 실험 기록 팝업용: 그 로그가 찍혔던 순간의 맵·탐색 칸·경로·기물 위치를 작은 캔버스에 다시 그림
    function drawMini(cv, rec, log) {
      const n = rec.size, g = cv.getContext("2d"), cs = cv.width / n;
      // 그 틱의 맵: 실행 직전 맵 + 그 틱까지 일어난 이벤트(벽 생성/붕괴)
      const cells = new Map(rec.mapCells.map((c) => [c.r + "," + c.c, c.k]));
      for (const ev of rec.events) {
        if (ev.t > log.tick) continue;
        if (ev.type === "build") cells.set(ev.r + "," + ev.c, "WALL"); else cells.delete(ev.r + "," + ev.c);
      }
      g.fillStyle = COLOR_CELL; g.fillRect(0, 0, cv.width, cv.height);
      for (const [key, k] of cells) {
        const [r, c] = key.split(",").map(Number);
        g.fillStyle = k === "WALL" ? "#6b7280" : k === "MUD" ? "#855832" : k === "FREE" ? "#3f9e6a" : "#a8561b";
        g.fillRect(c * cs, r * cs, cs, cs);
        if (k === "FREE" && cs > 16) { g.fillStyle = "rgba(255,255,255,.9)"; g.font = `bold ${cs * 0.55}px sans-serif`; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText("0", c * cs + cs / 2, r * cs + cs / 2 + 1); }
      }
      g.strokeStyle = "rgba(120,112,90,.45)"; g.lineWidth = 1; g.beginPath();
      for (let i = 0; i <= n; i++) { g.moveTo(i * cs, 0); g.lineTo(i * cs, cv.height); g.moveTo(0, i * cs); g.lineTo(cv.width, i * cs); }
      g.stroke();
      g.globalAlpha = 0.3; g.fillStyle = log.color;
      for (const v of log.snap.visited) g.fillRect(v.col * cs + 1, v.row * cs + 1, cs - 2, cs - 2);
      g.globalAlpha = 1;
      const path = log.snap.path;
      if (path.length > 1) {
        g.lineJoin = "round"; g.lineCap = "round";
        g.strokeStyle = "#fff"; g.lineWidth = Math.max(3, cs * 0.34);
        g.beginPath(); path.forEach((c, i) => { const x = c.col * cs + cs / 2, y = c.row * cs + cs / 2; i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.stroke();
        g.strokeStyle = log.color; g.lineWidth = Math.max(2, cs * 0.2);
        g.beginPath(); path.forEach((c, i) => { const x = c.col * cs + cs / 2, y = c.row * cs + cs / 2; i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.stroke();
      }
      const mark = (cell, color, label) => {
        g.fillStyle = color; g.fillRect(cell.col * cs + 1, cell.row * cs + 1, cs - 2, cs - 2);
        g.fillStyle = "#fff"; g.font = `bold ${Math.max(9, cs * 0.55)}px sans-serif`; g.textAlign = "center"; g.textBaseline = "middle";
        g.fillText(label, cell.col * cs + cs / 2, cell.row * cs + cs / 2 + 1);
      };
      mark(rec.start, COLOR_START, "S"); mark(rec.goal, COLOR_GOAL, "G");
      const px = log.pos.col * cs + cs / 2, py = log.pos.row * cs + cs / 2;
      g.beginPath(); g.arc(px, py, cs * 0.62, 0, Math.PI * 2); g.strokeStyle = "#fff"; g.lineWidth = 3; g.setLineDash([6, 4]); g.stroke(); g.setLineDash([]);
      g.beginPath(); g.arc(px, py, cs * 0.38, 0, Math.PI * 2); g.fillStyle = log.color; g.fill(); g.strokeStyle = "#fff"; g.lineWidth = 2.5; g.stroke();
    }

    function renderPopup(rec) {
      const st = pops.get(rec.id);
      const body = st.el.querySelector(".pop-body");
      const lp = body.querySelector(".pop-logleft");
      const top = lp ? lp.scrollTop : body.scrollTop;
      body.classList.toggle("logtab", st.tab === "log");
      body.innerHTML = popBody(rec, st);
      const lp2 = body.querySelector(".pop-logleft");
      if (lp2) lp2.scrollTop = top; else body.scrollTop = st.tab === "log" ? 0 : top;
      const cv = body.querySelector(".pop-view canvas");
      if (cv) drawMini(cv, rec, rec.logs[st.sel]);
      st.el.querySelectorAll(".pop-tabs button").forEach((b) => b.classList.toggle("on", b.dataset.t === st.tab));
    }

    function bringToFront(el) { el.style.zIndex = ++popZ; }

    function openPopup(rec) {
      const el = document.createElement("div");
      el.className = "pop";
      el.innerHTML = `<div class="pop-bar"><span>실험 #${rec.no}<span class="pop-sub">맵 #${rec.mapNo} · ${rec.time}</span></span>` +
        `<button type="button" class="pop-x" title="닫기" aria-label="닫기">×</button></div>` +
        `<div class="pop-tabs"><button type="button" data-t="rank">순위</button><button type="button" data-t="cmp">비교결과</button><button type="button" data-t="log">기물로그</button></div>` +
        `<div class="pop-body"></div>`;
      const n = pops.size;
      el.style.left = Math.min(window.innerWidth - 320, 60 + (n % 7) * 34) + "px";
      el.style.top = Math.min(window.innerHeight - 200, 70 + (n % 7) * 34) + "px";
      bringToFront(el);
      popLayer.appendChild(el);
      pops.set(rec.id, { el, tab: "rank", view: "all" });

      el.addEventListener("pointerdown", () => bringToFront(el));
      el.querySelector(".pop-x").addEventListener("click", () => closePopup(rec.id));
      el.querySelector(".pop-tabs").addEventListener("click", (e) => {
        const b = e.target.closest("button[data-t]"); if (!b) return;
        pops.get(rec.id).tab = b.dataset.t; renderPopup(rec);
      });
      el.querySelector(".pop-body").addEventListener("click", (e) => {
        const st = pops.get(rec.id);
        if (e.target.closest("[data-vclose]")) { st.sel = null; renderPopup(rec); return; }
        const item = e.target.closest("[data-li]");
        if (item) { const i = Number(item.dataset.li); st.sel = st.sel === i ? null : i; renderPopup(rec); return; }
        const chip = e.target.closest("[data-algo]"); if (!chip) return;
        st.view = chip.dataset.algo; renderPopup(rec);
      });
      // 위쪽 바를 잡고 끌어서 옮기기
      const bar = el.querySelector(".pop-bar");
      bar.addEventListener("pointerdown", (e) => {
        if (e.target.closest(".pop-x")) return;
        const r = el.getBoundingClientRect();
        const dx = e.clientX - r.left, dy = e.clientY - r.top;
        bar.setPointerCapture(e.pointerId);
        const move = (ev) => {
          el.style.left = Math.max(-r.width + 80, Math.min(window.innerWidth - 80, ev.clientX - dx)) + "px";
          el.style.top = Math.max(0, Math.min(window.innerHeight - 40, ev.clientY - dy)) + "px";
        };
        const up = () => { bar.removeEventListener("pointermove", move); bar.removeEventListener("pointerup", up); bar.removeEventListener("pointercancel", up); };
        bar.addEventListener("pointermove", move); bar.addEventListener("pointerup", up); bar.addEventListener("pointercancel", up);
      });
      renderPopup(rec);
      renderExpList();
    }

    function closePopup(id) {
      const st = pops.get(id);
      if (!st) return;
      st.el.remove();
      pops.delete(id);
      renderExpList();
    }

    expListEl.addEventListener("click", (e) => {
      const item = e.target.closest(".exp-item"); if (!item) return;
      const rec = findExp(item.dataset.id); if (!rec) return;
      if (pops.has(rec.id)) closePopup(rec.id); else openPopup(rec);
    });
    document.getElementById("expClear").addEventListener("click", resetExperiments);
    renderExpList();

    // ===== 맵 크기 조절 =====
    const sizeSlider = document.getElementById("sizeSlider");
    const sizeLabel = document.getElementById("sizeLabel");
    sizeSlider.value = GRID_SIZE;
    sizeLabel.textContent = `${GRID_SIZE} × ${GRID_SIZE}`;

    function resizeBoard(n) {
      GRID_SIZE = n;
      grid.length = 0; terrainGrid.length = 0;
      for (let r = 0; r < n; r++) { grid.push(Array(n).fill(0)); terrainGrid.push(Array(n).fill(null)); }
      resetRun();
      resetExperiments();
      state.blocks = [];
      state.start = null; state.goal = null;
      state.snapshot = null; state.lastSeed = null;
      state.preview = null; state.hoverBlockId = null; state.stroke = null; state.inspectCell = null;
      applyCanvasSize();
      clearWarning();
    }

    sizeSlider.addEventListener("input", () => { sizeLabel.textContent = `${sizeSlider.value} × ${sizeSlider.value}`; });
    sizeSlider.addEventListener("change", () => {
      const n = Number(sizeSlider.value);
      if (n === GRID_SIZE) return;
      if (state.running) { sizeSlider.value = GRID_SIZE; sizeLabel.textContent = `${GRID_SIZE} × ${GRID_SIZE}`; showWarning("레이스 중에는 맵 크기를 바꿀 수 없어요"); return; }
      resizeBoard(n);
      render();
    });

    render();
  