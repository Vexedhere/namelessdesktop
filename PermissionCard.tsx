import { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  FileDown,
  FileText,
  FolderOpen,
  ShieldAlert,
  ShieldCheck,
  TerminalSquare,
  XCircle,
} from 'lucide-react';
import {
  ALLOWLISTED_APP_META,
  type AllowlistedAppId,
  type DesktopPermissionsConfig,
  type ToolProposal,
} from '../types';
import { isElectronRuntime, isToolAllowedByPolicy } from '../lib/desktopBridge';

interface PermissionCardProps {
  proposal: ToolProposal;
  permissions: DesktopPermissionsConfig;
  onApprove: (proposal: ToolProposal) => Promise<void>;
  onDeny: (proposal: ToolProposal) => void;
}

function describeProposal(proposal: ToolProposal): {
  title: string;
  target: string;
  explanation: string;
  scopeNote: string;
  icon: 'app' | 'read' | 'save' | 'pdf';
} {
  const reason = String(proposal.args.reason || '').trim();

  switch (proposal.name) {
    case 'open_desktop_app': {
      const appId = String(proposal.args.appId || '') as AllowlistedAppId;
      const meta = ALLOWLISTED_APP_META[appId];
      const url = typeof proposal.args.targetUrl === 'string' ? proposal.args.targetUrl : '';
      return {
        title: `Open ${meta ? meta.label : appId}`,
        target: meta
          ? `${meta.label} (${meta.executable})${url ? ` · ${url}` : ''}`
          : appId,
        explanation:
          reason ||
          (meta ? meta.description : 'Launch an allowlisted Windows desktop application.'),
        scopeNote: isElectronRuntime()
          ? 'Executes via allowlisted Electron IPC without shell access.'
          : 'Requires NamelessAI Windows Electron Desktop to launch local executables.',
        icon: 'app',
      };
    }

    case 'select_and_read_file': {
      const exts = Array.isArray(proposal.args.suggestedExtensions)
        ? proposal.args.suggestedExtensions.map(String).join(', ')
        : 'Any text or code file';
      return {
        title: 'Select and read a local file',
        target: `Explicit file picker · ${exts}`,
        explanation:
          reason || 'Open a file dialog so you can choose a specific file to share with the assistant.',
        scopeNote: 'Only the single file you manually select is read. No silent directory access.',
        icon: 'read',
      };
    }

    case 'save_generated_file': {
      const filename = String(proposal.args.filename || 'namelessai-output.txt');
      const content = String(proposal.args.content || '');
      return {
        title: 'Save generated file',
        target: `${filename} · ${content.length.toLocaleString()} characters`,
        explanation: reason || 'Write the generated content to a file chosen by you.',
        scopeNote: 'Requires your confirmation before saving to disk.',
        icon: 'save',
      };
    }

    case 'create_pdf_document': {
      const title = String(proposal.args.title || 'NamelessAI Document');
      const filename = String(proposal.args.filename || 'document.pdf');
      return {
        title: 'Create PDF document',
        target: `${filename} · "${title}"`,
        explanation: reason || 'Format and export a printable PDF document.',
        scopeNote: isElectronRuntime()
          ? 'Generates a native PDF file via Electron printToPDF after you pick a location.'
          : 'Exports a clean printable document and triggers your browser Save as PDF dialog.',
        icon: 'pdf',
      };
    }
  }
}

export function PermissionCard({
  proposal,
  permissions,
  onApprove,
  onDeny,
}: PermissionCardProps) {
  const [busy, setBusy] = useState(false);
  const info = describeProposal(proposal);
  const policyPermitted = isToolAllowedByPolicy(proposal.name, proposal.args, permissions);

  const handleApproveClick = async () => {
    setBusy(true);
    try {
      await onApprove(proposal);
    } finally {
      setBusy(false);
    }
  };

  const IconComponent =
    info.icon === 'app'
      ? TerminalSquare
      : info.icon === 'read'
        ? FolderOpen
        : info.icon === 'save'
          ? FileDown
          : FileText;

  return (
    <div className="mt-3 rounded-xl border border-white/[0.09] bg-[#101116] p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/[0.08] bg-[#151720] text-[#B7ADFF]">
            <IconComponent className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span className="font-display text-sm font-semibold text-white">
                {info.title}
              </span>
              <span className="text-xs text-zinc-500" aria-hidden="true">
                ·
              </span>
              <span className="text-xs text-zinc-400">Permission required</span>
            </div>
            <p className="mt-1 text-sm text-zinc-300">{info.explanation}</p>
            <div className="mt-2 font-mono text-xs text-zinc-400 break-all">
              Target: <span className="text-zinc-200">{info.target}</span>
            </div>
            <p className="mt-1 text-xs text-zinc-500">{info.scopeNote}</p>
          </div>
        </div>
      </div>

      {proposal.status === 'pending' && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.06] pt-3">
          {!policyPermitted ? (
            <div className="flex items-center gap-2 text-xs text-amber-300">
              <ShieldAlert className="h-4 w-4 shrink-0" />
              <span>Disabled in Settings &gt; Desktop Permissions.</span>
            </div>
          ) : (
            <span className="flex items-center gap-1.5 text-xs text-zinc-400">
              <ShieldCheck className="h-3.5 w-3.5 text-[#7C6CF6]" />
              <span>Will execute only if you approve</span>
            </span>
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => onDeny(proposal)}
              className="rounded-lg border border-white/[0.08] bg-transparent px-3.5 py-1.5 text-xs font-medium text-zinc-300 transition-colors hover:border-white/[0.16] hover:bg-white/[0.04] hover:text-white disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              Deny
            </button>
            <button
              type="button"
              disabled={busy || !policyPermitted}
              onClick={handleApproveClick}
              className="rounded-lg bg-[#7C6CF6] px-4 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[#6D5CE8] disabled:cursor-not-allowed disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              {busy ? 'Executing...' : 'Approve Action'}
            </button>
          </div>
        </div>
      )}

      {proposal.status === 'denied' && (
        <div className="mt-3 flex items-center gap-2 border-t border-white/[0.06] pt-3 text-xs text-zinc-400">
          <XCircle className="h-4 w-4 shrink-0 text-zinc-500" />
          <span>Action declined by user. Nothing was executed.</span>
        </div>
      )}

      {proposal.status === 'executed' && (
        <div className="mt-3 border-t border-white/[0.06] pt-3 text-xs text-emerald-300">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{proposal.resultMessage || 'Action completed.'}</span>
          </div>
          {proposal.resultDetail && (
            <p className="mt-1 pl-6 text-zinc-400">{proposal.resultDetail}</p>
          )}
        </div>
      )}

      {(proposal.status === 'error' || proposal.status === 'unavailable') && (
        <div className="mt-3 border-t border-white/[0.06] pt-3 text-xs text-amber-200">
          <div className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            <div>
              <p>{proposal.resultMessage || 'Action could not be completed.'}</p>
              {proposal.resultDetail && (
                <p className="mt-1 text-zinc-400">{proposal.resultDetail}</p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
