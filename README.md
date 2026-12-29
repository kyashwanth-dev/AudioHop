# AudioHop

AudioHop is the starting point for AudioBridge, an internet audio streaming
application. The repository currently implements a small, testable WebSocket
signaling service; it does **not** yet stream audio or provide desktop or Android
applications.

## What works today

- Create a short-lived room and receive a randomly generated room code.
- Request to join a room and wait for the room owner to approve.
- Relay WebRTC offer, answer, and ICE-candidate messages between the two
  approved peers.
- Health-check endpoint at `/health`.

The signaling service never receives media. WebRTC media encryption and
cross-network connectivity are not yet implemented or verified by this
repository.

## Run the signaling service

Requirements: Node.js 20 or newer and npm.

```sh
npm ci
npm start
```

By default the service listens on `127.0.0.1:8080`. Configure `HOST` and `PORT`
to change the bind address. For internet use, deploy behind a TLS-terminating
reverse proxy and expose the WebSocket endpoint over `wss://`; the built-in
development server does not provide TLS.

## Test

```sh
npm test
```

See [ARCHITECTURE.md](ARCHITECTURE.md) for current boundaries and
[IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md) for the phased work remaining.
