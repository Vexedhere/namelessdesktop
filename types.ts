export type AssistantModelId = 'gemini-4-hydrogen' | 'gemini-3.1-flash-lite';
export type ReasoningLevel = 'LOW' | 'MEDIUM' | 'HIGH';
export type AccentTheme = 'violet' | 'sapphire' | 'ice' | 'emerald' | 'crimson' | 'amber' | 'rose' | 'cyan' | 'nord' | 'midnight' | 'paper' | 'mono';
export type DesktopThemeId = 'obsidian' | 'midnight' | 'graphite' | 'paper' | 'arctic' | 'cyberpunk' | 'emerald' | 'rose' | 'amber' | 'ocean' | 'amethyst' | 'crimson' | 'mono' | 'sunset' | 'forest';
export type ResponseTone = 'concise' | 'balanced' | 'technical' | 'executive';

export type AllowlistedAppId =
  | 'file_explorer'
  | 'chrome'
  | 'notepad'
  | 'calculator'
  | 'vscode';

export type DesktopActionName =
  | 'open_desktop_app'
  | 'select_and_read_file'
  | 'save_generated_file'
  | 'create_pdf_document';

export type PermissionPolicy = 'ask' | 'disabled';

export interface DesktopPermissionsConfig {
  file_explorer: PermissionPolicy;
  chrome: PermissionPolicy;
  notepad: PermissionPolicy;
  calculator: PermissionPolicy;
  vscode: PermissionPolicy;
  read_files: PermissionPolicy;
  save_files: PermissionPolicy;
  create_pdf: PermissionPolicy;
}

export interface AppSettings {
  // General
  assistantName: string;
  defaultView: 'chat' | 'voice';
  backendMode: 'integrated' | 'custom';
  customBackendUrl: string;
  // Appearance
  particlesEnabled: boolean;
  particleDensity: number; // 20 - 120
  cursorReactivity: boolean;
  responseStormEnabled: boolean;
  reducedMotionOverride: boolean;
  accentTheme: AccentTheme;
  uiTheme: DesktopThemeId;
  compactDensity: boolean;
  // AI Model
  model: AssistantModelId;
  reasoningLevel: ReasoningLevel;
  systemInstructions: string;
  // Personalization
  userName: string;
  tone: ResponseTone;
  autoTitleChats: boolean;
  // Voice
  voiceUri: string;
  speechRate: number;
  speechPitch: number;
  autoSpeakInVoiceMode: boolean;
  // Keyboard Shortcuts
  globalShortcutEnabled: boolean;
  // Notifications
  notificationsEnabled: boolean;
  notifyOnComplete: boolean;
  // Startup & Desktop Behavior
  launchOnStartup: boolean;
  minimizeToTray: boolean;
  rememberWindowBounds: boolean;
  // Desktop Permissions
  permissions: DesktopPermissionsConfig;
}

export interface ChatAttachment {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  dataBase64?: string;
  textContent?: string;
}

export interface ToolProposal {
  id: string;
  name: DesktopActionName;
  args: Record<string, unknown>;
  status: 'pending' | 'approved' | 'denied' | 'executed' | 'error' | 'unavailable';
  resultMessage?: string;
  resultDetail?: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: number;
  attachments?: ChatAttachment[];
  toolProposals?: ToolProposal[];
  modelUsed?: string;
  error?: string;
  tokenUsage?: {
    promptTokens: number;
    outputTokens: number;
  };
}

export interface Conversation {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  messages: ChatMessage[];
}

export interface UsageSnapshot {
  used: number;
  limit: number;
  remaining: number;
  resetAt: number;
  totalPromptTokens: number;
  totalOutputTokens: number;
  tier: string;
  windowMinutes: number;
}

export interface UpdateCheckResult {
  currentVersion: string;
  latestVersion: string | null;
  updateAvailable: boolean;
  releaseUrl: string;
  publishedAt?: string;
  notes?: string;
  status: 'up_to_date' | 'update_available' | 'no_releases' | 'unreachable';
}

export interface ElectronDesktopAPI {
  isElectron: true;
  platform: string;
  appVersion: string;
  windowControls: {
    minimize: () => Promise<void>;
    maximizeToggle: () => Promise<void>;
    close: () => Promise<void>;
    isMaximized: () => Promise<boolean>;
  };
  actions: {
    openAllowlistedApp: (payload: {
      appId: AllowlistedAppId;
      targetUrl?: string;
    }) => Promise<{ ok: boolean; message: string; detail?: string }>;
    selectAndReadFile: (payload: {
      suggestedExtensions?: string[];
    }) => Promise<{
      ok: boolean;
      canceled?: boolean;
      fileName?: string;
      content?: string;
      size?: number;
      message: string;
    }>;
    saveGeneratedFile: (payload: {
      filename: string;
      content: string;
    }) => Promise<{ ok: boolean; canceled?: boolean; savedPath?: string; message: string }>;
    createPdfDocument: (payload: {
      title: string;
      filename: string;
      htmlContent: string;
    }) => Promise<{ ok: boolean; canceled?: boolean; savedPath?: string; message: string }>;
  };
  system: {
    setLaunchOnStartup: (enabled: boolean) => Promise<{ ok: boolean }>;
    setMinimizeToTray: (enabled: boolean) => Promise<{ ok: boolean }>;
    showNotification: (title: string, body: string) => Promise<void>;
    onGlobalShortcut: (cb: () => void) => () => void;
  };
}

declare global {
  interface Window {
    namelessDesktop?: ElectronDesktopAPI;
  }
}

export const APP_VERSION = '1.0.0';
export const APP_ICON_PATH = '/src/assets/images/namelessai_app_icon_1796823789659.jpg';

export const ALLOWLISTED_APP_META: Record<
  AllowlistedAppId,
  { label: string; executable: string; description: string }
> = {
  file_explorer: {
    label: 'File Explorer',
    executable: 'explorer.exe',
    description: 'Open Windows File Explorer to browse local folders.',
  },
  chrome: {
    label: 'Google Chrome',
    executable: 'chrome.exe',
    description: 'Launch Google Chrome or open a requested web URL.',
  },
  notepad: {
    label: 'Notepad',
    executable: 'notepad.exe',
    description: 'Launch Windows Notepad for quick text editing.',
  },
  calculator: {
    label: 'Calculator',
    executable: 'calc.exe',
    description: 'Open the Windows Calculator utility.',
  },
  vscode: {
    label: 'Visual Studio Code',
    executable: 'code.exe',
    description: 'Launch Visual Studio Code.',
  },
};

export const DEFAULT_SETTINGS: AppSettings = {
  assistantName: 'NamelessAI',
  defaultView: 'chat',
  backendMode: 'integrated',
  customBackendUrl: 'https://app.namelesslabs.in.net',
  particlesEnabled: true,
  particleDensity: 64,
  cursorReactivity: true,
  responseStormEnabled: true,
  reducedMotionOverride: false,
  accentTheme: 'violet',
  uiTheme: 'obsidian',
  compactDensity: false,
  model: 'gemini-4-hydrogen',
  reasoningLevel: 'MEDIUM',
  systemInstructions: '',
  userName: '',
  tone: 'balanced',
  autoTitleChats: true,
  voiceUri: '',
  speechRate: 1.0,
  speechPitch: 1.0,
  autoSpeakInVoiceMode: true,
  globalShortcutEnabled: true,
  notificationsEnabled: false,
  notifyOnComplete: true,
  launchOnStartup: false,
  minimizeToTray: true,
  rememberWindowBounds: true,
  permissions: {
    file_explorer: 'ask',
    chrome: 'ask',
    notepad: 'ask',
    calculator: 'ask',
    vscode: 'ask',
    read_files: 'ask',
    save_files: 'ask',
    create_pdf: 'ask',
  },
};
