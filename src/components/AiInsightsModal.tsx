import { useMemo, useState, type ReactNode } from 'react';
import {
  AlertCircle,
  BookmarkPlus,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { LoadedDataset } from '../types/dataset';
import type { DatasetProfile } from '../engine/profiler';
import { buildAnonymizedStatsPayload, type InsightCard } from '../engine/insightsEngine';

const SESSION_KEY_NAME = 'antigravity_eda_gemini_key';

const MODEL_OPTIONS = [
  { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash Lite (Recommended)' },
  { id: 'gemini-2.0-flash', label: 'Gemini 2.0 Flash' },
];

interface AiInsightsModalProps {
  dataset: LoadedDataset;
  profile: DatasetProfile;
  insights: InsightCard[];
  onClose: () => void;
  onSaveAsNote: (title: string, content: string) => Promise<void>;
}

function readSessionKey(): string {
  try {
    return typeof sessionStorage !== 'undefined' ? sessionStorage.getItem(SESSION_KEY_NAME) ?? '' : '';
  } catch {
    return '';
  }
}

function writeSessionKey(value: string): void {
  try {
    if (typeof sessionStorage === 'undefined') return;
    if (value) {
      sessionStorage.setItem(SESSION_KEY_NAME, value);
    } else {
      sessionStorage.removeItem(SESSION_KEY_NAME);
    }
  } catch {
    // Ignore storage access errors in restricted browsing contexts
  }
}

function renderInlineBold(text: string): ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-slate-900">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

function SafeNarrativeView({ text }: { text: string }) {
  const lines = text.split(/\r?\n/);
  const blocks: ReactNode[] = [];
  let bullets: string[] = [];

  const flushBullets = (keyPrefix: number) => {
    if (bullets.length === 0) return;
    blocks.push(
      <ul key={`ul-${keyPrefix}`} className="ml-4 list-disc space-y-1 text-xs leading-relaxed text-slate-700">
        {bullets.map((item, bi) => (
          <li key={bi}>{renderInlineBold(item)}</li>
        ))}
      </ul>,
    );
    bullets = [];
  };

  lines.forEach((rawLine, idx) => {
    const line = rawLine.trim();
    if (!line) {
      flushBullets(idx);
      return;
    }
    if (/^[-*]\s+/.test(line)) {
      bullets.push(line.replace(/^[-*]\s+/, ''));
      return;
    }
    flushBullets(idx);
    if (line.startsWith('### ')) {
      blocks.push(
        <h4 key={idx} className="mt-3 text-xs font-semibold tracking-wide text-slate-900 uppercase">
          {renderInlineBold(line.slice(4))}
        </h4>,
      );
    } else if (line.startsWith('## ') || line.startsWith('# ')) {
      blocks.push(
        <h3 key={idx} className="mt-3 text-sm font-semibold text-slate-900">
          {renderInlineBold(line.replace(/^#+\s+/, ''))}
        </h3>,
      );
    } else {
      blocks.push(
        <p key={idx} className="text-xs leading-relaxed text-slate-700">
          {renderInlineBold(line)}
        </p>,
      );
    }
  });

  flushBullets(lines.length);

  return <div className="space-y-2">{blocks}</div>;
}

export function AiInsightsModal({
  dataset,
  profile,
  insights,
  onClose,
  onSaveAsNote,
}: AiInsightsModalProps) {
  const [apiKey, setApiKey] = useState<string>(() => readSessionKey());
  const [showKey, setShowKey] = useState(false);
  const [model, setModel] = useState(MODEL_OPTIONS[0].id);
  const [maskCategoryLabels, setMaskCategoryLabels] = useState(true);
  const [showPayload, setShowPayload] = useState(false);

  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [narrative, setNarrative] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [savedNote, setSavedNote] = useState(false);

  const payload = useMemo(
    () => buildAnonymizedStatsPayload(dataset, profile, insights, { maskCategoryLabels }),
    [dataset, profile, insights, maskCategoryLabels],
  );
  const payloadJson = useMemo(() => JSON.stringify(payload, null, 2), [payload]);

  const handleKeyChange = (next: string) => {
    setApiKey(next);
    writeSessionKey(next.trim());
    if (error) setError(null);
  };

  const handleClearKey = () => {
    setApiKey('');
    writeSessionKey('');
    setNarrative(null);
    setError(null);
  };

  const handleGenerate = async () => {
    const key = apiKey.trim();
    if (!key) {
      setError('Paste your Google AI Studio Gemini API key to generate an executive summary.');
      return;
    }

    setError(null);
    setSavedNote(false);
    setIsLoading(true);

    const prompt = [
      'You are a senior data analyst reviewing an anonymized summary statistics report.',
      'Write a concise, practical executive summary with these sections:',
      '## Executive Overview',
      '## Key Patterns & Relationships',
      '## Data Quality & Risks',
      '## Recommended Next Steps',
      'Use only the statistics provided below. Do not invent facts or reference unseen raw rows.',
      '',
      'Summary Statistics JSON:',
      payloadJson,
    ].join('\n');

    try {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`;
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.3,
            maxOutputTokens: 1024,
          },
        }),
      });

      if (!response.ok) {
        let apiMsg = `HTTP ${response.status}`;
        try {
          const errBody = (await response.json()) as { error?: { message?: string } };
          if (errBody?.error?.message) {
            apiMsg = errBody.error.message;
          }
        } catch {
          // Keep HTTP status message
        }
        if (response.status === 400 || response.status === 401 || response.status === 403) {
          throw new Error(`Invalid or unauthorized API key (${apiMsg}).`);
        }
        if (response.status === 429) {
          throw new Error(`Gemini API rate limit or quota reached (${apiMsg}). Try again shortly.`);
        }
        throw new Error(`Gemini API request failed: ${apiMsg}`);
      }

      const data = (await response.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const text =
        data.candidates?.[0]?.content?.parts
          ?.map((p) => p.text ?? '')
          .join('\n')
          .trim() ?? '';

      if (!text) {
        throw new Error('Gemini returned an empty response. Try another model or retry.');
      }

      setNarrative(text);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Network error while contacting the Gemini API. Automated offline insights remain available.',
      );
    } finally {
      setIsLoading(false);
    }
  };

  const handleCopy = async () => {
    if (!narrative) return;
    try {
      await navigator.clipboard.writeText(narrative);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setError('Unable to copy to clipboard in this browser context.');
    }
  };

  const handleSaveNote = async () => {
    if (!narrative) return;
    await onSaveAsNote(`AI Executive Summary — ${dataset.metadata.name}`, narrative);
    setSavedNote(true);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="ai-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-[1px]"
    >
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <h2 id="ai-modal-title" className="text-sm font-semibold text-slate-900">
                Enhance with Gemini API (Optional BYOK)
              </h2>
              <p className="text-xs text-slate-500">
                Sends anonymized aggregate statistics only — never raw dataset rows.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close AI modal"
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {/* Privacy Callout */}
          <div className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5 text-xs text-emerald-950">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
            <div className="space-y-0.5">
              <p className="font-medium">Privacy-first, session-only key storage</p>
              <p className="text-[11px] text-emerald-800">
                Your API key is kept only in <span className="font-mono">sessionStorage</span> for
                this browser tab and cleared automatically when you close it. Zero raw rows are ever
                sent.
              </p>
            </div>
          </div>

          {/* API Key & Model Controls */}
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label
                htmlFor="gemini-api-key-input"
                className="mb-1 flex items-center gap-1.5 text-[11px] font-medium text-slate-700"
              >
                <KeyRound className="h-3.5 w-3.5 text-slate-400" />
                Google AI Studio API Key
              </label>
              <div className="flex items-center gap-1.5">
                <div className="relative flex-1">
                  <input
                    id="gemini-api-key-input"
                    type={showKey ? 'text' : 'password'}
                    value={apiKey}
                    onChange={(e) => handleKeyChange(e.target.value)}
                    placeholder="AIza..."
                    autoComplete="off"
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pr-9 pl-3 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-teal-400 focus:bg-white focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowKey((s) => !s)}
                    aria-label={showKey ? 'Hide API key' : 'Show API key'}
                    className="absolute top-1/2 right-2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                  >
                    {showKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  </button>
                </div>
                {apiKey && (
                  <button
                    type="button"
                    onClick={handleClearKey}
                    title="Clear API key from sessionStorage"
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-400 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>

            <div>
              <label
                htmlFor="gemini-model-select"
                className="mb-1 block text-[11px] font-medium text-slate-700"
              >
                Model
              </label>
              <select
                id="gemini-model-select"
                value={model}
                onChange={(e) => setModel(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-900 focus:border-teal-400 focus:bg-white focus:outline-none"
              >
                {MODEL_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Anonymization Toggle & Payload Inspector */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70">
            <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5">
              <label className="inline-flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={maskCategoryLabels}
                  onChange={(e) => setMaskCategoryLabels(e.target.checked)}
                  className="rounded border-slate-300 accent-teal-700"
                />
                Mask categorical value labels (<span className="font-mono text-[11px]">Category_A</span>, ...)
              </label>
              <button
                type="button"
                onClick={() => setShowPayload((s) => !s)}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-teal-800 hover:underline"
              >
                {showPayload ? (
                  <>
                    <ChevronUp className="h-3.5 w-3.5" />
                    Hide payload JSON
                  </>
                ) : (
                  <>
                    <ChevronDown className="h-3.5 w-3.5" />
                    Inspect payload JSON ({payloadJson.length.toLocaleString()} bytes)
                  </>
                )}
              </button>
            </div>
            {showPayload && (
              <pre className="max-h-48 overflow-auto border-t border-slate-200 bg-slate-900 p-3 font-mono text-[10px] leading-relaxed text-slate-200">
                {payloadJson}
              </pre>
            )}
          </div>

          {/* Error Callout */}
          {error && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-900"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              <span>{error}</span>
            </div>
          )}

          {/* Narrative Output */}
          {narrative && (
            <div className="rounded-xl border border-teal-200 bg-teal-50/30 p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-teal-100 pb-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-900">
                  <Sparkles className="h-3.5 w-3.5 text-teal-700" />
                  Executive Summary
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleCopy()}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                  >
                    {copied ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                  <button
                    type="button"
                    disabled={savedNote}
                    onClick={() => void handleSaveNote()}
                    className="inline-flex items-center gap-1 rounded-md bg-teal-700 px-2.5 py-1 text-[11px] font-medium text-white transition hover:bg-teal-800 disabled:bg-emerald-700"
                  >
                    {savedNote ? (
                      <>
                        <Check className="h-3 w-3" />
                        Saved to Notes
                      </>
                    ) : (
                      <>
                        <BookmarkPlus className="h-3 w-3" />
                        Save as Note
                      </>
                    )}
                  </button>
                </div>
              </div>
              <SafeNarrativeView text={narrative} />
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 border-t border-slate-200 bg-slate-50/70 px-5 py-3">
          <p className="text-[11px] text-slate-500">
            Free keys available at{' '}
            <a
              href="https://aistudio.google.com/apikey"
              target="_blank"
              rel="noreferrer"
              className="font-medium text-teal-800 underline underline-offset-2"
            >
              aistudio.google.com
            </a>
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Close
            </button>
            <button
              type="button"
              id="generate-ai-summary-btn"
              disabled={isLoading || !apiKey.trim()}
              onClick={() => void handleGenerate()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-1.5 text-xs font-medium text-white shadow-xs transition hover:bg-teal-800 disabled:opacity-50"
            >
              {isLoading ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Generating...
                </>
              ) : (
                <>
                  <Sparkles className="h-3.5 w-3.5" />
                  Generate Summary
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
