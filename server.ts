import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';
import {
  GoogleGenAI,
  ThinkingLevel,
  Type,
  type FunctionDeclaration,
} from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';
const APP_VERSION = '1.0.0';
const WINDOW_MS = 60 * 60 * 1000; // 1 hour rolling window
const HOURLY_MESSAGE_LIMIT = 60;

interface UsageBucket {
  timestamps: number[];
  totalPromptTokens: number;
  totalOutputTokens: number;
}

const usageByClient = new Map<string, UsageBucket>();

function getClientKey(req: express.Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0].trim();
  }
  return req.socket.remoteAddress || 'local';
}

function getBucket(clientKey: string): UsageBucket {
  let bucket = usageByClient.get(clientKey);
  if (!bucket) {
    bucket = { timestamps: [], totalPromptTokens: 0, totalOutputTokens: 0 };
    usageByClient.set(clientKey, bucket);
  }
  const cutoff = Date.now() - WINDOW_MS;
  bucket.timestamps = bucket.timestamps.filter((ts) => ts > cutoff);
  return bucket;
}

function formatUsage(bucket: UsageBucket) {
  const used = bucket.timestamps.length;
  const remaining = Math.max(0, HOURLY_MESSAGE_LIMIT - used);
  const oldest = bucket.timestamps[0];
  const resetAt = oldest ? oldest + WINDOW_MS : Date.now() + WINDOW_MS;
  return {
    used,
    limit: HOURLY_MESSAGE_LIMIT,
    remaining,
    resetAt,
    totalPromptTokens: bucket.totalPromptTokens,
    totalOutputTokens: bucket.totalOutputTokens,
    tier: 'NamelessAI Desktop Workspace',
    windowMinutes: 60,
  };
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured on the server. Add your Gemini API key in Settings > Secrets.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

const ALLOWED_MODELS = new Set(['gemini-4-hydrogen', 'gemini-3.1-flash-lite']);

const ALL_TOOL_DECLARATIONS: Record<string, FunctionDeclaration> = {
  open_desktop_app: {
    name: 'open_desktop_app',
    description:
      'Request permission from the user to launch an allowlisted Windows desktop application (File Explorer, Google Chrome, Notepad, Calculator, or Visual Studio Code). Never claim the app is already open; always invoke this tool so the user can approve it.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        appId: {
          type: Type.STRING,
          description:
            'Must be one of: file_explorer, chrome, notepad, calculator, vscode',
        },
        reason: {
          type: Type.STRING,
          description:
            'Clear, concise explanation to the user of why you want to launch this application.',
        },
        targetUrl: {
          type: Type.STRING,
          description:
            'Optional https:// URL to open when appId is chrome.',
        },
      },
      required: ['appId', 'reason'],
    },
  },
  select_and_read_file: {
    name: 'select_and_read_file',
    description:
      'Request permission from the user to open a native file picker so they can explicitly choose a local file for you to inspect and read.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        reason: {
          type: Type.STRING,
          description: 'Why the user should select a file and how you will use it.',
        },
        suggestedExtensions: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description: 'Optional file extensions such as ["txt", "md", "json", "ts", "csv"].',
        },
      },
      required: ['reason'],
    },
  },
  save_generated_file: {
    name: 'save_generated_file',
    description:
      'Request permission from the user to save a newly generated text, code, markdown, JSON, or CSV file to their computer.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        filename: {
          type: Type.STRING,
          description: 'Suggested filename with extension, e.g. report.md or script.ts',
        },
        content: {
          type: Type.STRING,
          description: 'Full contents of the file to be saved.',
        },
        mimeType: {
          type: Type.STRING,
          description: 'MIME type such as text/markdown, text/plain, application/json.',
        },
        reason: {
          type: Type.STRING,
          description: 'Brief explanation of what this file contains.',
        },
      },
      required: ['filename', 'content', 'reason'],
    },
  },
  create_pdf_document: {
    name: 'create_pdf_document',
    description:
      'Request permission from the user to generate and export a formatted document or printable PDF report.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: {
          type: Type.STRING,
          description: 'Document title displayed at the top of the PDF.',
        },
        filename: {
          type: Type.STRING,
          description: 'Filename ending in .pdf, e.g. project-brief.pdf',
        },
        markdownContent: {
          type: Type.STRING,
          description: 'Well-structured markdown body content for the document.',
        },
        reason: {
          type: Type.STRING,
          description: 'Summary of the document being exported.',
        },
      },
      required: ['title', 'filename', 'markdownContent', 'reason'],
    },
  },
};

function buildSystemInstruction(opts: {
  assistantName?: string;
  userName?: string;
  tone?: string;
  customInstructions?: string;
  runtimeMode?: string;
  allowedAppIds?: string[];
}): string {
  const name = (opts.assistantName || 'NamelessAI').trim().slice(0, 48);
  const userName = (opts.userName || '').trim().slice(0, 48);
  const toneMap: Record<string, string> = {
    concise: 'Keep responses crisp, direct, and tightly edited without unnecessary filler.',
    balanced: 'Be articulate, calm, composed, and practical with clear structure.',
    technical: 'Use precise engineering terminology, clean code blocks, and concrete architectural detail.',
    executive: 'Lead with key takeaways, structured decisions, and actionable next steps.',
  };
  const toneLine = toneMap[opts.tone || 'balanced'] || toneMap.balanced;
  const allowedAppsText =
    opts.allowedAppIds && opts.allowedAppIds.length > 0
      ? opts.allowedAppIds.join(', ')
      : 'none currently enabled by user';

  return [
    `You are ${name}, a refined desktop AI assistant built by Nameless Labs.`,
    userName ? `Address the user as ${userName} when natural.` : '',
    toneLine,
    `Current client runtime: ${opts.runtimeMode === 'electron' ? 'NamelessAI Windows Electron Desktop' : 'NamelessAI Web Workspace'}.`,
    `Desktop Control Policy:`,
    `- You NEVER have unrestricted shell access or silent filesystem access.`,
    `- When the user asks to launch an application (${allowedAppsText}), pick and read a local file, save a generated file, or create a PDF/document, ALWAYS call the corresponding function tool so the UI presents a transparent permission approval prompt.`,
    `- Never pretend or fabricate that an app was opened or a file was saved without invoking the tool and receiving confirmation.`,
    `- If the user asks for an action that is disabled or outside the allowlist, politely explain the security boundary.`,
    opts.customInstructions ? `Additional user instructions:\n${opts.customInstructions.slice(0, 1500)}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

interface IncomingAttachment {
  name: string;
  mimeType: string;
  dataBase64?: string;
  textContent?: string;
}

interface IncomingMessage {
  role: 'user' | 'assistant';
  content: string;
  attachments?: IncomingAttachment[];
}

function buildGeminiContents(messages: IncomingMessage[]) {
  return messages.slice(-24).map((msg) => {
    const parts: Array<
      | { text: string }
      | { inlineData: { mimeType: string; data: string } }
    > = [];

    if (msg.attachments && Array.isArray(msg.attachments)) {
      for (const att of msg.attachments) {
        if (att.textContent) {
          parts.push({
            text: `[Attached file: ${att.name}]\n\`\`\`\n${att.textContent.slice(0, 40000)}\n\`\`\``,
          });
        } else if (att.dataBase64 && att.mimeType) {
          parts.push({
            inlineData: {
              mimeType: att.mimeType,
              data: att.dataBase64,
            },
          });
        }
      }
    }

    if (msg.content && msg.content.trim().length > 0) {
      parts.push({ text: msg.content });
    } else if (parts.length === 0) {
      parts.push({ text: ' ' });
    }

    return {
      role: msg.role === 'assistant' ? 'model' : 'user',
      parts,
    };
  });
}

function mapThinkingLevel(level?: string): ThinkingLevel {
  if (level === 'LOW') return ThinkingLevel.LOW;
  if (level === 'HIGH') return ThinkingLevel.HIGH;
  return ThinkingLevel.MEDIUM;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '16mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'NamelessAI Desktop API',
      version: APP_VERSION,
      hasApiKey: Boolean(process.env.GEMINI_API_KEY),
    });
  });

  app.get('/api/usage', (req, res) => {
    const bucket = getBucket(getClientKey(req));
    res.json(formatUsage(bucket));
  });

  app.get('/api/updates/check', async (_req, res) => {
    const repoUrl = 'https://github.com/Vexedhere/namelessai/releases';
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5000);
      const ghRes = await fetch(
        'https://api.github.com/repos/Vexedhere/namelessai/releases/latest',
        {
          headers: {
            Accept: 'application/vnd.github+json',
            'User-Agent': 'NamelessAI-Desktop',
          },
          signal: controller.signal,
        }
      );
      clearTimeout(timeout);

      if (ghRes.status === 404) {
        return res.json({
          currentVersion: APP_VERSION,
          latestVersion: null,
          updateAvailable: false,
          releaseUrl: repoUrl,
          status: 'no_releases',
        });
      }

      if (!ghRes.ok) {
        return res.json({
          currentVersion: APP_VERSION,
          latestVersion: null,
          updateAvailable: false,
          releaseUrl: repoUrl,
          status: 'unreachable',
        });
      }

      const release = (await ghRes.json()) as {
        tag_name?: string;
        html_url?: string;
        published_at?: string;
        body?: string;
      };
      const latestVersion = (release.tag_name || '').replace(/^v/i, '') || null;
      const updateAvailable = Boolean(latestVersion && latestVersion !== APP_VERSION);

      return res.json({
        currentVersion: APP_VERSION,
        latestVersion,
        updateAvailable,
        releaseUrl: release.html_url || repoUrl,
        publishedAt: release.published_at,
        notes: release.body ? release.body.slice(0, 600) : undefined,
        status: updateAvailable ? 'update_available' : 'up_to_date',
      });
    } catch {
      return res.json({
        currentVersion: APP_VERSION,
        latestVersion: null,
        updateAvailable: false,
        releaseUrl: repoUrl,
        status: 'unreachable',
      });
    }
  });

  app.get('/api/desktop/export-kit', async (_req, res) => {
    try {
      const zip = new JSZip();
      const desktopDir = path.join(__dirname, 'desktop');
      const workflowPath = path.join(__dirname, '.github', 'workflows', 'build-desktop.yml');
      const iconPath = path.join(
        __dirname,
        'src',
        'assets',
        'images',
        'namelessai_app_icon_1796823789659.jpg'
      );

      const addDirRecursive = (dirPath: string, zipPrefix: string) => {
        if (!fs.existsSync(dirPath)) return;
        const entries = fs.readdirSync(dirPath, { withFileTypes: true });
        for (const entry of entries) {
          if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === 'release') {
            continue;
          }
          const fullPath = path.join(dirPath, entry.name);
          const relZipPath = path.posix.join(zipPrefix, entry.name);
          if (entry.isDirectory()) {
            addDirRecursive(fullPath, relZipPath);
          } else {
            zip.file(relZipPath, fs.readFileSync(fullPath));
          }
        }
      };

      addDirRecursive(desktopDir, 'desktop');

      if (fs.existsSync(workflowPath)) {
        zip.file('.github/workflows/build-desktop.yml', fs.readFileSync(workflowPath));
      }

      if (fs.existsSync(iconPath)) {
        zip.file('desktop/assets/icon.jpg', fs.readFileSync(iconPath));
      }

      const buffer = await zip.generateAsync({
        type: 'nodebuffer',
        compression: 'DEFLATE',
        compressionOptions: { level: 6 },
      });

      res.setHeader('Content-Type', 'application/zip');
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="NamelessAI-Desktop-BuildKit.zip"'
      );
      res.send(buffer);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to package desktop kit.';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/chat/stream', async (req, res) => {
    const clientKey = getClientKey(req);
    const bucket = getBucket(clientKey);
    const usageBefore = formatUsage(bucket);

    if (usageBefore.remaining <= 0) {
      return res.status(429).json({
        error: 'Hourly message limit reached. Please wait for your window to reset.',
        usage: usageBefore,
      });
    }

    const {
      messages,
      model: requestedModel,
      thinkingLevel,
      settings,
      runtimeMode,
      enabledTools,
      allowedAppIds,
    } = req.body as {
      messages?: IncomingMessage[];
      model?: string;
      thinkingLevel?: string;
      settings?: {
        assistantName?: string;
        userName?: string;
        tone?: string;
        systemInstructions?: string;
      };
      runtimeMode?: string;
      enabledTools?: string[];
      allowedAppIds?: string[];
    };

    if (!Array.isArray(messages) || messages.length === 0) {
      return res.status(400).json({ error: 'Messages array is required.' });
    }

    const model =
      requestedModel && ALLOWED_MODELS.has(requestedModel)
        ? requestedModel
        : 'gemini-4-hydrogen';

    let ai: GoogleGenAI;
    try {
      ai = getGeminiClient();
    } catch (err) {
      return res.status(503).json({
        error: err instanceof Error ? err.message : 'AI service unavailable.',
      });
    }

    // Record this request in the real rolling window
    bucket.timestamps.push(Date.now());

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const sendEvent = (payload: Record<string, unknown>) => {
      if (!res.writableEnded) {
        res.write(`data: ${JSON.stringify(payload)}\n\n`);
      }
    };

    try {
      const selectedDeclarations: FunctionDeclaration[] = [];
      const activeToolNames = Array.isArray(enabledTools)
        ? enabledTools
        : Object.keys(ALL_TOOL_DECLARATIONS);

      for (const toolName of activeToolNames) {
        const decl = ALL_TOOL_DECLARATIONS[toolName];
        if (decl) {
          selectedDeclarations.push(decl);
        }
      }

      const systemInstruction = buildSystemInstruction({
        assistantName: settings?.assistantName,
        userName: settings?.userName,
        tone: settings?.tone,
        customInstructions: settings?.systemInstructions,
        runtimeMode,
        allowedAppIds,
      });

      const contents = buildGeminiContents(messages);

      const config: Record<string, unknown> = {
        systemInstruction,
      };

      if (model === 'gemini-4-hydrogen') {
        config.thinkingConfig = {
          thinkingLevel: mapThinkingLevel(thinkingLevel),
        };
      }

      if (selectedDeclarations.length > 0) {
        config.tools = [{ functionDeclarations: selectedDeclarations }];
      }

      const stream = await ai.models.generateContentStream({
        model,
        contents,
        config,
      });

      let promptTokens = 0;
      let outputTokens = 0;
      const emittedCallIds = new Set<string>();

      for await (const chunk of stream) {
        if (chunk.text) {
          sendEvent({ type: 'text', delta: chunk.text });
        }

        const calls = chunk.functionCalls;
        if (calls && calls.length > 0) {
          for (const call of calls) {
            const callKey = call.id || `${call.name}:${JSON.stringify(call.args || {})}`;
            if (!emittedCallIds.has(callKey)) {
              emittedCallIds.add(callKey);
              sendEvent({
                type: 'tool_call',
                call: {
                  id: call.id || `tool_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
                  name: call.name,
                  args: call.args || {},
                },
              });
            }
          }
        }

        if (chunk.usageMetadata) {
          promptTokens = chunk.usageMetadata.promptTokenCount ?? promptTokens;
          outputTokens = chunk.usageMetadata.candidatesTokenCount ?? outputTokens;
        }
      }

      bucket.totalPromptTokens += promptTokens;
      bucket.totalOutputTokens += outputTokens;

      sendEvent({
        type: 'usage',
        tokenUsage: { promptTokens, outputTokens },
        usage: formatUsage(bucket),
      });
      sendEvent({ type: 'done' });
      res.end();
    } catch (err) {
      const rawMessage = err instanceof Error ? err.message : 'Unexpected Gemini API error.';
      let friendlyMessage = rawMessage;
      if (rawMessage.includes('API_KEY_INVALID') || rawMessage.includes('PERMISSION_DENIED')) {
        friendlyMessage =
          'Gemini API key was rejected (403/400). Check your key in Settings > Secrets.';
      } else if (rawMessage.includes('RESOURCE_EXHAUSTED') || rawMessage.includes('429')) {
        friendlyMessage =
          'Upstream Gemini API quota temporarily exhausted (429). Retry shortly or switch to Gemini 3.1 Flash Lite.';
      }
      sendEvent({
        type: 'error',
        message: friendlyMessage,
        usage: formatUsage(bucket),
      });
      res.end();
    }
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(__dirname, 'dist');
    app.use(express.static(distDir));
    app.use((_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`NamelessAI Desktop server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start NamelessAI server:', err);
  process.exit(1);
});
