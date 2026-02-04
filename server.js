const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const path = require('path');

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

app.use(express.static(path.join(__dirname, 'public')));

// Game constants (authoritative server values)
const CANVAS_WIDTH = 800;
const CANVAS_HEIGHT = 500;
const PADDLE_WIDTH = 12;
const PADDLE_HEIGHT = 90;
const BALL_SIZE = 10;
const PADDLE_SPEED = 6;
const BALL_SPEED_INITIAL = 5;
const BALL_SPEED_INCREMENT = 0.3;
const BALL_MAX_SPEED = 12;
const WIN_SCORE = 7;
const TICK_RATE = 60;
const TICK_INTERVAL = 1000 / TICK_RATE;

// Room management
const rooms = new Map();
let roomIdCounter = 0;

function createRoom() {
  const roomId = `room_${++roomIdCounter}`;
  const room = {
    id: roomId,
    players: [],
    state: null,
    interval: null,
  };
  rooms.set(roomId, room);
  return room;
}

function findAvailableRoom() {
  for (const [, room] of rooms) {
    if (room.players.length === 1 && !room.state) {
      return room;
    }
  }
  return null;
}

function createGameState() {
  return {
    ball: {
      x: CANVAS_WIDTH / 2,
      y: CANVAS_HEIGHT / 2,
      vx: BALL_SPEED_INITIAL * (Math.random() > 0.5 ? 1 : -1),
      vy: BALL_SPEED_INITIAL * (Math.random() > 0.5 ? 0.5 : -0.5),
    },
    paddles: [
      { y: CANVAS_HEIGHT / 2 - PADDLE_HEIGHT / 2 },
      { y: CANVAS_HEIGHT / 2 - PADDLE_HEIGHT / 2 },
    ],
    scores: [0, 0],
    status: 'playing',
    winner: null,
  };
}

function resetBall(state) {
  state.ball.x = CANVAS_WIDTH / 2;
  state.ball.y = CANVAS_HEIGHT / 2;
  const speed = BALL_SPEED_INITIAL;
  state.ball.vx = speed * (Math.random() > 0.5 ? 1 : -1);
  state.ball.vy = speed * (Math.random() * 1.6 - 0.8);
}

function updateGame(room) {
  const state = room.state;
  if (!state || state.status !== 'playing') return;

  const ball = state.ball;

  // Move ball
  ball.x += ball.vx;
  ball.y += ball.vy;

  // Top/bottom wall bounce
  if (ball.y - BALL_SIZE / 2 <= 0) {
    ball.y = BALL_SIZE / 2;
    ball.vy = Math.abs(ball.vy);
  }
  if (ball.y + BALL_SIZE / 2 >= CANVAS_HEIGHT) {
    ball.y = CANVAS_HEIGHT - BALL_SIZE / 2;
    ball.vy = -Math.abs(ball.vy);
  }

  // Paddle collision - Player 1 (left)
  const p1 = state.paddles[0];
  if (
    ball.x - BALL_SIZE / 2 <= PADDLE_WIDTH + 20 &&
    ball.x - BALL_SIZE / 2 >= 20 &&
    ball.y >= p1.y &&
    ball.y <= p1.y + PADDLE_HEIGHT &&
    ball.vx < 0
  ) {
    ball.vx = -ball.vx;
    // Add angle based on where ball hits paddle
    const hitPos = (ball.y - p1.y) / PADDLE_HEIGHT;
    ball.vy = (hitPos - 0.5) * 8;
    // Speed up
    const speed = Math.sqrt(ball.vx * ball.vx + ball.vy * ball.vy);
    const newSpeed = Math.min(speed + BALL_SPEED_INCREMENT, BALL_MAX_SPEED);
    const ratio = newSpeed / speed;
    ball.vx *= ratio;
    ball.vy *= ratio;
    ball.x = PADDLE_WIDTH + 20 + BALL_SIZE / 2;
  }

  // Paddle collision - Player 2 (right)
  const p2 = state.paddles[1];
  const p2x = CANVAS_WIDTH - 20 - PADDLE_WIDTH;
  if (
    ball.x + BALL_SIZE / 2 >= p2x &&
    ball.x + BALL_SIZE / 2 <= p2x + PADDLE_WIDTH &&
    ball.y >= p2.y &&
    ball.y <= p2.y + PADDLE_HEIGHT &&
    ball.vx > 0
  ) {
    ball.vx = -ball.vx;
    const hitPos = (ball.y - p2.y) / PADDLE_HEIGHT;
    ball.vy = (hitPos - 0.5) * 8;
    const speed = Math.sqrt(ball.vx * ball.vx + ball.vy * ball.vy);
    const newSpeed = Math.min(speed + BALL_SPEED_INCREMENT, BALL_MAX_SPEED);
    const ratio = newSpeed / speed;
    ball.vx *= ratio;
    ball.vy *= ratio;
    ball.x = p2x - BALL_SIZE / 2;
  }

  // Scoring
  if (ball.x < 0) {
    state.scores[1]++;
    if (state.scores[1] >= WIN_SCORE) {
      state.status = 'gameover';
      state.winner = 1;
    } else {
      resetBall(state);
    }
  }
  if (ball.x > CANVAS_WIDTH) {
    state.scores[0]++;
    if (state.scores[0] >= WIN_SCORE) {
      state.status = 'gameover';
      state.winner = 0;
    } else {
      resetBall(state);
    }
  }

  // Process paddle inputs
  room.players.forEach((player, index) => {
    const paddle = state.paddles[index];
    if (player.input.up) {
      paddle.y = Math.max(0, paddle.y - PADDLE_SPEED);
    }
    if (player.input.down) {
      paddle.y = Math.min(CANVAS_HEIGHT - PADDLE_HEIGHT, paddle.y + PADDLE_SPEED);
    }
  });

  // Broadcast state
  broadcastState(room);
}

function broadcastState(room) {
  const state = room.state;
  const msg = JSON.stringify({
    type: 'gameState',
    ball: state.ball,
    paddles: state.paddles,
    scores: state.scores,
    status: state.status,
    winner: state.winner,
  });
  room.players.forEach((player) => {
    if (player.ws.readyState === WebSocket.OPEN) {
      player.ws.send(msg);
    }
  });
}

function startGame(room) {
  room.state = createGameState();
  room.players.forEach((player, index) => {
    player.ws.send(
      JSON.stringify({
        type: 'gameStart',
        playerIndex: index,
        config: {
          canvasWidth: CANVAS_WIDTH,
          canvasHeight: CANVAS_HEIGHT,
          paddleWidth: PADDLE_WIDTH,
          paddleHeight: PADDLE_HEIGHT,
          ballSize: BALL_SIZE,
          winScore: WIN_SCORE,
        },
      })
    );
  });
  room.interval = setInterval(() => updateGame(room), TICK_INTERVAL);
}

function cleanupRoom(room) {
  if (room.interval) {
    clearInterval(room.interval);
    room.interval = null;
  }
  room.players.forEach((player) => {
    if (player.ws.readyState === WebSocket.OPEN) {
      player.ws.send(JSON.stringify({ type: 'opponentLeft' }));
    }
  });
  rooms.delete(room.id);
}

wss.on('connection', (ws) => {
  let playerRoom = null;
  let playerIndex = -1;

  ws.on('message', (data) => {
    let msg;
    try {
      msg = JSON.parse(data);
    } catch {
      return;
    }

    if (msg.type === 'join') {
      // Find or create a room
      let room = findAvailableRoom();
      if (!room) {
        room = createRoom();
      }

      const player = {
        ws,
        input: { up: false, down: false },
        name: msg.name || `Player ${room.players.length + 1}`,
      };
      room.players.push(player);
      playerRoom = room;
      playerIndex = room.players.length - 1;

      ws.send(
        JSON.stringify({
          type: 'joined',
          roomId: room.id,
          playerIndex,
          playersInRoom: room.players.length,
        })
      );

      if (room.players.length === 2) {
        // Notify both players the game is starting
        room.players.forEach((p) => {
          p.ws.send(
            JSON.stringify({
              type: 'matchFound',
              opponent: room.players.find((op) => op !== p).name,
            })
          );
        });
        setTimeout(() => startGame(room), 1500);
      } else {
        ws.send(JSON.stringify({ type: 'waiting' }));
      }
    }

    if (msg.type === 'input' && playerRoom && playerRoom.state) {
      const player = playerRoom.players[playerIndex];
      if (player) {
        player.input = msg.input;
      }
    }

    if (msg.type === 'rematch' && playerRoom) {
      const player = playerRoom.players[playerIndex];
      if (player) {
        player.wantsRematch = true;
      }
      const allWant = playerRoom.players.every((p) => p.wantsRematch);
      if (allWant && playerRoom.players.length === 2) {
        playerRoom.players.forEach((p) => {
          p.wantsRematch = false;
          p.input = { up: false, down: false };
        });
        if (playerRoom.interval) {
          clearInterval(playerRoom.interval);
        }
        startGame(playerRoom);
      } else {
        ws.send(JSON.stringify({ type: 'rematchWaiting' }));
      }
    }
  });

  ws.on('close', () => {
    if (playerRoom) {
      cleanupRoom(playerRoom);
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Pong server running at http://localhost:${PORT}`);
});
