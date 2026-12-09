# NamelessAI Desktop (Windows 10 / 11)

Secure Electron desktop shell for **NamelessAI** by **Nameless Labs**.

## Security Architecture
- `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`
- Strictly validated `preload.ts` bridge (`window.namelessDesktop`)
- Allowlisted Windows launcher (`explorer.exe`, `chrome.exe`, `notepad.exe`, `calc.exe`, `code.exe`) via `execFile` with `shell: false`
- Explicit user permission prompts before opening any app, reading any selected file, saving any file, or exporting a PDF

## Build Windows Installer (`NamelessAI-Setup.exe`) & Portable ZIP (`NamelessAI-Desktop.zip`)

1. From the repository root, build the web UI:
   ```bash
   npm install
   npm run build
   ```
2. Build the Windows desktop binaries:
   ```bash
   cd desktop
   npm install
   npm run dist:win
   ```
3. Outputs are generated in `desktop/release/`:
   - `NamelessAI-Setup.exe` (NSIS installer for Windows 10/11)
   - `NamelessAI-Desktop.zip` (Portable distribution)

## Automated GitHub Actions Release
Push a version tag (e.g. `git tag v1.0.0 && git push origin v1.0.0`) or trigger `.github/workflows/build-desktop.yml` manually in GitHub Actions to compile on `windows-latest` and automatically upload `NamelessAI-Setup.exe` and `NamelessAI-Desktop.zip` to GitHub Releases.
