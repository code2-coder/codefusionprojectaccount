# Code Fusion Projects — Installation & Release Packaging Guide

## System Requirements
- **Operating Systems:** Windows 10/11 (x64), macOS (Intel x64 & Apple Silicon arm64), or Linux (x64 AppImage / DEB)
- **Disk Space:** Minimum 350 MB for application binaries plus space for local SQLite data and backups
- **Internet:** **Not required** for installation via offline installer or day-to-day retail billing operations

## Installing on Windows (End Users)
1. Run `Code-Fusion-Projects-Setup.exe`.
2. Choose your installation directory and optional Desktop / Start Menu shortcuts.
3. Launch **Code Fusion Projects** from the Start Menu or Desktop shortcut.
4. Complete the **3-step First-Time Setup Wizard** (Business Profile, Non-GST Billing Defaults, Owner Account & Offline Recovery Key).
5. Store your printed/written **Offline Recovery Key** safely away from the computer.

## Persistent Data & Upgrade Safety
- Application binaries reside in the installation folder (e.g., `%LOCALAPPDATA%\Programs\Code Fusion Projects`).
- Your SQLite database, uploaded business assets, rotating logs, and local backups are stored **outside** the installation directory in:
  - Windows: `%APPDATA%\code-fusion-projects\`
  - macOS: `~/Library/Application Support/code-fusion-projects/`
  - Linux: `~/.config/code-fusion-projects/`
- **Upgrades:** Installing a newer version preserves all existing data and runs automatic pre-migration backups before applying schema updates.
- **Uninstallation:** Standard uninstallation removes application binaries **without deleting your business database** (`deleteAppDataOnUninstall: false`).

## Building Installers from Source (Developers)
### Prerequisites
- Node.js 24.x+ (built-in `node:sqlite` supported directly in Electron 45)
- npm 11.x+

### Commands
```bash
# Install dependencies
npm install

# Run full typecheck & automated tests
npm run typecheck
npm test

# Build renderer (Vite) + Electron main/preload (TypeScript)
npm run build

# Build Windows NSIS installer -> dist/Code-Fusion-Projects-Setup.exe
npm run dist:win

# Build macOS DMG (run on macOS) -> dist/Code-Fusion-Projects-*.dmg
npm run dist:mac

# Build Linux AppImage & DEB (run on Linux) -> dist/Code-Fusion-Projects-*.AppImage / .deb
npm run dist:linux
```

## Offline & Security Architecture Summary
- Renderer runs with `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, and strict Content Security Policy (`connect-src 'none'`).
- No direct SQLite access is exposed to React components; all database writes occur inside `BEGIN IMMEDIATE` transactions in the Electron main process via validated IPC channels with backend RBAC verification.
