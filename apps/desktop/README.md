# Desktop client boundary

This directory reserves the desktop client location. The React/TypeScript UI,
Tauri host, and platform-specific Rust audio implementations have not yet been
added. The current backend can be consumed by a future WebRTC client using the
contract in `packages/protocol/src/`; it does not provide a desktop application.
