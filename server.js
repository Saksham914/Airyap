// server.js — Airyap standalone server (Node 18+)
// Run:  npm install express socket.io   &&   node server.js
// Serves: your static site from ./public  +  realtime matching on the same port.

const express = require("express");
const http = require("http");
const fs = require("fs");
const path = require("path");
const { Server } = require("socket.io");

const app = express();
app.use(express.static("public"));

const REPORTS_FILE = path.join(__dirname, "reports.json");
let reports = [];
try {
  if (fs.existsSync(REPORTS_FILE)) {
    reports = JSON.parse(fs.readFileSync(REPORTS_FILE, "utf-8"));
  }
} catch (e) {
  reports = [];
}

// Health check endpoint for hosting platforms (Render, Railway, Fly.io, etc.)
app.get("/health", (req, res) => {
  res.status(200).json({ status: "ok", uptime: Math.floor(process.uptime()), online: peers.size });
});

// Admin reports dashboard (protected by ?key=YOUR_KEY)
app.get("/admin/reports", (req, res) => {
  const secret = process.env.ADMIN_KEY || "admin123";
  if (req.query.key !== secret) {
    return res.status(401).json({ error: "Unauthorized. Pass ?key=YOUR_ADMIN_KEY in URL." });
  }
  res.json({ count: reports.length, reports });
});

// Endpoint to provide client with optional TURN/STUN configuration from environment
app.get("/api/config", (req, res) => {
  const iceServers = [{ urls: "stun:stun.l.google.com:19302" }];
  if (process.env.TURN_URL) {
    iceServers.push({
      urls: process.env.TURN_URL,
      username: process.env.TURN_USERNAME || "",
      credential: process.env.TURN_CREDENTIAL || ""
    });
  }
  res.json({ iceServers });
});

const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*" } });

// ---- IP Rate Limiting -------------------------------------------------
const rateLimits = new Map();
function isRateLimited(ip, type, maxCount, windowMs) {
  const now = Date.now();
  let record = rateLimits.get(ip);
  if (!record) {
    record = { joins: [], messages: [] };
    rateLimits.set(ip, record);
  }
  record[type] = (record[type] || []).filter((t) => now - t < windowMs);
  if (record[type].length >= maxCount) return true;
  record[type].push(now);
  return false;
}

// Clean up old rate limit records periodically
setInterval(() => {
  const now = Date.now();
  for (const [ip, rec] of rateLimits.entries()) {
    rec.joins = rec.joins.filter((t) => now - t < 60000);
    rec.messages = rec.messages.filter((t) => now - t < 60000);
    if (!rec.joins.length && !rec.messages.length) rateLimits.delete(ip);
  }
}, 120000);

// ---- state ------------------------------------------------------------
const waiting = { voice: [], text: [] };   // peer ids, FIFO
const peers = new Map();                   // id -> { socketId, name, mode, interests, country, gender, wantGender, partnerId, roomId, ip }
const rooms = new Map();                   // roomId -> { a, b, mode, game }
const blocks = new Set();                  // "a->b"

const shared = (a = [], b = []) => a.filter((x) => b.includes(x)).length;

function tryMatch(mode) {
  const q = waiting[mode];
  for (let i = 0; i < q.length; i++) {
    for (let j = i + 1; j < q.length; j++) {
      const A = peers.get(q[i]), B = peers.get(q[j]);
      if (!A || !B) continue;
      if (blocks.has(A.id + "->" + B.id) || blocks.has(B.id + "->" + A.id)) continue;
      if (A.wantGender !== "any" && B.gender && B.gender !== A.wantGender) continue;
      if (B.wantGender !== "any" && A.gender && A.gender !== B.wantGender) continue;
      // match found — prefer pairs with shared interests when possible
      if (q.length > 2 && shared(A.interests, B.interests) === 0) {
        const better = q.find((id, k) => k !== i && k !== j &&
          shared(A.interests, peers.get(id)?.interests || []) > 0);
        if (better) continue;
      }
      q.splice(j, 1); q.splice(i, 1);
      const roomId = "room-" + Math.random().toString(36).slice(2, 10);
      rooms.set(roomId, { a: A.id, b: B.id, mode, game: null });
      A.partnerId = B.id; B.partnerId = A.id; A.roomId = B.roomId = roomId;
      const pub = (p) => ({ name: p.name, country: p.country, interests: p.interests, avatar: p.avatar, mood: p.mood });
      io.to(A.socketId).emit("matched", { roomId, initiator: true,  partner: pub(B) });
      io.to(B.socketId).emit("matched", { roomId, initiator: false, partner: pub(A) });
      return;
    }
  }
}

function endRoom(peer, reason) {
  if (!peer?.roomId) return;
  const room = rooms.get(peer.roomId);
  rooms.delete(peer.roomId);
  const other = peers.get(peer.partnerId);
  peer.partnerId = null; peer.roomId = null;
  if (other) {
    other.partnerId = null; other.roomId = null;
    io.to(other.socketId).emit("partner-left", { reason });
  }
}

// ---- socket events ------------------------------------------------------
io.on("connection", (socket) => {
  const clientIp = socket.handshake.headers["x-forwarded-for"]?.split(",")[0].trim() || socket.handshake.address || "127.0.0.1";
  const me = { id: socket.id, socketId: socket.id, name: "Stranger", mode: "text",
               interests: [], country: "Worldwide", gender: "", wantGender: "any", avatar: "coral", mood: "Curious",
               partnerId: null, roomId: null, ip: clientIp };
  peers.set(socket.id, me);
  io.emit("stats", { online: peers.size });

  socket.on("join", (opts = {}) => {
    if (isRateLimited(me.ip, "joins", 15, 60000)) {
      socket.emit("system-warning", "You are joining too fast. Please wait a moment.");
      return;
    }
    Object.assign(me, {
      name: String(opts.name || "Stranger").slice(0, 24),
      mode: opts.mode === "voice" ? "voice" : "text",
      interests: Array.isArray(opts.interests) ? opts.interests.slice(0, 6) : [],
      country: String(opts.country || "Worldwide").slice(0, 56),
      gender: String(opts.gender || "").slice(0, 12),
      wantGender: String(opts.wantGender || "any").slice(0, 12),
      avatar: String(opts.avatar || "coral").slice(0, 16),
      mood: String(opts.mood || "Curious").slice(0, 16),
    });
    endRoom(me, "requeue");
    if (!waiting[me.mode].includes(me.id)) waiting[me.mode].push(me.id);
    tryMatch(me.mode);
  });

  socket.on("message", (body) => {
    if (isRateLimited(me.ip, "messages", 30, 10000)) {
      socket.emit("system-warning", "Message rate limit reached. Slow down.");
      return;
    }
    const room = rooms.get(me.roomId); if (!room) return;
    const other = peers.get(me.partnerId); if (!other) return;
    io.to(other.socketId).emit("message", { body: String(body).slice(0, 500), at: Date.now() });
  });

  socket.on("typing", (on) => {
    const other = peers.get(me.partnerId);
    if (other) io.to(other.socketId).emit("typing", !!on);
  });

  // WebRTC signalling — relayed untouched to the partner.
  for (const ev of ["offer", "answer", "ice", "voice-request", "voice-accept", "voice-decline", "hangup"]) {
    socket.on(ev, (payload) => {
      const other = peers.get(me.partnerId);
      if (other) io.to(other.socketId).emit(ev, payload);
    });
  }

  socket.on("next", () => {                       // Skip
    const mode = me.mode;
    endRoom(me, "skipped");
    if (!waiting[mode].includes(me.id)) waiting[mode].push(me.id);
    tryMatch(mode);
  });

  socket.on("leave", () => {
    endRoom(me, "left");
    for (const m of ["voice", "text"]) waiting[m] = waiting[m].filter((id) => id !== me.id);
  });

  socket.on("report", (reason) => {
    if (me.partnerId) {
      const partner = peers.get(me.partnerId);
      const rep = {
        reporter: me.id,
        reporterIp: me.ip,
        reported: me.partnerId,
        reportedIp: partner?.ip || "unknown",
        reason: String(reason).slice(0, 80),
        at: Date.now()
      };
      reports.push(rep);
      try {
        fs.writeFileSync(REPORTS_FILE, JSON.stringify(reports, null, 2));
      } catch (err) {
        console.error("Failed to write to reports.json:", err);
      }
    }
  });

  socket.on("block", () => {
    if (me.partnerId) blocks.add(me.id + "->" + me.partnerId);
    endRoom(me, "blocked");
  });

  // Tic-tac-toe, synced through the room
  socket.on("game-start", () => {
    const room = rooms.get(me.roomId); if (!room) return;
    room.game = { board: Array(9).fill(""), turn: room.a, x: room.a, o: room.b, winner: null, draw: false };
    for (const pid of [room.a, room.b]) io.to(peers.get(pid).socketId).emit("game", room.game);
  });
  socket.on("game-move", (cell) => {
    const room = rooms.get(me.roomId); if (!room?.game) return;
    const g = room.game;
    if (g.turn !== me.id || g.winner || g.draw || g.board[cell]) return;
    g.board[cell] = g.x === me.id ? "X" : "O";
    const L = [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];
    for (const [a,b,c] of L) if (g.board[a] && g.board[a] === g.board[b] && g.board[a] === g.board[c])
      g.winner = g.board[a] === "X" ? g.x : g.o;
    if (!g.winner && g.board.every((c) => c)) g.draw = true;
    if (!g.winner && !g.draw) g.turn = g.turn === room.a ? room.b : room.a;
    for (const pid of [room.a, room.b]) io.to(peers.get(pid).socketId).emit("game", g);
  });

  socket.on("disconnect", () => {
    endRoom(me, "disconnected");
    peers.delete(me.id);
    for (const m of ["voice", "text"]) waiting[m] = waiting[m].filter((id) => id !== me.id);
    io.emit("stats", { online: peers.size });
  });
});

const PORT = process.env.PORT || 3000;
const HOST = process.env.HOST || "0.0.0.0";
server.listen(PORT, HOST, () => {
  console.log(`\n======================================================`);
  console.log(`  Airyap Server Running!`);
  console.log(`  Local URL:       http://localhost:${PORT}`);
  console.log(`  Network Bind:    http://${HOST}:${PORT}`);
  console.log(`  Health Check:    http://localhost:${PORT}/health`);
  console.log(`  Admin Reports:   http://localhost:${PORT}/admin/reports?key=admin123`);
  console.log(`======================================================\n`);
});
