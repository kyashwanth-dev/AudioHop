# AudioHop

AudioHop is the starting point for AudioBridge, an internet audio streaming
application. The repository currently implements a small WebSocket signaling
service and an early browser client for bidirectional microphone audio. It does
**not** yet provide desktop or Android applications.

## What works today

- Create a short-lived room and receive a randomly generated room code.
- Request to join a room and wait for the room owner to approve.
- Relay WebRTC offer, answer, and ICE-candidate messages between the two
  approved peers.
- Connect browsers with WebRTC and send/receive microphone audio after user
  approval and microphone permission.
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
`http://localhost:8080`, enable the microphone on both devices, create/join a
room, and approve the request. Configure `HOST` and `PORT` to change the bind
address. For internet use, deploy behind a TLS-terminating reverse proxy and
expose the WebSocket endpoint over `wss://`; the built-in development server
does not provide TLS. Microphone access on non-localhost origins requires HTTPS.

Enter an ICE server JSON array in the browser client to use your own STUN/TURN
services. A public Google STUN endpoint is prefilled as a convenience; it has no
availability guarantee. Browser support and network policy vary, and TURN
fallback has not yet been implemented or tested.

## Test

```sh
npm test
```

See [ARCHITECTURE.md](ARCHITECTURE.md) for current boundaries and
[IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md) for the phased work remaining.
