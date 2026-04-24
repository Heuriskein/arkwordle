(() => {
  // --- Constants ---
  const MAX_GUESSES = 6;
  const STORAGE_KEY = "arkwordle-state";
  const WIN_MESSAGES = [
    "Genius!", "Magnificent!", "Impressive!",
    "Splendid!", "Great!", "Phew!"
  ];

  // --- Mulberry32 PRNG ---
  function mulberry32(seed) {
    return function () {
      seed |= 0;
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // --- Pick today's word ---
  function getDayNumber() {
    const epoch = new Date(2026, 0, 1); // Jan 1 2026
    const now = new Date();
    const msPerDay = 86400000;
    return Math.floor((now - epoch) / msPerDay);
  }

  function getTodaysWord() {
    const day = getDayNumber();
    const rng = mulberry32(day);
    // Fisher-Yates shuffle on a copy
    const arr = WORDS.slice();
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr[0];
  }

  const targetWord = getTodaysWord();
  const wordLength = targetWord.length;

  // --- DOM refs ---
  const boardEl = document.getElementById("board");
  const messageEl = document.getElementById("message");
  const hintEl = document.getElementById("hint");
  const keyboardEl = document.getElementById("keyboard");

  // --- State ---
  let currentRow = 0;
  let currentCol = 0;
  let guesses = [];        // completed guesses
  let currentGuess = [];   // letters being typed
  let gameOver = false;
  let isRevealing = false;
  let keyStates = {};      // letter -> correct | present | absent
  let messageTimeout = null;

  // --- Init ---
  function init() {
    // Set body class for tile sizing
    document.body.className = "len-" + wordLength;

    // Show hint
    hintEl.textContent = wordLength + " letters";

    // Build board
    buildBoard();

    // Attach keyboard listeners
    keyboardEl.addEventListener("click", onKeyboardClick);
    document.addEventListener("keydown", onKeyDown);

    // Load saved state
    loadState();
  }

  function buildBoard() {
    boardEl.innerHTML = "";
    for (let r = 0; r < MAX_GUESSES; r++) {
      const row = document.createElement("div");
      row.className = "row";
      row.id = "row-" + r;
      for (let c = 0; c < wordLength; c++) {
        const tile = document.createElement("div");
        tile.className = "tile";
        tile.id = "tile-" + r + "-" + c;
        row.appendChild(tile);
      }
      boardEl.appendChild(row);
    }
  }

  // --- Input handling ---
  function onKeyboardClick(e) {
    const btn = e.target.closest("button[data-key]");
    if (!btn) return;
    handleKey(btn.dataset.key);
  }

  function onKeyDown(e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === "Enter") return handleKey("ENTER");
    if (e.key === "Backspace") return handleKey("BACKSPACE");
    if (/^[a-zA-Z]$/.test(e.key)) return handleKey(e.key.toUpperCase());
  }

  function handleKey(key) {
    if (gameOver || isRevealing) return;

    if (key === "BACKSPACE") {
      if (currentCol > 0) {
        currentCol--;
        currentGuess.pop();
        const tile = getTile(currentRow, currentCol);
        tile.textContent = "";
        tile.className = "tile";
      }
      return;
    }

    if (key === "ENTER") {
      if (currentCol < wordLength) {
        showMessage("Not enough letters");
        shakeRow(currentRow);
        return;
      }
      submitGuess();
      return;
    }

    // Letter key
    if (currentCol < wordLength && /^[A-Z]$/.test(key)) {
      const tile = getTile(currentRow, currentCol);
      tile.textContent = key;
      tile.className = "tile tbd";
      currentGuess.push(key);
      currentCol++;
    }
  }

  // --- Guess evaluation (two-pass Wordle algorithm) ---
  function evaluateGuess(guess) {
    const result = new Array(wordLength).fill("absent");
    const targetArr = targetWord.split("");
    const guessArr = guess.split("");
    const remaining = targetArr.slice();

    // Pass 1: exact matches
    for (let i = 0; i < wordLength; i++) {
      if (guessArr[i] === targetArr[i]) {
        result[i] = "correct";
        remaining[i] = null;
      }
    }

    // Pass 2: wrong position
    for (let i = 0; i < wordLength; i++) {
      if (result[i] === "correct") continue;
      const idx = remaining.indexOf(guessArr[i]);
      if (idx !== -1) {
        result[i] = "present";
        remaining[idx] = null;
      }
    }

    return result;
  }

  // --- Submit ---
  function submitGuess() {
    const guess = currentGuess.join("");
    const result = evaluateGuess(guess);

    isRevealing = true;
    guesses.push(guess);

    revealRow(currentRow, result, () => {
      // Update keyboard colors
      for (let i = 0; i < wordLength; i++) {
        updateKeyState(guess[i], result[i]);
      }
      applyKeyboardColors();

      const won = result.every((r) => r === "correct");
      if (won) {
        gameOver = true;
        showMessage(WIN_MESSAGES[currentRow] || "Nice!", 2500);
        bounceRow(currentRow);
        currentRow++;
        saveState();
        setTimeout(showShareButton, 2000);
      } else if (currentRow + 1 >= MAX_GUESSES) {
        gameOver = true;
        currentRow++;
        showMessage(targetWord, 5000);
        saveState();
        setTimeout(showShareButton, 2000);
      } else {
        currentRow++;
        currentCol = 0;
        currentGuess = [];
        saveState();
      }

      isRevealing = false;
    });
  }

  // --- Reveal animation ---
  function revealRow(row, result, onComplete) {
    const tiles = [];
    for (let c = 0; c < wordLength; c++) {
      tiles.push(getTile(row, c));
    }

    let revealed = 0;
    tiles.forEach((tile, i) => {
      const delay = i * 300;
      setTimeout(() => {
        tile.classList.add("flip-in");
        setTimeout(() => {
          tile.classList.remove("flip-in", "tbd");
          tile.classList.add(result[i], "flip-out");
          setTimeout(() => {
            tile.classList.remove("flip-out");
            revealed++;
            if (revealed === wordLength && onComplete) {
              onComplete();
            }
          }, 250);
        }, 250);
      }, delay);
    });
  }

  // --- Keyboard state ---
  function updateKeyState(letter, state) {
    const priority = { correct: 3, present: 2, absent: 1 };
    const current = keyStates[letter];
    if (!current || priority[state] > priority[current]) {
      keyStates[letter] = state;
    }
  }

  function applyKeyboardColors() {
    const buttons = keyboardEl.querySelectorAll("button[data-key]");
    buttons.forEach((btn) => {
      const key = btn.dataset.key;
      if (key.length === 1 && keyStates[key]) {
        btn.className = btn.className.replace(/\b(correct|present|absent)\b/g, "").trim();
        btn.classList.add(keyStates[key]);
      }
    });
  }

  // --- UI helpers ---
  function getTile(row, col) {
    return document.getElementById("tile-" + row + "-" + col);
  }

  function shakeRow(row) {
    const rowEl = document.getElementById("row-" + row);
    rowEl.classList.add("shake");
    rowEl.addEventListener("animationend", () => rowEl.classList.remove("shake"), { once: true });
  }

  function bounceRow(row) {
    for (let c = 0; c < wordLength; c++) {
      const tile = getTile(row, c);
      setTimeout(() => tile.classList.add("bounce"), c * 100);
    }
  }

  function showMessage(text, duration) {
    duration = duration || 1500;
    if (messageTimeout) clearTimeout(messageTimeout);
    messageEl.textContent = text;
    messageEl.classList.add("show");
    messageTimeout = setTimeout(() => {
      messageEl.classList.remove("show");
    }, duration);
  }

  // --- Share ---
  function showShareButton() {
    if (document.getElementById("share-btn")) return;
    const btn = document.createElement("button");
    btn.id = "share-btn";
    btn.textContent = "Share";
    btn.style.cssText = "margin:8px auto;display:block;padding:12px 32px;background:#538d4e;color:#fff;border:none;border-radius:4px;font-size:1rem;font-weight:700;cursor:pointer;";
    btn.addEventListener("click", shareResult);
    boardEl.parentNode.insertBefore(btn, boardEl.nextSibling);
  }

  function shareResult() {
    const day = getDayNumber();
    const won = guesses.length <= MAX_GUESSES &&
      guesses[guesses.length - 1] === targetWord;
    const score = won ? guesses.length + "/6" : "X/6";
    let grid = "";
    for (const guess of guesses) {
      const result = evaluateGuess(guess);
      grid += result.map((r) => {
        if (r === "correct") return "\u{1f7e9}";
        if (r === "present") return "\u{1f7e8}";
        return "\u2b1b";
      }).join("") + "\n";
    }
    const text = "Arkwordle Day " + day + " " + score + "\n\n" + grid.trim();
    if (navigator.clipboard) {
      navigator.clipboard.writeText(text).then(() => {
        showMessage("Copied to clipboard!");
      });
    } else {
      showMessage("Sharing not supported");
    }
  }

  // --- Persistence ---
  function saveState() {
    const state = {
      day: getDayNumber(),
      guesses: guesses,
      gameOver: gameOver
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const state = JSON.parse(raw);
      if (state.day !== getDayNumber()) {
        localStorage.removeItem(STORAGE_KEY);
        return;
      }

      // Restore guesses
      for (const guess of state.guesses) {
        const result = evaluateGuess(guess);
        for (let c = 0; c < wordLength; c++) {
          const tile = getTile(currentRow, c);
          tile.textContent = guess[c];
          tile.className = "tile " + result[c];
        }
        for (let i = 0; i < wordLength; i++) {
          updateKeyState(guess[i], result[i]);
        }
        guesses.push(guess);
        currentRow++;
      }

      applyKeyboardColors();

      if (state.gameOver) {
        gameOver = true;
        const won = guesses.length > 0 && guesses[guesses.length - 1] === targetWord;
        if (!won) {
          showMessage(targetWord, 5000);
        }
        showShareButton();
      }

      currentCol = 0;
      currentGuess = [];
    } catch (e) {
      localStorage.removeItem(STORAGE_KEY);
    }
  }

  // --- Start ---
  init();
})();
