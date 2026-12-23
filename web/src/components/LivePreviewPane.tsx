import {
  SandpackLayout,
  SandpackPreview,
  SandpackProvider,
  useSandpack,
} from '@codesandbox/sandpack-react';
import { Flame, Monitor, RefreshCw, Smartphone, Tablet } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { WorkspaceFile } from '../api/studioApi';
import type { Locale } from '../i18n';
import { getDict } from '../i18n';

interface Props {
  locale: Locale;
  version: number;
  files: WorkspaceFile[];
  dependencies: Record<string, string>;
  sandboxEnv: {
    apiGatewayUrl: string;
    sandboxToken: string;
    sandboxCrudUrl: string;
  };
  onWarmup: () => Promise<void>;
  onPreviewError: (err: { source: 'BUNDLER' | 'RUNTIME'; file_path?: string; line?: number; message: string }) => void;
}

function SandpackErrorBridge({
  files,
  onPreviewError,
}: {
  files: Record<string, string>;
  onPreviewError: Props['onPreviewError'];
}) {
  const { sandpack } = useSandpack();

  // Hot-update changed files directly into the running Sandpack bundler (~150ms HMR, zero iframe remount!)
  useEffect(() => {
    for (const [filePath, code] of Object.entries(files)) {
      if (sandpack.files[filePath]?.code !== code) {
        sandpack.updateFile(filePath, code);
      }
    }
  }, [files]);

  useEffect(() => {
    if (sandpack.error?.message) {
      onPreviewError({
        source: 'BUNDLER',
        file_path: sandpack.error.path,
        line: sandpack.error.line,
        message: sandpack.error.message,
      });
    }
  }, [sandpack.error, onPreviewError]);

  return null;
}

export function LivePreviewPane({
  locale,
  version,
  files,
  dependencies,
  sandboxEnv,
  onWarmup,
  onPreviewError,
}: Props) {
  const t = getDict(locale);
  const [viewport, setViewport] = useState<'desktop' | 'tablet' | 'mobile'>('desktop');
  const [reloadNonce, setReloadNonce] = useState(0);
  const [warming, setWarming] = useState(false);

  const sandpackFiles = useMemo(() => {
    const map: Record<string, string> = {};
    for (const f of files) {
      // Exclude backend & infra files from in-browser React Sandpack bundler
      if (f.path.startsWith('/backend/') || f.path.startsWith('/infra/')) continue;
      // Map /frontend/src/... -> /src/... seamlessly for Sandpack
      const spPath = f.path.startsWith('/frontend/') ? f.path.slice('/frontend'.length) : f.path;
      map[spPath] = f.content;
    }
    if (!map['/App.tsx'] && !map['/src/App.tsx']) {
      map['/App.tsx'] = `export default function App() {
  return (
    <div style={{ fontFamily: 'Inter, system-ui, sans-serif', padding: '48px 36px', color: '#0a0a0b', minHeight: '100vh', background: '#ffffff' }}>
      <div style={{ display: 'inline-block', background: '#E10613', color: '#fff', fontSize: 11, fontWeight: 700, letterSpacing: '0.14em', padding: '4px 10px', textTransform: 'uppercase' }}>
        Live Sandpack Canvas
      </div>
      <h1 style={{ fontSize: 36, fontWeight: 800, letterSpacing: '-0.03em', marginTop: 18, marginBottom: 10 }}>
        Core Studio Preview
      </h1>
      <p style={{ color: '#525252', fontSize: 15, lineHeight: 1.6, maxWidth: 520 }}>
        Connect your AI Agent (Cursor, Claude Code, or Windsurf) via MCP and call <code>upsert_workspace_files</code> to render your live interactive prototype here.
      </p>
    </div>
  );
}`;
    } else if (map['/src/App.tsx'] && !map['/App.tsx']) {
      map['/App.tsx'] = `export { default } from './src/App';`;
    }

    map['/src/studio-env.ts'] = `// Auto-injected by studio-service (scoped Sandbox token only)
export const STUDIO_ENV = {
  VITE_API_GATEWAY_URL: ${JSON.stringify(sandboxEnv.apiGatewayUrl)},
  VITE_SANDBOX_TOKEN: ${JSON.stringify(sandboxEnv.sandboxToken)},
  VITE_SANDBOX_CRUD_URL: ${JSON.stringify(sandboxEnv.sandboxCrudUrl)},
} as const;
`;
    return map;
  }, [files, sandboxEnv]);

  // Avoid redundant external npm resolution for react/react-dom (already built into react-ts template)
  const extraDependencies = useMemo(() => {
    const out: Record<string, string> = {};
    for (const [pkg, ver] of Object.entries(dependencies || {})) {
      if (pkg === 'react' || pkg === 'react-dom') continue;
      out[pkg] = ver;
    }
    return out;
  }, [dependencies]);

  const widthClass =
    viewport === 'mobile' ? 'max-w-[390px]' : viewport === 'tablet' ? 'max-w-[768px]' : 'w-full';

  const handleWarmup = async () => {
    setWarming(true);
    try {
      await onWarmup();
    } finally {
      setWarming(false);
    }
  };

  return (
    <div className="editorial-dots flex h-full flex-col bg-[#f5f5f5]">
      {/* Preview Toolbar */}
      <div className="flex items-center justify-between gap-2 border-b border-neutral-200 bg-white px-3 py-2 sm:px-4 sm:py-2.5">
        <span className="inline-flex items-center gap-1.5 border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-emerald-700">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
          v{version}
        </span>

        <div className="flex items-center gap-1.5 sm:gap-2">
          <div className="hidden border border-neutral-200 bg-white sm:flex">
            <button
              type="button"
              title={t.preview.desktop}
              onClick={() => setViewport('desktop')}
              className={`p-1.5 transition ${viewport === 'desktop' ? 'bg-[#0a0a0b] text-white' : 'text-neutral-500 hover:text-[#0a0a0b]'}`}
            >
              <Monitor className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              title={t.preview.tablet}
              onClick={() => setViewport('tablet')}
              className={`p-1.5 transition ${viewport === 'tablet' ? 'bg-[#0a0a0b] text-white' : 'text-neutral-500 hover:text-[#0a0a0b]'}`}
            >
              <Tablet className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              title={t.preview.mobile}
              onClick={() => setViewport('mobile')}
              className={`p-1.5 transition ${viewport === 'mobile' ? 'bg-[#0a0a0b] text-white' : 'text-neutral-500 hover:text-[#0a0a0b]'}`}
            >
              <Smartphone className="h-3.5 w-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => setReloadNonce((n) => n + 1)}
            className="flex items-center gap-1 border border-neutral-200 bg-white px-2 py-1 text-xs font-medium text-[#0a0a0b] transition hover:border-[#0a0a0b]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">{t.preview.refresh}</span>
          </button>

          <button
            type="button"
            disabled={warming}
            onClick={handleWarmup}
            className="flex items-center gap-1 border border-neutral-200 bg-white px-2 py-1 text-xs font-medium text-[#E10613] transition hover:border-[#E10613] disabled:opacity-50"
          >
            <Flame className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">{warming ? t.preview.warmingUp : t.preview.warmup}</span>
          </button>
        </div>
      </div>

      {/* Full-Height Sandpack Preview (persistent iframe + instant HMR file sync) */}
      <div className="flex flex-1 justify-center overflow-hidden p-0 sm:p-4">
        <div className={`${widthClass} flex h-full w-full flex-col overflow-hidden bg-white sm:border sm:border-neutral-300 sm:shadow-sm`}>
          <SandpackProvider
            key={reloadNonce}
            template="react-ts"
            theme="light"
            files={sandpackFiles}
            customSetup={Object.keys(extraDependencies).length > 0 ? { dependencies: extraDependencies } : undefined}
            options={{ recompileMode: 'delayed', recompileDelay: 200 }}
            style={{ height: '100%', display: 'flex', flexDirection: 'column', flex: 1 }}
          >
            <SandpackErrorBridge files={sandpackFiles} onPreviewError={onPreviewError} />
            <SandpackLayout style={{ height: '100%', flex: 1, border: 'none', borderRadius: 0 }}>
              <SandpackPreview style={{ height: '100%', flex: 1 }} showOpenInCodeSandbox={false} />
            </SandpackLayout>
          </SandpackProvider>
        </div>
      </div>
    </div>
  );
}
