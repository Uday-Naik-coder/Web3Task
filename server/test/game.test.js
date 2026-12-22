import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { io as createClient } from 'socket.io-client';
import { createAppServer } from '../src/index.js';

function createMockWordBank(words = ['apple', 'banana', 'rocket']) {
  return {
    async getRandomWords(count = 3) {
      return words.slice(0, count);
    },
  };
}

function waitForEvent(socket, eventName, timeoutMs = 4000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(eventName, handler);
      reject(new Error(`Timed out waiting for event "${eventName}"`));
    }, timeoutMs);
    const handler = (data) => {
      clearTimeout(timer);
      resolve(data);
    };
    socket.once(eventName, handler);
  });
}

function emitAck(socket, eventName, payload) {
  return new Promise((resolve) => {
    if (payload === undefined) {
      socket.emit(eventName, resolve);
    } else {
      socket.emit(eventName, payload, resolve);
    }
  });
}

async function connectClient(url, sessionId) {
  const client = createClient(url, {
    transports: ['websocket'],
    reconnection: false,
    auth: sessionId ? { sessionId } : {},
  });
  const initPromise = waitForEvent(client, 'session_init');
  await waitForEvent(client, 'connect');
  const init = await initPromise;
  return { client, sessionId: init.sessionId };
}

describe('skribbl.io Clone Socket.IO Integration Tests', () => {
  let server;
  let baseUrl;
  let sockets = [];

  beforeEach(async () => {
    server = createAppServer({
      port: 0,
      reconnectGraceMs: 400,
      wordBank: createMockWordBank(['apple', 'guitar', 'castle']),
    });
    await new Promise((resolve) => server.httpServer.listen(0, '127.0.0.1', resolve));
    const { port } = server.httpServer.address();
    baseUrl = `http://127.0.0.1:${port}`;
    sockets = [];
  });

  afterEach(async () => {
    for (const s of sockets) {
      if (s.connected) s.disconnect();
    }
    server.roomManager.destroyAll();
    await new Promise((resolve) => server.io.close(resolve));
  });

  async function spawn(sessionId) {
    const res = await connectClient(baseUrl, sessionId);
    sockets.push(res.client);
    return res;
  }

  it('supports room create, join, host-only settings/start, and invalid code rejection', async () => {
    const host = await spawn();
    const guest = await spawn();

    const created = await emitAck(host.client, 'create_room', {
      playerName: 'Alice',
      settings: { rounds: 2, drawTime: 20, wordCount: 3, hints: 1, wordMode: 'normal' },
    });
    assert.equal(created.ok, true);
    assert.match(created.roomId, /^[A-HJ-NP-Z2-9]{6}$/);

    // Invalid code rejected
    const badJoin = await emitAck(guest.client, 'join_room', {
      roomId: 'ZZZZZ0',
      playerName: 'Bob',
    });
    assert.equal(badJoin.ok, false);
    assert.equal(badJoin.error.code, 'INVALID_ROOM_CODE');

    // Valid join
    const joinedPromise = waitForEvent(host.client, 'player_joined');
    const joined = await emitAck(guest.client, 'join_room', {
      roomId: created.roomId,
      playerName: 'Bob',
    });
    assert.equal(joined.ok, true);
    const joinEvt = await joinedPromise;
    assert.equal(joinEvt.players.length, 2);

    // Non-host cannot update settings or start game
    const badSettings = await emitAck(guest.client, 'update_settings', { rounds: 5 });
    assert.equal(badSettings.ok, false);
    assert.equal(badSettings.error.code, 'FORBIDDEN');

    const badStart = await emitAck(guest.client, 'start_game');
    assert.equal(badStart.ok, false);
    assert.equal(badStart.error.code, 'FORBIDDEN');

    // Host can update settings
    const okSettings = await emitAck(host.client, 'update_settings', { rounds: 3, maxPlayers: 6 });
    assert.equal(okSettings.ok, true);
    assert.equal(okSettings.settings.rounds, 3);
    assert.equal(okSettings.settings.maxPlayers, 6);
  });

  it('runs word selection without leaking secret word, enforces Hidden mode, and handles draw authorization', async () => {
    const host = await spawn();
    const guest = await spawn();

    const created = await emitAck(host.client, 'create_room', {
      playerName: 'Alice',
      settings: { rounds: 2, drawTime: 30, wordCount: 3, hints: 2, wordMode: 'hidden' },
    });
    await emitAck(guest.client, 'join_room', { roomId: created.roomId, playerName: 'Bob' });

    const drawerOptsPromise = waitForEvent(host.client, 'word_options');
    const guestRoundPromise = waitForEvent(guest.client, 'round_start');
    const startRes = await emitAck(host.client, 'start_game');
    assert.equal(startRes.ok, true);

    const [opts, guestRound] = await Promise.all([drawerOptsPromise, guestRoundPromise]);
    assert.deepEqual(opts.options, ['apple', 'guitar', 'castle']);
    assert.equal('wordOptions' in guestRound, false);

    // Duplicate start rejected
    const dupStart = await emitAck(host.client, 'start_game');
    assert.equal(dupStart.ok, false);

    // Guest cannot pick word
    const badPick = await emitAck(guest.client, 'word_chosen', { word: 'apple' });
    assert.equal(badPick.ok, false);
    assert.equal(badPick.error.code, 'FORBIDDEN');

    // Drawer picks word — guest gets Hidden mode with empty maskedWord
    const drawerChosenP = waitForEvent(host.client, 'word_chosen');
    const guestChosenP = waitForEvent(guest.client, 'word_chosen');
    await emitAck(host.client, 'word_chosen', { word: 'apple' });
    const [drawerChosen, guestChosen] = await Promise.all([drawerChosenP, guestChosenP]);

    assert.equal(drawerChosen.word, 'apple');
    assert.equal(guestChosen.word, undefined);
    assert.equal(guestChosen.wordHidden, true);
    assert.equal(guestChosen.maskedWord, '');

    // Guest cannot draw
    const badDraw = await emitAck(guest.client, 'draw_start', {
      strokeId: 'hack-1',
      point: { x: 0.2, y: 0.2 },
    });
    assert.equal(badDraw.ok, false);
    assert.equal(badDraw.error.code, 'FORBIDDEN');

    // Drawer draws a stroke, guest receives start/move/end
    const rStartP = waitForEvent(guest.client, 'draw_start');
    const rMoveP = waitForEvent(guest.client, 'draw_move');
    const rEndP = waitForEvent(guest.client, 'draw_end');

    await emitAck(host.client, 'draw_start', {
      strokeId: 'st-1',
      color: '#ff6b4a',
      brushSize: 8,
      toolType: 'pen',
      point: { x: 0.1, y: 0.1 },
    });
    host.client.emit('draw_move', {
      strokeId: 'st-1',
      points: [{ x: 0.3, y: 0.3 }, { x: 0.5, y: 0.4 }],
    });
    host.client.emit('draw_end', { strokeId: 'st-1' });

    const [rStart, rMove, rEnd] = await Promise.all([rStartP, rMoveP, rEndP]);
    assert.equal(rStart.strokeId, 'st-1');
    assert.equal(rStart.playerId, host.sessionId);
    assert.equal(rMove.points.length, 2);
    assert.equal(rEnd.completed, true);

    // Late joiner gets full replay
    const late = await spawn();
    const replayP = waitForEvent(late.client, 'draw_data');
    await emitAck(late.client, 'join_room', { roomId: created.roomId, playerName: 'Cara' });
    const replay = await replayP;
    assert.equal(replay.type, 'replay');
    assert.equal(replay.strokes.length, 1);
    assert.equal(replay.strokes[0].points.length, 3);

    // Undo converges all clients
    const undoSyncP = waitForEvent(guest.client, 'draw_undo');
    const undoRes = await emitAck(host.client, 'draw_undo');
    assert.equal(undoRes.ok, true);
    const undoEvt = await undoSyncP;
    assert.equal(undoEvt.removedStrokeId, 'st-1');
    assert.equal(undoEvt.strokes.length, 0);

    // Draw another and clear
    await emitAck(host.client, 'draw_start', { strokeId: 'st-2', point: { x: 0.2, y: 0.2 } });
    const clearP = waitForEvent(guest.client, 'canvas_clear');
    await emitAck(host.client, 'canvas_clear');
    await clearP;
    assert.equal(server.roomManager.getRoom(created.roomId).strokes.length, 0);
  });

  it('validates normalized guesses, blocks drawer spoilers, isolates private guessed chat, and awards ordered scores', async () => {
    const p1 = await spawn();
    const p2 = await spawn();
    const p3 = await spawn();

    const created = await emitAck(p1.client, 'create_room', {
      playerName: 'Alice',
      settings: { rounds: 2, drawTime: 60, wordCount: 3, hints: 0, wordMode: 'normal' },
    });
    await emitAck(p2.client, 'join_room', { roomId: created.roomId, playerName: 'Bob' });
    await emitAck(p3.client, 'join_room', { roomId: created.roomId, playerName: 'Cara' });

    await emitAck(p1.client, 'start_game');
    await emitAck(p1.client, 'word_chosen', { word: 'apple' });

    // Drawer cannot guess own word
    const drawerGuess = await emitAck(p1.client, 'guess', { guess: 'apple' });
    assert.equal(drawerGuess.blocked, true);

    // Drawer spoiler chat is blocked
    const drawerSpoiler = await emitAck(p1.client, 'chat', { text: 'It is an apple!' });
    assert.equal(drawerSpoiler.blocked, true);

    // Normalized exact match for p2
    const p2ResultP = waitForEvent(p2.client, 'guess_result');
    const p3NotifyP = waitForEvent(p3.client, 'guess_result');
    const g2 = await emitAck(p2.client, 'guess', { guess: '   ApPLe   ' });
    assert.equal(g2.correct, true);
    assert.ok(g2.points >= 100 && g2.points <= 500);

    const [p2Res, p3Res] = await Promise.all([p2ResultP, p3NotifyP]);
    assert.equal(p2Res.word, 'apple');
    assert.equal(p3Res.word, undefined); // never leaked to unguessed player!

    // Duplicate guess by p2 routes to private guessed chat and awards no extra points
    const scoreBefore = server.roomManager.getRoom(created.roomId).getPlayer(p2.sessionId).score;
    let p3GotPrivate = false;
    const leakListener = (msg) => {
      if (msg.private) p3GotPrivate = true;
    };
    p3.client.on('chat_message', leakListener);

    const p1GotPrivateP = waitForEvent(p1.client, 'chat_message');
    const dupRes = await emitAck(p2.client, 'guess', { guess: 'apple' });
    assert.equal(dupRes.private, true);
    const p1Msg = await p1GotPrivateP;
    assert.equal(p1Msg.private, true);
    assert.equal(p3GotPrivate, false);
    p3.client.off('chat_message', leakListener);

    const scoreAfter = server.roomManager.getRoom(created.roomId).getPlayer(p2.sessionId).score;
    assert.equal(scoreBefore, scoreAfter);

    // Last guesser p3 solves it → round ends immediately (all_guessed)
    const roundEndP = waitForEvent(p1.client, 'round_end');
    const g3 = await emitAck(p3.client, 'guess', { guess: 'apple' });
    assert.equal(g3.correct, true);
    assert.ok(g2.points >= g3.points); // 1st guesser scores >= 2nd guesser

    const roundEnd = await roundEndP;
    assert.equal(roundEnd.reason, 'all_guessed');
    assert.equal(roundEnd.word, 'apple');
  });

  it('supports reconnection within grace period, host reassignment, and empty-room cleanup', async () => {
    const host = await spawn();
    const guest = await spawn();

    const created = await emitAck(host.client, 'create_room', {
      playerName: 'Alice',
      settings: { rounds: 2, drawTime: 60 },
    });
    await emitAck(guest.client, 'join_room', { roomId: created.roomId, playerName: 'Bob' });

    // Host disconnects -> guest becomes host
    const hostChangedP = waitForEvent(guest.client, 'host_changed');
    host.client.disconnect();
    const hostChanged = await hostChangedP;
    assert.equal(hostChanged.hostId, guest.sessionId);

    // Host reconnects with same persistent sessionId before grace period expires (400ms in test)
    const hostBack = await spawn(host.sessionId);
    const rejoined = await emitAck(hostBack.client, 'rejoin_room', { roomId: created.roomId });
    assert.equal(rejoined.ok, true);
    assert.equal(rejoined.reconnected, true);

    // Both leave cleanly -> room cleaned up from RoomManager
    await emitAck(hostBack.client, 'leave_room');
    await emitAck(guest.client, 'leave_room');
    assert.equal(server.roomManager.getRoom(created.roomId), null);
  });

  it('completes full game lifecycle to game_over and resets on play_again', async () => {
    const p1 = await spawn();
    const p2 = await spawn();

    const created = await emitAck(p1.client, 'create_room', {
      playerName: 'Alice',
      settings: { rounds: 2, drawTime: 30, wordCount: 3, hints: 0, wordMode: 'normal' },
    });
    await emitAck(p2.client, 'join_room', { roomId: created.roomId, playerName: 'Bob' });

    // Shorten round-end transition delay for snappy test
    const room = server.roomManager.getRoom(created.roomId);
    room.game.roundEndSeconds = 0.05;

    const totalTurns = 4; // 2 rounds * 2 players
    await emitAck(p1.client, 'start_game');

    for (let turn = 0; turn < totalTurns; turn++) {
      // Determine current drawer from room
      const drawerSocket = room.game.drawerSessionId === p1.sessionId ? p1.client : p2.client;
      const guesserSocket = room.game.drawerSessionId === p1.sessionId ? p2.client : p1.client;

      await emitAck(drawerSocket, 'word_chosen', { word: room.game.wordOptions[0] });
      const word = room.game.secretWord;

      if (turn < totalTurns - 1) {
        const nextRoundP = waitForEvent(p1.client, 'round_start');
        await emitAck(guesserSocket, 'guess', { guess: word });
        await nextRoundP;
      } else {
        const gameOverP = waitForEvent(p1.client, 'game_over');
        await emitAck(guesserSocket, 'guess', { guess: word });
        const gameOver = await gameOverP;
        assert.equal(gameOver.reason, 'completed');
        assert.equal(gameOver.leaderboard.length, 2);
        assert.ok(gameOver.winner.score > 0);
      }
    }

    // Wait until game_over state snapshot has arrived before listening for lobby reset
    await waitForEvent(p2.client, 'game_state');

    // Host restarts lobby with play_again
    const resetStateP = waitForEvent(p2.client, 'game_state');
    const replayRes = await emitAck(p1.client, 'play_again');
    assert.equal(replayRes.ok, true);
    const resetState = await resetStateP;
    assert.equal(resetState.game.phase, 'lobby');
    assert.equal(resetState.players.every((p) => p.score === 0), true);
  });

  it('reveals hints in Hidden mode and handles timer expiration without race conditions', async () => {
    const p1 = await spawn();
    const p2 = await spawn();

    const created = await emitAck(p1.client, 'create_room', {
      playerName: 'Alice',
      settings: { rounds: 2, drawTime: 15, wordCount: 3, hints: 2, wordMode: 'hidden' },
    });
    await emitAck(p2.client, 'join_room', { roomId: created.roomId, playerName: 'Bob' });

    const room = server.roomManager.getRoom(created.roomId);
    // Speed up drawTime purely inside room state for fast deterministic test
    room.settings.drawTime = 0.45;
    await emitAck(p1.client, 'start_game');

    const hintP = waitForEvent(p2.client, 'hint_update', 2000);
    const roundEndP = waitForEvent(p1.client, 'round_end', 2000);
    await emitAck(p1.client, 'word_chosen', { word: 'castle' });

    const hint = await hintP;
    assert.equal(hint.wordHidden, false);
    assert.equal(hint.revealedCount, 1);
    assert.ok(hint.maskedWord.includes('_'));

    const roundEnd = await roundEndP;
    assert.equal(roundEnd.reason, 'time_up');
    assert.equal(roundEnd.word, 'castle');
  });

  it('serves /health endpoint and handles simultaneous guesses safely', async () => {
    const healthRes = await fetch(`${baseUrl}/health`);
    assert.equal(healthRes.status, 200);
    const body = await healthRes.json();
    assert.equal(body.status, 'ok');

    const p1 = await spawn();
    const p2 = await spawn();
    const p3 = await spawn();

    const created = await emitAck(p1.client, 'create_room', {
      playerName: 'Alice',
      settings: { rounds: 2, drawTime: 30, wordCount: 3, hints: 0, wordMode: 'normal' },
    });
    await emitAck(p2.client, 'join_room', { roomId: created.roomId, playerName: 'Bob' });
    await emitAck(p3.client, 'join_room', { roomId: created.roomId, playerName: 'Cara' });
    await emitAck(p1.client, 'start_game');
    await emitAck(p1.client, 'word_chosen', { word: 'guitar' });

    let roundEnds = 0;
    p1.client.on('round_end', () => {
      roundEnds += 1;
    });

    const [r2, r3] = await Promise.all([
      emitAck(p2.client, 'guess', { guess: 'guitar' }),
      emitAck(p3.client, 'guess', { guess: 'guitar' }),
    ]);

    assert.equal(r2.correct, true);
    assert.equal(r3.correct, true);
    await new Promise((r) => setTimeout(r, 80));
    assert.equal(roundEnds, 1);
  });
});
