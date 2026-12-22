# DoodleDash — Real-Time skribbl.io Clone (MERN + Socket.IO)

A full-stack multiplayer drawing & guessing game inspired by skribbl.io, built with **MongoDB, Express, React (Vite, JavaScript), Node.js, and Socket.IO** — architected for **single-service deployment on Render**.

> **Live URL:** _Pending Render activation — connect this repository via [Render Blueprint (`render.yaml`)](#render-deployment-single-service) to publish the live URL._

---

## Features

- **Private Rooms Only:** 6-character unambiguous room codes and shareable `/room/:code` invite links. No public room browser or random matchmaking.
- **Host-Configurable Game Settings:** Max players (`2–20`), rounds (`2–10`), draw time (`15–240s`), word choices (`1–5`), hints (`0–5` or disabled), and word mode (**Normal** or **Hidden**).
- **OOP Server Game Engine:** Thin Socket.IO wiring backed by `Player`, `Room`, `Game`, `RoomManager`, and `MessageHandler` classes.
- **In-Memory Hot Path:** Active rooms, strokes, timers, and guesses live in `Map<roomId, Room>` on the server. MongoDB stores only the **word bank** and **completed-game history** (with graceful fallback to the local JSON word bank if MongoDB is unavailable).
- **Smooth HTML5 Canvas Sync:** Normalized `[0..1]` coordinates, immediate local rendering for the drawer, **35 ms point batching**, single-path incremental rendering (`moveTo`/`lineTo` without overlapping round-cap blobs), late-joiner replay, and server-authoritative `undo` / `clear` convergence.
- **Server-Authoritative Gameplay:** Secret words are never broadcast to unauthorized clients before round end. Exact normalized guess matching, close-guess feedback, drawer spoiler blocking, private chat channel for players who have guessed, monotonically increasing `stateVersion`, rate limiting, and sanitized messages.
- **Reconnection & Reliability:** Persistent `sessionId` independent of Socket.IO socket ID, **60-second reconnection grace period**, automatic host transfer on host disconnect, canvas + chat + score restore on reconnect, and graceful shutdown.
- **Playful Responsive UI:** Custom SVG doodle avatars, desktop 3-column game studio layout, touch-friendly mobile layout, animated word-selection & round-summary overlays, podium game-over screen, Web Audio sound effects (mutable), and toast notifications.

---

## Architecture Overview

```mermaid
flowchart LR
  subgraph Client["React + Vite Client"]
    UI["Home / Lobby / GameHud / Leaderboard / Chat"]
    Canvas["HTML5 Canvas (35ms batching, normalized coords)"]
    Ctx["SocketContext (persistent sessionId)"]
  end

  subgraph Server["Single Node.js Process (one PORT)"]
    Express["Express (serves client/dist & GET /health)"]
    IO["Socket.IO attached to same http.Server"]
    MH["MessageHandler (validation & rate limits)"]
    RM["RoomManager (Map<roomId, Room>)"]
    Room["Room (players, settings, strokes, stateVersion)"]
    Game["Game (turns, timers, hints, scoring)"]
    Player["Player (sessionId, score, connected, hasGuessed)"]
    WB["WordBankService (MongoDB + local JSON fallback)"]
  end

  DB[("MongoDB\n(Word bank & GameHistory)")]

  UI --> Ctx
  Canvas --> Ctx
  Ctx <-->|"WebSocket /socket.io"| IO
  Express --- IO
  IO --> MH
  MH --> RM
  RM --> Room
  Room --> Game
  Room --> Player
  Game --> WB
  WB --> DB
  Game -.->|"on game_over only"| DB
```

### Server OOP Classes (`server/src/game/`)

| Class | Responsibility |
| --- | --- |
| `Player.js` | Holds persistent `sessionId`, active `socketId`, display name, SVG avatar config, score, round delta, connected state, and `hasGuessed` flag. |
| `Room.js` | Holds room code, host reference, `Map<sessionId, Player>`, validated room settings, authoritative `strokes[]`, bounded `chatHistory[]`, monotonic `stateVersion`, and tailored `toGameStateFor(sessionId)` snapshots. |
| `Game.js` | Manages phase state machine (`lobby` → `choosing_word` → `drawing` → `round_end` → `game_over`), drawer rotation, word options, hint schedule, authoritative timers with `phaseId` race guards, scoring, and `GameHistory` persistence. |
| `RoomManager.js` | Maintains `Map<roomId, Room>` and `sessionToRoom` lookup, generates unique room codes, schedules 60-second reconnection grace timers, and cleans up empty rooms. |
| `MessageHandler.js` | Thin event router mapping Socket.IO events to `RoomManager`/`Room`/`Game` methods with per-socket sliding-window rate limiting and payload validation. |

> **State Persistence Note:** Because active games live in server memory to avoid putting MongoDB in the hot path of drawing strokes and guesses, **in-memory active games are lost if the Node server restarts**. Completed games and the word bank persist in MongoDB.

---

## Scoring Formula & Hint Schedule

### Scoring Formula

When a non-drawer player submits an exact normalized match (`lowercase`, `trim`, collapse internal whitespace):

- **Time ratio:** `timeRatio = clamp(remainingMs / totalDrawMs, 0, 1)`
- **Guess order:** `order = 1` for the first solver, `2` for the second, etc.
- **Guesser points:**
  $$\text{points} = \underbrace{100}_{\text{base}} + \underbrace{\text{round}(\text{timeRatio} \times 350)}_{\text{time bonus}} + \underbrace{\max(0, 50 - (\text{order} - 1) \times 10)}_{\text{order bonus}}$$
  - 1st correct guess earns up to **500 pts** (100 base + 350 time + 50 order).
- **Drawer bonus (per correct guess):**
  $$\text{drawerBonus} = 40 + \text{round}(\text{timeRatio} \times 30)$$

### Word Modes & Hint Schedule

- **Normal mode:** Non-drawers see underscores (`_`) for unrevealed letters plus word lengths.
- **Hidden mode:** Non-drawers see **no word preview or length** until the first scheduled hint reveals.
- **Schedule:** When `hints > 0`, the server caps revealed letters at `floor(letterCount * 0.55)` and spaces them evenly across `drawTime / (maxReveal + 1)` intervals. All hint timers are cleared automatically when a round ends.

---

## WebSocket Event Contract

| Event | Direction | Purpose |
| --- | --- | --- |
| `session_init` | S → C | Issues or confirms persistent `sessionId` |
| `create_room` | C → S | Creates a private room and returns `roomId` + `state` |
| `join_room` | C → S | Joins an existing room by 6-char code (or reconnects existing session) |
| `rejoin_room` | C → S | Restores player session, score, chat, and full canvas after disconnect/refresh |
| `update_settings` | C → S | Host-only lobby settings update |
| `leave_room` | C → S | Leaves room cleanly with host transfer / empty-room cleanup |
| `player_joined` / `player_left` | S → C | Broadcast lobby/room membership changes |
| `player_disconnected` / `player_reconnected` | S → C | Broadcast 60s grace-period disconnect/reconnect state |
| `host_changed` | S → C | Broadcast new host after host disconnect/leave |
| `start_game` | C → S | Host-only game start (requires ≥ 2 connected players) |
| `game_state` | S → C | Sanitized per-player room & game snapshot with `stateVersion` |
| `round_start` | S → C | Begins turn (`choosing_word`); word options are unicast to drawer via `word_options` |
| `word_chosen` | C ↔ S | Drawer selects word; server unicasts secret word to drawer and masked info to guessers |
| `hint_update` | S → C | Unicast updated masked word to unguessed players |
| `draw_start` / `draw_move` / `draw_end` | C ↔ S | Drawer-authorized real-time stroke streaming (batched every 35 ms) |
| `draw_data` | S → C | Server-authoritative stroke list (`replay` on join/reconnect, `sync` on undo/clear) |
| `draw_undo` / `canvas_clear` | C ↔ S | Drawer-authorized undo last completed stroke or clear canvas |
| `guess` / `guess_result` | C ↔ S | Normalized exact guess validation, close-guess hint, and score updates |
| `chat` / `chat_message` | C ↔ S | Sanitized public chat, spoiler-blocked drawer chat, and private guessed-players channel |
| `round_end` | S → C | Reveals word, reason, round deltas, and updated leaderboard |
| `game_over` | S → C | Final ranked podium & leaderboard; triggers `GameHistory` write |
| `play_again` | C → S | Host-only reset back to lobby |

---

## Local Setup

### Prerequisites
- Node.js `>= 18`
- MongoDB (local or Atlas) — **optional**; the server falls back to `server/src/words/words.json` if MongoDB is unavailable.

### 1. Install Dependencies
```bash
npm run install:all
```

### 2. Environment Variables
Copy `.env.example` to `.env` in the repository root (`.env` is gitignored):

| Variable | Description | Default |
| --- | --- | --- |
| `PORT` | Single HTTP + Socket.IO server port | `3001` |
| `NODE_ENV` | `development` or `production` | `development` |
| `MONGODB_URI` | MongoDB local or Atlas connection string | `mongodb://127.0.0.1:27017/skribbl_clone` |
| `CLIENT_ORIGIN` | Allowed dev CORS origin(s), comma-separated | `http://localhost:5173` |
| `LOG_LEVEL` | `debug` \| `info` \| `warn` \| `error` | `info` |

### 3. Seed Word Bank (Optional — also auto-seeds on server boot)
```bash
npm run seed
```

### 4. Run in Development
Start the backend and frontend in two terminals (Vite proxies `/socket.io` and `/health` to `:3001`):
```bash
npm run dev:server
npm run dev:client
```
Open `http://localhost:5173` in two browser tabs to test multiplayer gameplay.

### 5. Run Integration Tests
```bash
npm test
```

### 6. Build & Run Production Locally
```bash
npm run build
NODE_ENV=production npm start
```
On Windows PowerShell:
```powershell
$env:NODE_ENV="production"; npm start
```

---

## Render Deployment (Single-Service)

This repository includes [`render.yaml`](./render.yaml) for one-click single-service deployment:

1. Push the repository to GitHub (`https://github.com/Uday-Naik-coder/Web3Task`).
2. Create a **MongoDB Atlas** cluster, create a database user, copy the connection string, and allow Render egress IPs (or `0.0.0.0/0` for student/demo deployments).
3. In Render, choose **New → Blueprint** (or **New → Web Service**) pointing at this repo:
   - **Build Command:** `npm run build`
   - **Start Command:** `node server/src/index.js`
   - **Health Check Path:** `/health`
   - **Environment Variables:**
     - `NODE_ENV=production`
     - `LOG_LEVEL=info`
     - `MONGODB_URI=<your-atlas-connection-string>`
4. Wait for the build and health check (`GET /health` → `200 OK`) to pass.
5. Verify WebSocket upgrade returns `101 Switching Protocols` in browser DevTools → Network → WS on the live URL.

---

## Code Walkthrough Notes

- **Single-port setup:** `server/src/index.js` attaches Socket.IO directly to the same `http.Server` as Express and serves `client/dist` in production with SPA fallback for `/room/:roomCode`.
- **Race-condition safety:** `Game.js` increments `phaseId` on every phase transition and checks `roundTransitioning` before ending a round so simultaneous guesses and timer expiration can never double-end a turn or double-award scores.
- **No overlapping round-cap blobs:** `client/src/components/Canvas.jsx` draws each batch via a single `beginPath()` + `moveTo(lastPt)` + `lineTo(...)` + `stroke()` pass and rebuilds cleanly from server-authoritative normalized strokes on resize, undo, clear, and late-joiner replay.
- **Secret-word confidentiality:** `Room.toGameStateFor(sessionId)` tailors `maskedWord` per recipient, and `word_options`, drawer `word_chosen`, and `hint_update` are unicast per player so unguessed clients never receive the secret word on the wire.

---

## License

Built for educational/assignment purposes.
