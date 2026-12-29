# AudioHop architecture

## Current repository state

The repository began with only a title in `README.md`. The current working
slice is an in-memory Node.js signaling service plus a responsive browser client:

```text
Browser client -- WSS --> signaling server -- WSS -- Browser client
       |                                         |
       +----------- WebRTC audio ----------------+
```

The browser client captures microphone and browser-supported shared
system/tab audio only after explicit user actions, supports room
creation/invitation/approval, microphone-only mute, remote volume, and
disconnect cleanup, and sends audio on an audio-only WebRTC connection. System
audio capture uses the browser's display-capture picker and varies by
browser/OS; selected video is not transmitted. The UI
is responsive to narrow screens and touch controls. It defaults to a public
STUN endpoint and can use caller-supplied ICE servers. The server pairs at most
two connected WebSocket clients per room, requires the room owner to approve a
join request, and forwards only WebRTC signaling payloads. It does not record,
relay, inspect, or persist audio.
Rooms that have not been approved expire; closing either peer ends the current
pairing.

The server binds to loopback by default. A deployment must terminate TLS at a
trusted reverse proxy and make the service available over WSS. The current
in-memory room store is single-process only and does not support server
restarts or horizontal scaling.

## Protocol and trust boundaries

The JSON message names and TypeScript declarations are in
`packages/protocol/src/`. Runtime input is treated as untrusted: the server
limits payload size, validates message shape and signaling type, applies a
per-connection rate limit, and only relays messages to the other approved peer.
Room codes are temporary invitation identifiers, not user authentication.
Production authentication, abuse-resistant distributed rate limits, and
durable/recoverable sessions remain future work.

Signaling transport security depends on deploying WSS. The browser's WebRTC implementation negotiates DTLS-SRTP, but this repository
has not validated TURN fallback or successful operation across NATs yet.

## Planned platform boundaries

- `apps/web/`: minimal browser client and audio room UI, used for the first
  WebRTC integration slice.
- `apps/desktop/`: React/TypeScript UI and a Tauri/Rust host. Native audio
  capture, device enumeration, playback, and permissions belong behind native
  interfaces; no desktop runtime is present yet.
- `apps/android/`: Kotlin WebView shell. Native AudioRecord/AudioTrack,
  foreground session service, runtime permissions, and eligible
  AudioPlaybackCapture integration are not implemented.
- `packages/protocol/`: shared signaling contract for clients and server.
- `backend/signaling-server/`: room lifecycle and WebRTC signaling only.
- Future `audio-engine/`, `webrtc/`, `network-monitor/`, and deployment
  modules should remain isolated from UI rendering and signaling.

Android system-audio capture is restricted by Android version and the source
application's capture policy. Windows, Linux, and macOS capture require distinct
native APIs and permissions. These capabilities are not implemented in the
current code.
