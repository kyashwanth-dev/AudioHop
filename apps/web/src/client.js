export class AudioRoomClient {
  constructor({
    signalingUrl,
    deviceId,
    deviceName,
    localStream,
    microphoneStream = localStream,
    iceServers = [],
    WebSocketImpl = globalThis.WebSocket,
    PeerConnectionImpl = globalThis.RTCPeerConnection,
    onEvent = () => {},
  }) {
    if (!signalingUrl || !deviceId || !deviceName || !localStream) {
      throw new TypeError("Signaling URL, device identity, and local audio stream are required.");
    }
    if (!WebSocketImpl || !PeerConnectionImpl) {
      throw new Error("This browser does not support WebSocket and WebRTC.");
    }
    this.signalingUrl = signalingUrl;
    this.deviceId = deviceId;
    this.deviceName = deviceName;
    this.localStream = localStream;
    this.microphoneStream = microphoneStream;
    this.iceServers = iceServers;
    this.WebSocketImpl = WebSocketImpl;
    this.PeerConnectionImpl = PeerConnectionImpl;
    this.onEvent = onEvent;
    this.socket = null;
    this.connectPromise = null;
    this.peerConnection = null;
    this.isHost = false;
    this.pendingCandidates = [];
    this.closed = false;
    this.statsTimer = null;
  }

  connect() {
    if (this.socket?.readyState === 1) return Promise.resolve();
    if (this.connectPromise) return this.connectPromise;
    this.closed = false;
    const socket = new this.WebSocketImpl(this.signalingUrl);
    this.socket = socket;
    socket.addEventListener("message", (event) => {
      let message;
      try {
        message = JSON.parse(event.data);
      } catch {
        this.emit("error", { message: "Signaling server sent invalid JSON." });
        return;
      }
      this.handleMessage(message).catch((error) => {
        this.emit("error", { message: error.message });
      });
    });
    let opened = socket.readyState === 1;
    let rejectConnection = () => {};
    socket.addEventListener("close", () => {
      if (!opened) {
        this.connectPromise = null;
        rejectConnection(new Error("Signaling connection closed before it was ready."));
      }
      if (this.socket === socket) this.socket = null;
      if (!this.closed) {
        this.closePeerConnection();
        this.emit("disconnected", { reason: "signaling_closed" });
      }
    });
    socket.addEventListener("error", () => {
      this.emit("error", { message: "Could not connect to the signaling server." });
      if (!opened) {
        this.connectPromise = null;
        rejectConnection(new Error("Could not connect to the signaling server."));
      }
    });
    this.connectPromise = new Promise((resolve, reject) => {
      let settled = false;
      rejectConnection = (error) => {
        if (settled) return;
        settled = true;
        reject(error);
      };
      const onOpen = () => {
        opened = true;
        settled = true;
        this.connectPromise = null;
        resolve();
      };
      if (opened) {
        onOpen();
      } else {
        socket.addEventListener("open", onOpen, { once: true });
      }
    });
    return this.connectPromise;
  }

  createRoom() {
    this.isHost = true;
    this.send({ type: "create_room", deviceId: this.deviceId, deviceName: this.deviceName });
  }

  joinRoom(roomCode) {
    this.isHost = false;
    this.send({
      type: "join_room",
      roomCode,
      deviceId: this.deviceId,
      deviceName: this.deviceName,
    });
  }

  approveJoin() {
    this.send({ type: "approve_join" });
  }

  denyJoin() {
    this.send({ type: "deny_join" });
  }

  send(message) {
    if (!this.socket || this.socket.readyState !== 1) {
      throw new Error("Signaling connection is not open.");
    }
    this.socket.send(JSON.stringify(message));
  }

  emit(type, detail = {}) {
    this.onEvent({ type, ...detail });
  }

  async handleMessage(message) {
    switch (message.type) {
      case "room_created":
        this.emit("room_created", message);
        break;
      case "join_requested":
        this.emit("join_requested", message);
        break;
      case "join_waiting":
        this.emit("join_waiting");
        break;
      case "join_approved":
        this.emit("join_approved");
        break;
      case "join_denied":
        this.emit("join_denied");
        break;
      case "peer_ready":
        this.emit("peer_ready", message);
        await this.startPeerConnection();
        break;
      case "signal":
        await this.handleSignal(message);
        break;
      case "peer_disconnected":
        this.closePeerConnection();
        this.emit("peer_disconnected");
        break;
      case "error":
        this.emit("error", message);
        break;
      default:
        this.emit("error", { message: "Signaling server sent an unknown message." });
    }
  }

  async startPeerConnection() {
    this.closePeerConnection();
    const peer = new this.PeerConnectionImpl({ iceServers: this.iceServers });
    this.peerConnection = peer;
    this.pendingCandidates = [];
    peer.addEventListener("icecandidate", ({ candidate }) => {
      if (candidate) {
        this.send({
          type: "signal",
          signalType: "ice_candidate",
          data: typeof candidate.toJSON === "function" ? candidate.toJSON() : candidate,
        });
      }
    });
    peer.addEventListener("track", ({ streams }) => {
      this.emit("remote_stream", { stream: streams[0] });
    });
    peer.addEventListener("connectionstatechange", () => {
      this.emit("connection_state", { state: peer.connectionState });
      if (peer.connectionState === "failed") {
        this.emit("connection_failed", { state: peer.connectionState });
      }
    });
    peer.addEventListener("iceconnectionstatechange", () => {
      this.emit("ice_connection_state", { state: peer.iceConnectionState });
      if (peer.iceConnectionState === "failed" && typeof peer.restartIce === "function") {
        peer.restartIce();
      }
    });
    this.startStats(peer);
    for (const track of this.localStream.getAudioTracks()) {
      peer.addTrack(track, this.localStream);
    }
    if (this.isHost) {
      const offer = await peer.createOffer();
      await peer.setLocalDescription(offer);
      this.send({
        type: "signal",
        signalType: "offer",
        data: this.serializeDescription(peer.localDescription),
      });
    }
  }

  async handleSignal({ signalType, data }) {
    if (!this.peerConnection) {
      this.emit("error", { message: "Received signaling before peer setup." });
      return;
    }
    const peer = this.peerConnection;
    if (signalType === "ice_candidate") {
      if (!peer.remoteDescription) {
        this.pendingCandidates.push(data);
      } else {
        await peer.addIceCandidate(data);
      }
      return;
    }
    if (signalType === "offer" && !this.isHost) {
      await peer.setRemoteDescription(data);
      await this.flushPendingCandidates(peer);
      const answer = await peer.createAnswer();
      await peer.setLocalDescription(answer);
      this.send({
        type: "signal",
        signalType: "answer",
        data: this.serializeDescription(peer.localDescription),
      });
      return;
    }
    if (signalType === "answer" && this.isHost) {
      await peer.setRemoteDescription(data);
      await this.flushPendingCandidates(peer);
      return;
    }
    this.emit("error", { message: "Unexpected WebRTC signaling message." });
  }

  async flushPendingCandidates(peer) {
    const candidates = this.pendingCandidates;
    this.pendingCandidates = [];
    for (const candidate of candidates) {
      await peer.addIceCandidate(candidate);
    }
  }

  startStats(peer) {
    if (typeof peer.getStats !== "function") return;
    this.stopStats();
    this.statsTimer = setInterval(async () => {
      try {
        const report = await peer.getStats();
        let packetsReceived = 0;
        let packetsLost = 0;
        let jitter = 0;
        let roundTripTime = null;
        for (const value of report.values ? report.values() : []) {
          if (value.type === "inbound-rtp" && value.kind === "audio") {
            packetsReceived = value.packetsReceived ?? packetsReceived;
            packetsLost = value.packetsLost ?? packetsLost;
            jitter = value.jitter ?? jitter;
          }
          if (value.type === "candidate-pair" && value.state === "succeeded") {
            roundTripTime = value.currentRoundTripTime ?? roundTripTime;
          }
        }
        this.emit("connection_stats", {
          packetsReceived,
          packetsLost,
          jitter,
          roundTripTime,
        });
      } catch (error) {
        this.emit("stats_error", { message: error.message });
      }
    }, 2000);
  }

  stopStats() {
    if (this.statsTimer) {
      clearInterval(this.statsTimer);
      this.statsTimer = null;
    }
  }

  serializeDescription(description) {
    if (typeof description.toJSON === "function") return description.toJSON();
    return { type: description.type, sdp: description.sdp };
  }

  setMicrophoneMuted(muted) {
    if (typeof muted !== "boolean") {
      throw new TypeError("Microphone muted state must be a boolean.");
    }
    for (const track of this.microphoneStream?.getAudioTracks() ?? []) {
      track.enabled = !muted;
    }
    this.emit("microphone_muted", { muted });
  }

  closePeerConnection() {
    this.stopStats();
    if (this.peerConnection) {
      this.peerConnection.close();
      this.peerConnection = null;
    }
    this.pendingCandidates = [];
  }

  disconnect() {
    this.closed = true;
    const socket = this.socket;
    if (socket?.readyState === 1) {
      socket.send(JSON.stringify({ type: "leave_room" }));
    }
    this.socket = null;
    this.connectPromise = null;
    this.closePeerConnection();
    socket?.close();
  }
}
