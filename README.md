# AudioHop

AudioHop is the starting point for AudioBridge, an internet audio streaming
application. The repository includes a responsive browser client for connecting
two devices with bidirectional audio, backed by a small WebSocket
signaling service. It does **not** yet provide desktop or Android applications.

## What works today

- Create a short-lived room and receive a randomly generated room code.
- Request to join a room and wait for the room owner to approve.
- Relay WebRTC offer, answer, and ICE-candidate messages between the two
  approved peers.
- Connect browsers with WebRTC and send/receive microphone and browser-supported
  shared system/tab audio after explicit user capture selection.
- Share room invitations, approve or decline join requests, mute the local
  microphone independently of shared system audio, adjust remote volume, and
  leave while stopping all local capture.
- Adapt the interface for narrow mobile screens, touch input, keyboard access,
  reduced motion, and light/dark system themes.
- Health-check endpoint at `/health`.

The signaling service never receives media. WebRTC media uses the browser's
DTLS-SRTP transport, but actual cross-network connectivity is not yet verified.
The browser demo accepts optional STUN/TURN configuration; no TURN service or
credentials are included.

## Run the signaling service

Requirements: Node.js 20 or newer and npm.

```sh
npm ci
npm start
```

By default the service and browser client listen on `127.0.0.1:8080`. Open
`http://localhost:8080` for local development. For a real session, serve the
same app URL to both devices from a trusted HTTPS origin; media capture on
non-localhost origins requires HTTPS, and signaling uses WSS automatically
under HTTPS. The built-in development server does not provide TLS.

## Browser workflow

1. Open the app in a current browser. Enable the microphone and/or share
   speaker output on each device before connecting. Speaker sharing uses the
   browser's screen/tab picker; choose a source with audio sharing enabled.
   Browser and operating-system support varies, and the video selected in the
   picker is not transmitted.
2. On the first device, create a room and share its 10-character code (or use
   the browser's native share sheet where available).
3. On the second device, enter the code and request to join.
4. The room owner approves the request. Both browsers then negotiate an
   encrypted WebRTC audio connection.
5. Use the microphone mute and remote volume controls as needed. Microphone
   mute does not mute shared speaker output. Leaving the room closes signaling,
   stops local capture, and clears remote playback.

Speaker capture is browser-only in this implementation; native system-output
capture for Android and desktop platforms is not yet implemented. Enter an ICE
server JSON array in Advanced network settings to use your own
STUN/TURN services. A public Google STUN endpoint is prefilled as a convenience;
it has no availability guarantee. Reliable connections across restrictive
networks require a deployed TURN service and valid credentials. Internet
connectivity, TURN fallback, and physical-device/browser combinations have not
been verified end to end; network policy and browser support vary.

For deployment, bind the service to an address reachable by your reverse proxy
using `HOST` and `PORT`, terminate TLS at the proxy, and forward `/ws` using
WebSocket upgrades. Do not expose the built-in HTTP server directly to the
public internet without a TLS-terminating deployment in front of it.

## Test

```sh
npm test
```

See [ARCHITECTURE.md](ARCHITECTURE.md) for current boundaries and
[IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md) for the phased work remaining.
