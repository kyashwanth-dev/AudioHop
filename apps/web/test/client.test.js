import assert from "node:assert/strict";
import { test } from "node:test";
import { AudioRoomClient } from "../src/client.js";

class FakeSocket {
  static OPEN = 1;

  constructor() {
    this.readyState = 0;
    this.listeners = new Map();
    this.sent = [];
    queueMicrotask(() => {
      this.readyState = FakeSocket.OPEN;
      this.dispatch("open", {});
    });
  }

  addEventListener(type, listener) {
    const listeners = this.listeners.get(type) ?? [];
    listeners.push(listener);
    this.listeners.set(type, listeners);
  }

  removeEventListener(type, listener) {
    this.listeners.set(
      type,
      (this.listeners.get(type) ?? []).filter((registered) => registered !== listener),
    );
  }

  dispatch(type, event) {
    for (const listener of this.listeners.get(type) ?? []) listener(event);
  }

  send(message) {
    this.sent.push(JSON.parse(message));
  }

  close() {
    this.readyState = 3;
    this.dispatch("close", {});
  }
}

class FakePeerConnection {
  static instances = [];

  constructor(configuration) {
    this.configuration = configuration;
    this.listeners = new Map();
    this.addedTracks = [];
    this.addedCandidates = [];
    this.localDescription = null;
    this.remoteDescription = null;
    this.connectionState = "new";
    FakePeerConnection.instances.push(this);
  }

  addEventListener(type, listener) {
    const listeners = this.listeners.get(type) ?? [];
    listeners.push(listener);
    this.listeners.set(type, listeners);
  }

  dispatch(type, event) {
    for (const listener of this.listeners.get(type) ?? []) listener(event);
  }

  addTrack(track, stream) {
    this.addedTracks.push({ track, stream });
  }

  async createOffer() {
    return { type: "offer", sdp: "offer-sdp" };
  }

  async createAnswer() {
    return { type: "answer", sdp: "answer-sdp" };
  }

  async setLocalDescription(description) {
    this.localDescription = description;
  }

  async setRemoteDescription(description) {
    this.remoteDescription = description;
  }

  async addIceCandidate(candidate) {
    this.addedCandidates.push(candidate);
  }

  close() {}
}

function createClient(isHost) {
  const events = [];
  const client = new AudioRoomClient({
    signalingUrl: "wss://audio.example.test/ws",
    deviceId: isHost ? "host" : "guest",
    deviceName: isHost ? "Host" : "Guest",
    localStream: {
      getAudioTracks: () => [{ id: `${isHost ? "host" : "guest"}-mic` }],
    },
    iceServers: [{ urls: "stun:stun.example.test:3478" }],
    WebSocketImpl: FakeSocket,
    PeerConnectionImpl: FakePeerConnection,
    onEvent: (event) => events.push(event),
  });
  return { client, events };
}

test("exchanges WebRTC offer/answer and applies early ICE candidates", async () => {
  FakePeerConnection.instances = [];
  const { client: host } = createClient(true);
  const { client: guest } = createClient(false);
  await Promise.all([host.connect(), guest.connect()]);
  host.createRoom();
  guest.joinRoom("ABCD2345EF");

  await host.handleMessage({ type: "peer_ready", deviceName: "Guest" });
  const hostPeer = FakePeerConnection.instances[0];
  assert.deepEqual(hostPeer.configuration.iceServers, [
    { urls: "stun:stun.example.test:3478" },
  ]);
  assert.equal(hostPeer.addedTracks.length, 1);
  assert.deepEqual(host.socket.sent.at(-1), {
    type: "signal",
    signalType: "offer",
    data: { type: "offer", sdp: "offer-sdp" },
  });

  await guest.handleMessage({ type: "peer_ready", deviceName: "Host" });
  const guestPeer = FakePeerConnection.instances[1];
  const candidate = { candidate: "candidate:1", sdpMid: "0", sdpMLineIndex: 0 };
  await guest.handleSignal({ signalType: "ice_candidate", data: candidate });
  assert.equal(guestPeer.addedCandidates.length, 0);

  await guest.handleSignal({
    signalType: "offer",
    data: { type: "offer", sdp: "offer-sdp" },
  });
  assert.deepEqual(guestPeer.addedCandidates, [candidate]);
  assert.deepEqual(guest.socket.sent.at(-1), {
    type: "signal",
    signalType: "answer",
    data: { type: "answer", sdp: "answer-sdp" },
  });

  await host.handleSignal({
    signalType: "answer",
    data: { type: "answer", sdp: "answer-sdp" },
  });
  assert.deepEqual(hostPeer.remoteDescription, { type: "answer", sdp: "answer-sdp" });
});

test("mutes and unmutes every local microphone track independently", async () => {
  const events = [];
  const tracks = [{ enabled: true }, { enabled: true }];
  const client = new AudioRoomClient({
    signalingUrl: "wss://audio.example.test/ws",
    deviceId: "host",
    deviceName: "Host",
    localStream: { getAudioTracks: () => tracks },
    WebSocketImpl: FakeSocket,
    PeerConnectionImpl: FakePeerConnection,
    onEvent: (event) => events.push(event),
  });

  client.setMicrophoneMuted(true);
  assert.deepEqual(tracks.map((track) => track.enabled), [false, false]);
  client.setMicrophoneMuted(false);
  assert.deepEqual(tracks.map((track) => track.enabled), [true, true]);
  assert.throws(() => client.setMicrophoneMuted("yes"), {
    name: "TypeError",
  });
  assert.equal(events.at(-1).muted, false);
});

test("sends speaker audio without including it in microphone mute controls", async () => {
  FakePeerConnection.instances = [];
  const microphoneTrack = { kind: "audio", enabled: true };
  const speakerTrack = { kind: "audio", enabled: true };
  const localTracks = [microphoneTrack, speakerTrack];
  const microphoneTracks = [microphoneTrack];
  const stream = {
    getAudioTracks: () => localTracks,
    getTracks: () => localTracks,
  };
  const microphoneStream = {
    getAudioTracks: () => microphoneTracks,
    getTracks: () => microphoneTracks,
    addTrack: (track) => microphoneTracks.push(track),
  };
  const client = new AudioRoomClient({
    signalingUrl: "wss://audio.example.test/ws",
    deviceId: "host",
    deviceName: "Host",
    localStream: stream,
    microphoneStream,
    WebSocketImpl: FakeSocket,
    PeerConnectionImpl: FakePeerConnection,
  });

  await client.connect();
  await client.handleMessage({ type: "peer_ready", deviceName: "Guest" });
  client.setMicrophoneMuted(true);

  assert.deepEqual(FakePeerConnection.instances[0].addedTracks.map(({ track }) => track), [
    microphoneTrack,
    speakerTrack,
  ]);
  assert.equal(microphoneTrack.enabled, false);
  assert.equal(speakerTrack.enabled, true);
  client.disconnect();
});

test("reconnects after the signaling socket closes", async () => {
  const { client, events } = createClient(false);
  await client.connect();
  const firstSocket = client.socket;

  firstSocket.close();

  assert.equal(client.socket, null);
  assert.equal(events.at(-1).type, "disconnected");
  await client.connect();
  assert.notEqual(client.socket, firstSocket);
  client.disconnect();
});

test("rejects a signaling connection that closes before opening", async () => {
  const { client } = createClient(false);
  const connection = client.connect();
  client.socket.close();

  await assert.rejects(connection, /closed before it was ready/);
  client.disconnect();
});
