import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
} from 'react';
import {
  ArrowUp,
  AudioLines,
  Download,
  FileText,
  FolderOpen,
  Maximize2,
  Mic,
  Minus,
  PanelLeft,
  Paperclip,
  Plus,
  Search,
  Settings,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import {
  ALLOWLISTED_APP_META,
  APP_ICON_PATH,
  DEFAULT_SETTINGS,
  type AllowlistedAppId,
  type AppSettings,
  type ChatAttachment,
  type ChatMessage,
  type Conversation,
  type DesktopPermissionsConfig,
  type ToolProposal,
  type UsageSnapshot,
} from './types';
import { ParticleField } from './components/ParticleField';
import { MarkdownRenderer } from './components/MarkdownRenderer';
import { PermissionCard } from './components/PermissionCard';
import { VoiceMode } from './components/VoiceMode';
import { SettingsModal } from './components/SettingsModal';
import { ToastStack, type ToastNotice } from './components/ToastStack';
import {
  executeApprovedToolAction,
  isElectronRuntime,
} from './lib/desktopBridge';

const STORAGE_SETTINGS_KEY = 'namelessai_desktop_settings_v1';
const STORAGE_CONVERSATIONS_KEY = 'namelessai_desktop_conversations_v1';

function loadInitialSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(STORAGE_SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      permissions: {
        ...DEFAULT_SETTINGS.permissions,
        ...(parsed.permissions || {}),
      },
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function loadInitialConversations(): Conversation[] {
  try {
    const raw = localStorage.getItem(STORAGE_CONVERSATIONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function createEmptyConversation(): Conversation {
  const now = Date.now();
  return {
    id: `conv_${now}_${Math.random().toString(36).slice(2, 7)}`,
    title: 'New Session',
    createdAt: now,
    updatedAt: now,
    messages: [],
  };
}

function fileToAttachment(file: File): Promise<ChatAttachment> {
  return new Promise((resolve, reject) => {
    const id = `att_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const isTextLike =
      file.type.startsWith('text/') ||
      /\.(md|txt|json|csv|ts|tsx|js|jsx|py|html|css|yml|yaml|xml|sql|sh|env)$/i.test(
        file.name
      );

    if (isTextLike && file.size <= 512 * 1024) {
      file
        .text()
        .then((textContent) =>
          resolve({
            id,
            name: file.name,
            mimeType: file.type || 'text/plain',
            size: file.size,
            textContent,
          })
        )
        .catch(reject);
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const base64 = result.includes(',') ? result.split(',')[1] : result;
      resolve({
        id,
        name: file.name,
        mimeType: file.type || 'application/octet-stream',
        size: file.size,
        dataBase64: base64,
      });
    };
    reader.onerror = () => reject(new Error(`Failed to read ${file.name}`));
    reader.readAsDataURL(file);
  });
}

function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

const STARTER_PROMPTS = [
  {
    title: 'Architecture Review',
    prompt:
      'Review our Electron desktop IPC architecture and outline the top 5 security checks for Windows 11.',
  },
  {
    title: 'Generate & Export PDF Brief',
    prompt:
      'Draft a concise technical release brief for NamelessAI Desktop v1.0 and prepare it as a downloadable PDF document.',
  },
  {
    title: 'Inspect a Local File',
    prompt:
      'Ask me to select a local code or text file so you can summarize its structure and suggest improvements.',
  },
  {
    title: 'Desktop Action Request',
    prompt:
      'Request permission to open Visual Studio Code and explain what happens when I approve.',
  },
];

export default function App() {
  const [settings, setSettings] = useState<AppSettings>(loadInitialSettings);
  const [conversations, setConversations] = useState<Conversation[]>(
    loadInitialConversations
  );
  const [activeConversationId, setActiveConversationId] = useState<string>(() => {
    const existing = loadInitialConversations();
    return existing[0]?.id || '';
  });
  const [viewMode, setViewMode] = useState<'chat' | 'voice'>(() => {
    const loaded = loadInitialSettings();
    return loaded.defaultView;
  });

  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [composerText, setComposerText] = useState('');
  const [attachments, setAttachments] = useState<ChatAttachment[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [responseFlash, setResponseFlash] = useState(false);
  const [toastMessage, setToastMessage] = useState('');
  const [stormTrigger, setStormTrigger] = useState(0);
  const [responsePulse, setResponsePulse] = useState(0);
  const [completionToast, setCompletionToast] = useState<{ title: string; body: string } | null>(null);
  const [responsePulse, setResponsePulse] = useState(false);
  const [toast, setToast] = useState<ToastNotice | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<
    'general' | 'about' | 'usage' | 'permissions'
  >('general');
  const [usage, setUsage] = useState<UsageSnapshot | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const abortControllerRef = useRef<AbortController | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);

  const isElectron = isElectronRuntime();

  useEffect(() => {
    if (!completionToast) return;
    const timeout = window.setTimeout(() => setCompletionToast(null), 4200);
    return () => window.clearTimeout(timeout);
  }, [completionToast]);

  // Persist settings & apply accent theme attribute
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // Ignore quota issues
    }
    document.documentElement.setAttribute('data-accent', settings.accentTheme);
    document.documentElement.setAttribute('data-theme', settings.uiTheme || 'obsidian');
  }, [settings]);

  // Persist conversations (strip large raw base64 blobs from localStorage to stay clean)
  useEffect(() => {
    try {
      const compact = conversations.slice(0, 40).map((conv) => ({
        ...conv,
        messages: conv.messages.map((m) => ({
          ...m,
          attachments: m.attachments?.map((a) => ({
            id: a.id,
            name: a.name,
            mimeType: a.mimeType,
            size: a.size,
          })),
        })),
      }));
      localStorage.setItem(STORAGE_CONVERSATIONS_KEY, JSON.stringify(compact));
    } catch {
      // Ignore storage quota overflow
    }
  }, [conversations]);

  const fetchUsage = useCallback(async () => {
    try {
      const res = await fetch('/api/usage');
      if (res.ok) {
        const data = (await res.json()) as UsageSnapshot;
        setUsage(data);
      }
    } catch {
      // Non-fatal
    }
  }, []);

  useEffect(() => {
    void fetchUsage();
  }, [fetchUsage]);

  const activeConversation = useMemo(() => {
    return conversations.find((c) => c.id === activeConversationId) || null;
  }, [conversations, activeConversationId]);

  const filteredConversations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter(
      (c) =>
        c.title.toLowerCase().includes(q) ||
        c.messages.some((m) => m.content.toLowerCase().includes(q))
    );
  }, [conversations, searchQuery]);

  const latestAssistantMsg = useMemo(() => {
    if (!activeConversation) return null;
    for (let i = activeConversation.messages.length - 1; i >= 0; i--) {
      const m = activeConversation.messages[i];
      if (m.role === 'assistant' && m.content.trim()) return m;
    }
    return null;
  }, [activeConversation]);

  // Smooth scroll when messages update
  useEffect(() => {
    if (viewMode === 'chat') {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [activeConversation?.messages.length, isStreaming, viewMode]);

  const handleUpdateSettings = useCallback((patch: Partial<AppSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleUpdatePermissions = useCallback(
    (patch: Partial<DesktopPermissionsConfig>) => {
      setSettings((prev) => ({
        ...prev,
        permissions: { ...prev.permissions, ...patch },
      }));
    },
    []
  );

  const startNewChat = useCallback(() => {
    const next = createEmptyConversation();
    setConversations((prev) => [next, ...prev]);
    setActiveConversationId(next.id);
    setViewMode('chat');
    setComposerText('');
    setAttachments([]);
    setTimeout(() => composerRef.current?.focus(), 40);
  }, []);

  // Global & local keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      const ctrlOrMeta = e.ctrlKey || e.metaKey;

      if (settings.globalShortcutEnabled && ctrlOrMeta && e.shiftKey && e.code === 'Space') {
        e.preventDefault();
        setViewMode((prev) => (prev === 'voice' ? 'chat' : 'voice'));
        return;
      }

      if (ctrlOrMeta && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSidebarOpen(true);
        setTimeout(() => searchInputRef.current?.focus(), 40);
        return;
      }

      if (ctrlOrMeta && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        startNewChat();
        return;
      }

      if (ctrlOrMeta && e.key === ',') {
        e.preventDefault();
        setSettingsTab('general');
        setSettingsOpen((prev) => !prev);
        return;
      }

      if (e.key === 'Escape' && settingsOpen) {
        setSettingsOpen(false);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [settings.globalShortcutEnabled, settingsOpen, startNewChat]);

  // Subscribe to Electron global Ctrl+Shift+Space event
  useEffect(() => {
    if (!window.namelessDesktop?.system.onGlobalShortcut) return;
    return window.namelessDesktop.system.onGlobalShortcut(() => {
      setViewMode((prev) => (prev === 'voice' ? 'chat' : 'voice'));
    });
  }, []);

  const stopGeneration = useCallback(() => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setIsStreaming(false);
  }, []);

  const sendMessage = useCallback(
    async (overrideText?: string, overrideAttachments?: ChatAttachment[]) => {
      const textToSend = (overrideText ?? composerText).trim();
      const filesToSend = overrideAttachments ?? attachments;

      if ((!textToSend && filesToSend.length === 0) || isStreaming) return;

      // Ensure an active conversation exists
      let targetConvId = activeConversationId;
      let existingMessages: ChatMessage[] = [];

      const found = conversations.find((c) => c.id === activeConversationId);
      if (!found) {
        const fresh = createEmptyConversation();
        targetConvId = fresh.id;
        setConversations((prev) => [fresh, ...prev]);
        setActiveConversationId(fresh.id);
      } else {
        existingMessages = found.messages;
      }

      const now = Date.now();
      const userMessage: ChatMessage = {
        id: `msg_u_${now}`,
        role: 'user',
        content: textToSend,
        createdAt: now,
        attachments: filesToSend.length > 0 ? filesToSend : undefined,
      };

      const assistantMsgId = `msg_a_${now + 1}`;
      const assistantPlaceholder: ChatMessage = {
        id: assistantMsgId,
        role: 'assistant',
        content: '',
        createdAt: now + 1,
        modelUsed: settings.model,
      };

      const autoTitle =
        settings.autoTitleChats && existingMessages.length === 0
          ? (textToSend || filesToSend[0]?.name || 'New Session').slice(0, 42)
          : undefined;

      setConversations((prev) =>
        prev.map((conv) =>
          conv.id === targetConvId
            ? {
                ...conv,
                title: autoTitle || conv.title,
                updatedAt: now,
                messages: [...conv.messages, userMessage, assistantPlaceholder],
              }
            : conv
        )
      );

      if (overrideText === undefined) setComposerText('');
      if (overrideAttachments === undefined) setAttachments([]);
      setUploadError(null);
      setIsStreaming(true);

      if (settings.responseStormEnabled && settings.particlesEnabled) {
        setStormTrigger((n) => n + 1);
      }

      const controller = new AbortController();
      abortControllerRef.current = controller;

      // Build enabled tools array from genuine user Desktop Permissions
      const allowedAppIds = (Object.keys(ALLOWLISTED_APP_META) as AllowlistedAppId[]).filter(
        (id) => settings.permissions[id] === 'ask'
      );
      const enabledTools: string[] = [];
      if (allowedAppIds.length > 0) enabledTools.push('open_desktop_app');
      if (settings.permissions.read_files === 'ask') enabledTools.push('select_and_read_file');
      if (settings.permissions.save_files === 'ask') enabledTools.push('save_generated_file');
      if (settings.permissions.create_pdf === 'ask') enabledTools.push('create_pdf_document');

      const historyPayload = [...existingMessages, userMessage].map((m) => ({
        role: m.role,
        content: m.content,
        attachments: m.attachments?.map((a) => ({
          name: a.name,
          mimeType: a.mimeType,
          dataBase64: a.dataBase64,
          textContent: a.textContent,
        })),
      }));

      const endpointBase =
        settings.backendMode === 'custom' && settings.customBackendUrl.trim()
          ? settings.customBackendUrl.trim().replace(/\/+$/, '')
          : '';

      try {
        const res = await fetch(`${endpointBase}/api/chat/stream`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            messages: historyPayload,
            model: settings.model,
            thinkingLevel: settings.reasoningLevel,
            runtimeMode: isElectron ? 'electron' : 'web',
            enabledTools,
            allowedAppIds,
            settings: {
              assistantName: settings.assistantName,
              userName: settings.userName,
              tone: settings.tone,
              systemInstructions: settings.systemInstructions,
            },
          }),
        });

        if (!res.ok || !res.body) {
          let errMsg = `Request failed (${res.status}).`;
          try {
            const errJson = (await res.json()) as { error?: string; usage?: UsageSnapshot };
            if (errJson.error) errMsg = errJson.error;
            if (errJson.usage) setUsage(errJson.usage);
          } catch {
            // Keep HTTP status message
          }
          setConversations((prev) =>
            prev.map((conv) =>
              conv.id === targetConvId
                ? {
                    ...conv,
                    messages: conv.messages.map((m) =>
                      m.id === assistantMsgId ? { ...m, error: errMsg } : m
                    ),
                  }
                : conv
            )
          );
          return;
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let accumulatedText = '';

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          const lines = buffer.split('\n\n');
          buffer = lines.pop() || '';

          for (const block of lines) {
            const dataLine = block
              .split('\n')
              .find((l) => l.startsWith('data: '));
            if (!dataLine) continue;

            try {
              const event = JSON.parse(dataLine.slice(6)) as {
                type: string;
                delta?: string;
                message?: string;
                call?: {
                  id: string;
                  name: ToolProposal['name'];
                  args: Record<string, unknown>;
                };
                tokenUsage?: { promptTokens: number; outputTokens: number };
                usage?: UsageSnapshot;
              };

              if (event.type === 'text' && event.delta) {
                accumulatedText += event.delta;
                const snapshot = accumulatedText;
                setConversations((prev) =>
                  prev.map((conv) =>
                    conv.id === targetConvId
                      ? {
                          ...conv,
                          messages: conv.messages.map((m) =>
                            m.id === assistantMsgId ? { ...m, content: snapshot } : m
                          ),
                        }
                      : conv
                  )
                );
              } else if (event.type === 'tool_call' && event.call) {
                const proposal: ToolProposal = {
                  id: event.call.id,
                  name: event.call.name,
                  args: event.call.args || {},
                  status: 'pending',
                };
                setConversations((prev) =>
                  prev.map((conv) =>
                    conv.id === targetConvId
                      ? {
                          ...conv,
                          messages: conv.messages.map((m) =>
                            m.id === assistantMsgId
                              ? {
                                  ...m,
                                  toolProposals: [...(m.toolProposals || []), proposal],
                                }
                              : m
                          ),
                        }
                      : conv
                  )
                );
              } else if (event.type === 'usage') {
                if (event.usage) setUsage(event.usage);
                if (event.tokenUsage) {
                  setConversations((prev) =>
                    prev.map((conv) =>
                      conv.id === targetConvId
                        ? {
                            ...conv,
                            messages: conv.messages.map((m) =>
                              m.id === assistantMsgId
                                ? { ...m, tokenUsage: event.tokenUsage }
                                : m
                            ),
                          }
                        : conv
                    )
                  );
                }
              } else if (event.type === 'error') {
                if (event.usage) setUsage(event.usage);
                setConversations((prev) =>
                  prev.map((conv) =>
                    conv.id === targetConvId
                      ? {
                          ...conv,
                          messages: conv.messages.map((m) =>
                            m.id === assistantMsgId
                              ? {
                                  ...m,
                                  error: event.message || 'Streaming error occurred.',
                                }
                              : m
                          ),
                        }
                      : conv
                  )
                );
              }
            } catch {
              // Ignore malformed SSE fragment
            }
          }
        }

        if (accumulatedText.trim()) {
          setResponseFlash(true);
          setToastMessage(`${settings.assistantName} has finished responding`);
          window.setTimeout(() => setResponseFlash(false), 1500);
          window.setTimeout(() => setToastMessage(''), 3600);
        }

        // Notify if unfocused and enabled
        if (
          settings.notificationsEnabled &&
          settings.notifyOnComplete &&
          document.hidden &&
          accumulatedText.trim()
        ) {
          if (window.namelessDesktop?.system.showNotification) {
            void window.namelessDesktop.system.showNotification(
              `${settings.assistantName} finished responding`,
              accumulatedText.slice(0, 110)
            );
          } else if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
            new Notification(`${settings.assistantName} finished responding`, {
              body: accumulatedText.slice(0, 110),
            });
          }
        }
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          const message =
            err instanceof Error ? err.message : 'Network error connecting to AI backend.';
          setConversations((prev) =>
            prev.map((conv) =>
              conv.id === targetConvId
                ? {
                    ...conv,
                    messages: conv.messages.map((m) =>
                      m.id === assistantMsgId ? { ...m, error: message } : m
                    ),
                  }
                : conv
            )
          );
        }
      } finally {
        setIsStreaming(false);
        abortControllerRef.current = null;
        if (!controller.signal.aborted && accumulatedText.trim()) {
          if (settings.responseStormEnabled && settings.particlesEnabled) {
            setStormTrigger((n) => n + 1);
          }
          setResponsePulse(true);
          window.setTimeout(() => setResponsePulse(false), 1250);
          setToast({
            id: Date.now(),
            title: 'Response ready',
            body: `${settings.assistantName} finished answering your message.`,
            kind: 'success',
          });
        }
      }
    },
    [
      activeConversationId,
      attachments,
      composerText,
      conversations,
      isElectron,
      isStreaming,
      settings,
    ]
  );

  const updateProposalInConversation = useCallback(
    (messageId: string, proposalId: string, patch: Partial<ToolProposal>) => {
      setConversations((prev) =>
        prev.map((conv) =>
          conv.id === activeConversationId
            ? {
                ...conv,
                messages: conv.messages.map((m) =>
                  m.id === messageId
                    ? {
                        ...m,
                        toolProposals: m.toolProposals?.map((p) =>
                          p.id === proposalId ? { ...p, ...patch } : p
                        ),
                      }
                    : m
                ),
              }
            : conv
        )
      );
    },
    [activeConversationId]
  );

  const handleApproveProposal = useCallback(
    async (messageId: string, proposal: ToolProposal) => {
      const outcome = await executeApprovedToolAction(proposal);
      updateProposalInConversation(messageId, proposal.id, {
        status: outcome.status,
        resultMessage: outcome.message,
        resultDetail: outcome.detail,
      });

      if (outcome.followUpContext) {
        await sendMessage(outcome.followUpContext, []);
      }
    },
    [sendMessage, updateProposalInConversation]
  );

  const handleDenyProposal = useCallback(
    (messageId: string, proposal: ToolProposal) => {
      updateProposalInConversation(messageId, proposal.id, {
        status: 'denied',
      });
    },
    [updateProposalInConversation]
  );

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    setUploadError(null);
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    const oversized = files.find((f) => f.size > 8 * 1024 * 1024);
    if (oversized) {
      setUploadError(`"${oversized.name}" exceeds the 8 MB upload limit.`);
      return;
    }

    try {
      const loaded = await Promise.all(files.slice(0, 4).map(fileToAttachment));
      setAttachments((prev) => [...prev, ...loaded].slice(0, 5));
    } catch {
      setUploadError('Could not read one of the selected files.');
    }
  };

  const handleComposerKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void sendMessage();
    }
  };

  const handleDeleteConversation = (id: string) => {
    setConversations((prev) => {
      const next = prev.filter((c) => c.id !== id);
      if (activeConversationId === id) {
        setActiveConversationId(next[0]?.id || '');
      }
      return next;
    });
  };

  const handleExportAllData = () => {
    const payload = JSON.stringify(
      { exportedAt: new Date().toISOString(), settings, conversations },
      null,
      2
    );
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `namelessai-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleClearAllConversations = () => {
    setConversations([]);
    setActiveConversationId('');
  };

  return (
    <div className="relative flex h-screen w-screen overflow-hidden bg-[#08090C] text-[#F2F4F8]">
      {/* GPU-friendly floating particle canvas */}
      <ParticleField
        enabled={settings.particlesEnabled}
        density={settings.particleDensity}
        cursorReactivity={settings.cursorReactivity}
        stormTrigger={stormTrigger}
        isActiveResponse={isStreaming}
        reducedMotionOverride={settings.reducedMotionOverride}
        accentTheme={settings.accentTheme}
      />

      {/* Ambient radial lighting for active assistant state */}
      {isStreaming && (
        <div
          aria-hidden="true"
          className="assistant-active-aura pointer-events-none fixed inset-x-0 top-0 z-0 h-72"
          style={{
            background:
              'radial-gradient(60% 100% at 50% 0%, var(--accent-glow) 0%, transparent 100%)',
          }}
        />
      )}

      {responsePulse && (
        <div aria-hidden="true" className="response-complete-flash fixed inset-0 z-[5]" />
      )}

      {/* Left Sidebar Navigation */}
      <AnimatePresence initial={false}>
        {sidebarOpen && (
          <motion.aside
            initial={{ x: -24, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: -24, opacity: 0 }}
            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            className="relative z-20 flex w-64 shrink-0 flex-col border-r border-white/[0.07] bg-[#0B0C10]/90 backdrop-blur-md"
          >
            {/* Sidebar Brand Header */}
            <div className="flex h-14 items-center justify-between border-b border-white/[0.06] px-4 app-drag-region">
              <div className="flex items-center gap-2.5 min-w-0 app-no-drag">
                <img
                  src={APP_ICON_PATH}
                  alt="NamelessAI icon"
                  referrerPolicy="no-referrer"
                  className="h-7 w-7 rounded-lg border border-white/[0.1] object-cover shrink-0"
                />
                <span className="font-display text-sm font-semibold tracking-tight text-white truncate">
                  {settings.assistantName}
                </span>
              </div>
              <button
                type="button"
                onClick={startNewChat}
                title="New Session (Ctrl+N)"
                className="app-no-drag flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.08] bg-[#101116] text-zinc-300 transition-colors hover:border-white/[0.18] hover:text-white"
              >
                <Plus className="h-4 w-4" />
              </button>
            </div>

            {/* Search Input */}
            <div className="p-3">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search sessions..."
                  className="w-full rounded-lg border border-white/[0.07] bg-[#101116] py-2 pl-8.5 pr-3 text-xs text-zinc-200 placeholder:text-zinc-500 focus:border-[#7C6CF6]/70 focus:outline-none"
                />
              </div>
            </div>

            {/* Conversation History */}
            <div className="flex-1 overflow-y-auto px-2.5 pb-3">
              {filteredConversations.length === 0 ? (
                <div className="px-2.5 py-6 text-xs text-zinc-500">
                  {searchQuery
                    ? 'No matching sessions found.'
                    : 'Your conversations appear here and persist across restarts.'}
                </div>
              ) : (
                <div className="space-y-0.5">
                  {filteredConversations.map((conv) => {
                    const isActive = conv.id === activeConversationId;
                    return (
                      <div
                        key={conv.id}
                        className={`group flex items-center justify-between gap-1 rounded-lg px-2.5 py-2 text-xs transition-colors ${
                          isActive
                            ? 'bg-white/[0.08] text-white'
                            : 'text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setActiveConversationId(conv.id);
                            setViewMode('chat');
                          }}
                          className="flex-1 truncate text-left font-medium"
                        >
                          {conv.title}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteConversation(conv.id)}
                          aria-label={`Delete ${conv.title}`}
                          className="opacity-0 rounded p-1 text-zinc-500 transition-opacity hover:text-rose-300 group-hover:opacity-100 focus:opacity-100"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Sidebar Footer: Usage Readout + Desktop Installer Kit + Settings */}
            <div className="border-t border-white/[0.06] p-3 space-y-2.5">
              {usage && (
                <button
                  type="button"
                  onClick={() => {
                    setSettingsTab('usage');
                    setSettingsOpen(true);
                  }}
                  className="block w-full rounded-lg border border-white/[0.06] bg-[#101116] px-3 py-2 text-left transition-colors hover:border-white/[0.14]"
                >
                  <div className="flex items-center justify-between text-[11px] text-zinc-400">
                    <span>Hourly Allowance</span>
                    <span className="font-mono tabular-nums text-zinc-200">
                      {usage.remaining}/{usage.limit}
                    </span>
                  </div>
                  <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-white/[0.07]">
                    <div
                      className="h-full rounded-full bg-[#7C6CF6]"
                      style={{
                        width: `${Math.min(100, (usage.used / Math.max(1, usage.limit)) * 100)}%`,
                      }}
                    />
                  </div>
                </button>
              )}

              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setSettingsTab('general');
                    setSettingsOpen(true);
                  }}
                  className="flex flex-1 items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-zinc-300 transition-colors hover:bg-white/[0.05] hover:text-white whitespace-nowrap"
                >
                  <Settings className="h-3.5 w-3.5 text-zinc-400" />
                  <span>Settings</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSettingsTab('about');
                    setSettingsOpen(true);
                  }}
                  title="Windows Desktop Installer Kit"
                  className="flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#101116] px-2.5 py-2 text-xs font-medium text-zinc-300 transition-colors hover:border-white/[0.16] hover:text-white whitespace-nowrap shrink-0"
                >
                  <Download className="h-3.5 w-3.5 text-[#A59BFF]" />
                  <span>Windows Kit</span>
                </button>
              </div>
            </div>
          </motion.aside>
        )}
      </AnimatePresence>

      {/* Main Desktop Viewport */}
      <div className="relative z-10 flex flex-1 flex-col min-w-0">
        {/* Top Application Header / Titlebar */}
        <header className="flex h-14 shrink-0 items-center justify-between gap-6 border-b border-white/[0.06] bg-[#08090C]/75 px-5 backdrop-blur-md app-drag-region">
          <div className="flex items-center gap-3 min-w-0 app-no-drag">
            <button
              type="button"
              onClick={() => setSidebarOpen((v) => !v)}
              aria-label="Toggle sidebar"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-white shrink-0"
            >
              <PanelLeft className="h-4 w-4" />
            </button>
            <div className="flex items-center gap-2 text-xs text-zinc-400 truncate">
              <span className="font-display text-sm font-medium text-white truncate">
                {activeConversation?.title || settings.assistantName}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-[11px] text-zinc-400 whitespace-nowrap">
                {settings.model === 'gemini-4-hydrogen' ? 'Hydrogen' : 'Flash Lite'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 app-no-drag shrink-0">
            <button
              type="button"
              onClick={() => setViewMode((v) => (v === 'voice' ? 'chat' : 'voice'))}
              className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                viewMode === 'voice'
                  ? 'border-[#7C6CF6]/60 bg-[#7C6CF6]/15 text-white'
                  : 'border-white/[0.08] bg-[#101116] text-zinc-300 hover:border-white/[0.16] hover:text-white'
              }`}
            >
              <AudioLines className="h-3.5 w-3.5" />
              <span>{viewMode === 'voice' ? 'Chat View' : 'Voice Mode'}</span>
            </button>

            {isElectron && (
              <div className="ml-2 flex items-center gap-1 border-l border-white/[0.08] pl-2">
                <button
                  type="button"
                  onClick={() => void window.namelessDesktop?.windowControls.minimize()}
                  aria-label="Minimize window"
                  className="flex h-7 w-7 items-center justify-center rounded-md text-zinc-400 hover:bg-white/[0.07] hover:text-white"
                >
                  <Minus className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => void window.namelessDesktop?.windowControls.maximizeToggle()}
                  aria-label="Maximize window"
                  className="flex h-7 w-7 items-center justify-center rounded-md text-zinc-400 hover:bg-white/[0.07] hover:text-white"
                >
                  <Maximize2 className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  onClick={() => void window.namelessDesktop?.windowControls.close()}
                  aria-label="Close window"
                  className="flex h-7 w-7 items-center justify-center rounded-md text-zinc-400 hover:bg-rose-500/80 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>
        </header>

        {/* Main View: Voice Orb OR Chat Stream */}
        {viewMode === 'voice' ? (
          <VoiceMode
            assistantName={settings.assistantName}
            settings={settings}
            isStreaming={isStreaming}
            latestAssistantReply={latestAssistantMsg?.content || ''}
            latestReplyId={latestAssistantMsg?.id || ''}
            onSendTranscript={(spoken) => {
              void sendMessage(spoken, []);
            }}
            onStopGeneration={stopGeneration}
            onCloseVoiceMode={() => setViewMode('chat')}
          />
        ) : (
          <div className="flex flex-1 flex-col overflow-hidden">
            {/* Scrollable Messages Viewport */}
            <div className="flex-1 overflow-y-auto px-5 py-6">
              {!activeConversation || activeConversation.messages.length === 0 ? (
                <div className="mx-auto flex h-full max-w-3xl flex-col items-center justify-center py-8 text-center">
                  <div className="relative mb-6">
                    <div
                      aria-hidden="true"
                      className="absolute -inset-4 rounded-3xl opacity-50 blur-2xl"
                      style={{ background: 'var(--accent-glow)' }}
                    />
                    <img
                      src={APP_ICON_PATH}
                      alt="NamelessAI emblem"
                      referrerPolicy="no-referrer"
                      className="relative h-16 w-16 rounded-2xl border border-white/[0.12] object-cover"
                    />
                  </div>

                  <h1 className="font-display text-3xl font-semibold tracking-tight text-white">
                    {settings.userName
                      ? `Ready when you are, ${settings.userName}.`
                      : `${settings.assistantName} Desktop`}
                  </h1>
                  <p className="mt-2.5 max-w-xl text-sm leading-relaxed text-zinc-400">
                    Streaming Gemini assistant by Nameless Labs with permission-gated Windows controls, local file inspection, PDF generation, and hands-free voice.
                  </p>

                  <div className="mt-8 grid w-full max-w-2xl grid-cols-1 gap-2.5 sm:grid-cols-2">
                    {STARTER_PROMPTS.map((item) => (
                      <button
                        key={item.title}
                        type="button"
                        onClick={() => void sendMessage(item.prompt, [])}
                        className="interactive-surface rounded-xl border border-white/[0.08] bg-[#101116]/90 p-4 text-left"
                      >
                        <div className="font-display text-sm font-medium text-white">
                          {item.title}
                        </div>
                        <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-zinc-400">
                          {item.prompt}
                        </p>
                      </button>
                    ))}
                  </div>

                  <div className="mt-6 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-xs text-zinc-500">
                    <span>Ctrl+Shift+Space for Voice</span>
                    <span aria-hidden="true">·</span>
                    <span>Ctrl+K to Search</span>
                    <span aria-hidden="true">·</span>
                    <button
                      type="button"
                      onClick={() => {
                        setSettingsTab('permissions');
                        setSettingsOpen(true);
                      }}
                      className="text-zinc-400 underline underline-offset-4 hover:text-white"
                    >
                      Configure Desktop Permissions
                    </button>
                  </div>
                </div>
              ) : (
                <div
                  className={`mx-auto w-full max-w-3xl ${
                    settings.compactDensity ? 'space-y-4' : 'space-y-6'
                  }`}
                >
                  {activeConversation.messages.map((msg, idx) => {
                    const isLastAssistant =
                      msg.role === 'assistant' &&
                      idx === activeConversation.messages.length - 1;

                    return (
                      <motion.div
                        key={msg.id}
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                        className={`flex flex-col ${
                          msg.role === 'user' ? 'items-end' : 'items-start'
                        }`}
                      >
                        {msg.role === 'user' ? (
                          <div className="max-w-[82%] rounded-2xl border border-white/[0.09] bg-[#141620] px-4 py-3 text-sm leading-relaxed text-white">
                            {msg.attachments && msg.attachments.length > 0 && (
                              <div className="mb-2 flex flex-wrap gap-2 border-b border-white/[0.07] pb-2 text-xs text-zinc-300">
                                {msg.attachments.map((att) => (
                                  <span
                                    key={att.id}
                                    className="inline-flex items-center gap-1.5 font-mono text-[11px] text-zinc-300"
                                  >
                                    <FileText className="h-3.5 w-3.5 text-[#A59BFF]" />
                                    {att.name}
                                  </span>
                                ))}
                              </div>
                            )}
                            <p className="whitespace-pre-wrap break-words">{msg.content}</p>
                            <div className="mt-1.5 text-right font-mono text-[11px] tabular-nums text-zinc-500">
                              {formatTime(msg.createdAt)}
                            </div>
                          </div>
                        ) : (
                          <div className="w-full max-w-full">
                            <div className="mb-1.5 flex items-center gap-2 text-xs text-zinc-400">
                              <img
                                src={APP_ICON_PATH}
                                alt=""
                                referrerPolicy="no-referrer"
                                className="h-5 w-5 rounded-md border border-white/[0.1] object-cover"
                              />
                              <span className="font-display font-medium text-zinc-200">
                                {settings.assistantName}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono text-[11px] tabular-nums text-zinc-500">
                                {formatTime(msg.createdAt)}
                              </span>
                              {msg.tokenUsage && msg.tokenUsage.outputTokens > 0 && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-mono text-[11px] tabular-nums text-zinc-500">
                                    {msg.tokenUsage.outputTokens} tokens
                                  </span>
                                </>
                              )}
                            </div>

                            <div className="pl-7">
                              {msg.content ? (
                                <MarkdownRenderer content={msg.content} />
                              ) : isLastAssistant && isStreaming ? (
                                <div className="flex items-center gap-2 py-1 text-xs text-zinc-400">
                                  <span>Thinking and streaming response...</span>
                                </div>
                              ) : null}

                              {msg.toolProposals &&
                                msg.toolProposals.map((proposal) => (
                                  <PermissionCard
                                    key={proposal.id}
                                    proposal={proposal}
                                    permissions={settings.permissions}
                                    onApprove={(p) => handleApproveProposal(msg.id, p)}
                                    onDeny={(p) => handleDenyProposal(msg.id, p)}
                                  />
                                ))}

                              {msg.error && (
                                <div className="mt-2 rounded-xl border border-rose-500/25 bg-rose-950/30 px-4 py-3 text-xs text-rose-200">
                                  {msg.error}
                                </div>
                              )}
                            </div>
                          </div>
                        )}
                      </motion.div>
                    );
                  })}
                  <div ref={messagesEndRef} />
                </div>
              )}
            </div>

            {/* Floating Premium Chat Composer */}
            <div className="shrink-0 px-5 pb-5 pt-2">
              <div className="mx-auto max-w-3xl">
                {uploadError && (
                  <div className="mb-2 flex items-center justify-between rounded-lg border border-rose-500/25 bg-rose-950/30 px-3 py-2 text-xs text-rose-200">
                    <span>{uploadError}</span>
                    <button
                      type="button"
                      onClick={() => setUploadError(null)}
                      className="text-rose-300 hover:text-white"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}

                <div
                  className={`rounded-2xl border bg-[#101116]/95 p-2.5 backdrop-blur-md transition-all ${
                    isStreaming
                      ? 'border-[#7C6CF6]/45 shadow-[0_0_32px_-12px_var(--accent-glow)]'
                      : 'border-white/[0.09] focus-within:border-white/[0.18]'
                  }`}
                >
                  {attachments.length > 0 && (
                    <div className="mb-2 flex flex-wrap gap-2 border-b border-white/[0.06] px-2 pb-2">
                      {attachments.map((att) => (
                        <div
                          key={att.id}
                          className="flex items-center gap-2 rounded-lg border border-white/[0.08] bg-[#151720] px-2.5 py-1 text-xs text-zinc-200"
                        >
                          <FileText className="h-3.5 w-3.5 text-[#A59BFF]" />
                          <span className="max-w-[160px] truncate">{att.name}</span>
                          <span className="font-mono text-[10px] text-zinc-500">
                            {Math.max(1, Math.round(att.size / 1024))} KB
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setAttachments((prev) => prev.filter((x) => x.id !== att.id))
                            }
                            aria-label={`Remove ${att.name}`}
                            className="text-zinc-400 hover:text-white"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  <textarea
                    ref={composerRef}
                    rows={1}
                    value={composerText}
                    onChange={(e) => setComposerText(e.target.value)}
                    onKeyDown={handleComposerKeyDown}
                    placeholder={`Message ${settings.assistantName}, attach files, or ask to run a permitted desktop action...`}
                    className="max-h-44 min-h-[44px] w-full resize-none bg-transparent px-2.5 py-2 text-sm leading-relaxed text-white placeholder:text-zinc-500 focus:outline-none"
                  />

                  <div className="mt-1 flex items-center justify-between gap-2 px-1">
                    <div className="flex items-center gap-1">
                      <input
                        ref={fileInputRef}
                        type="file"
                        multiple
                        className="hidden"
                        onChange={handleFileChange}
                      />
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        title="Attach files (images, PDF, code, text)"
                        className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-white"
                      >
                        <Paperclip className="h-4 w-4" />
                      </button>

                      <button
                        type="button"
                        onClick={() => setViewMode('voice')}
                        title="Open Voice Orb (Ctrl+Shift+Space)"
                        className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-white"
                      >
                        <Mic className="h-4 w-4" />
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          void sendMessage(
                            'Please ask me to select a local file so you can inspect it.',
                            []
                          )
                        }
                        title="Permission-gated local file read"
                        className="hidden sm:inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-zinc-200 whitespace-nowrap"
                      >
                        <FolderOpen className="h-3.5 w-3.5" />
                        <span>Inspect File</span>
                      </button>
                    </div>

                    <div className="flex items-center gap-2">
                      <select
                        aria-label="Select AI model"
                        value={settings.model}
                        onChange={(e) =>
                          handleUpdateSettings({
                            model: e.target.value as AppSettings['model'],
                          })
                        }
                        className="rounded-lg border border-white/[0.07] bg-[#0B0C10] px-2.5 py-1.5 text-xs text-zinc-300 focus:border-[#7C6CF6] focus:outline-none"
                      >
                        <option value="gemini-4-hydrogen">Gemini 4 Hydrogen</option>
                        <option value="gemini-3.1-flash-lite">Gemini 3.1 Flash Lite</option>
                      </select>

                      {isStreaming ? (
                        <button
                          type="button"
                          onClick={stopGeneration}
                          aria-label="Stop response"
                          className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/[0.12] text-white transition-colors hover:bg-white/[0.2]"
                        >
                          <Square className="h-3.5 w-3.5" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void sendMessage()}
                          disabled={!composerText.trim() && attachments.length === 0}
                          aria-label="Send message"
                          className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#7C6CF6] text-white transition-colors hover:bg-[#6D5CE8] disabled:cursor-not-allowed disabled:opacity-35"
                        >
                          <ArrowUp className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      <ToastStack toast={toast} onDismiss={() => setToast(null)} />

      {/* Completion light: a brief ambient sweep after a successful AI response. */}
      <AnimatePresence>
        {responsePulse > 0 && (
          <motion.div
            key={responsePulse}
            initial={{ opacity: 0, scaleX: 0.55 }}
            animate={{ opacity: [0, 0.9, 0], scaleX: [0.55, 1, 1.08] }}
            exit={{ opacity: 0 }}
            transition={{ duration: 1.25, ease: 'easeOut' }}
            className="response-complete-light pointer-events-none fixed inset-x-[12%] top-0 z-[80] h-[3px] origin-center rounded-full"
            aria-hidden="true"
          />
        )}
      </AnimatePresence>

      {/* In-app completion notification */}
      <AnimatePresence>
        {completionToast && (
          <motion.div
            initial={{ opacity: 0, y: -16, x: 12, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, x: 0, scale: 1 }}
            exit={{ opacity: 0, y: -10, scale: 0.97 }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
            role="status"
            aria-live="polite"
            className="desktop-toast fixed right-5 top-5 z-[100] flex w-[min(360px,calc(100vw-2.5rem))] gap-3 rounded-2xl border px-4 py-3.5 shadow-2xl backdrop-blur-2xl"
          >
            <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-primary)]/15 text-[var(--accent-primary)]">
              <AudioLines className="h-4 w-4" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold text-[var(--theme-text,#f2f4f8)]">{completionToast.title}</span>
              <span className="mt-1 block text-xs leading-relaxed text-[var(--theme-muted,#9297a5)]">{completionToast.body}</span>
            </span>
            <button type="button" onClick={() => setCompletionToast(null)} aria-label="Dismiss notification" className="self-start rounded-md p-1 text-zinc-400 transition hover:bg-white/10 hover:text-white">
              <X className="h-3.5 w-3.5" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Full Settings Modal */}
      <SettingsModal
        isOpen={settingsOpen}
        initialSection={settingsTab}
        settings={settings}
        usage={usage}
        onUpdateSettings={handleUpdateSettings}
        onUpdatePermissions={handleUpdatePermissions}
        onClearAllConversations={handleClearAllConversations}
        onExportData={handleExportAllData}
        onRefreshUsage={fetchUsage}
        onClose={() => setSettingsOpen(false)}
      />
    </div>
  );
}
