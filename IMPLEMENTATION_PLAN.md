# Implementation plan

This plan reflects the repository's actual state; the broad AudioBridge
acceptance criteria are not met by the initial signaling slice.

1. **Foundation — partial**
   - Add a shared signaling message contract.
   - Implement expiring room creation, join approval, and signaling relay.
   - Add focused room and relay tests.
   - Document security boundaries and platform-specific ownership.
2. **WebRTC client — initial browser slice implemented; integration incomplete**
   - A minimal browser client now creates peer connections, exchanges SDP/ICE,
     and sends/receives microphone audio using WebRTC.
   - Automated tests use browser API fakes; verify audio-only peer connection
     with two real clients, configure TURN (UDP/TCP/TLS), and test across
     separate networks before considering this phase complete.
3. **Microphone audio**
   - Implement separate microphone tracks and independent mute/volume controls.
   - Test bidirectional transmission and recovery on supported platforms.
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
