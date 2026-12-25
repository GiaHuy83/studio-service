import { Check, Copy, KeyRound, Trash2 } from 'lucide-react';
import { useState } from 'react';
import type { McpTokenMeta, ModuleBlueprint, ModuleManifestSummary } from '../api/studioApi';
import type { Locale } from '../i18n';
import { getDict } from '../i18n';

interface Props {
  locale: Locale;
  tokens: McpTokenMeta[];
  modules: ModuleManifestSummary[];
  blueprint?: ModuleBlueprint;
  snippets: { mcpUrl: string; cursor: object; claudeCode: object; windsurf: object } | null;
  onCreateToken: (name: string) => Promise<{ plaintext_token: string; snippets: { mcpUrl: string; cursor: object; claudeCode: object; windsurf: object } }>;
  onRevokeToken: (tokenId: string) => Promise<void>;
}

export function McpConnectPanel({ locale, tokens, modules, blueprint, snippets, onCreateToken, onRevokeToken }: Props) {
  const t = getDict(locale);
  const [tokenName, setTokenName] = useState('');
  const [creating, setCreating] = useState(false);
  const [newPlaintext, setNewPlaintext] = useState<string | null>(null);
  const [activeSnippets, setActiveSnippets] = useState(snippets);
  const [ideTab, setIdeTab] = useState<'cursor' | 'claudeCode' | 'windsurf'>('cursor');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const effectiveSnippets = activeSnippets ?? snippets;

  const copyText = async (key: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  const handleGenerate = async () => {
    setCreating(true);
    try {
      const res = await onCreateToken(tokenName.trim() || 'IDE Agent Token');
      setNewPlaintext(res.plaintext_token);
      setActiveSnippets(res.snippets);
      setTokenName('');
    } finally {
      setCreating(false);
    }
  };

  const samplePrompt = `Call get_project_context first to inspect my module_blueprint, design_system palette, strict_ui_copy_rules, and required_pages. Follow the design_system colors (#FFFFFF, #FAFAFA, #0A0A0B, #E10613) and NEVER show technical jargon (no API, CRUD, POST, Sandbox, OIDC, Webhook, or provider names) on the UI. Build a complete, clean industry-standard app with: (1) a Landing/Home view, (2) a Sign In view with my enabled login methods, and (3) interactive demo views for every enabled feature (Catalog/Checkout, Send Email & Messages, Media Upload, AI Assistant, Search, Shipping). Push all frontend files under /frontend/src/* via upsert_workspace_files.`;

  const snippetJson = effectiveSnippets
    ? JSON.stringify(effectiveSnippets[ideTab], null, 2)
    : '// Generate a token to populate your MCP snippet';

  return (
    <div className="space-y-5 p-5 text-sm">
      <div>
        <h2 className="text-base font-bold tracking-tight text-[#0a0a0b]">{t.mcp.title}</h2>
        <p className="mt-0.5 text-xs text-neutral-500">{t.mcp.subtitle}</p>
      </div>

      {/* Generate Token */}
      <div className="border border-neutral-200 bg-neutral-50 p-3.5">
        <div className="flex gap-2">
          <input
            type="text"
            value={tokenName}
            onChange={(e) => setTokenName(e.target.value)}
            placeholder={t.mcp.tokenNamePlaceholder}
            className="flex-1 border border-neutral-300 bg-white px-3 py-2 text-xs text-[#0a0a0b] placeholder-neutral-400 focus:border-[#E10613] focus:outline-none"
          />
          <button
            type="button"
            disabled={creating}
            onClick={handleGenerate}
            className="flex items-center gap-1.5 bg-[#0a0a0b] px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-[#E10613] disabled:opacity-50"
          >
            <KeyRound className="h-3.5 w-3.5" />
            {t.mcp.generateToken}
          </button>
        </div>

        {newPlaintext && (
          <div className="mt-3 border-l-2 border-[#E10613] bg-white p-3 shadow-xs">
            <p className="text-xs font-semibold text-[#E10613]">{t.mcp.newTokenWarning}</p>
            <div className="mt-2 flex items-center gap-2">
              <code className="flex-1 overflow-x-auto bg-[#0a0a0b] px-2.5 py-1.5 font-mono text-xs text-emerald-400">
                {newPlaintext}
              </code>
              <button
                type="button"
                onClick={() => copyText('token', newPlaintext)}
                className="border border-neutral-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-[#0a0a0b] hover:border-[#0a0a0b]"
              >
                {copiedKey === 'token' ? t.mcp.copied : t.mcp.copy}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* IDE JSON Snippets */}
      <div className="border border-neutral-200 bg-white">
        <div className="flex items-center justify-between border-b border-neutral-200 bg-neutral-50 px-3.5 py-2.5">
          <span className="text-xs font-bold text-[#0a0a0b]">{t.mcp.ideSnippets}</span>
          <div className="flex border border-neutral-200 bg-white text-[11px] font-semibold">
            {(['cursor', 'claudeCode', 'windsurf'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setIdeTab(tab)}
                className={`px-2.5 py-1 transition ${
                  ideTab === tab ? 'bg-[#0a0a0b] text-white' : 'text-neutral-500 hover:text-[#0a0a0b]'
                }`}
              >
                {tab === 'cursor' ? 'Cursor' : tab === 'claudeCode' ? 'Claude Code' : 'Windsurf'}
              </button>
            ))}
          </div>
        </div>
        <div className="relative bg-[#0a0a0b] p-3.5">
          <pre className="max-h-48 overflow-auto font-mono text-[11px] leading-relaxed text-neutral-200">
            {snippetJson}
          </pre>
          <button
            type="button"
            onClick={() => copyText('snippet', snippetJson)}
            className="absolute right-3 top-3 flex items-center gap-1 border border-neutral-700 bg-neutral-900 px-2 py-1 text-[11px] font-medium text-neutral-200 hover:border-white"
          >
            {copiedKey === 'snippet' ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
            {copiedKey === 'snippet' ? t.mcp.copied : t.mcp.copy}
          </button>
        </div>
      </div>

      {/* Starter Prompt */}
      <div className="border border-neutral-200 bg-white">
        <div className="flex items-center justify-between border-b border-neutral-200 bg-neutral-50 px-3.5 py-2.5">
          <span className="text-xs font-bold text-[#0a0a0b]">{t.mcp.samplePrompt}</span>
          <button
            type="button"
            onClick={() => copyText('prompt', samplePrompt)}
            className="flex items-center gap-1 border border-neutral-300 bg-white px-2 py-1 text-[11px] font-semibold text-[#0a0a0b] hover:border-[#0a0a0b]"
          >
            {copiedKey === 'prompt' ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
            {copiedKey === 'prompt' ? t.mcp.copied : t.mcp.copy}
          </button>
        </div>
        <p className="p-3.5 font-mono text-[11px] leading-relaxed text-neutral-700">{samplePrompt}</p>
      </div>

      {/* Active Tokens */}
      <div>
        <h3 className="mb-2.5 font-mono text-[11px] font-bold uppercase tracking-wider text-neutral-500">
          {t.mcp.activeTokens}
        </h3>
        {tokens.filter((tk) => !tk.revoked_at).length === 0 ? (
          <p className="border border-dashed border-neutral-300 p-3 text-xs text-neutral-500">{t.mcp.noTokens}</p>
        ) : (
          <div className="divide-y divide-neutral-200 border border-neutral-200 bg-white">
            {tokens
              .filter((tk) => !tk.revoked_at)
              .map((tk) => (
                <div key={tk.id} className="flex flex-col gap-2 px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <div className="text-xs font-semibold text-[#0a0a0b]">{tk.name}</div>
                    <div className="font-mono text-[11px] text-neutral-500">
                      {tk.token_prefix}… · {t.mcp.lastUsed}:{' '}
                      {tk.last_used_at ? new Date(tk.last_used_at).toLocaleString() : t.mcp.never}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onRevokeToken(tk.id)}
                    className="flex items-center gap-1 border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-semibold text-[#E10613] transition hover:border-[#E10613] hover:bg-[#E10613] hover:text-white"
                  >
                    <Trash2 className="h-3 w-3" />
                    {t.mcp.revoke}
                  </button>
                </div>
              ))}
          </div>
        )}
      </div>
    </div>
  );
}
