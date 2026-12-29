import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { WebSocket, WebSocketServer } from "ws";
import { SIGNAL_TYPES } from "../../../packages/protocol/src/index.js";

const ROOM_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const MAX_MESSAGE_BYTES = 64 * 1024;
const MAX_MESSAGES_PER_MINUTE = 60;
const ROOM_TTL_MS = 15 * 60 * 1000;
const WEB_ROOT = new URL("../../../apps/web/", import.meta.url);
const WEB_FILES = new Map([
  ["/", ["index.html", "text/html; charset=utf-8"]],
  ["/index.html", ["index.html", "text/html; charset=utf-8"]],
  ["/app.js", ["src/app.js", "text/javascript; charset=utf-8"]],
  ["/client.js", ["src/client.js", "text/javascript; charset=utf-8"]],
  ["/styles.css", ["styles.css", "text/css; charset=utf-8"]],
  ["/favicon.svg", ["favicon.svg", "image/svg+xml"]],
]);

function createRoomCode() {
  const bytes = randomBytes(10);
  return [...bytes]
    .map((byte) => ROOM_CODE_ALPHABET[byte & 31])
    .join("");
}

function send(socket, message) {
  if (socket.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify(message));
  }
}

function error(socket, code, message) {
  send(socket, { type: "error", code, message });
}

function validName(value) {
  return typeof value === "string" && value.trim().length > 0 && value.length <= 80;
}

function validDeviceId(value) {
  return typeof value === "string" && value.length > 0 && value.length <= 128;
}

export function createSignalingServer({
  host = process.env.HOST ?? "127.0.0.1",
  port = Number(process.env.PORT ?? 8080),
  roomTtlMs = ROOM_TTL_MS,
  maxMessagesPerMinute = MAX_MESSAGES_PER_MINUTE,
  now = Date.now,
  roomCodeGenerator = createRoomCode,
} = {}) {
  const rooms = new Map();
  const httpServer = createServer(async (request, response) => {
    if (request.method === "GET" && request.url === "/health") {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ status: "ok" }));
      return;
    }

    const asset = WEB_FILES.get(request.url);
    if (request.method === "GET" && asset) {
      try {
        const content = await readFile(new URL(asset[0], WEB_ROOT));
        response.writeHead(200, {
          "content-type": asset[1],
          "x-content-type-options": "nosniff",
          "content-security-policy": "default-src 'self'; connect-src 'self' ws: wss:; media-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'",
        });
        response.end(content);
      } catch {
        response.writeHead(500);
        response.end("Client assets unavailable.");
      }
      return;
    }

    response.writeHead(404);
    response.end();
  });
  const webSocketServer = new WebSocketServer({
    server: httpServer,
    path: "/ws",
    maxPayload: MAX_MESSAGE_BYTES,
  });

  function removePeer(socket, { notify = true } = {}) {
    const state = socket.state;
    if (!state?.roomCode) return;

    const room = rooms.get(state.roomCode);
    const role = state.role;
    state.roomCode = null;
    state.role = null;
    if (!room) return;

    if (role === "host" || room.host === socket) {
      if (room.guest) {
        if (notify) send(room.guest, { type: "peer_disconnected" });
        room.guest.state.roomCode = null;
        room.guest.state.role = null;
      }
      if (room.pending) {
        if (notify) send(room.pending, { type: "join_denied" });
        room.pending.state.roomCode = null;
        room.pending.state.role = null;
      }
      rooms.delete(room.code);
    } else if (room.guest === socket) {
      room.guest = null;
      if (notify) send(room.host, { type: "peer_disconnected" });
    } else if (room.pending === socket) {
      room.pending = null;
    }
  }

  function onMessage(socket, raw) {
    const state = socket.state;
    const timestamp = now();
    state.messageTimes = state.messageTimes.filter(
      (messageTime) => timestamp - messageTime < 60_000,
    );
    if (state.messageTimes.length >= maxMessagesPerMinute) {
      error(socket, "rate_limited", "Too many messages; try again shortly.");
      return;
    }
    state.messageTimes.push(timestamp);

    let message;
    try {
      message = JSON.parse(raw.toString());
    } catch {
      error(socket, "invalid_message", "Message must be valid JSON.");
      return;
    }
    if (!message || typeof message !== "object" || Array.isArray(message)) {
      error(socket, "invalid_message", "Message must be a JSON object.");
      return;
    }

    switch (message.type) {
      case "create_room": {
        if (state.roomCode) {
          error(socket, "already_in_room", "Leave the current room first.");
          return;
        }
        if (!validDeviceId(message.deviceId) || !validName(message.deviceName)) {
          error(socket, "invalid_device", "A device ID and name are required.");
          return;
        }
        let code;
        for (let attempt = 0; attempt < 5; attempt += 1) {
          const candidate = roomCodeGenerator();
          if (!rooms.has(candidate)) {
            code = candidate;
            break;
          }
        }
        if (!code) {
          error(socket, "room_unavailable", "Could not allocate a room.");
          return;
        }
        const room = {
          code,
          host: socket,
          hostDevice: {
            deviceId: message.deviceId,
            deviceName: message.deviceName.trim(),
          },
          guest: null,
          pending: null,
          expiresAt: timestamp + roomTtlMs,
        };
        rooms.set(code, room);
        state.roomCode = code;
        state.role = "host";
        send(socket, {
          type: "room_created",
          roomCode: code,
          expiresAt: new Date(room.expiresAt).toISOString(),
        });
        return;
      }

      case "join_room": {
        const code = typeof message.roomCode === "string"
          ? message.roomCode.trim().toUpperCase()
          : "";
        const room = rooms.get(code);
        if (state.roomCode) {
          error(socket, "already_in_room", "Leave the current room first.");
        } else if (!validDeviceId(message.deviceId) || !validName(message.deviceName)) {
          error(socket, "invalid_device", "A device ID and name are required.");
        } else if (!room || timestamp >= room.expiresAt) {
          if (room && timestamp >= room.expiresAt) rooms.delete(code);
          error(socket, "room_not_found", "Room does not exist or has expired.");
        } else if (room.guest || room.pending) {
          error(socket, "room_full", "Room already has a joining device.");
        } else {
          room.pending = socket;
          room.pendingDevice = {
            deviceId: message.deviceId,
            deviceName: message.deviceName.trim(),
          };
          state.roomCode = code;
          state.role = "pending";
          send(socket, { type: "join_waiting" });
          send(room.host, {
            type: "join_requested",
            ...room.pendingDevice,
          });
        }
        return;
      }

      case "approve_join":
      case "deny_join": {
        const room = rooms.get(state.roomCode);
        if (state.role !== "host" || !room || !room.pending) {
          error(socket, "no_join_request", "There is no pending join request.");
          return;
        }
        const guest = room.pending;
        if (message.type === "deny_join") {
          room.pending = null;
          room.pendingDevice = null;
          guest.state.roomCode = null;
          guest.state.role = null;
          send(guest, { type: "join_denied" });
          return;
        }
        room.guest = guest;
        room.pending = null;
        guest.state.role = "guest";
        send(guest, { type: "join_approved" });
        send(room.host, { type: "peer_ready", ...room.pendingDevice });
        send(guest, { type: "peer_ready", ...room.hostDevice });
        return;
      }

      case "signal": {
        const room = rooms.get(state.roomCode);
        if (!room || (state.role !== "host" && state.role !== "guest")) {
          error(socket, "not_connected", "An approved peer is required to signal.");
          return;
        }
        if (!SIGNAL_TYPES.includes(message.signalType) || !("data" in message)) {
          error(socket, "invalid_signal", "Unsupported or incomplete signaling message.");
          return;
        }
        const peer = state.role === "host" ? room.guest : room.host;
        if (!peer) {
          error(socket, "peer_unavailable", "The other device is not connected.");
          return;
        }
        send(peer, {
          type: "signal",
          signalType: message.signalType,
          data: message.data,
        });
        return;
      }

      case "leave_room":
        removePeer(socket);
        return;

      default:
        error(socket, "unknown_message", "Unsupported message type.");
    }
  }

  webSocketServer.on("connection", (socket) => {
    socket.state = { roomCode: null, role: null, messageTimes: [] };
    socket.on("message", (raw) => onMessage(socket, raw));
    socket.on("close", () => removePeer(socket));
    socket.on("error", () => removePeer(socket, { notify: false }));
  });

  const expiryTimer = setInterval(() => {
    const timestamp = now();
    for (const [code, room] of rooms) {
      if (timestamp >= room.expiresAt && !room.guest) {
        if (room.pending) {
          send(room.pending, { type: "join_denied" });
          room.pending.state.roomCode = null;
          room.pending.state.role = null;
        }
        rooms.delete(code);
        send(room.host, { type: "error", code: "room_expired", message: "Room has expired." });
        room.host.state.roomCode = null;
        room.host.state.role = null;
      }
    }
  }, Math.min(roomTtlMs, 30_000));
  expiryTimer.unref();

  return {
    httpServer,
    rooms,
    async listen() {
      await new Promise((resolve, reject) => {
        httpServer.once("error", reject);
        httpServer.listen(port, host, resolve);
      });
      return httpServer.address();
    },
    async close() {
      clearInterval(expiryTimer);
      for (const socket of webSocketServer.clients) socket.terminate();
      await new Promise((resolve) => webSocketServer.close(resolve));
      if (httpServer.listening) {
        await new Promise((resolve, reject) => {
          httpServer.close((err) => (err ? reject(err) : resolve()));
        });
      }
    },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const server = createSignalingServer();
  server.listen().then(({ address, port }) => {
    console.log(`AudioHop signaling listening on ${address}:${port}`);
  });
}
