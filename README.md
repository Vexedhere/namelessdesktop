# NamelessAI Desktop

A native Windows desktop assistant from Nameless Labs. Built with Electron, React, Vite and TypeScript.

## Windows downloads

Every successful Windows build is attached to the GitHub Actions run as **NamelessAI-Windows**.

1. Open the repository's **Actions** tab.
2. Select **Build NamelessAI for Windows**.
3. Open the latest successful run.
4. Download the **NamelessAI-Windows** artifact and extract it.
5. Run `NamelessAI-Setup.exe` to install, or use the portable ZIP.

To publish a permanent version under **Releases**, create and push a version tag:

```bash
git tag v1.1.0
git push origin v1.1.0
```

The workflow builds both a Windows installer and portable ZIP, then attaches them to the GitHub Release.

## Run from source

Requirements: Node.js 22+ and Windows 10/11 (recommended for native desktop actions).

```bash
npm install
npm run dev
```

The Electron desktop shell:

```bash
npm run start
```

Build Windows packages locally on Windows:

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
- Desktop notifications, usage display, chat history and configurable assistant settings
- System-tray support and persistent window preferences

Only keep features enabled when their required permissions and API configuration are available. The desktop shell does not grant the model unrestricted access to the computer.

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
