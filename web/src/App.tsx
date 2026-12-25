import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { StudioApiClient, type StudioStateResponse, type UserProjectSummary } from './api/studioApi';
import { McpConnectPanel } from './components/McpConnectPanel';
import { ModuleAssemblyPanel } from './components/ModuleAssemblyPanel';
import { StudioHeader } from './components/StudioHeader';
import { StudioLoader } from './components/StudioLoader';
import { useStudioEvents } from './hooks/useStudioEvents';
import { getDict, type Locale } from './i18n';

const LandingPage = lazy(() =>
  import('./components/LandingPage').then((m) => ({ default: m.LandingPage })),
);

const LivePreviewPane = lazy(() =>
  import('./components/LivePreviewPane').then((m) => ({ default: m.LivePreviewPane })),
);
const ExportPaywallModal = lazy(() =>
  import('./components/ExportPaywallModal').then((m) => ({ default: m.ExportPaywallModal })),
);
const FilesSchemaPanel = lazy(() =>
  import('./components/FilesSchemaPanel').then((m) => ({ default: m.FilesSchemaPanel })),
);
const SandboxInspector = lazy(() =>
  import('./components/SandboxInspector').then((m) => ({ default: m.SandboxInspector })),
);

export function App() {
  const params = new URLSearchParams(window.location.search);
  const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  const hashToken = hashParams.get('auth_token');
  const hashProjectId = hashParams.get('project_id');
  const hashError = hashParams.get('auth_error');

  if (hashToken) {
    sessionStorage.setItem('studio_auth_token', hashToken);
    if (hashProjectId) {
      sessionStorage.setItem('studio_project_id', hashProjectId);
    } else {
      // Clear any previous account's project_id on fresh login so each user resolves their own isolated project
      sessionStorage.removeItem('studio_project_id');
    }
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
  } else if (hashError) {
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }

  const initialProjectId =
    hashProjectId ?? params.get('projectId') ?? sessionStorage.getItem('studio_project_id') ?? '';
  const initialToken = hashToken ?? params.get('token') ?? sessionStorage.getItem('studio_auth_token') ?? '';
  const apiBase = import.meta.env.VITE_STUDIO_API_URL ?? '';

  const [projectId, setProjectId] = useState(initialProjectId);
  const [myProjects, setMyProjects] = useState<UserProjectSummary[]>([]);
  const [userEmail, setUserEmail] = useState('');
  const [authToken, setAuthToken] = useState(initialToken);
  const api = useMemo(() => new StudioApiClient(apiBase, authToken), [apiBase, authToken]);

  const [locale, setLocale] = useState<Locale>('en');
  const [activeTab, setActiveTab] = useState<'modules' | 'mcp' | 'files' | 'sandbox'>('modules');
  const [mobilePane, setMobilePane] = useState<'builder' | 'preview'>('builder');
  const [targetBackend, setTargetBackend] = useState('typescript-node');
  const [studio, setStudio] = useState<StudioStateResponse | null>(null);
  const [snippets, setSnippets] = useState<{ mcpUrl: string; cursor: object; claudeCode: object; windsurf: object } | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportStatus, setExportStatus] = useState<string | null>(null);
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null);
  const [sandboxRefresh, setSandboxRefresh] = useState(0);
  const [error, setError] = useState<string | null>(hashError);

  const t = getDict(locale);

  const handleSignOut = () => {
    sessionStorage.removeItem('studio_auth_token');
    sessionStorage.removeItem('studio_project_id');
    setAuthToken('');
    setProjectId('');
    setMyProjects([]);
    setUserEmail('');
    setStudio(null);
    setSnippets(null);
    setError(null);
  };

  const loadStudio = useCallback(async (overrideProjectId?: string) => {
    if (!authToken) {
      setStudio(null);
      return;
    }
    try {
      const mine = await api.listMyProjects();
      setMyProjects(mine.projects);
      setUserEmail(mine.user.email || '');

      const candidateId = overrideProjectId ?? projectId;
      const ownsCandidate = Boolean(candidateId && mine.projects.some((p) => p.project_id === candidateId));
      const resolvedId = ownsCandidate
        ? candidateId
        : mine.user.is_admin && candidateId
          ? candidateId
          : (mine.projects[0]?.project_id ?? '');

      if (!resolvedId) {
        throw new Error('No accessible workspace found for this account');
      }
      if (resolvedId !== projectId) {
        setProjectId(resolvedId);
      }
      sessionStorage.setItem('studio_project_id', resolvedId);

      const [state, snips] = await Promise.all([
        api.getStudioState(resolvedId),
        api.getMcpSnippets(resolvedId),
      ]);
      setStudio(state);
      setSnippets(snips);
      setError(null);
    } catch (err) {
      setStudio(null);
      setError(err instanceof Error ? err.message : 'Failed to load Studio');
    }
  }, [api, projectId, authToken]);

  const handleSelectProject = (nextProjectId: string) => {
    if (!nextProjectId || nextProjectId === projectId) return;
    sessionStorage.setItem('studio_project_id', nextProjectId);
    setStudio(null);
    setProjectId(nextProjectId);
  };

  const handleCreateProject = async (name: string) => {
    const created = await api.createMyProject(name);
    sessionStorage.setItem('studio_project_id', created.project_id);
    setStudio(null);
    setProjectId(created.project_id);
    await loadStudio(created.project_id);
  };

  useEffect(() => {
    void loadStudio();
  }, [loadStudio]);

  useStudioEvents(apiBase, projectId, authToken, {
    onWorkspaceUpdated: () => void loadStudio(),
    onSchemaUpdated: () => void loadStudio(),
    onDataSeeded: () => {
      setSandboxRefresh((n) => n + 1);
      void loadStudio();
    },
    onExportUnlocked: () => void loadStudio(),
    onPreviewError: () => void loadStudio(),
    onExportJobUpdated: (payload) => setExportStatus(payload.status),
  });

  if (!authToken || (error && !studio)) {
    return (
      <Suspense fallback={<StudioLoader locale={locale} onCancel={handleSignOut} />}>
        <LandingPage
          locale={locale}
          onLocaleChange={setLocale}
          apiBase={apiBase}
          defaultProjectId={projectId}
          authError={error}
          onTokenLogin={(pid, tok) => {
            sessionStorage.setItem('studio_project_id', pid);
            sessionStorage.setItem('studio_auth_token', tok);
            setError(null);
            setProjectId(pid);
            setAuthToken(tok);
          }}
        />
      </Suspense>
    );
  }

  if (!studio) {
    return <StudioLoader locale={locale} onCancel={handleSignOut} />;
  }

  return (
    <div className="flex h-full flex-col bg-white text-[#0a0a0b]">
      <StudioHeader
        projectId={projectId}
        projectName={studio.manifest.projectName}
        projectSlug={studio.manifest.projectSlug}
        projects={myProjects}
        userEmail={userEmail}
        modules={studio.manifest.enabledModules}
        locale={locale}
        onLocaleChange={setLocale}
        targetBackend={targetBackend}
        exportUnlocked={studio.entitlement.paywall_enabled === false || studio.entitlement.export_unlocked}
        onSelectProject={handleSelectProject}
        onCreateProject={handleCreateProject}
        onOpenExport={() => setExportOpen(true)}
        onSignOut={handleSignOut}
      />

      {/* Mobile Compact Switcher (< lg): 100% viewport for Builder OR Live Preview */}
      <div className="flex border-b border-neutral-200 bg-neutral-50 p-1 text-xs font-bold lg:hidden">
        <button
          type="button"
          onClick={() => setMobilePane('builder')}
          className={`flex-1 py-2 transition ${
            mobilePane === 'builder' ? 'bg-[#0a0a0b] text-white' : 'text-neutral-500'
          }`}
        >
          {locale === 'vi' ? 'Cấu hình' : 'Builder'}
        </button>
        <button
          type="button"
          onClick={() => setMobilePane('preview')}
          className={`flex-1 py-2 transition ${
            mobilePane === 'preview' ? 'bg-[#E10613] text-white' : 'text-neutral-500'
          }`}
        >
          {locale === 'vi' ? 'Xem trước' : 'Live Preview'}
        </button>
      </div>

      <div className="grid flex-1 grid-cols-1 overflow-hidden lg:grid-cols-12">
        {/* Left Panel (4 Tabs) */}
        <aside
          className={`${
            mobilePane === 'builder' ? 'flex' : 'hidden'
          } flex-col overflow-hidden border-r border-neutral-200 bg-white lg:col-span-5 lg:flex`}
        >
          <div className="flex overflow-x-auto border-b border-neutral-200 bg-neutral-50 text-xs font-semibold">
            {(['modules', 'mcp', 'files', 'sandbox'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setActiveTab(tab)}
                className={`shrink-0 flex-1 whitespace-nowrap border-b-2 px-3 py-2.5 transition ${
                  activeTab === tab
                    ? 'border-[#E10613] bg-white text-[#0a0a0b]'
                    : 'border-transparent text-neutral-500 hover:text-[#0a0a0b]'
                }`}
              >
                {tab === 'modules' ? (locale === 'vi' ? 'Modules' : 'Modules') : t.tabs[tab]}
              </button>
            ))}
          </div>

          <div className="flex-1 overflow-y-auto">
            {activeTab === 'modules' && studio.blueprint && (
              <ModuleAssemblyPanel
                locale={locale}
                blueprint={studio.blueprint}
                adminConsoles={studio.assembly_guide?.admin_consoles_after_export ?? []}
                onSave={async (bp) => {
                  await api.saveBlueprint(projectId, bp);
                  await loadStudio();
                }}
              />
            )}
            {activeTab === 'mcp' && (
              <McpConnectPanel
                locale={locale}
                tokens={studio.mcp_tokens}
                modules={studio.manifest.enabledModules}
                blueprint={studio.blueprint}
                snippets={snippets}
                onCreateToken={async (name) => {
                  const res = await api.createMcpToken(projectId, name);
                  // Update token list immediately without waiting for full studio reload
                  setStudio((prev) =>
                    prev
                      ? {
                          ...prev,
                          mcp_tokens: [
                            {
                              id: res.id,
                              name: res.name,
                              token_prefix: res.token_prefix,
                              scopes: ['read', 'write', 'seed'],
                              last_used_at: null,
                              revoked_at: null,
                              created_at: new Date().toISOString(),
                            },
                            ...prev.mcp_tokens,
                          ],
                        }
                      : prev,
                  );
                  return res;
                }}
                onRevokeToken={async (id) => {
                  await api.revokeMcpToken(projectId, id);
                  setStudio((prev) =>
                    prev
                      ? {
                          ...prev,
                          mcp_tokens: prev.mcp_tokens.map((tk) =>
                            tk.id === id ? { ...tk, revoked_at: new Date().toISOString() } : tk,
                          ),
                        }
                      : prev,
                  );
                }}
              />
            )}
            {activeTab === 'files' && (
              <Suspense fallback={<div className="p-5 text-xs text-neutral-400">Loading files...</div>}>
                <FilesSchemaPanel
                  locale={locale}
                  version={studio.workspace.version}
                  files={studio.files}
                  schemas={studio.schemas}
                  recordCounts={studio.record_counts}
                />
              </Suspense>
            )}
            {activeTab === 'sandbox' && (
              <Suspense fallback={<div className="p-5 text-xs text-neutral-400">Loading sandbox...</div>}>
                <SandboxInspector
                  locale={locale}
                  api={api}
                  sandboxCrudUrl={studio.sandbox.sandbox_crud_url}
                  sandboxToken={studio.sandbox.token}
                  schemas={studio.schemas}
                  previewErrors={studio.preview_errors}
                  refreshSignal={sandboxRefresh}
                />
              </Suspense>
            )}
          </div>
        </aside>

        {/* Right Panel: Live Sandpack Preview (lazy-loaded so Landing Page stays ultra-light) */}
        <main className={`${mobilePane === 'preview' ? 'block' : 'hidden'} h-full overflow-hidden lg:col-span-7 lg:block`}>
          <Suspense
            fallback={
              <div className="flex h-full items-center justify-center bg-neutral-50 text-xs font-medium text-neutral-500">
                Loading preview engine...
              </div>
            }
          >
            <LivePreviewPane
              locale={locale}
              version={studio.workspace.version}
              files={studio.files}
              dependencies={studio.workspace.dependencies_json}
              sandboxEnv={{
                apiGatewayUrl: studio.sandbox.api_gateway_url,
                sandboxToken: studio.sandbox.token,
                sandboxCrudUrl: studio.sandbox.sandbox_crud_url,
              }}
              onWarmup={async () => {
                await api.warmup(projectId);
              }}
              onPreviewError={(err) => {
                void api.reportPreviewError(projectId, err);
              }}
            />
          </Suspense>
        </main>
      </div>

      {exportOpen && (
        <Suspense fallback={null}>
          <ExportPaywallModal
            open={exportOpen}
            locale={locale}
            modules={studio.manifest.enabledModules}
            entitlement={studio.entitlement}
            targetBackend={targetBackend}
            onTargetBackendChange={setTargetBackend}
            exportStatus={exportStatus}
            downloadUrl={downloadUrl}
            onClose={() => setExportOpen(false)}
            onCheckout={() => api.createCheckout(projectId)}
            onExport={async (opts) => {
              setExportStatus('ASSEMBLING');
              setDownloadUrl(null);
              const { status, data } = await api.triggerExport(projectId, opts);
              if (status === 200 && data.download_endpoint) {
                setExportStatus('READY');
                setDownloadUrl(data.download_endpoint);
                await loadStudio();
              } else {
                setExportStatus('FAILED');
              }
            }}
            onDownload={async (endpoint) => {
              await api.downloadExport(endpoint);
            }}
          />
        </Suspense>
      )}
    </div>
  );
}
