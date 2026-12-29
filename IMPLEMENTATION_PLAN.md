# Implementation plan

This plan reflects the repository's actual state; the broad AudioBridge
acceptance criteria are not met by the initial signaling slice.

1. **Foundation — partial**
   - Add a shared signaling message contract.
   - Implement expiring room creation, join approval, and signaling relay.
   - Add focused room and relay tests.
   - Document security boundaries and platform-specific ownership.
2. **WebRTC client — browser workflow implemented; network integration incomplete**
   - The responsive browser UI supports microphone permission, room creation,
     shareable codes, join approval, WebRTC media, mute/volume, diagnostics,
     and leave/cleanup.
   - A browser client creates peer connections, exchanges SDP/ICE, and
     sends/receives microphone and browser-supported shared system/tab audio
     using WebRTC. Native speaker-output capture remains platform work.
   - Automated tests use browser API fakes; verify audio-only peer connection
     with two real clients, configure TURN (UDP/TCP/TLS), and test across
     separate networks before considering this phase complete.
3. **Microphone audio**
   - Browser slice: microphone tracks can be muted independently of shared
     system/tab audio; remote playback has an independent volume control.
   - Browser connection state exposes ICE state and live inbound RTP statistics,
     with automatic ICE restart for ICE failure.
   - Desktop and Android WebView shells add platform launch, microphone permission,
     and configurable signaling/ICE server settings.
   - Real-device bidirectional transmission, cross-network TURN testing, and
     platform recovery require deployed TURN infrastructure and physical devices;
     these external checks remain integration gates rather than source-only completion.
4. **Desktop**
   - Add Tauri/React shell, followed by isolated native capture/playback
     integrations for Windows, Linux, and macOS.
5. **Android**
   - Add Kotlin/Compose client, microphone playback/capture, foreground service,
     permission flow, and eligible system-audio capture with documented OS
     restrictions.
6. **Monitoring and recovery**
   - Add genuine WebRTC statistics, peer-reported freshness, a permanent
     connection-health indicator, expandable details, and ICE/signaling recovery.
7. **Hardening and release**
   - Add authentication, short-lived TURN credentials, deployment/TLS guidance,
     platform builds, cross-network integration tests, and security review.

Do not mark a phase complete based only on compilation. Cross-network media,
platform audio, real statistics, and recovery require integration testing with
actual devices and appropriately deployed STUN/TURN infrastructure.
