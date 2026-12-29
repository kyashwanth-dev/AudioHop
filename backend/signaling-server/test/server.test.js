import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { WebSocket } from "ws";
import { createSignalingServer } from "../src/server.js";

let server;
let endpoint;

before(async () => {
  server = createSignalingServer({ host: "127.0.0.1", port: 0 });
  const address = await server.listen();
  endpoint = `ws://127.0.0.1:${address.port}/ws`;
});

after(async () => {
  await server.close();
});

function connect() {
  const socket = new WebSocket(endpoint);
  const messages = [];
  socket.on("message", (message) => messages.push(JSON.parse(message.toString())));
  return new Promise((resolve, reject) => {
    socket.once("open", () => resolve({ socket, messages }));
    socket.once("error", reject);
  });
}

async function receive(messages, type) {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const message = messages.find((candidate) => candidate.type === type);
    if (message) return message;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.fail(`Timed out waiting for ${type}; received ${JSON.stringify(messages)}`);
}

function send(socket, message) {
  socket.send(JSON.stringify(message));
}

test("creates a room, requires approval, then relays signaling only between peers", async () => {
  const host = await connect();
  const guest = await connect();

  send(host.socket, {
    type: "create_room",
    deviceId: "desktop-1",
    deviceName: "Desktop",
  });
  const created = await receive(host.messages, "room_created");
  assert.match(created.roomCode, /^[A-HJ-NP-Z2-9]{10}$/);
  assert.ok(Date.parse(created.expiresAt) > Date.now());

  send(guest.socket, {
    type: "join_room",
    roomCode: created.roomCode.toLowerCase(),
    deviceId: "phone-1",
    deviceName: "Phone",
  });
  await receive(guest.messages, "join_waiting");
  await receive(host.messages, "join_requested");
  assert.equal(guest.messages.some(({ type }) => type === "peer_ready"), false);

  send(host.socket, { type: "approve_join" });
  await receive(host.messages, "peer_ready");
  await receive(guest.messages, "join_approved");
  await receive(guest.messages, "peer_ready");

  const offer = { type: "offer", sdp: "test-sdp" };
  send(guest.socket, { type: "signal", signalType: "offer", data: offer });
  assert.deepEqual((await receive(host.messages, "signal")).data, offer);

  host.socket.close();
  guest.socket.close();
});

test("rejects signaling before peer approval", async () => {
  const host = await connect();
  send(host.socket, { type: "signal", signalType: "offer", data: {} });
  assert.equal((await receive(host.messages, "error")).code, "not_connected");
  host.socket.close();
});

test("releases a pending joiner when the room owner leaves", async () => {
  const host = await connect();
  const guest = await connect();
  send(host.socket, {
    type: "create_room",
    deviceId: "desktop-2",
    deviceName: "Desktop",
  });
  const { roomCode } = await receive(host.messages, "room_created");
  send(guest.socket, {
    type: "join_room",
    roomCode,
    deviceId: "phone-2",
    deviceName: "Phone",
  });
  await receive(guest.messages, "join_waiting");
  host.socket.close();
  await receive(guest.messages, "join_denied");

  send(guest.socket, {
    type: "create_room",
    deviceId: "phone-2",
    deviceName: "Phone",
  });
  assert.equal((await receive(guest.messages, "room_created")).roomCode.length, 10);
  guest.socket.close();
});

test("serves a health check", async () => {
  const address = server.httpServer.address();
  const response = await fetch(`http://127.0.0.1:${address.port}/health`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: "ok" });
});

test("serves only the browser client assets from the HTTP server", async () => {
  const address = server.httpServer.address();
  const root = `http://127.0.0.1:${address.port}`;
  const page = await fetch(root);
  assert.equal(page.status, 200);
  assert.match(page.headers.get("content-security-policy"), /frame-ancestors 'none'/);
  assert.match(await page.text(), /Enable microphone/);
  const favicon = await fetch(`${root}/favicon.svg`);
  assert.equal(favicon.status, 200);
  assert.match(favicon.headers.get("content-type"), /image\/svg\+xml/);
  assert.match(await (await fetch(`${root}/client.js`)).text(), /class AudioRoomClient/);
  assert.equal((await fetch(`${root}/server.js`)).status, 404);
});
