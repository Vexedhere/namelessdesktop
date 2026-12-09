import {
  app,
  BrowserWindow,
  dialog,
  globalShortcut,
  ipcMain,
  Menu,
  nativeImage,
  Notification,
  shell,
  Tray,
} from 'electron';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

type AllowlistedAppId =
  | 'file_explorer'
  | 'chrome'
  | 'notepad'
  | 'calculator'
  | 'vscode';

interface WindowBoundsState {
  x?: number;
  y?: number;
  width: number;
  height: number;
  isMaximized?: boolean;
}

interface DesktopRuntimePrefs {
  minimizeToTray: boolean;
  launchOnStartup: boolean;
}

const MAX_READ_BYTES = 2 * 1024 * 1024; // 2 MB explicit read cap
const DEFAULT_BOUNDS: WindowBoundsState = { width: 1320, height: 840 };

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let isQuitting = false;
let prefs: DesktopRuntimePrefs = {
  minimizeToTray: true,
  launchOnStartup: false,
};

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
}

function getStateFilePath(filename: string): string {
  return path.join(app.getPath('userData'), filename);
}

function loadWindowBounds(): WindowBoundsState {
  try {
    const raw = fs.readFileSync(getStateFilePath('window-state.json'), 'utf8');
    const parsed = JSON.parse(raw) as Partial<WindowBoundsState>;
    return {
      x: typeof parsed.x === 'number' ? parsed.x : undefined,
      y: typeof parsed.y === 'number' ? parsed.y : undefined,
      width:
        typeof parsed.width === 'number' && parsed.width >= 900
          ? parsed.width
          : DEFAULT_BOUNDS.width,
      height:
        typeof parsed.height === 'number' && parsed.height >= 620
          ? parsed.height
          : DEFAULT_BOUNDS.height,
      isMaximized: Boolean(parsed.isMaximized),
    };
  } catch {
    return DEFAULT_BOUNDS;
  }
}

function saveWindowBounds(win: BrowserWindow): void {
  try {
    const isMaximized = win.isMaximized();
    const bounds = isMaximized ? win.getNormalBounds() : win.getBounds();
    const nextState: WindowBoundsState = {
      x: bounds.x,
      y: bounds.y,
      width: bounds.width,
      height: bounds.height,
      isMaximized,
    };
    fs.writeFileSync(
      getStateFilePath('window-state.json'),
      JSON.stringify(nextState, null, 2),
      'utf8'
    );
  } catch {
    // Non-fatal persistence error
  }
}

function loadPrefs(): void {
  try {
    const raw = fs.readFileSync(getStateFilePath('desktop-prefs.json'), 'utf8');
    const parsed = JSON.parse(raw) as Partial<DesktopRuntimePrefs>;
    prefs = {
      minimizeToTray:
        typeof parsed.minimizeToTray === 'boolean' ? parsed.minimizeToTray : true,
      launchOnStartup:
        typeof parsed.launchOnStartup === 'boolean' ? parsed.launchOnStartup : false,
    };
  } catch {
    // Keep defaults
  }
}

function savePrefs(): void {
  try {
    fs.writeFileSync(
      getStateFilePath('desktop-prefs.json'),
      JSON.stringify(prefs, null, 2),
      'utf8'
    );
  } catch {
    // Non-fatal
  }
}

function resolveIconPath(): string {
  const candidates = [
    path.join(__dirname, '..', 'assets', 'icon.ico'),
    path.join(__dirname, '..', 'assets', 'icon.png'),
    path.join(__dirname, '..', 'assets', 'icon.jpg'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return '';
}

function resolveRendererEntry(): { mode: 'url' | 'file'; target: string } {
  if (process.env.NAMELESS_APP_URL) {
    return { mode: 'url', target: process.env.NAMELESS_APP_URL };
  }
  const bundledIndex = path.join(process.resourcesPath, 'web', 'index.html');
  if (app.isPackaged && fs.existsSync(bundledIndex)) {
    return { mode: 'file', target: bundledIndex };
  }
  const localDistIndex = path.join(__dirname, '..', 'renderer-dist', 'index.html');
  if (fs.existsSync(localDistIndex)) {
    return { mode: 'file', target: localDistIndex };
  }
  return { mode: 'url', target: 'https://app.namelesslabs.in.net' };
}

function createMainWindow(): void {
  const bounds = loadWindowBounds();
  const iconPath = resolveIconPath();

  mainWindow = new BrowserWindow({
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    minWidth: 960,
    minHeight: 640,
    title: 'NamelessAI Desktop',
    backgroundColor: '#08090C',
    frame: false,
    titleBarStyle: 'hidden',
    show: false,
    icon: iconPath || undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
    },
  });

  if (bounds.isMaximized) {
    mainWindow.maximize();
  }

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
  });

  mainWindow.on('resize', () => {
    if (mainWindow) saveWindowBounds(mainWindow);
  });

  mainWindow.on('move', () => {
    if (mainWindow) saveWindowBounds(mainWindow);
  });

  mainWindow.on('close', (event) => {
    if (mainWindow) saveWindowBounds(mainWindow);
    if (!isQuitting && prefs.minimizeToTray) {
      event.preventDefault();
      mainWindow?.hide();
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://') || url.startsWith('http://')) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  const entry = resolveRendererEntry();
  if (entry.mode === 'file') {
    void mainWindow.loadFile(entry.target);
  } else {
    void mainWindow.loadURL(entry.target);
  }
}

function createTray(): void {
  const iconPath = resolveIconPath();
  const trayIcon = iconPath
    ? nativeImage.createFromPath(iconPath).resize({ width: 16, height: 16 })
    : nativeImage.createEmpty();

  tray = new Tray(trayIcon);
  tray.setToolTip('NamelessAI Desktop — Nameless Labs');

  const rebuildTrayMenu = () => {
    if (!tray) return;
    const contextMenu = Menu.buildFromTemplate([
      {
        label: 'Open NamelessAI',
        click: () => {
          if (!mainWindow) {
            createMainWindow();
          } else {
            mainWindow.show();
            mainWindow.focus();
          }
        },
      },
      {
        label: 'Voice Assistant (Ctrl+Shift+Space)',
        click: () => {
          if (!mainWindow) createMainWindow();
          mainWindow?.show();
          mainWindow?.focus();
          mainWindow?.webContents.send('nameless:global-shortcut');
        },
      },
      { type: 'separator' },
      {
        label: 'Launch on Windows Startup',
        type: 'checkbox',
        checked: prefs.launchOnStartup,
        click: (menuItem) => {
          prefs.launchOnStartup = menuItem.checked;
          app.setLoginItemSettings({ openAtLogin: prefs.launchOnStartup });
          savePrefs();
          rebuildTrayMenu();
        },
      },
      {
        label: 'Minimize to Tray on Close',
        type: 'checkbox',
        checked: prefs.minimizeToTray,
        click: (menuItem) => {
          prefs.minimizeToTray = menuItem.checked;
          savePrefs();
          rebuildTrayMenu();
        },
      },
      { type: 'separator' },
      {
        label: 'Quit NamelessAI',
        click: () => {
          isQuitting = true;
          app.quit();
        },
      },
    ]);
    tray.setContextMenu(contextMenu);
  };

  rebuildTrayMenu();
  tray.on('double-click', () => {
    mainWindow?.show();
    mainWindow?.focus();
  });
}

function registerGlobalShortcuts(): void {
  globalShortcut.register('CommandOrControl+Shift+Space', () => {
    if (!mainWindow) {
      createMainWindow();
      return;
    }
    if (mainWindow.isVisible() && mainWindow.isFocused()) {
      mainWindow.webContents.send('nameless:global-shortcut');
    } else {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
      mainWindow.webContents.send('nameless:global-shortcut');
    }
  });
}

function findFirstExisting(paths: string[]): string | null {
  for (const candidate of paths) {
    if (candidate && fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

function launchAllowlistedWindowsApp(
  appId: AllowlistedAppId,
  targetUrl?: string
): Promise<{ ok: boolean; message: string; detail?: string }> {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') {
      return resolve({
        ok: false,
        message: 'Native Windows application launchers require Windows 10 or Windows 11.',
      });
    }

    const programFiles = process.env.ProgramFiles || 'C:\\Program Files';
    const programFilesX86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
    const localAppData = process.env.LOCALAPPDATA || '';

    let exePath: string | null = null;
    let args: string[] = [];

    switch (appId) {
      case 'file_explorer':
        exePath = 'explorer.exe';
        break;
      case 'notepad':
        exePath = 'notepad.exe';
        break;
      case 'calculator':
        exePath = 'calc.exe';
        break;
      case 'chrome': {
        exePath = findFirstExisting([
          path.join(programFiles, 'Google', 'Chrome', 'Application', 'chrome.exe'),
          path.join(programFilesX86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
          path.join(localAppData, 'Google', 'Chrome', 'Application', 'chrome.exe'),
        ]);
        if (targetUrl && (targetUrl.startsWith('https://') || targetUrl.startsWith('http://'))) {
          args = [targetUrl];
        }
        break;
      }
      case 'vscode': {
        exePath = findFirstExisting([
          path.join(localAppData, 'Programs', 'Microsoft VS Code', 'Code.exe'),
          path.join(programFiles, 'Microsoft VS Code', 'Code.exe'),
        ]);
        break;
      }
      default:
        return resolve({ ok: false, message: 'Requested application is not in the security allowlist.' });
    }

    if (!exePath) {
      return resolve({
        ok: false,
        message: `Could not locate ${appId} in standard Windows installation folders.`,
      });
    }

    // Strict execFile with shell: false prevents shell injection
    execFile(exePath, args, { shell: false, windowsHide: false }, (err) => {
      if (err) {
        resolve({
          ok: false,
          message: `Failed to launch ${exePath}.`,
          detail: err.message,
        });
      }
    });

    resolve({
      ok: true,
      message: `Launched ${exePath}${args.length ? ` (${args[0]})` : ''}.`,
    });
  });
}

function registerIpcHandlers(): void {
  ipcMain.handle('nameless:window:minimize', () => {
    mainWindow?.minimize();
  });

  ipcMain.handle('nameless:window:maximize-toggle', () => {
    if (!mainWindow) return;
    if (mainWindow.isMaximized()) {
      mainWindow.unmaximize();
    } else {
      mainWindow.maximize();
    }
  });

  ipcMain.handle('nameless:window:close', () => {
    mainWindow?.close();
  });

  ipcMain.handle('nameless:window:is-maximized', () => {
    return mainWindow?.isMaximized() ?? false;
  });

  ipcMain.handle(
    'nameless:action:open-app',
    async (_event, payload: { appId?: string; targetUrl?: string }) => {
      const allowed: AllowlistedAppId[] = [
        'file_explorer',
        'chrome',
        'notepad',
        'calculator',
        'vscode',
      ];
      if (!payload?.appId || !allowed.includes(payload.appId as AllowlistedAppId)) {
        return { ok: false, message: 'Blocked: application is not on the allowlist.' };
      }
      return launchAllowlistedWindowsApp(
        payload.appId as AllowlistedAppId,
        typeof payload.targetUrl === 'string' ? payload.targetUrl : undefined
      );
    }
  );

  ipcMain.handle(
    'nameless:action:select-read-file',
    async (_event, payload?: { suggestedExtensions?: string[] }) => {
      if (!mainWindow) return { ok: false, message: 'Window unavailable.' };
      const filters =
        payload?.suggestedExtensions && payload.suggestedExtensions.length > 0
          ? [
              {
                name: 'Requested Files',
                extensions: payload.suggestedExtensions.map((ext) =>
                  ext.replace(/[^a-zA-Z0-9]/g, '')
                ),
              },
              { name: 'All Files', extensions: ['*'] },
            ]
          : [{ name: 'All Files', extensions: ['*'] }];

      const result = await dialog.showOpenDialog(mainWindow, {
        title: 'NamelessAI — Select a file to share',
        properties: ['openFile'],
        filters,
      });

      if (result.canceled || result.filePaths.length === 0) {
        return { ok: false, canceled: true, message: 'File selection was canceled by user.' };
      }

      const selectedPath = result.filePaths[0];
      const stats = fs.statSync(selectedPath);
      if (stats.size > MAX_READ_BYTES) {
        return {
          ok: false,
          message: `Selected file exceeds the 2 MB direct text read limit (${Math.round(
            stats.size / 1024
          )} KB).`,
        };
      }

      const content = fs.readFileSync(selectedPath, 'utf8');
      return {
        ok: true,
        fileName: path.basename(selectedPath),
        size: stats.size,
        content,
        message: `Read ${path.basename(selectedPath)} (${stats.size} bytes).`,
      };
    }
  );

  ipcMain.handle(
    'nameless:action:save-file',
    async (_event, payload: { filename?: string; content?: string }) => {
      if (!mainWindow) return { ok: false, message: 'Window unavailable.' };
      const safeName = path.basename(payload?.filename || 'namelessai-output.txt');
      const result = await dialog.showSaveDialog(mainWindow, {
        title: 'NamelessAI — Save generated file',
        defaultPath: path.join(app.getPath('documents'), safeName),
      });

      if (result.canceled || !result.filePath) {
        return { ok: false, canceled: true, message: 'Save canceled by user.' };
      }

      fs.writeFileSync(result.filePath, String(payload?.content ?? ''), 'utf8');
      return {
        ok: true,
        savedPath: result.filePath,
        message: `Saved file to ${result.filePath}.`,
      };
    }
  );

  ipcMain.handle(
    'nameless:action:create-pdf',
    async (_event, payload: { title?: string; filename?: string; htmlContent?: string }) => {
      if (!mainWindow) return { ok: false, message: 'Window unavailable.' };
      const baseName = path.basename(payload?.filename || 'namelessai-document.pdf');
      const safePdfName = baseName.endsWith('.pdf') ? baseName : `${baseName}.pdf`;

      const saveResult = await dialog.showSaveDialog(mainWindow, {
        title: 'NamelessAI — Export PDF Document',
        defaultPath: path.join(app.getPath('documents'), safePdfName),
        filters: [{ name: 'PDF Document', extensions: ['pdf'] }],
      });

      if (saveResult.canceled || !saveResult.filePath) {
        return { ok: false, canceled: true, message: 'PDF export canceled by user.' };
      }

      const pdfWindow = new BrowserWindow({
        show: false,
        webPreferences: {
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: true,
        },
      });

      try {
        const htmlDoc = String(payload?.htmlContent || '<html><body></body></html>');
        await pdfWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(htmlDoc)}`);
        const pdfBuffer = await pdfWindow.webContents.printToPDF({
          printBackground: true,
          pageSize: 'A4',
          margins: { top: 0.6, bottom: 0.6, left: 0.6, right: 0.6 },
        });
        fs.writeFileSync(saveResult.filePath, pdfBuffer);
        return {
          ok: true,
          savedPath: saveResult.filePath,
          message: `Exported PDF to ${saveResult.filePath}.`,
        };
      } finally {
        pdfWindow.destroy();
      }
    }
  );

  ipcMain.handle('nameless:system:set-startup', (_event, enabled: boolean) => {
    prefs.launchOnStartup = Boolean(enabled);
    app.setLoginItemSettings({ openAtLogin: prefs.launchOnStartup });
    savePrefs();
    return { ok: true };
  });

  ipcMain.handle('nameless:system:set-tray', (_event, enabled: boolean) => {
    prefs.minimizeToTray = Boolean(enabled);
    savePrefs();
    return { ok: true };
  });

  ipcMain.handle(
    'nameless:system:notify',
    (_event, payload: { title?: string; body?: string }) => {
      if (Notification.isSupported()) {
        new Notification({
          title: String(payload?.title || 'NamelessAI'),
          body: String(payload?.body || ''),
        }).show();
      }
    }
  );
}

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  }
});

app.on('before-quit', () => {
  isQuitting = true;
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
});

app.whenReady().then(() => {
  loadPrefs();
  registerIpcHandlers();
  createMainWindow();
  createTray();
  registerGlobalShortcuts();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' && !prefs.minimizeToTray) {
    app.quit();
  }
});
