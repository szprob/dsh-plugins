# dsh-live-subtitles

Real-time subtitles from Mac **system loopback audio** (not the microphone): local near-real-time recognition of Chinese / Japanese / English with Chinese translation, shown in a floating panel.

## Install

Installed as a local bundle via DSH Plugin Manager → Add plugin → this directory.

## Use

- Click the **实时字幕** button in the left sidebar footer (or say “开始实时字幕” in chat). Nothing floats on screen until you open it this way.
- Play audio from any app; the panel shows original text (partial, updating live) and, at each sentence boundary, the Chinese translation.
- Drag the header to move, minimize with `—`, close with `✕`, or toggle the panel with `Ctrl/Cmd + Shift + S`. Closing the panel leaves the listener running; click the sidebar button again to reopen it.

## Architecture

- **Host** (`index.js`): spawns a Python sidecar, broadcasts subtitle events on a document-relative SSE channel (`live-subtitles/events`), exposes a Connection RPC channel (`/live-subtitles`) and three agent tools (`live_subtitles_start/stop/status`).
- **Client** (`client.js`): a `sidebar.footer.action` launcher plus a `shell.overlay` panel (mounted only while opened), reading the SSE stream; themed with host tokens, self-contained locale dictionaries.
- **Worker** (`python/worker.py`): newline-delimited JSON protocol over stdin/stdout.

## Python dependencies (s11 env)

```
sherpa-onnx, ctranslate2, sentencepiece, transformers, numpy,
capture-system-or-process-audio
```

Models live in `~/.dsh/live-subtitles/models/` (downloaded on first use).

## Notes

- macOS Screen Recording / Audio Capture permission is required once; grant it to DeepSeek Harness and restart listening.
- Everything runs locally; no audio leaves the machine.
