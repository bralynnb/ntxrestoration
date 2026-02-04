(() => {
  // DOM elements
  const lobby = document.getElementById('lobby');
  const nameInput = document.getElementById('nameInput');
  const statusEl = document.getElementById('status');
  const gameArea = document.getElementById('gameArea');
  const canvas = document.getElementById('gameCanvas');
  const ctx = canvas.getContext('2d');
  const p1Label = document.getElementById('p1Label');
  const p2Label = document.getElementById('p2Label');
  const p1Score = document.getElementById('p1Score');
  const p2Score = document.getElementById('p2Score');
  const gameMessage = document.getElementById('gameMessage');
  const rematchBtn = document.getElementById('rematchBtn');

  // State
  let ws = null;
  let playerIndex = -1;
  let config = null;
  let gameState = null;
  let myName = '';
  let opponentName = '';
  let inputState = { up: false, down: false };
  let animationId = null;

  // Enter key to join
  nameInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') joinGame();
  });

  // Connect to WebSocket
  function connect() {
    const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    ws = new WebSocket(`${protocol}//${location.host}`);

    ws.onopen = () => {
      ws.send(JSON.stringify({ type: 'join', name: myName }));
    };

    ws.onmessage = (event) => {
      const msg = JSON.parse(event.data);
      handleMessage(msg);
    };

    ws.onclose = () => {
      statusEl.textContent = 'Disconnected from server.';
      statusEl.style.color = '#ff4444';
    };

    ws.onerror = () => {
      statusEl.textContent = 'Connection error.';
      statusEl.style.color = '#ff4444';
    };
  }

  function handleMessage(msg) {
    switch (msg.type) {
      case 'joined':
        playerIndex = msg.playerIndex;
        break;

      case 'waiting':
        statusEl.innerHTML = '<span class="dot-animation">Waiting for opponent</span>';
        break;

      case 'matchFound':
        opponentName = msg.opponent;
        statusEl.textContent = `Opponent found: ${opponentName}!`;
        setTimeout(() => {
          statusEl.textContent = '';
        }, 1500);
        break;

      case 'gameStart':
        playerIndex = msg.playerIndex;
        config = msg.config;
        canvas.width = config.canvasWidth;
        canvas.height = config.canvasHeight;
        lobby.style.display = 'none';
        gameArea.style.display = 'block';
        rematchBtn.style.display = 'none';
        gameMessage.textContent = '';

        if (playerIndex === 0) {
          p1Label.textContent = myName || 'You';
          p2Label.textContent = opponentName || 'Opponent';
        } else {
          p1Label.textContent = opponentName || 'Opponent';
          p2Label.textContent = myName || 'You';
        }

        if (!animationId) {
          gameLoop();
        }
        break;

      case 'gameState':
        gameState = msg;
        p1Score.textContent = msg.scores[0];
        p2Score.textContent = msg.scores[1];

        if (msg.status === 'gameover') {
          const iWon = msg.winner === playerIndex;
          gameMessage.textContent = iWon ? 'YOU WIN!' : 'YOU LOSE';
          gameMessage.style.color = iWon ? '#00ff88' : '#ff4444';
          rematchBtn.style.display = 'inline-block';
        }
        break;

      case 'opponentLeft':
        gameMessage.textContent = 'Opponent disconnected.';
        gameMessage.style.color = '#ff4444';
        rematchBtn.style.display = 'none';
        break;

      case 'rematchWaiting':
        rematchBtn.textContent = 'Waiting...';
        rematchBtn.disabled = true;
        break;
    }
  }

  // Input handling
  const keyMap = {
    ArrowUp: 'up',
    ArrowDown: 'down',
    w: 'up',
    W: 'up',
    s: 'down',
    S: 'down',
  };

  document.addEventListener('keydown', (e) => {
    const dir = keyMap[e.key];
    if (dir && !inputState[dir]) {
      inputState[dir] = true;
      sendInput();
      e.preventDefault();
    }
  });

  document.addEventListener('keyup', (e) => {
    const dir = keyMap[e.key];
    if (dir && inputState[dir]) {
      inputState[dir] = false;
      sendInput();
      e.preventDefault();
    }
  });

  function sendInput() {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'input', input: inputState }));
    }
  }

  // Rendering
  function gameLoop() {
    render();
    animationId = requestAnimationFrame(gameLoop);
  }

  function render() {
    if (!config || !gameState) {
      // Draw waiting screen
      ctx.fillStyle = '#0d0d0d';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      return;
    }

    const W = config.canvasWidth;
    const H = config.canvasHeight;
    const PW = config.paddleWidth;
    const PH = config.paddleHeight;
    const BS = config.ballSize;

    // Background
    ctx.fillStyle = '#0d0d0d';
    ctx.fillRect(0, 0, W, H);

    // Center line
    ctx.setLineDash([10, 10]);
    ctx.strokeStyle = '#1a3a2a';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(W / 2, 0);
    ctx.lineTo(W / 2, H);
    ctx.stroke();
    ctx.setLineDash([]);

    // Center circle
    ctx.strokeStyle = '#1a3a2a';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(W / 2, H / 2, 50, 0, Math.PI * 2);
    ctx.stroke();

    // Paddles
    ctx.shadowColor = '#00ff88';
    ctx.shadowBlur = 15;

    // Left paddle
    ctx.fillStyle = '#00ff88';
    ctx.fillRect(20, gameState.paddles[0].y, PW, PH);

    // Right paddle
    ctx.fillStyle = '#00ff88';
    ctx.fillRect(W - 20 - PW, gameState.paddles[1].y, PW, PH);

    ctx.shadowBlur = 0;

    // Ball
    ctx.shadowColor = '#fff';
    ctx.shadowBlur = 20;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(gameState.ball.x, gameState.ball.y, BS / 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;

    // Player indicator (small arrow or highlight)
    if (gameState.status === 'playing') {
      ctx.fillStyle = 'rgba(0, 255, 136, 0.15)';
      if (playerIndex === 0) {
        ctx.fillRect(0, 0, 5, H);
      } else {
        ctx.fillRect(W - 5, 0, 5, H);
      }
    }
  }

  // Expose to global
  window.joinGame = function () {
    myName = nameInput.value.trim() || 'Player';
    document.getElementById('joinBtn').disabled = true;
    nameInput.disabled = true;
    statusEl.innerHTML = '<span class="dot-animation">Connecting</span>';
    connect();
  };

  window.requestRematch = function () {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'rematch' }));
      rematchBtn.textContent = 'Waiting...';
      rematchBtn.disabled = true;
    }
  };
})();
