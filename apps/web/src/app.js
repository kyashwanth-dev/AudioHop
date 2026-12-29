import { AudioRoomClient } from "./client.js";

const byId = (id) => document.getElementById(id);
const status = byId("status");
const roomShare = byId("room-share");
const roomCode = byId("room-code");
const request = byId("join-request");
const remoteAudio = byId("remote-audio");
const playbackHint = byId("playback-hint");
const micButton = byId("enable-mic");
const createButton = byId("create-room");
const joinButton = byId("join-room");
const muteButton = byId("mute-mic");
const remoteVolume = byId("remote-volume");
const connectionDetails = byId("connection-details");
const disconnectButton = byId("disconnect");
const hasMicrophoneApi = Boolean(navigator.mediaDevices?.getUserMedia);
let localStream = null;
let client = null;
let microphoneMuted = false;
let roomActionPending = false;
let isJoining = false;
let isHost = false;

function showStatus(message) {
  status.textContent = message;
}

function updateControls() {
  const ready = Boolean(localStream);
  const roomAvailable = ready && !roomActionPending && !isJoining && !isHost;
  micButton.disabled = ready || !hasMicrophoneApi;
  createButton.disabled = !roomAvailable;
  joinButton.disabled = !roomAvailable;
  muteButton.disabled = !ready;
  disconnectButton.disabled = !ready && !client;
}

function makeDeviceId() {
  try {
    const savedId = sessionStorage.getItem("audiohop-device-id");
    if (savedId) return savedId;
    const id = typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : [...crypto.getRandomValues(new Uint8Array(16))]
        .map((byte) => byte.toString(16).padStart(2, "0"))
        .join("");
    sessionStorage.setItem("audiohop-device-id", id);
    return id;
  } catch {
    return typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : [...crypto.getRandomValues(new Uint8Array(16))]
        .map((byte) => byte.toString(16).padStart(2, "0"))
        .join("");
  }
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

function onClientEvent(event) {
  switch (event.type) {
    case "room_created":
      roomActionPending = false;
      isHost = true;
      roomCode.textContent = event.roomCode;
      roomShare.hidden = false;
      showStatus("Room ready. Share the code with your other device.");
      updateControls();
      break;
    case "join_requested":
      request.hidden = false;
      byId("request-name").textContent = event.deviceName;
      showStatus(`${event.deviceName} is asking to join. Allow only someone you trust.`);
      break;
    case "join_waiting":
      roomActionPending = false;
      isJoining = true;
      showStatus("Request sent. Waiting for the room owner to approve.");
      updateControls();
      break;
    case "join_approved":
      showStatus("Request approved. Setting up your private audio connection…");
      break;
    case "join_denied":
      roomActionPending = false;
      isJoining = false;
      showStatus("The room owner declined. You can try another room code.");
      updateControls();
      break;
    case "peer_ready":
      showStatus(`Connecting to ${event.deviceName}…`);
      break;
    case "remote_stream":
      remoteAudio.srcObject = event.stream;
      try {
        const playback = remoteAudio.play();
        if (playback?.then) {
          playback.then(() => {
            playbackHint.hidden = true;
          }).catch(() => {
            playbackHint.hidden = false;
          });
        } else {
          playbackHint.hidden = true;
        }
      } catch {
        playbackHint.hidden = false;
      }
      showStatus("Connected. Your remote audio is ready.");
      break;
    case "connection_state":
      if (event.state === "connected") showStatus("Connected. Your audio is flowing peer-to-peer.");
      else if (event.state === "failed") showStatus("Connection failed. Check your network or ICE/TURN settings, then reconnect.");
      else showStatus(`WebRTC connection: ${event.state}.`);
      break;
    case "ice_connection_state":
      if (event.state === "failed") showStatus("Network path failed. Trying to recover; check your ICE/TURN settings if it doesn’t reconnect.");
      break;
    case "connection_failed":
      showStatus("Connection failed. Check your network or ICE/TURN settings, then reconnect.");
      break;
    case "connection_stats":
      connectionDetails.textContent = [
        `Audio packets received: ${event.packetsReceived}`,
        `Packets lost: ${event.packetsLost}`,
        `Jitter: ${event.jitter.toFixed ? event.jitter.toFixed(3) : event.jitter}s`,
        event.roundTripTime === null ? "Round-trip time: unavailable" : `Round-trip time: ${(event.roundTripTime * 1000).toFixed(1)} ms`,
      ].join(" · ");
      break;
    case "stats_error":
      connectionDetails.textContent = `Live statistics unavailable: ${event.message}`;
      break;
    case "microphone_muted":
      microphoneMuted = event.muted;
      muteButton.textContent = microphoneMuted ? "Unmute microphone" : "Mute microphone";
      showStatus(microphoneMuted ? "Microphone muted. Remote audio is still playing." : "Microphone on.");
      break;
    case "peer_disconnected":
      remoteAudio.pause();
      remoteAudio.srcObject = null;
      playbackHint.hidden = true;
      if (isHost) {
        showStatus("The other device left. Your room is still open for another request.");
      } else {
        roomActionPending = false;
        isJoining = false;
        roomCode.textContent = "—";
        roomShare.hidden = true;
        showStatus("The room owner left. You can join another room.");
        updateControls();
      }
      break;
    case "disconnected":
      client = null;
      roomActionPending = false;
      isJoining = false;
      isHost = false;
      remoteAudio.pause();
      remoteAudio.srcObject = null;
      playbackHint.hidden = true;
      roomCode.textContent = "—";
      roomShare.hidden = true;
      request.hidden = true;
      updateControls();
      showStatus("Signaling disconnected. Check your connection, then try again.");
      break;
    case "error":
      if (roomActionPending) {
        roomActionPending = false;
        isJoining = false;
        updateControls();
      }
      showStatus(`AudioHop: ${event.message}`);
      break;
    default:
      break;
  }
}

async function connect() {
  if (!localStream) throw new Error("Enable your microphone before connecting.");
  if (!client) {
    const deviceName = byId("device-name").value.trim() || "AudioHop device";
    client = new AudioRoomClient({
      signalingUrl: signalingUrl(),
      deviceId: makeDeviceId(),
      deviceName,
      localStream,
      iceServers: readIceServers(),
      onEvent: onClientEvent,
    });
  }
  const activeClient = client;
  try {
    await activeClient.connect();
    return activeClient;
  } catch (error) {
    activeClient.disconnect();
    if (client === activeClient) client = null;
    updateControls();
    throw error;
  }
}

async function enableMicrophone() {
  if (!navigator.mediaDevices?.getUserMedia) {
    showStatus("This browser cannot access a microphone. Try a current browser over HTTPS.");
    return;
  }
  micButton.disabled = true;
  showStatus("Waiting for microphone permission…");
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
      video: false,
    });
    localStream = stream;
    for (const track of stream.getAudioTracks()) {
      track.addEventListener("ended", () => {
        if (localStream !== stream) return;
        localStream = null;
        client?.disconnect();
        client = null;
        for (const activeTrack of stream.getTracks()) activeTrack.stop();
        microphoneMuted = false;
        roomActionPending = false;
        isJoining = false;
        isHost = false;
        muteButton.textContent = "Mute microphone";
        micButton.textContent = "Enable microphone";
        roomCode.textContent = "—";
        roomShare.hidden = true;
        request.hidden = true;
        remoteAudio.pause();
        remoteAudio.srcObject = null;
        playbackHint.hidden = true;
        showStatus("Microphone access ended. Enable it again to continue.");
        updateControls();
      });
    }
    updateControls();
    micButton.textContent = "Microphone enabled";
    showStatus("Microphone ready. Create a room or join with a code.");
  } catch (error) {
    updateControls();
    showStatus(`Microphone unavailable: ${error.message}. Check browser permissions and try again.`);
  }
}

micButton.addEventListener("click", enableMicrophone);

muteButton.addEventListener("click", () => {
  try {
    if (client) {
      client.setMicrophoneMuted(!microphoneMuted);
    } else {
      for (const track of localStream?.getAudioTracks() ?? []) {
        track.enabled = microphoneMuted;
      }
      microphoneMuted = !microphoneMuted;
      muteButton.textContent = microphoneMuted ? "Unmute microphone" : "Mute microphone";
      showStatus(microphoneMuted ? "Microphone muted." : "Microphone on.");
    }
  } catch (error) {
    showStatus(`Microphone control failed: ${error.message}`);
  }
});

createButton.addEventListener("click", async () => {
  roomActionPending = true;
  isJoining = false;
  updateControls();
  showStatus("Connecting to AudioHop…");
  try {
    (await connect()).createRoom();
  } catch (error) {
    roomActionPending = false;
    isJoining = false;
    updateControls();
    showStatus(error.message);
  }
});

byId("join-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const code = byId("join-code").value.replace(/[\s-]/g, "").toUpperCase();
  if (!/^[A-HJ-NP-Z2-9]{10}$/.test(code)) {
    showStatus("Enter the 10-character room code shared by the room owner.");
    return;
  }
  roomActionPending = true;
  isJoining = true;
  updateControls();
  showStatus("Connecting to AudioHop…");
  try {
    (await connect()).joinRoom(code);
  } catch (error) {
    roomActionPending = false;
    isJoining = false;
    updateControls();
    showStatus(error.message);
  }
});

byId("approve").addEventListener("click", () => {
  try {
    client?.approveJoin();
    request.hidden = true;
    showStatus("Request approved. Connecting the devices…");
  } catch (error) {
    showStatus(`Could not approve the request: ${error.message}`);
  }
});

byId("deny").addEventListener("click", () => {
  try {
    client?.denyJoin();
    request.hidden = true;
    showStatus("Join request declined.");
  } catch (error) {
    showStatus(`Could not decline the request: ${error.message}`);
  }
});

byId("share-room").addEventListener("click", async () => {
  const code = roomCode.textContent;
  const message = `Join my AudioHop room with code ${code}`;
  try {
    if (navigator.share) {
      await navigator.share({ title: "Join my AudioHop room", text: message, url: window.location.href });
      showStatus("Room invitation shared.");
    } else if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(`${message} — ${window.location.href}`);
      showStatus("Room invitation copied to your clipboard.");
    } else {
      throw new Error("Sharing is unavailable in this browser. Copy the room code above.");
    }
  } catch (error) {
    if (error.name !== "AbortError") showStatus(`Could not share the invitation: ${error.message}`);
  }
});

remoteVolume.addEventListener("input", () => {
  remoteAudio.volume = Number(remoteVolume.value) / 100;
});

remoteAudio.addEventListener("playing", () => {
  playbackHint.hidden = true;
});

disconnectButton.addEventListener("click", () => {
  const stream = localStream;
  localStream = null;
  if (client) client.disconnect();
  client = null;
  for (const track of stream?.getTracks() ?? []) track.stop();
  microphoneMuted = false;
  roomActionPending = false;
  isJoining = false;
  isHost = false;
  muteButton.textContent = "Mute microphone";
  micButton.textContent = "Enable microphone";
  roomCode.textContent = "—";
  roomShare.hidden = true;
  request.hidden = true;
  remoteAudio.pause();
  remoteAudio.srcObject = null;
  playbackHint.hidden = true;
  connectionDetails.textContent = "Live network statistics appear when audio is connected.";
  updateControls();
  showStatus("You left the room. Your microphone is off.");
});

if (!hasMicrophoneApi) {
  micButton.disabled = true;
  showStatus("Microphone access needs a current browser and a secure HTTPS or localhost connection.");
}
remoteAudio.volume = Number(remoteVolume.value) / 100;
updateControls();
