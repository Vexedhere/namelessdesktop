# NamelessAI Desktop

A Windows 10/11 Electron desktop assistant by Nameless Labs, powered by a Vite + React renderer.

## Project structure

```text
namelessdesktop/
├── src/
│   ├── components/       # Chat, voice, settings, particles, notifications
│   ├── lib/              # Desktop bridge and renderer utilities
│   ├── assets/           # Renderer assets
│   ├── App.tsx
│   ├── main.tsx
│   ├── index.css
│   └── types.ts
├── assets/               # Electron installer icons and desktop assets
├── main.ts               # Electron main process
├── preload.ts            # Isolated, allowlisted IPC bridge
├── vite.config.ts
├── tsconfig.json
├── tsconfig.electron.json
├── electron-builder.yml
└── package.json
```

## Run locally

```bash
npm install
npm run dev
```

This starts the Express API with the Vite renderer middleware. Use `npm run dev:web` only when you need the renderer by itself.

For the native Electron shell:

```bash
npm run start
```

## Build Windows installer and portable ZIP

```bash
npm install
npm run dist:win
```

Artifacts are written to `release/`:
- `NamelessAI-Setup.exe` — Windows installer
- `NamelessAI-<version>-win.zip` — portable Windows build

## UI features

- 15 selectable desktop themes, saved with the user's settings
- Ambient particles with optional cursor response
- Completion lighting pulse and animated in-app notifications
- Chat, voice orb, streaming responses, file attachments, and permission cards

## Security

- Electron context isolation and a narrow preload bridge
- Native app launching remains allowlisted
- File reads, saves, and PDF creation require explicit user approval
- Renderer does not receive direct Node.js access
