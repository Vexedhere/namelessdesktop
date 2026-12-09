import { useEffect, useRef, useState } from 'react';
import {
  Activity,
  Bell,
  Cpu,
  Download,
  ExternalLink,
  Info,
  Keyboard,
  Lock,
  Mic,
  Monitor,
  Palette,
  RefreshCw,
  Shield,
  Sliders,
  Trash2,
  User,
  Volume2,
  X,
} from 'lucide-react';
import {
  ALLOWLISTED_APP_META,
  APP_ICON_PATH,
  APP_VERSION,
  type AccentTheme,
  type DesktopThemeId,
  type AllowlistedAppId,
  type AppSettings,
  type AssistantModelId,
  type DesktopPermissionsConfig,
  type ReasoningLevel,
  type ResponseTone,
  type UpdateCheckResult,
  type UsageSnapshot,
} from '../types';
import { getRuntimeLabel, isElectronRuntime } from '../lib/desktopBridge';

type SettingsSectionId =
  | 'general'
  | 'appearance'
  | 'model'
  | 'personalization'
  | 'voice'
  | 'microphone'
  | 'permissions'
  | 'shortcuts'
  | 'notifications'
  | 'startup'
  | 'privacy'
  | 'usage'
  | 'about';

interface SettingsModalProps {
  isOpen: boolean;
  initialSection?: SettingsSectionId;
  settings: AppSettings;
  usage: UsageSnapshot | null;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onUpdatePermissions: (patch: Partial<DesktopPermissionsConfig>) => void;
  onClearAllConversations: () => void;
  onExportData: () => void;
  onRefreshUsage: () => void;
  onClose: () => void;
}

const NAV_ITEMS: Array<{ id: SettingsSectionId; label: string; icon: typeof Sliders }> = [
  { id: 'general', label: 'General', icon: Sliders },
  { id: 'appearance', label: 'Appearance', icon: Palette },
  { id: 'model', label: 'AI Model', icon: Cpu },
  { id: 'personalization', label: 'Personalization', icon: User },
  { id: 'voice', label: 'Voice', icon: Volume2 },
  { id: 'microphone', label: 'Microphone', icon: Mic },
  { id: 'permissions', label: 'Desktop Permissions', icon: Shield },
  { id: 'shortcuts', label: 'Keyboard Shortcuts', icon: Keyboard },
  { id: 'notifications', label: 'Notifications', icon: Bell },
  { id: 'startup', label: 'Startup Behavior', icon: Monitor },
  { id: 'privacy', label: 'Privacy & Security', icon: Lock },
  { id: 'usage', label: 'Usage & Rate Limits', icon: Activity },
  { id: 'about', label: 'About NamelessAI', icon: Info },
];

function ToggleRow({
  label,
  description,
  checked,
  onChange,
}: {
  label: string;
  description: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-4 border-b border-white/[0.06] py-3.5 last:border-b-0">
      <div>
        <div className="text-sm font-medium text-zinc-100">{label}</div>
        <div className="mt-0.5 text-xs text-zinc-400">{description}</div>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7C6CF6] ${
          checked
            ? 'border-[#7C6CF6] bg-[#7C6CF6]'
            : 'border-white/[0.12] bg-[#171923]'
        }`}
      >
        <span
          className={`inline-block h-4 w-4 rounded-full bg-white transition-transform ${
            checked ? 'translate-x-5' : 'translate-x-1'
          }`}
        />
      </button>
    </div>
  );
}

export function SettingsModal({
  isOpen,
  initialSection = 'general',
  settings,
  usage,
  onUpdateSettings,
  onUpdatePermissions,
  onClearAllConversations,
  onExportData,
  onRefreshUsage,
  onClose,
}: SettingsModalProps) {
  const [activeSection, setActiveSection] = useState<SettingsSectionId>(initialSection);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [micPermissionState, setMicPermissionState] = useState<string>('unknown');
  const [micTestLevel, setMicTestLevel] = useState<number>(0);
  const [isTestingMic, setIsTestingMic] = useState(false);
  const [notifPermission, setNotifPermission] = useState<string>(
    typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'
  );
  const [updateResult, setUpdateResult] = useState<UpdateCheckResult | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);

  const micStreamRef = useRef<MediaStream | null>(null);
  const micCtxRef = useRef<AudioContext | null>(null);

  useEffect(() => {
    if (isOpen) {
      setActiveSection(initialSection);
      onRefreshUsage();
    }
  }, [isOpen, initialSection, onRefreshUsage]);

  // Load real system TTS voices
  useEffect(() => {
    if (!isOpen || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const syncVoices = () => {
      const list = window.speechSynthesis.getVoices();
      setVoices(list);
    };
    syncVoices();
    window.speechSynthesis.onvoiceschanged = syncVoices;
    return () => {
      window.speechSynthesis.onvoiceschanged = null;
    };
  }, [isOpen]);

  // Query real microphone permission state
  useEffect(() => {
    if (!isOpen) return;
    if (navigator.permissions && navigator.permissions.query) {
      navigator.permissions
        .query({ name: 'microphone' as PermissionName })
        .then((status) => {
          setMicPermissionState(status.state);
          status.onchange = () => setMicPermissionState(status.state);
        })
        .catch(() => setMicPermissionState('prompt'));
    }
  }, [isOpen]);

  const stopMicTest = () => {
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((t) => t.stop());
      micStreamRef.current = null;
    }
    if (micCtxRef.current) {
      void micCtxRef.current.close();
      micCtxRef.current = null;
    }
    setIsTestingMic(false);
    setMicTestLevel(0);
  };

  useEffect(() => {
    if (!isOpen) {
      stopMicTest();
      setConfirmClear(false);
    }
  }, [isOpen]);

  const handleToggleMicTest = async () => {
    if (isTestingMic) {
      stopMicTest();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      micStreamRef.current = stream;
      setMicPermissionState('granted');
      const ctx = new AudioContext();
      micCtxRef.current = ctx;
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      src.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);
      setIsTestingMic(true);

      const tick = () => {
        if (!micCtxRef.current) return;
        analyser.getByteFrequencyData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) sum += data[i];
        setMicTestLevel(Math.min(100, Math.round((sum / data.length / 80) * 100)));
        window.requestAnimationFrame(tick);
      };
      tick();
    } catch {
      setMicPermissionState('denied');
      stopMicTest();
    }
  };

  const handleRequestNotificationPermission = async () => {
    if (typeof Notification === 'undefined') {
      setNotifPermission('unsupported');
      return;
    }
    const perm = await Notification.requestPermission();
    setNotifPermission(perm);
    if (perm === 'granted') {
      onUpdateSettings({ notificationsEnabled: true });
      new Notification('NamelessAI Notifications Active', {
        body: 'You will be notified when longer responses complete.',
      });
    }
  };

  const handleCheckUpdates = async () => {
    setCheckingUpdate(true);
    try {
      const res = await fetch('/api/updates/check');
      const data = (await res.json()) as UpdateCheckResult;
      setUpdateResult(data);
    } catch {
      setUpdateResult({
        currentVersion: APP_VERSION,
        latestVersion: null,
        updateAvailable: false,
        releaseUrl: 'https://github.com/Vexedhere/namelessai/releases',
        status: 'unreachable',
      });
    } finally {
      setCheckingUpdate(false);
    }
  };

  const handleTestVoice = () => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(
      `Hello${settings.userName ? ` ${settings.userName}` : ''}. ${settings.assistantName} is ready.`
    );
    u.rate = settings.speechRate;
    u.pitch = settings.speechPitch;
    if (settings.voiceUri) {
      const match = voices.find((v) => v.voiceURI === settings.voiceUri);
      if (match) u.voice = match;
    }
    window.speechSynthesis.speak(u);
  };

  if (!isOpen) return null;

  const resetMinutes = usage
    ? Math.max(1, Math.ceil((usage.resetAt - Date.now()) / 60000))
    : 60;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="NamelessAI Settings"
    >
      <div className="flex h-[min(86vh,740px)] w-full max-w-4xl overflow-hidden rounded-2xl border border-white/[0.1] bg-[#0C0D12] shadow-2xl">
        {/* Left Navigation Column */}
        <aside className="flex w-56 shrink-0 flex-col border-r border-white/[0.07] bg-[#0A0B0F] p-3">
          <div className="px-2.5 pb-3 pt-1">
            <h2 className="font-display text-sm font-semibold text-white">Settings</h2>
            <p className="mt-0.5 text-xs text-zinc-500">All changes save automatically</p>
          </div>

          <nav className="flex-1 space-y-0.5 overflow-y-auto pr-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveSection(item.id)}
                  className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-white/[0.08] text-white'
                      : 'text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200'
                  }`}
                >
                  <Icon className={`h-3.5 w-3.5 shrink-0 ${active ? 'text-[#A59BFF]' : 'text-zinc-500'}`} />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </nav>
        </aside>

        {/* Right Detail Panel */}
        <div className="flex flex-1 flex-col min-w-0">
          <div className="flex items-center justify-between border-b border-white/[0.07] px-6 py-4">
            <h3 className="font-display text-base font-semibold text-white">
              {NAV_ITEMS.find((i) => i.id === activeSection)?.label}
            </h3>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close settings"
              className="rounded-lg p-1.5 text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto px-6 py-5">
            {activeSection === 'general' && (
              <div className="space-y-5">
                <div>
                  <label className="block text-xs font-medium text-zinc-300">
                    Assistant Name
                  </label>
                  <input
                    type="text"
                    value={settings.assistantName}
                    onChange={(e) => onUpdateSettings({ assistantName: e.target.value })}
                    placeholder="NamelessAI"
                    className="mt-1.5 w-full rounded-xl border border-white/[0.09] bg-[#101116] px-3.5 py-2.5 text-sm text-white focus:border-[#7C6CF6] focus:outline-none"
                  />
                  <p className="mt-1 text-xs text-zinc-500">
                    Customizes the assistant identity in the workspace header, voice orb, and AI prompt.
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-medium text-zinc-300">
                    Default Launch Workspace
                  </label>
                  <div className="mt-2 inline-flex rounded-xl border border-white/[0.08] bg-[#101116] p-1">
                    {(['chat', 'voice'] as const).map((view) => (
                      <button
                        key={view}
                        type="button"
                        onClick={() => onUpdateSettings({ defaultView: view })}
                        className={`rounded-lg px-4 py-1.5 text-xs font-medium capitalize transition-colors ${
                          settings.defaultView === view
                            ? 'bg-white/[0.1] text-white'
                            : 'text-zinc-400 hover:text-white'
                        }`}
                      >
                        {view === 'chat' ? 'Chat Workspace' : 'Voice Orb'}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="border-t border-white/[0.07] pt-5">
                  <label className="block text-xs font-medium text-zinc-300">
                    AI Backend Connection
                  </label>
                  <div className="mt-2 inline-flex rounded-xl border border-white/[0.08] bg-[#101116] p-1">
                    <button
                      type="button"
                      onClick={() => onUpdateSettings({ backendMode: 'integrated' })}
                      className={`rounded-lg px-3.5 py-1.5 text-xs font-medium transition-colors ${
                        settings.backendMode === 'integrated'
                          ? 'bg-white/[0.1] text-white'
                          : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      Integrated Gemini Server (/api)
                    </button>
                    <button
                      type="button"
                      onClick={() => onUpdateSettings({ backendMode: 'custom' })}
                      className={`rounded-lg px-3.5 py-1.5 text-xs font-medium transition-colors ${
                        settings.backendMode === 'custom'
                          ? 'bg-white/[0.1] text-white'
                          : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      Custom NamelessAI Endpoint
                    </button>
                  </div>

                  {settings.backendMode === 'custom' && (
                    <div className="mt-3">
                      <input
                        type="url"
                        value={settings.customBackendUrl}
                        onChange={(e) =>
                          onUpdateSettings({ customBackendUrl: e.target.value })
                        }
                        placeholder="https://app.namelesslabs.in.net"
                        className="w-full rounded-xl border border-white/[0.09] bg-[#101116] px-3.5 py-2.5 font-mono text-xs text-white focus:border-[#7C6CF6] focus:outline-none"
                      />
                      <p className="mt-1 text-xs text-zinc-500">
                        Requests will post to <code>/api/chat/stream</code> on this host (requires CORS enabled on the remote server).
                      </p>
                    </div>
                  )}
                </div>
              </div>
            )}

            {activeSection === 'appearance' && (
              <div className="space-y-4">
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-medium text-zinc-300">Desktop Theme</label>
                    <p className="mt-1 text-xs text-zinc-500">15 complete palettes · saved automatically</p>
                    <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
                      {([
                        ['obsidian','Obsidian','#101116','#8b7cff'],['midnight','Midnight','#080d1c','#648cff'],['graphite','Graphite','#202124','#a1a1aa'],
                        ['paper','Paper','#f4f1e9','#8b6b43'],['arctic','Arctic','#eaf2f8','#397bb8'],['cyberpunk','Cyberpunk','#140d20','#f04ee8'],
                        ['emerald','Emerald','#0b1714','#43d6a1'],['rose','Rose Quartz','#1d1118','#f28ab2'],['amber','Amber Glow','#1b150b','#e8ad4d'],
                        ['ocean','Deep Ocean','#071722','#39b8d4'],['amethyst','Amethyst','#171027','#b18cff'],['crimson','Crimson','#1b0c11','#ef5365'],
                        ['mono','Monochrome','#111111','#dddddd'],['sunset','Sunset','#211018','#ff956c'],['forest','Forest','#101910','#8ebd73'],
                      ] as Array<[DesktopThemeId,string,string,string]>).map(([id,name,bg,accent]) => (
                        <button key={id} type="button" onClick={() => onUpdateSettings({uiTheme:id})}
                          aria-pressed={(settings.uiTheme || 'obsidian') === id}
                          className={`flex items-center gap-2 rounded-xl border px-3 py-2.5 text-left text-xs transition-all ${(settings.uiTheme || 'obsidian') === id ? 'border-white/40 bg-white/[0.09] text-white shadow-[0_0_18px_var(--accent-glow)]' : 'border-white/[0.08] bg-[#101116] text-zinc-400 hover:border-white/20 hover:text-white'}`}>
                          <span className="flex h-5 w-5 shrink-0 overflow-hidden rounded-md border border-white/15">
                            <span className="h-full w-1/2" style={{background:bg}}/><span className="h-full w-1/2" style={{background:accent}}/>
                          </span><span>{name}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="border-t border-white/[0.07] pt-4">
                  <label className="block text-xs font-medium text-zinc-300">
                    Workspace Theme
                  </label>
                  <div className="mt-2 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                    {(
                      [
                        { id: 'violet', name: 'Obsidian Violet', swatch: '#7C6CF6' },
                        { id: 'sapphire', name: 'Deep Space', swatch: '#5B8DEF' },
                        { id: 'ice', name: 'Glacial Ice', swatch: '#93C5FD' },
                        { id: 'emerald', name: 'Emerald', swatch: '#34D399' },
                        { id: 'crimson', name: 'Crimson', swatch: '#F87171' },
                        { id: 'amber', name: 'Solar Amber', swatch: '#FBBF24' },
                        { id: 'rose', name: 'Nebula Rose', swatch: '#F472B6' },
                        { id: 'cyan', name: 'Cyber Cyan', swatch: '#22D3EE' },
                        { id: 'nord', name: 'Nord Frost', swatch: '#88C0D0' },
                        { id: 'midnight', name: 'Midnight', swatch: '#A78BFA' },
                        { id: 'paper', name: 'Warm Paper', swatch: '#B47442' },
                        { id: 'mono', name: 'Monochrome', swatch: '#D4D4D8' },
                      ] as Array<{ id: AccentTheme; name: string; swatch: string }>
                    ).map((theme) => (
                      <button
                        key={theme.id}
                        type="button"
                        onClick={() => onUpdateSettings({ accentTheme: theme.id })}
                        className={`flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left text-xs font-medium transition-colors ${
                          settings.accentTheme === theme.id
                            ? 'border-white/25 bg-white/[0.07] text-white'
                            : 'border-white/[0.07] bg-[#101116] text-zinc-400 hover:text-white'
                        }`}
                      >
                        <span
                          className="h-3.5 w-3.5 rounded-full shrink-0"
                          style={{ backgroundColor: theme.swatch }}
                        />
                        <span>{theme.name}</span>
                      </button>
                    ))}
                  </div>
                  </div>
                </div>

                <div className="pt-2">
                  <ToggleRow
                    label="Ambient Particle Field"
                    description="Render GPU-friendly floating particles across the obsidian canvas."
                    checked={settings.particlesEnabled}
                    onChange={(v) => onUpdateSettings({ particlesEnabled: v })}
                  />
                  <ToggleRow
                    label="Cursor Reactivity"
                    description="Allow nearby particles to gently shift away from your pointer."
                    checked={settings.cursorReactivity}
                    onChange={(v) => onUpdateSettings({ cursorReactivity: v })}
                  />
                  <ToggleRow
                    label="Response Energy Wave"
                    description="Create a soft energy ripple when NamelessAI finishes a response."
                    checked={settings.responseStormEnabled}
                    onChange={(v) => onUpdateSettings({ responseStormEnabled: v })}
                  />
                  <ToggleRow
                    label="Force Reduced Motion"
                    description="Freeze ambient animations regardless of Windows OS accessibility settings."
                    checked={settings.reducedMotionOverride}
                    onChange={(v) => onUpdateSettings({ reducedMotionOverride: v })}
                  />
                  <ToggleRow
                    label="Compact Message Spacing"
                    description="Tighter vertical rhythm for high-density technical sessions."
                    checked={settings.compactDensity}
                    onChange={(v) => onUpdateSettings({ compactDensity: v })}
                  />
                </div>

                <div className="pt-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-zinc-300">Particle Density</span>
                    <span className="font-mono tabular-nums text-zinc-400">
                      {settings.particleDensity} nodes
                    </span>
                  </div>
                  <input
                    type="range"
                    min={20}
                    max={120}
                    step={4}
                    value={settings.particleDensity}
                    onChange={(e) =>
                      onUpdateSettings({ particleDensity: Number(e.target.value) })
                    }
                    className="mt-2 w-full accent-[#7C6CF6]"
                  />
                </div>
              </div>
            )}

            {activeSection === 'model' && (
              <div className="space-y-5">
                <div>
                  <label className="block text-xs font-medium text-zinc-300">
                    Active Gemini Model
                  </label>
                  <div className="mt-2 space-y-2.5">
                    {(
                      [
                        {
                          id: 'gemini-4-hydrogen',
                          title: 'Gemini 4 Hydrogen',
                          subtitle:
                            'Recommended default · Streaming, multimodal files, tool calling, configurable reasoning.',
                        },
                        {
                          id: 'gemini-3.1-flash-lite',
                          title: 'Gemini 3.1 Flash Lite',
                          subtitle:
                            'Ultra-low latency · Fast everyday chat, drafting, and high-throughput voice replies.',
                        },
                      ] as Array<{ id: AssistantModelId; title: string; subtitle: string }>
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => onUpdateSettings({ model: m.id })}
                        className={`block w-full rounded-xl border p-3.5 text-left transition-colors ${
                          settings.model === m.id
                            ? 'border-[#7C6CF6]/70 bg-[#7C6CF6]/10'
                            : 'border-white/[0.08] bg-[#101116] hover:border-white/[0.15]'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-display text-sm font-semibold text-white">
                            {m.title}
                          </span>
                          <span className="font-mono text-[11px] text-zinc-400">{m.id}</span>
                        </div>
                        <p className="mt-1 text-xs text-zinc-400">{m.subtitle}</p>
                      </button>
                    ))}
                  </div>
                </div>

                {settings.model === 'gemini-4-hydrogen' && (
                  <div>
                    <label className="block text-xs font-medium text-zinc-300">
                      Reasoning Depth
                    </label>
                    <div className="mt-2 inline-flex rounded-xl border border-white/[0.08] bg-[#101116] p-1">
                      {(['LOW', 'MEDIUM', 'HIGH'] as ReasoningLevel[]).map((level) => (
                        <button
                          key={level}
                          type="button"
                          onClick={() => onUpdateSettings({ reasoningLevel: level })}
                          className={`rounded-lg px-4 py-1.5 text-xs font-medium transition-colors ${
                            settings.reasoningLevel === level
                              ? 'bg-white/[0.1] text-white'
                              : 'text-zinc-400 hover:text-white'
                          }`}
                        >
                          {level === 'LOW' ? 'Fast' : level === 'MEDIUM' ? 'Balanced' : 'Deep'}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-zinc-300">
                    Custom System Instructions
                  </label>
                  <textarea
                    rows={4}
                    value={settings.systemInstructions}
                    onChange={(e) =>
                      onUpdateSettings({ systemInstructions: e.target.value })
                    }
                    placeholder="Optional guidance applied to every conversation (e.g., preferred stack, formatting rules, domain expertise)..."
                    className="mt-1.5 w-full rounded-xl border border-white/[0.09] bg-[#101116] px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:border-[#7C6CF6] focus:outline-none"
                  />
                </div>
              </div>
            )}

            {activeSection === 'personalization' && (
              <div className="space-y-5">
                <div>
                  <label className="block text-xs font-medium text-zinc-300">
                    Your Display Name
                  </label>
                  <input
                    type="text"
                    value={settings.userName}
                    onChange={(e) => onUpdateSettings({ userName: e.target.value })}
                    placeholder="Optional — how NamelessAI addresses you"
                    className="mt-1.5 w-full rounded-xl border border-white/[0.09] bg-[#101116] px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:border-[#7C6CF6] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-zinc-300">
                    Communication Style
                  </label>
                  <div className="mt-2 grid grid-cols-2 gap-2.5">
                    {(
                      [
                        { id: 'concise', label: 'Concise', desc: 'Short, direct answers.' },
                        { id: 'balanced', label: 'Balanced', desc: 'Clear, natural depth.' },
                        { id: 'technical', label: 'Technical', desc: 'Engineering precision.' },
                        { id: 'executive', label: 'Executive', desc: 'Decision-first briefs.' },
                      ] as Array<{ id: ResponseTone; label: string; desc: string }>
                    ).map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => onUpdateSettings({ tone: t.id })}
                        className={`rounded-xl border p-3 text-left transition-colors ${
                          settings.tone === t.id
                            ? 'border-[#7C6CF6]/70 bg-[#7C6CF6]/10'
                            : 'border-white/[0.08] bg-[#101116] hover:border-white/[0.15]'
                        }`}
                      >
                        <div className="text-xs font-semibold text-white">{t.label}</div>
                        <div className="mt-0.5 text-xs text-zinc-400">{t.desc}</div>
                      </button>
                    ))}
                  </div>
                </div>

                <ToggleRow
                  label="Auto-Title Conversations"
                  description="Generate concise thread titles from your opening message."
                  checked={settings.autoTitleChats}
                  onChange={(v) => onUpdateSettings({ autoTitleChats: v })}
                />
              </div>
            )}

            {activeSection === 'voice' && (
              <div className="space-y-5">
                <div>
                  <label className="block text-xs font-medium text-zinc-300">
                    Speech Synthesis Voice
                  </label>
                  <select
                    value={settings.voiceUri}
                    onChange={(e) => onUpdateSettings({ voiceUri: e.target.value })}
                    className="mt-1.5 w-full rounded-xl border border-white/[0.09] bg-[#101116] px-3.5 py-2.5 text-sm text-white focus:border-[#7C6CF6] focus:outline-none"
                  >
                    <option value="">System Default Voice</option>
                    {voices.map((v) => (
                      <option key={v.voiceURI} value={v.voiceURI}>
                        {v.name} ({v.lang})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-zinc-300">Speaking Rate</span>
                    <span className="font-mono tabular-nums text-zinc-400">
                      {settings.speechRate.toFixed(2)}x
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.7}
                    max={1.5}
                    step={0.05}
                    value={settings.speechRate}
                    onChange={(e) =>
                      onUpdateSettings({ speechRate: Number(e.target.value) })
                    }
                    className="mt-2 w-full accent-[#7C6CF6]"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-zinc-300">Voice Pitch</span>
                    <span className="font-mono tabular-nums text-zinc-400">
                      {settings.speechPitch.toFixed(2)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.75}
                    max={1.3}
                    step={0.05}
                    value={settings.speechPitch}
                    onChange={(e) =>
                      onUpdateSettings({ speechPitch: Number(e.target.value) })
                    }
                    className="mt-2 w-full accent-[#7C6CF6]"
                  />
                </div>

                <ToggleRow
                  label="Auto-Speak Replies in Voice Mode"
                  description="Read assistant replies aloud automatically while using the Voice Orb."
                  checked={settings.autoSpeakInVoiceMode}
                  onChange={(v) => onUpdateSettings({ autoSpeakInVoiceMode: v })}
                />

                <div>
                  <button
                    type="button"
                    onClick={handleTestVoice}
                    className="rounded-xl border border-white/[0.1] bg-[#141620] px-4 py-2 text-xs font-medium text-white transition-colors hover:border-white/[0.2]"
                  >
                    Preview Voice Output
                  </button>
                </div>
              </div>
            )}

            {activeSection === 'microphone' && (
              <div className="space-y-5">
                <div className="rounded-xl border border-white/[0.08] bg-[#101116] p-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="text-sm font-medium text-white">
                        Microphone Access Status
                      </div>
                      <p className="mt-0.5 text-xs text-zinc-400">
                        Required for Voice Orb listening and hands-free dictation.
                      </p>
                    </div>
                    <span className="font-mono text-xs capitalize text-zinc-200">
                      {micPermissionState}
                    </span>
                  </div>

                  <div className="mt-4">
                    <div className="flex items-center justify-between text-xs text-zinc-400">
                      <span>Live input level</span>
                      <span className="font-mono tabular-nums">{micTestLevel}%</span>
                    </div>
                    <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-white/[0.06]">
                      <div
                        className="h-full rounded-full bg-[#7C6CF6] transition-[width] duration-75"
                        style={{ width: `${micTestLevel}%` }}
                      />
                    </div>
                  </div>

                  <div className="mt-4">
                    <button
                      type="button"
                      onClick={handleToggleMicTest}
                      className="rounded-xl bg-[#7C6CF6] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#6D5CE8]"
                    >
                      {isTestingMic ? 'Stop Microphone Test' : 'Request & Test Microphone'}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {activeSection === 'permissions' && (
              <div className="space-y-4">
                <p className="text-xs leading-relaxed text-zinc-400">
                  Every enabled capability still asks for your explicit approval before executing. Disabling an action removes it from the AI toolset entirely. Unrestricted shell commands are never permitted.
                </p>

                <div className="divide-y divide-white/[0.06] rounded-xl border border-white/[0.08] bg-[#101116] px-4">
                  {(Object.keys(ALLOWLISTED_APP_META) as AllowlistedAppId[]).map((appId) => {
                    const meta = ALLOWLISTED_APP_META[appId];
                    const policy = settings.permissions[appId];
                    return (
                      <div
                        key={appId}
                        className="flex items-center justify-between gap-4 py-3"
                      >
                        <div>
                          <div className="text-sm font-medium text-white">
                            {meta.label}{' '}
                            <span className="font-mono text-xs text-zinc-500">
                              ({meta.executable})
                            </span>
                          </div>
                          <div className="text-xs text-zinc-400">{meta.description}</div>
                        </div>
                        <select
                          value={policy}
                          onChange={(e) =>
                            onUpdatePermissions({
                              [appId]: e.target.value as 'ask' | 'disabled',
                            })
                          }
                          className="rounded-lg border border-white/[0.1] bg-[#0B0C10] px-2.5 py-1.5 text-xs text-zinc-200 focus:border-[#7C6CF6] focus:outline-none"
                        >
                          <option value="ask">Ask Every Time</option>
                          <option value="disabled">Disabled</option>
                        </select>
                      </div>
                    );
                  })}

                  {(
                    [
                      {
                        key: 'read_files',
                        label: 'Explicit File Selection & Reading',
                        desc: 'Allow the assistant to request that you pick a specific local file.',
                      },
                      {
                        key: 'save_files',
                        label: 'Save Generated Files',
                        desc: 'Allow saving code, notes, or reports after your approval.',
                      },
                      {
                        key: 'create_pdf',
                        label: 'Create Documents & PDFs',
                        desc: 'Allow generating formatted printable documents and PDF exports.',
                      },
                    ] as const
                  ).map((item) => (
                    <div
                      key={item.key}
                      className="flex items-center justify-between gap-4 py-3"
                    >
                      <div>
                        <div className="text-sm font-medium text-white">{item.label}</div>
                        <div className="text-xs text-zinc-400">{item.desc}</div>
                      </div>
                      <select
                        value={settings.permissions[item.key]}
                        onChange={(e) =>
                          onUpdatePermissions({
                            [item.key]: e.target.value as 'ask' | 'disabled',
                          })
                        }
                        className="rounded-lg border border-white/[0.1] bg-[#0B0C10] px-2.5 py-1.5 text-xs text-zinc-200 focus:border-[#7C6CF6] focus:outline-none"
                      >
                        <option value="ask">Ask Every Time</option>
                        <option value="disabled">Disabled</option>
                      </select>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {activeSection === 'shortcuts' && (
              <div className="space-y-4">
                <ToggleRow
                  label="Quick Assistant Shortcut (Ctrl + Shift + Space)"
                  description="Summon NamelessAI globally in Electron Desktop, or toggle Voice Mode inside the workspace."
                  checked={settings.globalShortcutEnabled}
                  onChange={(v) => onUpdateSettings({ globalShortcutEnabled: v })}
                />

                <div className="divide-y divide-white/[0.06] rounded-xl border border-white/[0.08] bg-[#101116] px-4 text-xs">
                  {[
                    { action: 'Toggle Voice Orb / Summon Assistant', keys: 'Ctrl + Shift + Space' },
                    { action: 'Start New Conversation', keys: 'Ctrl + N' },
                    { action: 'Search Conversation History', keys: 'Ctrl + K' },
                    { action: 'Open Settings', keys: 'Ctrl + ,' },
                    { action: 'Send Message', keys: 'Enter' },
                    { action: 'Insert New Line', keys: 'Shift + Enter' },
                  ].map((row) => (
                    <div key={row.action} className="flex items-center justify-between py-3">
                      <span className="text-zinc-300">{row.action}</span>
                      <kbd className="rounded-md border border-white/[0.1] bg-[#0B0C10] px-2 py-1 font-mono text-[11px] text-zinc-200">
                        {row.keys}
                      </kbd>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {activeSection === 'notifications' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between rounded-xl border border-white/[0.08] bg-[#101116] p-4">
                  <div>
                    <div className="text-sm font-medium text-white">
                      System Notification Permission
                    </div>
                    <div className="mt-0.5 text-xs text-zinc-400">
                      Current status:{' '}
                      <span className="font-mono capitalize text-zinc-200">
                        {notifPermission}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleRequestNotificationPermission}
                    className="rounded-lg bg-[#7C6CF6] px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-[#6D5CE8]"
                  >
                    Enable Notifications
                  </button>
                </div>

                <ToggleRow
                  label="Notify When Long Responses Complete"
                  description="Send a native notification when a response finishes while the window is unfocused."
                  checked={settings.notifyOnComplete}
                  onChange={(v) => onUpdateSettings({ notifyOnComplete: v })}
                />
              </div>
            )}

            {activeSection === 'startup' && (
              <div className="space-y-4">
                <p className="text-xs leading-relaxed text-zinc-400">
                  Current runtime: <span className="text-zinc-200">{getRuntimeLabel()}</span>. These preferences synchronize directly with the Electron main process on Windows 10 and Windows 11.
                </p>

                <div className="rounded-xl border border-white/[0.08] bg-[#101116] px-4">
                  <ToggleRow
                    label="Launch on Windows Startup"
                    description="Register NamelessAI with Windows login items so it starts cleanly in the background."
                    checked={settings.launchOnStartup}
                    onChange={(v) => {
                      onUpdateSettings({ launchOnStartup: v });
                      void window.namelessDesktop?.system.setLaunchOnStartup(v);
                    }}
                  />
                  <ToggleRow
                    label="Minimize to System Tray"
                    description="Closing the window hides NamelessAI in the Windows notification area instead of exiting."
                    checked={settings.minimizeToTray}
                    onChange={(v) => {
                      onUpdateSettings({ minimizeToTray: v });
                      void window.namelessDesktop?.system.setMinimizeToTray(v);
                    }}
                  />
                  <ToggleRow
                    label="Remember Window Size & Position"
                    description="Restore your previous desktop window geometry automatically on startup."
                    checked={settings.rememberWindowBounds}
                    onChange={(v) => onUpdateSettings({ rememberWindowBounds: v })}
                  />
                </div>
              </div>
            )}

            {activeSection === 'privacy' && (
              <div className="space-y-5">
                <div className="rounded-xl border border-white/[0.08] bg-[#101116] p-4">
                  <h4 className="font-display text-sm font-semibold text-white">
                    Electron & API Security Guarantees
                  </h4>
                  <ul className="mt-2.5 space-y-1.5 text-xs text-zinc-300">
                    <li>• Renderer isolation enforced: contextIsolation = true, nodeIntegration = false, sandbox = true</li>
                    <li>• Zero AI API keys stored in browser or renderer bundles (server-side proxy only)</li>
                    <li>• Strict application allowlist with execFile (shell = false) — no arbitrary terminal execution</li>
                    <li>• Conversations and settings are stored locally on your machine</li>
                  </ul>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={onExportData}
                    className="inline-flex items-center gap-2 rounded-xl border border-white/[0.1] bg-[#101116] px-4 py-2 text-xs font-medium text-zinc-200 transition-colors hover:border-white/[0.2] hover:text-white"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Export Conversations & Settings (JSON)</span>
                  </button>

                  {!confirmClear ? (
                    <button
                      type="button"
                      onClick={() => setConfirmClear(true)}
                      className="inline-flex items-center gap-2 rounded-xl border border-rose-500/25 bg-rose-950/25 px-4 py-2 text-xs font-medium text-rose-200 transition-colors hover:bg-rose-950/45"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Clear Local History</span>
                    </button>
                  ) : (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          onClearAllConversations();
                          setConfirmClear(false);
                        }}
                        className="rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-rose-500"
                      >
                        Confirm Delete All
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmClear(false)}
                        className="rounded-xl border border-white/[0.1] px-3 py-2 text-xs text-zinc-300"
                      >
                        Cancel
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}

            {activeSection === 'usage' && (
              <div className="space-y-5">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-sm font-medium text-white">
                      {usage?.tier || 'NamelessAI Desktop Workspace'}
                    </div>
                    <p className="text-xs text-zinc-400">
                      Measured directly by the NamelessAI backend and Gemini response metadata.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onRefreshUsage}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.09] bg-[#101116] px-3 py-1.5 text-xs text-zinc-300 hover:text-white"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    <span>Refresh</span>
                  </button>
                </div>

                {usage ? (
                  <div className="space-y-4">
                    <div className="rounded-xl border border-white/[0.08] bg-[#101116] p-4">
                      <div className="flex items-baseline justify-between">
                        <span className="text-xs text-zinc-400">
                          Messages Remaining (Rolling {usage.windowMinutes}m Window)
                        </span>
                        <span className="font-mono text-lg font-semibold tabular-nums text-white">
                          {usage.remaining} / {usage.limit}
                        </span>
                      </div>
                      <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-white/[0.06]">
                        <div
                          className="h-full rounded-full bg-[#7C6CF6] transition-[width]"
                          style={{
                            width: `${Math.min(100, (usage.used / Math.max(1, usage.limit)) * 100)}%`,
                          }}
                        />
                      </div>
                      <div className="mt-2.5 flex items-center justify-between text-xs text-zinc-400">
                        <span className="tabular-nums">{usage.used} sent this window</span>
                        <span className="tabular-nums">Window resets in ~{resetMinutes} min</span>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div className="rounded-xl border border-white/[0.08] bg-[#101116] p-4">
                        <div className="text-xs text-zinc-400">Prompt Tokens (Session)</div>
                        <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-white">
                          {usage.totalPromptTokens.toLocaleString()}
                        </div>
                      </div>
                      <div className="rounded-xl border border-white/[0.08] bg-[#101116] p-4">
                        <div className="text-xs text-zinc-400">Output Tokens (Session)</div>
                        <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-white">
                          {usage.totalOutputTokens.toLocaleString()}
                        </div>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-xl border border-white/[0.08] bg-[#101116] p-4 text-xs text-zinc-400">
                    Loading live server usage counters...
                  </div>
                )}
              </div>
            )}

            {activeSection === 'about' && (
              <div className="space-y-5">
                <div className="flex items-center gap-4 rounded-xl border border-white/[0.08] bg-[#101116] p-4">
                  <img
                    src={APP_ICON_PATH}
                    alt="NamelessAI Desktop icon"
                    referrerPolicy="no-referrer"
                    className="h-14 w-14 rounded-xl border border-white/[0.1] object-cover"
                  />
                  <div>
                    <h4 className="font-display text-base font-semibold text-white">
                      {settings.assistantName} Desktop
                    </h4>
                    <p className="mt-0.5 text-xs text-zinc-400">
                      Version {APP_VERSION} · Nameless Labs · {getRuntimeLabel()}
                    </p>
                  </div>
                </div>

                {/* Windows Installer Build Kit & Release Workflow */}
                <div className="rounded-xl border border-white/[0.08] bg-[#101116] p-4 space-y-3">
                  <h4 className="font-display text-sm font-semibold text-white">
                    Windows Installer & Portable Distribution
                  </h4>
                  <p className="text-xs leading-relaxed text-zinc-400">
                    The complete Electron desktop app (<code>/desktop</code>) and Windows GitHub Actions release pipeline (<code>.github/workflows/build-desktop.yml</code>) are included in this project. Because this workspace runs inside a Linux web sandbox, Windows <code>.exe</code> packaging must run on Windows 10/11 or via the included GitHub Actions <code>windows-latest</code> workflow to generate <code>NamelessAI-Setup.exe</code> and <code>NamelessAI-Desktop.zip</code>.
                  </p>
                  <div className="flex flex-wrap items-center gap-2.5 pt-1">
                    <a
                      href="/api/desktop/export-kit"
                      download="NamelessAI-Desktop-BuildKit.zip"
                      className="inline-flex items-center gap-2 rounded-xl bg-[#7C6CF6] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#6D5CE8]"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>Download Electron Desktop Kit (.zip)</span>
                    </a>
                    <a
                      href="https://github.com/Vexedhere/namelessai"
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.1] px-3.5 py-2 text-xs font-medium text-zinc-300 hover:border-white/[0.2] hover:text-white"
                    >
                      <span>GitHub Repository</span>
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  </div>
                </div>

                {/* Update Checker */}
                <div className="rounded-xl border border-white/[0.08] bg-[#101116] p-4">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <div className="text-sm font-medium text-white">Release Updates</div>
                      <div className="mt-0.5 text-xs text-zinc-400">
                        Checks GitHub Releases for Vexedhere/namelessai
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={checkingUpdate}
                      onClick={handleCheckUpdates}
                      className="rounded-lg border border-white/[0.1] bg-[#151720] px-3.5 py-2 text-xs font-medium text-white hover:border-white/[0.2] disabled:opacity-50"
                    >
                      {checkingUpdate ? 'Checking...' : 'Check for Updates'}
                    </button>
                  </div>

                  {updateResult && (
                    <div className="mt-3 border-t border-white/[0.06] pt-3 text-xs text-zinc-300">
                      {updateResult.status === 'update_available' && (
                        <span>
                          Version {updateResult.latestVersion} is available.{' '}
                          <a
                            href={updateResult.releaseUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="text-[#93C5FD] underline"
                          >
                            View release
                          </a>
                        </span>
                      )}
                      {updateResult.status === 'up_to_date' && (
                        <span>You are running the latest version ({updateResult.currentVersion}).</span>
                      )}
                      {updateResult.status === 'no_releases' && (
                        <span>
                          No published GitHub Releases found yet on Vexedhere/namelessai. Push tag <code>v1.0.0</code> with the included workflow to publish <code>NamelessAI-Setup.exe</code>.
                        </span>
                      )}
                      {updateResult.status === 'unreachable' && (
                        <span>Could not reach GitHub Releases right now. Check network connectivity.</span>
                      )}
                    </div>
                  )}
                </div>

                {!isElectronRuntime() && (
                  <p className="text-xs text-zinc-500">
                    Running in browser preview mode. Native Windows tray, global Ctrl+Shift+Space hotkey, and local app launches activate automatically when launched inside Electron.
                  </p>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
