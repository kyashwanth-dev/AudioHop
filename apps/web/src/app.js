import { AudioRoomClient } from "./client.js";

const byId = (id) => document.getElementById(id);
const status = byId("status");
const roomCode = byId("room-code");
const request = byId("join-request");
const remoteAudio = byId("remote-audio");
const micButton = byId("enable-mic");
const createButton = byId("create-room");
const joinButton = byId("join-room");
const muteButton = byId("mute-mic");
const remoteVolume = byId("remote-volume");
const connectionDetails = byId("connection-details");
let localStream = null;
let client = null;
let microphoneMuted = false;

function showStatus(message) {
  status.textContent = message;
}

function setMicrophoneMuted(muted) {
  for (const track of localStream?.getAudioTracks() ?? []) {
    track.enabled = !muted;
  }
  microphoneMuted = muted;
  muteButton.textContent = muted ? "Unmute microphone" : "Mute microphone";
}

function signalingUrl() {
  const url = new URL("/ws", window.location.href);
  url.protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  return url.href;
}

function readIceServers() {
  const value = byId("ice-servers").value.trim();
  if (!value) return [];
  const servers = JSON.parse(value);
  if (!Array.isArray(servers)) throw new TypeError("ICE servers must be a JSON array.");
  return servers;
}

async function connect() {
  if (client) return client;
  if (!localStream) throw new Error("Enable your microphone before connecting.");
  const deviceName = byId("device-name").value.trim() || "AudioHop device";
  const deviceId = sessionStorage.getItem("audiohop-device-id") || crypto.randomUUID();
  sessionStorage.setItem("audiohop-device-id", deviceId);
  client = new AudioRoomClient({
    signalingUrl: signalingUrl(),
    deviceId,
    deviceName,
    localStream,
    iceServers: readIceServers(),
    onEvent(event) {
      switch (event.type) {
        case "room_created":
          roomCode.textContent = event.roomCode;
          showStatus("Room created. Share the code and approve the joining device.");
          break;
        case "join_requested":
          request.hidden = false;
          byId("request-name").textContent = event.deviceName;
          showStatus(`${event.deviceName} is requesting to join.`);
          break;
        case "join_waiting":
          showStatus("Waiting for the room owner to approve.");
          break;
        case "join_approved":
          showStatus("Approved. Establishing encrypted WebRTC audio connection…");
          break;
        case "join_denied":
          showStatus("The room owner declined the request.");
          break;
        case "peer_ready":
          showStatus(`Connecting to ${event.deviceName}…`);
          break;
        case "remote_stream":
          remoteAudio.srcObject = event.stream;
          showStatus("Remote audio stream received. Press play if playback is blocked.");
          break;
        case "connection_state":
          showStatus(`WebRTC connection: ${event.state}`);
          break;
        case "ice_connection_state":
          showStatus(`Network connection: ${event.state}`);
          break;
        case "connection_failed":
          showStatus("Connection failed. Retrying ICE; reconnect if recovery does not complete.");
          break;
        case "connection_stats":
          connectionDetails.textContent = [
            `Packets received: ${event.packetsReceived}`,
            `Packets lost: ${event.packetsLost}`,
            `Jitter: ${event.jitter.toFixed ? event.jitter.toFixed(3) : event.jitter}s`,
            event.roundTripTime === null ? "RTT: unavailable" : `RTT: ${(event.roundTripTime * 1000).toFixed(1)}ms`,
          ].join(" · ");
          break;
        case "microphone_muted":
          microphoneMuted = event.muted;
          muteButton.textContent = microphoneMuted ? "Unmute microphone" : "Mute microphone";
          break;
        case "peer_disconnected":
          remoteAudio.srcObject = null;
          showStatus("The peer disconnected. The room owner can accept another request.");
          break;
        case "disconnected":
          remoteAudio.srcObject = null;
          showStatus("Signaling disconnected.");
          break;
        case "error":
          showStatus(`Error: ${event.message}`);
          break;
        default:
          break;
      }
    },
  });
  await client.connect();
  return client;
}

micButton.addEventListener("click", async () => {
  try {
    localStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    micButton.disabled = true;
    micButton.textContent = "Microphone enabled";
    muteButton.disabled = false;
    createButton.disabled = false;
    joinButton.disabled = false;
    showStatus("Microphone ready. Create a room or join one.");
  } catch (error) {
    showStatus(`Microphone unavailable: ${error.message}`);
  }
});

muteButton.addEventListener("click", () => {
  try {
    if (client) {
      client.setMicrophoneMuted(!microphoneMuted);
    } else {
      setMicrophoneMuted(!microphoneMuted);
    }
  } catch (error) {
    showStatus(`Microphone control failed: ${error.message}`);
  }
});

remoteVolume.addEventListener("input", () => {
  remoteAudio.volume = Number(remoteVolume.value) / 100;
});

createButton.addEventListener("click", async () => {
  try {
    (await connect()).createRoom();
  } catch (error) {
    showStatus(error.message);
  }
});

joinButton.addEventListener("click", async () => {
  try {
    const code = byId("join-code").value.trim();
    if (!code) throw new Error("Enter a room code.");
    (await connect()).joinRoom(code);
  } catch (error) {
    showStatus(error.message);
  }
});

byId("approve").addEventListener("click", () => {
  client?.approveJoin();
  request.hidden = true;
});

byId("deny").addEventListener("click", () => {
  client?.denyJoin();
  request.hidden = true;
});

byId("disconnect").addEventListener("click", () => {
  if (client) {
    if (microphoneMuted) client.setMicrophoneMuted(false);
    client.disconnect();
  } else if (microphoneMuted) {
    setMicrophoneMuted(false);
  }
  client = null;
  roomCode.textContent = "—";
  request.hidden = true;
  remoteAudio.srcObject = null;
  createButton.disabled = !localStream;
  joinButton.disabled = !localStream;
  showStatus("Disconnected.");
});
