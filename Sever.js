const http = require("http");
const { WebSocketServer } = require("ws");

const PORT = process.env.PORT || 3000;
const MAX_PLAYERS = 5;
const rooms = new Map();

const server = http.createServer((req, res) => {
  res.writeHead(200, { "Content-Type": "text/plain" });
  res.end("OK");
});

const wss = new WebSocketServer({ server, perMessageDeflate: false });

function getRoom(code) {
  const clean = String(code || "CIV123").trim().toUpperCase().slice(0, 10) || "CIV123";
  if (!rooms.has(clean)) {
    rooms.set(clean, { code: clean, clients: new Set(), players: { fast: [], slow: [] } });
  }
  return rooms.get(clean);
}

function send(ws, type, payload) {
  if (ws.readyState === 1 && ws.bufferedAmount < 65536) {
    ws.send(JSON.stringify({ type, payload }));
  }
}

function broadcastRoom(room, type, payload, excludeWs = null) {
  const raw = JSON.stringify({ type, payload });
  for (const client of room.clients) {
    if (client !== excludeWs && client.readyState === 1 && client.bufferedAmount < 65536) {
      client.send(raw);
    }
  }
}

function syncLobby(room) {
  broadcastRoom(room, "lobby_state", {
    code: room.code,
    maxPlayers: MAX_PLAYERS,
    memberCount: room.clients.size,
    players: room.players,
  });
}

wss.on("connection", (ws) => {
  ws.id = "p_" + Math.random().toString(36).slice(2, 9);
  ws.roomCode = null;

  ws.on("message", (data) => {
    let msg;
    try {
      msg = JSON.parse(data.toString());
    } catch (_) {
      return;
    }
    const { type, payload = {} } = msg || {};
    const code = String(payload.code || ws.roomCode || "CIV123").trim().toUpperCase();
    const room = getRoom(code);

    if (!room.clients.has(ws) && room.clients.size >= MAX_PLAYERS) {
      send(ws, "room_full", { code: room.code, message: "Parti dolu (en fazla 5 kişi)." });
      return;
    }

    ws.roomCode = room.code;
    room.clients.add(ws);

    if (payload.players) {
      room.players = payload.players;
    }

    if (type === "create_party" || type === "join_party" || type === "sync_lobby" || type === "join_team") {
      send(ws, "lobby_state", {
        selfId: ws.id,
        code: room.code,
        maxPlayers: MAX_PLAYERS,
        memberCount: room.clients.size,
        players: room.players,
      });
      syncLobby(room);
    } else if (type === "start_game") {
      broadcastRoom(room, "game_start", {
        code: room.code,
        maxPlayers: MAX_PLAYERS,
        memberCount: room.clients.size,
        players: room.players,
      });
    } else if (type === "player_move" || type === "fire_egg") {
      broadcastRoom(room, type, { ...payload, senderId: ws.id }, ws);
    }
  });

  ws.on("close", () => {
    if (!ws.roomCode || !rooms.has(ws.roomCode)) return;
    const room = rooms.get(ws.roomCode);
    room.clients.delete(ws);
    room.players.fast = (room.players.fast || []).filter((p) => p.id !== ws.id);
    room.players.slow = (room.players.slow || []).filter((p) => p.id !== ws.id);
    if (room.clients.size === 0) {
      rooms.delete(room.code);
    } else {
      syncLobby(room);
    }
  });
});

server.listen(PORT, "0.0.0.0", () => {
  console.log("5 kisilik Civciv Savasi sunucusu " + PORT + " portunda calisiyor");
});
       
