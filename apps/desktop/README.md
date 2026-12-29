# Desktop client boundary

The desktop client is a Tauri shell around the browser WebRTC client.

Run the signaling service in a terminal:

```sh
npm ci
npm start
```

Then run the desktop shell from the repository root:

```sh
npm run desktop:dev
```

The Tauri WebView obtains microphone access after an explicit browser-style
permission prompt and loads the existing AudioHop WebRTC UI. Native desktop
capture/playback device APIs remain behind platform-specific native integrations;
this shell does not claim OS audio capture for Windows, Linux, or macOS.
