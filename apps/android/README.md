# Android client boundary

The Android client is a Kotlin WebView shell around the browser WebRTC client.

```sh
cd apps/android
./gradlew assembleDebug
```

The app requests `RECORD_AUDIO`, opens the signaling server URL configured in
`MainActivity`, and enables WebRTC media capture in WebView. On Android 10+
AudioPlaybackCapture is not claimed by this wrapper; system-audio capture
requires a separate MediaProjection implementation and source-app eligibility.
