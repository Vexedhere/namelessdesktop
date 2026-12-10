# NamelessAI Desktop

A native Windows desktop assistant from Nameless Labs, built with Electron, React, Vite and TypeScript.

## Download for Windows

**Use GitHub Releases, not the Actions artifact download.** Release assets are direct downloadable files and do not require downloading the Actions artifact archive.

- **[Download the latest Windows installer (.exe)](https://github.com/Vexedhere/namelessdesktop/releases/download/desktop-latest/NamelessAI-Setup.exe)**
- **[Download the latest portable ZIP](https://github.com/Vexedhere/namelessdesktop/releases/download/desktop-latest/NamelessAI-Desktop.zip)**
- [Browse all releases](https://github.com/Vexedhere/namelessdesktop/releases)

Every successful build from `main` refreshes the stable `desktop-latest` release. Version tags such as `v1.1.0` create separate permanent releases.

The installer and portable ZIP are complete Electron applications, so they are expected to be substantially larger than a few MB. The old Actions artifacts were approximately 219–226 MB each; that is why the download estimate was high. This change removes the extra Actions-artifact upload and makes the EXE/ZIP available as release assets instead. Actual download speed still depends on GitHub delivery and your connection.

## Run from source

Requirements: Node.js 22+ and Windows 10/11.

```bash
npm install
npm run dev
```

Build the Electron app locally on Windows:

```bash
npm run dist:win
```

Output files are written to `release/`.

## What's included

- Streaming AI chat and a dedicated voice-orb view
- File attachments and explicit-approval file reading
- Save generated files and export formatted PDF documents
- Permission-gated launch of supported Windows apps
- 15 appearance themes, ambient particle effects and response-completion lighting
- Built-in 25-minute focus sprints and 5-minute breaks
- Desktop notifications, usage display, chat history and configurable assistant settings
- System-tray support and persistent window preferences

## Project layout

- `src/` — React interface, components, theme styles and desktop bridge
- `main.ts` — Electron main process
- `preload.ts` — isolated IPC bridge
- `server.ts` — local API server and AI streaming endpoint
- `.github/workflows/` — automated Windows packaging and release workflow

## AI configuration

Copy `.env.example` to `.env` and configure the API key required by the current server provider. Never commit real API keys or secrets.

## Security

- Electron context isolation enabled
- Node integration disabled in the renderer
- File access, saving, PDF export and desktop-app launching require explicit user approval
- App launching is restricted to the allowlist in the desktop runtime
