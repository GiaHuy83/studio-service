export interface UserProjectSummary {
  project_id: string;
  project_slug: string;
  project_name: string;
  version: number;
  updated_at: string;
}

export interface MyProjectsResponse {
  user: {
    id: string;
    email: string;
    is_admin?: boolean;
  };
  projects: UserProjectSummary[];
}

export interface ModuleManifestSummary {
  key?: string;
  name: string;
  enabled?: boolean;
  summary?: string;
  description?: string;
  basePath?: string;
  gatewayPrefix?: string;
}

export interface WorkspaceFile {
  id: string;
  path: string;
  content: string;
  size_bytes: number;
  content_hash: string;
  updated_by: string;
  updated_at: string;
}

export interface EntitySchema {
  id: string;
  collection_name: string;
  display_name: string;
  fields_json: Array<{ name: string; type: string; required?: boolean }>;
  searchable_fields: string[];
  filterable_fields: string[];
  sortable_fields: string[];
}

export interface McpTokenMeta {
  id: string;
  name: string;
  token_prefix: string;
  scopes: string[];
  last_used_at: string | null;
  revoked_at: string | null;
  created_at: string;
}

export interface PreviewError {
  id: string;
  source: 'BUNDLER' | 'RUNTIME' | 'NETWORK';
  file_path: string;
  line: number | null;
  message: string;
  resolved: boolean;
  created_at: string;
}

export interface EntitlementState {
  plan_type: string;
  export_unlocked: boolean;
  exports_used: number;
  exports_limit: number | null;
  allowed_backend_langs: string[];
  paywall_enabled?: boolean;
  price?: number;
  currency?: string;
}

export interface ModuleBlueprint {
  auth: {
    enabled: boolean;
    login_methods: Array<'email_password' | 'google' | 'github' | 'facebook'>;
    include_admin_console: boolean;
  };
  payment: {
    enabled: boolean;
    providers: Array<'payos' | 'vnpay' | 'stripe'>;
    include_admin_portal: boolean;
  };
  notification: {
    enabled: boolean;
    channels: Array<'email_resend' | 'smtp' | 'discord' | 'telegram'>;
    include_admin_portal: boolean;
  };
  file: {
    enabled: boolean;
    provider: 'r2' | 'supabase';
  };
  chatbot: {
    enabled: boolean;
    llm_providers: Array<'gemini' | 'openai' | 'claude'>;
    enable_doc_upload: boolean;
  };
  search: {
    enabled: boolean;
    engine: 'meilisearch_postgres_fallback';
  };
  geo: {
    enabled: boolean;
    enable_shipping_fee: boolean;
  };
}

export interface StudioStateResponse {
  manifest: {
    projectId: string;
    projectSlug: string;
    projectName: string;
    enabledModules: ModuleManifestSummary[];
    nonSensitiveConfig: Record<string, unknown>;
  };
  blueprint?: ModuleBlueprint;
  assembly_guide?: {
    agent_steps: string[];
    admin_consoles_after_export: Array<{ module: string; local_url: string; purpose: string }>;
  };
  workspace: {
    id: string;
    project_id: string;
    project_slug: string;
    entry_file: string;
    dependencies_json: Record<string, string>;
    version: number;
    sandbox_status: string;
  };
  files: WorkspaceFile[];
  schemas: EntitySchema[];
  record_counts: Record<string, number>;
  mcp_tokens: McpTokenMeta[];
  preview_errors: PreviewError[];
  entitlement: EntitlementState;
  sandbox: {
    token: string;
    expires_at: string;
    api_gateway_url: string;
    sandbox_crud_url: string;
  };
}

export interface SandboxListResponse {
  items: Array<{ id: string; data: Record<string, unknown>; created_at: string }>;
  pagination: {
    page: number;
    limit: number;
    total_items: number;
    total_pages: number;
    has_next: boolean;
    has_prev: boolean;
  };
}

export class StudioApiClient {
  constructor(
    private readonly baseUrl: string,
    private readonly authToken: string,
  ) {}

  private headers(extra?: Record<string, string>): HeadersInit {
    return {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${this.authToken}`,
      ...extra,
    };
  }

  async listMyProjects(): Promise<MyProjectsResponse> {
    const res = await fetch(`${this.baseUrl}/api/v1/my-projects`, { headers: this.headers() });
    if (!res.ok) throw new Error(`Failed to load your projects (${res.status})`);
    return res.json();
  }

  async createMyProject(name: string): Promise<UserProjectSummary> {
    const res = await fetch(`${this.baseUrl}/api/v1/my-projects`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({ name }),
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(body.error || `Failed to create project (${res.status})`);
    }
    return res.json();
  }

  async getStudioState(projectId: string): Promise<StudioStateResponse> {
    const res = await fetch(`${this.baseUrl}/api/v1/projects/${projectId}/studio`, { headers: this.headers() });
    if (!res.ok) throw new Error(`Failed to load studio state (${res.status})`);
    return res.json();
  }

  async getEntitlement(projectId: string): Promise<EntitlementState> {
    const res = await fetch(`${this.baseUrl}/api/v1/projects/${projectId}/entitlement`, { headers: this.headers() });
    if (!res.ok) throw new Error(`Failed to load entitlement (${res.status})`);
    return res.json();
  }

  async getMcpSnippets(projectId: string): Promise<{ mcpUrl: string; cursor: object; claudeCode: object; windsurf: object }> {
    const res = await fetch(`${this.baseUrl}/api/v1/projects/${projectId}/mcp-snippets`, { headers: this.headers() });
    if (!res.ok) throw new Error(`Failed to load MCP snippets (${res.status})`);
    return res.json();
  }

  async saveBlueprint(projectId: string, blueprint: ModuleBlueprint) {
    const res = await fetch(`${this.baseUrl}/api/v1/projects/${projectId}/blueprint`, {
      method: 'PUT',
      headers: this.headers(),
      body: JSON.stringify(blueprint),
    });
    if (!res.ok) throw new Error(`Failed to save blueprint (${res.status})`);
    return res.json();
  }

  async createMcpToken(projectId: string, name: string) {
    const res = await fetch(`${this.baseUrl}/api/v1/projects/${projectId}/mcp-tokens`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({ name, scopes: ['read', 'write', 'seed'] }),
    });
    if (!res.ok) throw new Error(`Failed to create MCP token (${res.status})`);
    return res.json() as Promise<{
      id: string;
      name: string;
      token_prefix: string;
      plaintext_token: string;
      snippets: { mcpUrl: string; cursor: object; claudeCode: object; windsurf: object };
    }>;
  }

  async revokeMcpToken(projectId: string, tokenId: string) {
    const res = await fetch(`${this.baseUrl}/api/v1/projects/${projectId}/mcp-tokens/${tokenId}`, {
      method: 'DELETE',
      headers: this.headers(),
    });
    if (!res.ok) throw new Error(`Failed to revoke MCP token (${res.status})`);
  }

  async warmup(projectId: string) {
    const res = await fetch(`${this.baseUrl}/api/v1/projects/${projectId}/warmup`, {
      method: 'POST',
      headers: this.headers(),
    });
    return res.json();
  }

  async reportPreviewError(
    projectId: string,
    payload: { source: 'BUNDLER' | 'RUNTIME' | 'NETWORK'; file_path?: string; line?: number; message: string; stack?: string },
  ) {
    await fetch(`${this.baseUrl}/api/v1/projects/${projectId}/preview-errors`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify(payload),
    }).catch(() => {});
  }

  async querySandboxCollection(
    sandboxCrudUrl: string,
    sandboxToken: string,
    collection: string,
    q: string,
    page: number,
  ): Promise<SandboxListResponse> {
    const params = new URLSearchParams({ page: String(page), limit: '10' });
    if (q.trim()) params.set('q', q.trim());
    const res = await fetch(`${sandboxCrudUrl}/${encodeURIComponent(collection)}?${params.toString()}`, {
      headers: { Authorization: `Bearer ${sandboxToken}` },
    });
    if (!res.ok) throw new Error(`Sandbox query failed (${res.status})`);
    return res.json();
  }

  async createCheckout(projectId: string) {
    const idem = `chk-${projectId}-${Date.now()}`;
    const res = await fetch(`${this.baseUrl}/api/v1/projects/${projectId}/checkout`, {
      method: 'POST',
      headers: this.headers({ 'Idempotency-Key': idem }),
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(body.error || `Checkout failed (${res.status})`);
    }
    return res.json() as Promise<{
      order_id: string;
      checkout_url?: string;
      qr_data?: string;
      already_unlocked?: boolean;
    }>;
  }

  async triggerExport(projectId: string, body: { target_backend_lang: string; doc_locale: 'en' | 'vi'; include_seed_sql: boolean }) {
    const res = await fetch(`${this.baseUrl}/api/v1/projects/${projectId}/export`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify(body),
    });
    const data = await res.json();
    return { status: res.status, data };
  }

  async downloadExport(downloadEndpoint: string): Promise<void> {
    const res = await fetch(`${this.baseUrl}${downloadEndpoint}`, {
      headers: this.headers(),
    });
    if (!res.ok) {
      throw new Error(`Download failed (${res.status})`);
    }
    const contentType = res.headers.get('content-type') ?? '';
    if (contentType.includes('application/json')) {
      const data = (await res.json()) as { download_url?: string };
      if (data.download_url) {
        window.open(data.download_url, '_blank', 'noopener,noreferrer');
        return;
      }
    }
    const blob = await res.blob();
    const disposition = res.headers.get('content-disposition') ?? '';
    const match = /filename="?([^"]+)"?/i.exec(disposition);
    const filename = match?.[1] ?? 'studio-export.zip';
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }
}
