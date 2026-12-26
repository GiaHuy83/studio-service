import crypto from 'node:crypto';
import { Pool } from 'pg';
import type {
  EntitySchema,
  ExportJob,
  McpScope,
  McpTokenRecord,
  PaginationEnvelope,
  PaywallOrder,
  PreviewErrorRecord,
  ProjectEntitlement,
  SandboxRecord,
  StudioAuditLog,
  Workspace,
  WorkspaceFile,
} from './types.js';
import type { ParsedSandboxQuery } from '../modules/sandbox/queryParser.js';

export interface WorkspaceOwnerInput {
  userId?: string;
  email?: string;
  projectName?: string;
}

export interface StudioStore {
  ping(): Promise<void>;
  close(): Promise<void>;

  // Workspaces & Files
  getOrCreateWorkspace(projectId: string, projectSlug: string, ttlHours: number, owner?: WorkspaceOwnerInput): Promise<Workspace>;
  getWorkspaceByProject(projectId: string): Promise<Workspace | null>;
  listWorkspacesByOwner(ownerUserId: string): Promise<Workspace[]>;
  createUserWorkspace(input: {
    ownerUserId: string;
    ownerEmail: string;
    projectName: string;
    projectSlug: string;
    ttlHours: number;
  }): Promise<Workspace>;
  updateWorkspaceMeta(
    workspaceId: string,
    patch: {
      project_name?: string;
      dependencies_json?: Record<string, string>;
      module_blueprint?: Record<string, unknown>;
      entry_file?: string;
      ttlHours?: number;
      bumpVersion?: boolean;
    },
  ): Promise<Workspace>;
  listWorkspaceFiles(workspaceId: string): Promise<WorkspaceFile[]>;
  getWorkspaceFilesByPaths(workspaceId: string, paths: string[]): Promise<WorkspaceFile[]>;
  upsertWorkspaceFiles(
    workspaceId: string,
    files: Array<{ path: string; content: string; size_bytes: number; content_hash: string; updated_by: 'MCP' | 'USER' | 'SYSTEM' }>,
  ): Promise<void>;
  deleteWorkspaceFiles(workspaceId: string, paths: string[]): Promise<number>;

  // Entity Schemas
  listEntitySchemas(projectId: string): Promise<EntitySchema[]>;
  getEntitySchema(projectId: string, collectionName: string): Promise<EntitySchema | null>;
  upsertEntitySchemas(projectId: string, schemas: Array<Omit<EntitySchema, 'id' | 'project_id' | 'created_at' | 'updated_at'>>): Promise<EntitySchema[]>;

  // Sandbox Records
  querySandboxRecords(projectId: string, collectionName: string, query: ParsedSandboxQuery, schema: EntitySchema): Promise<PaginationEnvelope<SandboxRecord>>;
  getSandboxRecord(projectId: string, collectionName: string, recordId: string): Promise<SandboxRecord | null>;
  countSandboxRecords(projectId: string, collectionName?: string): Promise<number>;
  countSandboxRecordsByCollection(projectId: string): Promise<Record<string, number>>;
  insertSandboxRecords(projectId: string, collectionName: string, records: Array<Record<string, unknown>>, expiresAt: Date): Promise<SandboxRecord[]>;
  updateSandboxRecord(projectId: string, collectionName: string, recordId: string, data: Record<string, unknown>, merge: boolean): Promise<SandboxRecord | null>;
  deleteSandboxRecord(projectId: string, collectionName: string, recordId: string): Promise<boolean>;
  resetSandboxRecords(projectId: string, collectionName?: string): Promise<number>;
  cleanupExpired(now?: Date): Promise<{ deletedRecords: number; expiredWorkspaces: number }>;

  // MCP Tokens
  createMcpToken(input: { projectId: string; name: string; tokenPrefix: string; tokenHash: string; scopes: McpScope[]; expiresAt?: Date | null }): Promise<McpTokenRecord>;
  listMcpTokens(projectId: string): Promise<McpTokenRecord[]>;
  findMcpTokenByHash(tokenHash: string): Promise<McpTokenRecord | null>;
  touchMcpTokenLastUsed(tokenId: string): Promise<void>;
  revokeMcpToken(projectId: string, tokenId: string): Promise<boolean>;

  // Preview Errors
  addPreviewError(input: Omit<PreviewErrorRecord, 'id' | 'resolved' | 'created_at'>): Promise<PreviewErrorRecord>;
  listPreviewErrors(projectId: string, onlyUnresolved?: boolean): Promise<PreviewErrorRecord[]>;
  resolvePreviewErrors(projectId: string, ids: string[]): Promise<number>;

  // Entitlements & Paywall Orders
  getOrCreateEntitlement(projectId: string, ownerUserId: string): Promise<ProjectEntitlement>;
  unlockProjectExport(projectId: string, ownerUserId: string, planType?: 'PAY_PER_EXPORT' | 'SUBSCRIPTION'): Promise<ProjectEntitlement>;
  incrementExportsUsed(projectId: string): Promise<void>;
  createPaywallOrder(order: Omit<PaywallOrder, 'id' | 'created_at' | 'updated_at'>): Promise<PaywallOrder>;
  getPaywallOrderByIdempotencyKey(key: string): Promise<PaywallOrder | null>;
  getPaywallOrderByGatewayPaymentId(gatewayPaymentId: string): Promise<PaywallOrder | null>;
  updatePaywallOrderStatus(
    orderId: string,
    status: PaywallOrder['status'],
    gatewayPaymentId?: string,
    checkoutUrl?: string,
    metadataPatch?: Record<string, unknown>,
  ): Promise<PaywallOrder | null>;

  // Export Jobs & Audit Logs
  createExportJob(job: Omit<ExportJob, 'id' | 'created_at' | 'completed_at'>): Promise<ExportJob>;
  updateExportJob(jobId: string, patch: Partial<ExportJob>): Promise<ExportJob | null>;
  getExportJob(projectId: string, jobId: string): Promise<ExportJob | null>;
  appendAuditLog(log: Omit<StudioAuditLog, 'id' | 'created_at'>): Promise<void>;
  listAuditLogs(projectId: string, limit?: number): Promise<StudioAuditLog[]>;
}

// ============================================================================
// In-Memory StudioStore (for Vitest & local zero-DB standalone runs)
// ============================================================================
export class MemoryStudioStore implements StudioStore {
  private workspaces = new Map<string, Workspace>(); // projectId -> Workspace
  private files = new Map<string, Map<string, WorkspaceFile>>(); // workspaceId -> path -> file
  private schemas = new Map<string, Map<string, EntitySchema>>(); // projectId -> collection -> schema
  private records = new Map<string, SandboxRecord>(); // id -> record
  private tokens = new Map<string, McpTokenRecord>(); // id -> token
  private errors: PreviewErrorRecord[] = [];
  private entitlements = new Map<string, ProjectEntitlement>(); // projectId -> entitlement
  private orders = new Map<string, PaywallOrder>(); // id -> order
  private jobs = new Map<string, ExportJob>(); // id -> job
  private audits: StudioAuditLog[] = [];

  async ping() {}
  async close() {}

  async getOrCreateWorkspace(
    projectId: string,
    projectSlug: string,
    ttlHours: number,
    owner?: WorkspaceOwnerInput,
  ): Promise<Workspace> {
    const existing = this.workspaces.get(projectId);
    if (existing) {
      existing.last_activity_at = new Date().toISOString();
      return { ...existing };
    }
    const now = new Date();
    const exp = new Date(now.getTime() + ttlHours * 3600 * 1000);
    const ws: Workspace = {
      id: crypto.randomUUID(),
      project_id: projectId,
      project_slug: projectSlug,
      project_name: owner?.projectName ?? '',
      owner_user_id: owner?.userId ?? '',
      owner_email: owner?.email ?? '',
      template_type: 'react-vite-tailwind',
      entry_file: '/src/App.tsx',
      dependencies_json: { react: '^18.3.1', 'react-dom': '^18.3.1' },
      version: 1,
      sandbox_status: 'ACTIVE',
      last_activity_at: now.toISOString(),
      expires_at: exp.toISOString(),
      created_at: now.toISOString(),
      updated_at: now.toISOString(),
    };
    this.workspaces.set(projectId, ws);
    return { ...ws };
  }

  async getWorkspaceByProject(projectId: string) {
    const ws = this.workspaces.get(projectId);
    return ws ? { ...ws } : null;
  }

  async listWorkspacesByOwner(ownerUserId: string): Promise<Workspace[]> {
    if (!ownerUserId) return [];
    return [...this.workspaces.values()]
      .filter((w) => w.owner_user_id === ownerUserId)
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
      .map((w) => ({ ...w }));
  }

  async createUserWorkspace(input: {
    ownerUserId: string;
    ownerEmail: string;
    projectName: string;
    projectSlug: string;
    ttlHours: number;
  }): Promise<Workspace> {
    const now = new Date();
    const exp = new Date(now.getTime() + input.ttlHours * 3600 * 1000);
    const projectId = crypto.randomUUID();
    const ws: Workspace = {
      id: crypto.randomUUID(),
      project_id: projectId,
      project_slug: input.projectSlug,
      project_name: input.projectName,
      owner_user_id: input.ownerUserId,
      owner_email: input.ownerEmail,
      template_type: 'react-vite-tailwind',
      entry_file: '/src/App.tsx',
      dependencies_json: { react: '^18.3.1', 'react-dom': '^18.3.1' },
      version: 1,
      sandbox_status: 'ACTIVE',
      last_activity_at: now.toISOString(),
      expires_at: exp.toISOString(),
      created_at: now.toISOString(),
      updated_at: now.toISOString(),
    };
    this.workspaces.set(projectId, ws);
    return { ...ws };
  }

  async updateWorkspaceMeta(
    workspaceId: string,
    patch: {
      project_name?: string;
      dependencies_json?: Record<string, string>;
      module_blueprint?: Record<string, unknown>;
      entry_file?: string;
      ttlHours?: number;
      bumpVersion?: boolean;
    },
  ): Promise<Workspace> {
    const ws = [...this.workspaces.values()].find((w) => w.id === workspaceId);
    if (!ws) throw new Error('workspace not found');
    const now = new Date();
    if (patch.project_name !== undefined) ws.project_name = patch.project_name;
    if (patch.dependencies_json) ws.dependencies_json = { ...ws.dependencies_json, ...patch.dependencies_json };
    if (patch.module_blueprint) ws.module_blueprint = patch.module_blueprint;
    if (patch.entry_file) ws.entry_file = patch.entry_file;
    if (patch.bumpVersion) ws.version += 1;
    if (patch.ttlHours) ws.expires_at = new Date(now.getTime() + patch.ttlHours * 3600 * 1000).toISOString();
    ws.last_activity_at = now.toISOString();
    ws.updated_at = now.toISOString();
    return { ...ws };
  }

  async listWorkspaceFiles(workspaceId: string) {
    const m = this.files.get(workspaceId);
    if (!m) return [];
    return [...m.values()].sort((a, b) => a.path.localeCompare(b.path));
  }

  async getWorkspaceFilesByPaths(workspaceId: string, paths: string[]) {
    const m = this.files.get(workspaceId);
    if (!m) return [];
    return paths.map((p) => m.get(p)).filter((f): f is WorkspaceFile => Boolean(f));
  }

  async upsertWorkspaceFiles(
    workspaceId: string,
    files: Array<{ path: string; content: string; size_bytes: number; content_hash: string; updated_by: 'MCP' | 'USER' | 'SYSTEM' }>,
  ) {
    let m = this.files.get(workspaceId);
    if (!m) {
      m = new Map();
      this.files.set(workspaceId, m);
    }
    const now = new Date().toISOString();
    for (const f of files) {
      const prev = m.get(f.path);
      m.set(f.path, {
        id: prev?.id ?? crypto.randomUUID(),
        workspace_id: workspaceId,
        path: f.path,
        content: f.content,
        size_bytes: f.size_bytes,
        content_hash: f.content_hash,
        updated_by: f.updated_by,
        created_at: prev?.created_at ?? now,
        updated_at: now,
      });
    }
  }

  async deleteWorkspaceFiles(workspaceId: string, paths: string[]) {
    const m = this.files.get(workspaceId);
    if (!m) return 0;
    let deleted = 0;
    for (const p of paths) {
      if (m.delete(p)) deleted += 1;
    }
    return deleted;
  }

  async listEntitySchemas(projectId: string) {
    const m = this.schemas.get(projectId);
    if (!m) return [];
    return [...m.values()].sort((a, b) => a.collection_name.localeCompare(b.collection_name));
  }

  async getEntitySchema(projectId: string, collectionName: string) {
    return this.schemas.get(projectId)?.get(collectionName) ?? null;
  }

  async upsertEntitySchemas(projectId: string, schemas: Array<Omit<EntitySchema, 'id' | 'project_id' | 'created_at' | 'updated_at'>>) {
    let m = this.schemas.get(projectId);
    if (!m) {
      m = new Map();
      this.schemas.set(projectId, m);
    }
    const now = new Date().toISOString();
    const out: EntitySchema[] = [];
    for (const s of schemas) {
      const prev = m.get(s.collection_name);
      const rec: EntitySchema = {
        id: prev?.id ?? crypto.randomUUID(),
        project_id: projectId,
        ...s,
        created_at: prev?.created_at ?? now,
        updated_at: now,
      };
      m.set(s.collection_name, rec);
      out.push(rec);
    }
    return out;
  }

  async querySandboxRecords(
    projectId: string,
    collectionName: string,
    query: ParsedSandboxQuery,
    schema: EntitySchema,
  ): Promise<PaginationEnvelope<SandboxRecord>> {
    const now = Date.now();
    let list = [...this.records.values()].filter(
      (r) => r.project_id === projectId && r.collection_name === collectionName && new Date(r.expires_at).getTime() > now,
    );

    if (query.q && schema.searchable_fields.length > 0) {
      const needle = query.q.toLowerCase();
      list = list.filter((r) =>
        schema.searchable_fields.some((f) => String(r.data[f] ?? '').toLowerCase().includes(needle)),
      );
    }

    for (const flt of query.filters) {
      list = list.filter((r) => matchMemoryFilter(r.data[flt.field], flt.operator, flt.value));
    }

    if (query.sorts.length > 0) {
      list.sort((a, b) => {
        for (const sr of query.sorts) {
          const av = sr.field === 'created_at' ? a.created_at : a.data[sr.field];
          const bv = sr.field === 'created_at' ? b.created_at : b.data[sr.field];
          const cmp = compareValues(av, bv);
          if (cmp !== 0) return sr.direction === 'desc' ? -cmp : cmp;
        }
        return 0;
      });
    } else {
      list.sort((a, b) => b.created_at.localeCompare(a.created_at));
    }

    const totalItems = list.length;
    const totalPages = totalItems === 0 ? 0 : Math.ceil(totalItems / query.limit);
    const offset = (query.page - 1) * query.limit;
    const items = list.slice(offset, offset + query.limit);

    return {
      items,
      pagination: {
        page: query.page,
        limit: query.limit,
        total_items: totalItems,
        total_pages: totalPages,
        has_next: query.page < totalPages,
        has_prev: query.page > 1 && totalPages > 0,
      },
    };
  }

  async getSandboxRecord(projectId: string, collectionName: string, recordId: string) {
    const r = this.records.get(recordId);
    if (!r || r.project_id !== projectId || r.collection_name !== collectionName) return null;
    return { ...r, data: { ...r.data } };
  }

  async countSandboxRecords(projectId: string, collectionName?: string) {
    let n = 0;
    for (const r of this.records.values()) {
      if (r.project_id !== projectId) continue;
      if (collectionName && r.collection_name !== collectionName) continue;
      n += 1;
    }
    return n;
  }

  async countSandboxRecordsByCollection(projectId: string) {
    const counts: Record<string, number> = {};
    for (const r of this.records.values()) {
      if (r.project_id !== projectId) continue;
      counts[r.collection_name] = (counts[r.collection_name] ?? 0) + 1;
    }
    return counts;
  }

  async insertSandboxRecords(projectId: string, collectionName: string, records: Array<Record<string, unknown>>, expiresAt: Date) {
    const now = new Date().toISOString();
    const exp = expiresAt.toISOString();
    const created: SandboxRecord[] = [];
    for (const data of records) {
      const rec: SandboxRecord = {
        id: crypto.randomUUID(),
        project_id: projectId,
        collection_name: collectionName,
        data: { ...data },
        created_at: now,
        updated_at: now,
        expires_at: exp,
      };
      this.records.set(rec.id, rec);
      created.push(rec);
    }
    return created;
  }

  async updateSandboxRecord(projectId: string, collectionName: string, recordId: string, data: Record<string, unknown>, merge: boolean) {
    const r = this.records.get(recordId);
    if (!r || r.project_id !== projectId || r.collection_name !== collectionName) return null;
    r.data = merge ? { ...r.data, ...data } : { ...data };
    r.updated_at = new Date().toISOString();
    return { ...r, data: { ...r.data } };
  }

  async deleteSandboxRecord(projectId: string, collectionName: string, recordId: string) {
    const r = this.records.get(recordId);
    if (!r || r.project_id !== projectId || r.collection_name !== collectionName) return false;
    return this.records.delete(recordId);
  }

  async resetSandboxRecords(projectId: string, collectionName?: string) {
    let n = 0;
    for (const [id, r] of this.records.entries()) {
      if (r.project_id !== projectId) continue;
      if (collectionName && r.collection_name !== collectionName) continue;
      this.records.delete(id);
      n += 1;
    }
    return n;
  }

  async cleanupExpired(now = new Date()) {
    const ts = now.getTime();
    let deletedRecords = 0;
    for (const [id, r] of this.records.entries()) {
      if (new Date(r.expires_at).getTime() <= ts) {
        this.records.delete(id);
        deletedRecords += 1;
      }
    }
    let expiredWorkspaces = 0;
    for (const ws of this.workspaces.values()) {
      if (ws.sandbox_status === 'ACTIVE' && new Date(ws.expires_at).getTime() <= ts) {
        ws.sandbox_status = 'EXPIRED';
        expiredWorkspaces += 1;
      }
    }
    return { deletedRecords, expiredWorkspaces };
  }

  async createMcpToken(input: { projectId: string; name: string; tokenPrefix: string; tokenHash: string; scopes: McpScope[]; expiresAt?: Date | null }) {
    const rec: McpTokenRecord = {
      id: crypto.randomUUID(),
      project_id: input.projectId,
      name: input.name,
      token_prefix: input.tokenPrefix,
      token_hash: input.tokenHash,
      scopes: input.scopes,
      last_used_at: null,
      revoked_at: null,
      expires_at: input.expiresAt ? input.expiresAt.toISOString() : null,
      created_at: new Date().toISOString(),
    };
    this.tokens.set(rec.id, rec);
    return { ...rec };
  }

  async listMcpTokens(projectId: string) {
    return [...this.tokens.values()].filter((t) => t.project_id === projectId);
  }

  async findMcpTokenByHash(tokenHash: string) {
    for (const t of this.tokens.values()) {
      if (t.token_hash === tokenHash) return { ...t };
    }
    return null;
  }

  async touchMcpTokenLastUsed(tokenId: string) {
    const t = this.tokens.get(tokenId);
    if (t) t.last_used_at = new Date().toISOString();
  }

  async revokeMcpToken(projectId: string, tokenId: string) {
    const t = this.tokens.get(tokenId);
    if (!t || t.project_id !== projectId) return false;
    t.revoked_at = new Date().toISOString();
    return true;
  }

  async addPreviewError(input: Omit<PreviewErrorRecord, 'id' | 'resolved' | 'created_at'>) {
    const rec: PreviewErrorRecord = {
      id: crypto.randomUUID(),
      ...input,
      resolved: false,
      created_at: new Date().toISOString(),
    };
    this.errors.unshift(rec);
    // Keep capped at 50 unresolved per project
    const unresolved = this.errors.filter((e) => e.project_id === input.project_id && !e.resolved);
    if (unresolved.length > 50) {
      const oldest = unresolved[unresolved.length - 1];
      this.errors = this.errors.filter((e) => e.id !== oldest.id);
    }
    return rec;
  }

  async listPreviewErrors(projectId: string, onlyUnresolved = true) {
    return this.errors.filter((e) => e.project_id === projectId && (!onlyUnresolved || !e.resolved));
  }

  async resolvePreviewErrors(projectId: string, ids: string[]) {
    const idSet = new Set(ids);
    let count = 0;
    for (const e of this.errors) {
      if (e.project_id === projectId && idSet.has(e.id) && !e.resolved) {
        e.resolved = true;
        count += 1;
      }
    }
    return count;
  }

  async getOrCreateEntitlement(projectId: string, ownerUserId: string) {
    const existing = this.entitlements.get(projectId);
    if (existing) return { ...existing };
    const now = new Date().toISOString();
    const ent: ProjectEntitlement = {
      id: crypto.randomUUID(),
      project_id: projectId,
      owner_user_id: ownerUserId,
      plan_type: 'FREE_SANDBOX',
      export_unlocked: false,
      exports_used: 0,
      exports_limit: 5,
      allowed_backend_langs: ['typescript-node', 'csharp-dotnet', 'go'],
      unlocked_at: null,
      expires_at: null,
      created_at: now,
      updated_at: now,
    };
    this.entitlements.set(projectId, ent);
    return { ...ent };
  }

  async unlockProjectExport(projectId: string, ownerUserId: string, planType: 'PAY_PER_EXPORT' | 'SUBSCRIPTION' = 'PAY_PER_EXPORT') {
    const ent = await this.getOrCreateEntitlement(projectId, ownerUserId);
    const now = new Date().toISOString();
    ent.plan_type = planType;
    ent.export_unlocked = true;
    ent.unlocked_at = ent.unlocked_at ?? now;
    ent.updated_at = now;
    this.entitlements.set(projectId, ent);
    return { ...ent };
  }

  async incrementExportsUsed(projectId: string) {
    const ent = this.entitlements.get(projectId);
    if (ent) {
      ent.exports_used += 1;
      ent.updated_at = new Date().toISOString();
    }
  }

  async createPaywallOrder(order: Omit<PaywallOrder, 'id' | 'created_at' | 'updated_at'>) {
    const now = new Date().toISOString();
    const rec: PaywallOrder = { id: crypto.randomUUID(), ...order, created_at: now, updated_at: now };
    this.orders.set(rec.id, rec);
    return { ...rec };
  }

  async getPaywallOrderByIdempotencyKey(key: string) {
    for (const o of this.orders.values()) {
      if (o.idempotency_key === key) return { ...o };
    }
    return null;
  }

  async getPaywallOrderByGatewayPaymentId(gatewayPaymentId: string) {
    for (const o of this.orders.values()) {
      if (o.gateway_payment_id === gatewayPaymentId) return { ...o };
    }
    return null;
  }

  async updatePaywallOrderStatus(
    orderId: string,
    status: PaywallOrder['status'],
    gatewayPaymentId?: string,
    checkoutUrl?: string,
    metadataPatch?: Record<string, unknown>,
  ) {
    const o = this.orders.get(orderId);
    if (!o) return null;
    o.status = status;
    if (gatewayPaymentId) o.gateway_payment_id = gatewayPaymentId;
    if (checkoutUrl) o.checkout_url = checkoutUrl;
    if (metadataPatch) o.metadata = { ...(o.metadata ?? {}), ...metadataPatch };
    o.updated_at = new Date().toISOString();
    return { ...o };
  }

  async createExportJob(job: Omit<ExportJob, 'id' | 'created_at' | 'completed_at'>) {
    const rec: ExportJob = { id: crypto.randomUUID(), ...job, created_at: new Date().toISOString(), completed_at: null };
    this.jobs.set(rec.id, rec);
    return { ...rec };
  }

  async updateExportJob(jobId: string, patch: Partial<ExportJob>) {
    const j = this.jobs.get(jobId);
    if (!j) return null;
    Object.assign(j, patch);
    if (patch.status === 'READY' || patch.status === 'FAILED') {
      j.completed_at = new Date().toISOString();
    }
    return { ...j };
  }

  async getExportJob(projectId: string, jobId: string) {
    const j = this.jobs.get(jobId);
    if (!j || j.project_id !== projectId) return null;
    return { ...j };
  }

  async appendAuditLog(log: Omit<StudioAuditLog, 'id' | 'created_at'>) {
    this.audits.unshift({ id: this.audits.length + 1, ...log, created_at: new Date().toISOString() });
  }

  async listAuditLogs(projectId: string, limit = 50) {
    return this.audits.filter((a) => !projectId || a.project_id === projectId).slice(0, limit);
  }
}

export function toStableUuid(raw: string): string {
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(raw)) {
    return raw;
  }
  const hex = crypto.createHash('sha256').update(raw || 'anonymous').digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

// ============================================================================
// PostgreSQL StudioStore (Supabase PgBouncer Pooler port 6543, `svc_studio.*`)
// ============================================================================
export class PostgresStudioStore implements StudioStore {
  private pool: Pool;
  private schema: string;

  constructor(databaseUrl: string, schema = 'svc_studio', max = 10) {
    if (!/^[a-z_][a-z0-9_]*$/.test(schema)) {
      throw new Error(`Invalid DB_SCHEMA: ${schema}`);
    }
    this.schema = schema;
    const needsSsl = /supabase|sslmode=require|sslmode=verify/i.test(databaseUrl);
    // Strip sslmode from URL so pg v8 uses explicit ssl: { rejectUnauthorized: false } cleanly
    const cleanUrl = needsSsl
      ? databaseUrl.replace(/([?&])sslmode=[^&]*(&?)/gi, (_, p1, p2) => (p1 === '?' && p2 ? '?' : p2 ? p1 : ''))
      : databaseUrl;
    this.pool = new Pool({
      connectionString: cleanUrl,
      ssl: needsSsl ? { rejectUnauthorized: false } : undefined,
      max,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
    });
  }

  private t(name: string) {
    return `${this.schema}.${name}`;
  }

  async ping() {
    await this.pool.query('SELECT 1');
  }

  async close() {
    await this.pool.end();
  }

  async getOrCreateWorkspace(
    projectId: string,
    projectSlug: string,
    ttlHours: number,
    owner?: WorkspaceOwnerInput,
  ): Promise<Workspace> {
    const res = await this.pool.query<Workspace>(
      `INSERT INTO ${this.t('workspaces')} (id, project_id, project_slug, project_name, owner_user_id, owner_email, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, NOW() + ($7 || ' hours')::interval)
       ON CONFLICT (project_id) DO UPDATE SET last_activity_at = NOW()
       RETURNING *`,
      [
        crypto.randomUUID(),
        projectId,
        projectSlug,
        owner?.projectName ?? '',
        owner?.userId ?? '',
        owner?.email ?? '',
        String(ttlHours),
      ],
    );
    return res.rows[0];
  }

  async getWorkspaceByProject(projectId: string) {
    const res = await this.pool.query<Workspace>(`SELECT * FROM ${this.t('workspaces')} WHERE project_id = $1`, [projectId]);
    return res.rows[0] ?? null;
  }

  async listWorkspacesByOwner(ownerUserId: string): Promise<Workspace[]> {
    if (!ownerUserId) return [];
    const res = await this.pool.query<Workspace>(
      `SELECT * FROM ${this.t('workspaces')} WHERE owner_user_id = $1 ORDER BY updated_at DESC`,
      [ownerUserId],
    );
    return res.rows;
  }

  async createUserWorkspace(input: {
    ownerUserId: string;
    ownerEmail: string;
    projectName: string;
    projectSlug: string;
    ttlHours: number;
  }): Promise<Workspace> {
    const res = await this.pool.query<Workspace>(
      `INSERT INTO ${this.t('workspaces')} (id, project_id, project_slug, project_name, owner_user_id, owner_email, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, NOW() + ($7 || ' hours')::interval)
       RETURNING *`,
      [
        crypto.randomUUID(),
        crypto.randomUUID(),
        input.projectSlug,
        input.projectName,
        input.ownerUserId,
        input.ownerEmail,
        String(input.ttlHours),
      ],
    );
    return res.rows[0];
  }

  async updateWorkspaceMeta(
    workspaceId: string,
    patch: {
      project_name?: string;
      dependencies_json?: Record<string, string>;
      module_blueprint?: Record<string, unknown>;
      entry_file?: string;
      ttlHours?: number;
      bumpVersion?: boolean;
    },
  ): Promise<Workspace> {
    const res = await this.pool.query<Workspace>(
      `UPDATE ${this.t('workspaces')}
       SET dependencies_json = CASE WHEN $1::jsonb IS NOT NULL THEN dependencies_json || $1::jsonb ELSE dependencies_json END,
           entry_file = COALESCE($2, entry_file),
           version = CASE WHEN $3 THEN version + 1 ELSE version END,
           expires_at = CASE WHEN $4::text IS NOT NULL THEN NOW() + ($4 || ' hours')::interval ELSE expires_at END,
           module_blueprint = CASE WHEN $5::jsonb IS NOT NULL THEN $5::jsonb ELSE module_blueprint END,
           project_name = COALESCE($6, project_name),
           last_activity_at = NOW(),
           updated_at = NOW()
       WHERE id = $7 RETURNING *`,
      [
        patch.dependencies_json ? JSON.stringify(patch.dependencies_json) : null,
        patch.entry_file ?? null,
        Boolean(patch.bumpVersion),
        patch.ttlHours ? String(patch.ttlHours) : null,
        patch.module_blueprint ? JSON.stringify(patch.module_blueprint) : null,
        patch.project_name ?? null,
        workspaceId,
      ],
    );
    return res.rows[0];
  }

  async listWorkspaceFiles(workspaceId: string) {
    const res = await this.pool.query<WorkspaceFile>(
      `SELECT * FROM ${this.t('workspace_files')} WHERE workspace_id = $1 ORDER BY path ASC`,
      [workspaceId],
    );
    return res.rows;
  }

  async getWorkspaceFilesByPaths(workspaceId: string, paths: string[]) {
    if (paths.length === 0) return [];
    const res = await this.pool.query<WorkspaceFile>(
      `SELECT * FROM ${this.t('workspace_files')} WHERE workspace_id = $1 AND path = ANY($2::text[])`,
      [workspaceId, paths],
    );
    return res.rows;
  }

  async upsertWorkspaceFiles(
    workspaceId: string,
    files: Array<{ path: string; content: string; size_bytes: number; content_hash: string; updated_by: 'MCP' | 'USER' | 'SYSTEM' }>,
  ) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      for (const f of files) {
        await client.query(
          `INSERT INTO ${this.t('workspace_files')} (id, workspace_id, path, content, size_bytes, content_hash, updated_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7)
           ON CONFLICT (workspace_id, path) DO UPDATE SET
             content = EXCLUDED.content,
             size_bytes = EXCLUDED.size_bytes,
             content_hash = EXCLUDED.content_hash,
             updated_by = EXCLUDED.updated_by,
             updated_at = NOW()`,
          [crypto.randomUUID(), workspaceId, f.path, f.content, f.size_bytes, f.content_hash, f.updated_by],
        );
      }
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async deleteWorkspaceFiles(workspaceId: string, paths: string[]) {
    if (paths.length === 0) return 0;
    const res = await this.pool.query(
      `DELETE FROM ${this.t('workspace_files')} WHERE workspace_id = $1 AND path = ANY($2::text[])`,
      [workspaceId, paths],
    );
    return res.rowCount ?? 0;
  }

  async listEntitySchemas(projectId: string) {
    const res = await this.pool.query<EntitySchema>(
      `SELECT * FROM ${this.t('entity_schemas')} WHERE project_id = $1 ORDER BY collection_name ASC`,
      [projectId],
    );
    return res.rows;
  }

  async getEntitySchema(projectId: string, collectionName: string) {
    const res = await this.pool.query<EntitySchema>(
      `SELECT * FROM ${this.t('entity_schemas')} WHERE project_id = $1 AND collection_name = $2`,
      [projectId, collectionName],
    );
    return res.rows[0] ?? null;
  }

  async upsertEntitySchemas(projectId: string, schemas: Array<Omit<EntitySchema, 'id' | 'project_id' | 'created_at' | 'updated_at'>>) {
    const out: EntitySchema[] = [];
    for (const s of schemas) {
      const res = await this.pool.query<EntitySchema>(
        `INSERT INTO ${this.t('entity_schemas')} (id, project_id, collection_name, display_name, fields_json, searchable_fields, filterable_fields, sortable_fields)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
         ON CONFLICT (project_id, collection_name) DO UPDATE SET
           display_name = EXCLUDED.display_name,
           fields_json = EXCLUDED.fields_json,
           searchable_fields = EXCLUDED.searchable_fields,
           filterable_fields = EXCLUDED.filterable_fields,
           sortable_fields = EXCLUDED.sortable_fields,
           updated_at = NOW()
         RETURNING *`,
        [
          crypto.randomUUID(),
          projectId,
          s.collection_name,
          s.display_name,
          JSON.stringify(s.fields_json),
          JSON.stringify(s.searchable_fields),
          JSON.stringify(s.filterable_fields),
          JSON.stringify(s.sortable_fields),
        ],
      );
      out.push(res.rows[0]);
    }
    return out;
  }

  async querySandboxRecords(
    projectId: string,
    collectionName: string,
    query: ParsedSandboxQuery,
    schema: EntitySchema,
  ): Promise<PaginationEnvelope<SandboxRecord>> {
    const where: string[] = ['project_id = $1', 'collection_name = $2', 'expires_at > NOW()'];
    const args: unknown[] = [projectId, collectionName];
    const nextArg = (v: unknown) => {
      args.push(v);
      return `$${args.length}`;
    };

    if (query.q && schema.searchable_fields.length > 0) {
      const ph = nextArg(`%${query.q}%`);
      const ors = schema.searchable_fields.map((f) => `COALESCE(data->>'${f}', '') ILIKE ${ph}`);
      where.push(`(${ors.join(' OR ')})`);
    }

    const fieldTypes = new Map(schema.fields_json.map((f) => [f.name, f.type]));
    for (const flt of query.filters) {
      const fType = fieldTypes.get(flt.field);
      const expr = fType === 'number' ? `NULLIF(data->>'${flt.field}', '')::numeric` : `data->>'${flt.field}'`;
      switch (flt.operator) {
        case 'eq':
          where.push(`${expr} = ${nextArg(flt.value)}`);
          break;
        case 'neq':
          where.push(`${expr} <> ${nextArg(flt.value)}`);
          break;
        case 'gt':
          where.push(`${expr} > ${nextArg(flt.value)}`);
          break;
        case 'gte':
          where.push(`${expr} >= ${nextArg(flt.value)}`);
          break;
        case 'lt':
          where.push(`${expr} < ${nextArg(flt.value)}`);
          break;
        case 'lte':
          where.push(`${expr} <= ${nextArg(flt.value)}`);
          break;
        case 'in': {
          const arr = flt.value as unknown[];
          const phs = arr.map((v) => nextArg(v)).join(', ');
          where.push(`${expr} IN (${phs})`);
          break;
        }
        case 'between': {
          const [min, max] = flt.value as [unknown, unknown];
          where.push(`${expr} BETWEEN ${nextArg(min)} AND ${nextArg(max)}`);
          break;
        }
      }
    }

    const whereSql = where.join(' AND ');
    const countRes = await this.pool.query<{ cnt: string }>(`SELECT COUNT(*)::text AS cnt FROM ${this.t('sandbox_records')} WHERE ${whereSql}`, args);
    const totalItems = Number(countRes.rows[0]?.cnt ?? 0);
    const totalPages = totalItems === 0 ? 0 : Math.ceil(totalItems / query.limit);

    const orderParts = query.sorts.map((sr) => {
      const dir = sr.direction === 'desc' ? 'DESC' : 'ASC';
      if (sr.field === 'created_at') return `created_at ${dir}`;
      const fType = fieldTypes.get(sr.field);
      return fType === 'number' ? `NULLIF(data->>'${sr.field}', '')::numeric ${dir}` : `data->>'${sr.field}' ${dir}`;
    });
    const orderSql = orderParts.length > 0 ? orderParts.join(', ') : 'created_at DESC';

    const limitPh = nextArg(query.limit);
    const offsetPh = nextArg((query.page - 1) * query.limit);
    const dataRes = await this.pool.query<SandboxRecord>(
      `SELECT * FROM ${this.t('sandbox_records')} WHERE ${whereSql} ORDER BY ${orderSql} LIMIT ${limitPh} OFFSET ${offsetPh}`,
      args,
    );

    return {
      items: dataRes.rows,
      pagination: {
        page: query.page,
        limit: query.limit,
        total_items: totalItems,
        total_pages: totalPages,
        has_next: query.page < totalPages,
        has_prev: query.page > 1 && totalPages > 0,
      },
    };
  }

  async getSandboxRecord(projectId: string, collectionName: string, recordId: string) {
    const res = await this.pool.query<SandboxRecord>(
      `SELECT * FROM ${this.t('sandbox_records')} WHERE id = $1 AND project_id = $2 AND collection_name = $3`,
      [recordId, projectId, collectionName],
    );
    return res.rows[0] ?? null;
  }

  async countSandboxRecords(projectId: string, collectionName?: string) {
    const res = collectionName
      ? await this.pool.query<{ cnt: string }>(`SELECT COUNT(*)::text AS cnt FROM ${this.t('sandbox_records')} WHERE project_id = $1 AND collection_name = $2`, [projectId, collectionName])
      : await this.pool.query<{ cnt: string }>(`SELECT COUNT(*)::text AS cnt FROM ${this.t('sandbox_records')} WHERE project_id = $1`, [projectId]);
    return Number(res.rows[0]?.cnt ?? 0);
  }

  async countSandboxRecordsByCollection(projectId: string) {
    const res = await this.pool.query<{ collection_name: string; cnt: string }>(
      `SELECT collection_name, COUNT(*)::text AS cnt FROM ${this.t('sandbox_records')} WHERE project_id = $1 GROUP BY collection_name`,
      [projectId],
    );
    const out: Record<string, number> = {};
    for (const row of res.rows) out[row.collection_name] = Number(row.cnt);
    return out;
  }

  async insertSandboxRecords(projectId: string, collectionName: string, records: Array<Record<string, unknown>>, expiresAt: Date) {
    const out: SandboxRecord[] = [];
    for (const data of records) {
      const res = await this.pool.query<SandboxRecord>(
        `INSERT INTO ${this.t('sandbox_records')} (id, project_id, collection_name, data, expires_at)
         VALUES ($1,$2,$3,$4,$5) RETURNING *`,
        [crypto.randomUUID(), projectId, collectionName, JSON.stringify(data), expiresAt.toISOString()],
      );
      out.push(res.rows[0]);
    }
    return out;
  }

  async updateSandboxRecord(projectId: string, collectionName: string, recordId: string, data: Record<string, unknown>, merge: boolean) {
    const expr = merge ? `data || $1::jsonb` : `$1::jsonb`;
    const res = await this.pool.query<SandboxRecord>(
      `UPDATE ${this.t('sandbox_records')} SET data = ${expr}, updated_at = NOW()
       WHERE id = $2 AND project_id = $3 AND collection_name = $4 RETURNING *`,
      [JSON.stringify(data), recordId, projectId, collectionName],
    );
    return res.rows[0] ?? null;
  }

  async deleteSandboxRecord(projectId: string, collectionName: string, recordId: string) {
    const res = await this.pool.query(
      `DELETE FROM ${this.t('sandbox_records')} WHERE id = $1 AND project_id = $2 AND collection_name = $3`,
      [recordId, projectId, collectionName],
    );
    return (res.rowCount ?? 0) > 0;
  }

  async resetSandboxRecords(projectId: string, collectionName?: string) {
    const res = collectionName
      ? await this.pool.query(`DELETE FROM ${this.t('sandbox_records')} WHERE project_id = $1 AND collection_name = $2`, [projectId, collectionName])
      : await this.pool.query(`DELETE FROM ${this.t('sandbox_records')} WHERE project_id = $1`, [projectId]);
    return res.rowCount ?? 0;
  }

  async cleanupExpired(now = new Date()) {
    const iso = now.toISOString();
    const r1 = await this.pool.query(`DELETE FROM ${this.t('sandbox_records')} WHERE expires_at <= $1`, [iso]);
    const r2 = await this.pool.query(
      `UPDATE ${this.t('workspaces')} SET sandbox_status = 'EXPIRED', updated_at = NOW() WHERE sandbox_status = 'ACTIVE' AND expires_at <= $1`,
      [iso],
    );
    return { deletedRecords: r1.rowCount ?? 0, expiredWorkspaces: r2.rowCount ?? 0 };
  }

  async createMcpToken(input: { projectId: string; name: string; tokenPrefix: string; tokenHash: string; scopes: McpScope[]; expiresAt?: Date | null }) {
    const res = await this.pool.query<McpTokenRecord>(
      `INSERT INTO ${this.t('mcp_tokens')} (id, project_id, name, token_prefix, token_hash, scopes, expires_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [crypto.randomUUID(), input.projectId, input.name, input.tokenPrefix, input.tokenHash, JSON.stringify(input.scopes), input.expiresAt?.toISOString() ?? null],
    );
    return res.rows[0];
  }

  async listMcpTokens(projectId: string) {
    const res = await this.pool.query<McpTokenRecord>(`SELECT * FROM ${this.t('mcp_tokens')} WHERE project_id = $1 ORDER BY created_at DESC`, [projectId]);
    return res.rows;
  }

  async findMcpTokenByHash(tokenHash: string) {
    const res = await this.pool.query<McpTokenRecord>(`SELECT * FROM ${this.t('mcp_tokens')} WHERE token_hash = $1`, [tokenHash]);
    return res.rows[0] ?? null;
  }

  async touchMcpTokenLastUsed(tokenId: string) {
    await this.pool.query(`UPDATE ${this.t('mcp_tokens')} SET last_used_at = NOW() WHERE id = $1`, [tokenId]);
  }

  async revokeMcpToken(projectId: string, tokenId: string) {
    const res = await this.pool.query(`UPDATE ${this.t('mcp_tokens')} SET revoked_at = NOW() WHERE id = $1 AND project_id = $2`, [tokenId, projectId]);
    return (res.rowCount ?? 0) > 0;
  }

  async addPreviewError(input: Omit<PreviewErrorRecord, 'id' | 'resolved' | 'created_at'>) {
    const res = await this.pool.query<PreviewErrorRecord>(
      `INSERT INTO ${this.t('preview_errors')} (id, project_id, source, file_path, line, message, stack)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [crypto.randomUUID(), input.project_id, input.source, input.file_path, input.line, input.message, input.stack],
    );
    return res.rows[0];
  }

  async listPreviewErrors(projectId: string, onlyUnresolved = true) {
    const q = onlyUnresolved
      ? `SELECT * FROM ${this.t('preview_errors')} WHERE project_id = $1 AND resolved = FALSE ORDER BY created_at DESC LIMIT 50`
      : `SELECT * FROM ${this.t('preview_errors')} WHERE project_id = $1 ORDER BY created_at DESC LIMIT 50`;
    const res = await this.pool.query<PreviewErrorRecord>(q, [projectId]);
    return res.rows;
  }

  async resolvePreviewErrors(projectId: string, ids: string[]) {
    if (ids.length === 0) return 0;
    const res = await this.pool.query(
      `UPDATE ${this.t('preview_errors')} SET resolved = TRUE WHERE project_id = $1 AND id = ANY($2::uuid[])`,
      [projectId, ids],
    );
    return res.rowCount ?? 0;
  }

  async getOrCreateEntitlement(projectId: string, ownerUserId: string) {
    const safeOwner = toStableUuid(ownerUserId);
    const res = await this.pool.query<ProjectEntitlement>(
      `INSERT INTO ${this.t('project_entitlements')} (id, project_id, owner_user_id)
       VALUES ($1, $2, $3)
       ON CONFLICT (project_id) DO UPDATE SET updated_at = ${this.t('project_entitlements')}.updated_at
       RETURNING *`,
      [crypto.randomUUID(), projectId, safeOwner],
    );
    return res.rows[0];
  }

  async unlockProjectExport(projectId: string, ownerUserId: string, planType: 'PAY_PER_EXPORT' | 'SUBSCRIPTION' = 'PAY_PER_EXPORT') {
    const safeOwner = toStableUuid(ownerUserId);
    const res = await this.pool.query<ProjectEntitlement>(
      `INSERT INTO ${this.t('project_entitlements')} (id, project_id, owner_user_id, plan_type, export_unlocked, unlocked_at)
       VALUES ($1, $2, $3, $4, TRUE, NOW())
       ON CONFLICT (project_id) DO UPDATE SET
         plan_type = EXCLUDED.plan_type,
         export_unlocked = TRUE,
         unlocked_at = COALESCE(${this.t('project_entitlements')}.unlocked_at, NOW()),
         updated_at = NOW()
       RETURNING *`,
      [crypto.randomUUID(), projectId, safeOwner, planType],
    );
    return res.rows[0];
  }

  async incrementExportsUsed(projectId: string) {
    await this.pool.query(`UPDATE ${this.t('project_entitlements')} SET exports_used = exports_used + 1, updated_at = NOW() WHERE project_id = $1`, [projectId]);
  }

  async createPaywallOrder(order: Omit<PaywallOrder, 'id' | 'created_at' | 'updated_at'>) {
    const safeUserId = toStableUuid(order.user_id);
    const res = await this.pool.query<PaywallOrder>(
      `INSERT INTO ${this.t('paywall_orders')} (id, project_id, user_id, idempotency_key, gateway_payment_id, provider, amount, currency, status, checkout_url, metadata)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
      [crypto.randomUUID(), order.project_id, safeUserId, order.idempotency_key, order.gateway_payment_id, order.provider, order.amount, order.currency, order.status, order.checkout_url, JSON.stringify(order.metadata)],
    );
    return res.rows[0];
  }

  async getPaywallOrderByIdempotencyKey(key: string) {
    const res = await this.pool.query<PaywallOrder>(`SELECT * FROM ${this.t('paywall_orders')} WHERE idempotency_key = $1`, [key]);
    return res.rows[0] ?? null;
  }

  async getPaywallOrderByGatewayPaymentId(gatewayPaymentId: string) {
    const res = await this.pool.query<PaywallOrder>(`SELECT * FROM ${this.t('paywall_orders')} WHERE gateway_payment_id = $1`, [gatewayPaymentId]);
    return res.rows[0] ?? null;
  }

  async updatePaywallOrderStatus(
    orderId: string,
    status: PaywallOrder['status'],
    gatewayPaymentId?: string,
    checkoutUrl?: string,
    metadataPatch?: Record<string, unknown>,
  ) {
    const res = await this.pool.query<PaywallOrder>(
      `UPDATE ${this.t('paywall_orders')}
       SET status = $1,
           gateway_payment_id = COALESCE($2, gateway_payment_id),
           checkout_url = COALESCE($3, checkout_url),
           metadata = CASE WHEN $5::jsonb IS NULL THEN metadata ELSE COALESCE(metadata, '{}'::jsonb) || $5::jsonb END,
           updated_at = NOW()
       WHERE id = $4 RETURNING *`,
      [status, gatewayPaymentId ?? null, checkoutUrl ?? null, orderId, metadataPatch ? JSON.stringify(metadataPatch) : null],
    );
    return res.rows[0] ?? null;
  }

  async createExportJob(job: Omit<ExportJob, 'id' | 'created_at' | 'completed_at'>) {
    const safeRequestedBy = toStableUuid(job.requested_by);
    const res = await this.pool.query<ExportJob>(
      `INSERT INTO ${this.t('export_jobs')} (id, project_id, requested_by, target_backend_lang, doc_locale, status, file_service_id, file_count, archive_size_bytes, scrubber_report, error_message)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
      [crypto.randomUUID(), job.project_id, safeRequestedBy, job.target_backend_lang, job.doc_locale, job.status, job.file_service_id, job.file_count, job.archive_size_bytes, JSON.stringify(job.scrubber_report), job.error_message],
    );
    return res.rows[0];
  }

  async updateExportJob(jobId: string, patch: Partial<ExportJob>) {
    const res = await this.pool.query<ExportJob>(
      `UPDATE ${this.t('export_jobs')}
       SET status = COALESCE($1, status),
           file_service_id = COALESCE($2, file_service_id),
           file_count = COALESCE($3, file_count),
           archive_size_bytes = COALESCE($4, archive_size_bytes),
           scrubber_report = COALESCE($5::jsonb, scrubber_report),
           error_message = COALESCE($6, error_message),
           completed_at = CASE WHEN $1 IN ('READY','FAILED') THEN NOW() ELSE completed_at END
       WHERE id = $7 RETURNING *`,
      [
        patch.status ?? null,
        patch.file_service_id ?? null,
        patch.file_count ?? null,
        patch.archive_size_bytes ?? null,
        patch.scrubber_report ? JSON.stringify(patch.scrubber_report) : null,
        patch.error_message ?? null,
        jobId,
      ],
    );
    return res.rows[0] ?? null;
  }

  async getExportJob(projectId: string, jobId: string) {
    const res = await this.pool.query<ExportJob>(`SELECT * FROM ${this.t('export_jobs')} WHERE id = $1 AND project_id = $2`, [jobId, projectId]);
    return res.rows[0] ?? null;
  }

  async appendAuditLog(log: Omit<StudioAuditLog, 'id' | 'created_at'>) {
    await this.pool.query(
      `INSERT INTO ${this.t('studio_audit_logs')} (project_id, actor, action, details) VALUES ($1,$2,$3,$4)`,
      [log.project_id, log.actor, log.action, JSON.stringify(log.details)],
    );
  }

  async listAuditLogs(projectId: string, limit = 50) {
    const res = await this.pool.query<StudioAuditLog>(
      `SELECT * FROM ${this.t('studio_audit_logs')} WHERE project_id = $1 ORDER BY created_at DESC LIMIT $2`,
      [projectId, limit],
    );
    return res.rows;
  }
}

function matchMemoryFilter(actual: unknown, op: string, target: unknown): boolean {
  if (actual === undefined || actual === null) return false;
  switch (op) {
    case 'eq':
      return String(actual) === String(target) || actual === target;
    case 'neq':
      return String(actual) !== String(target) && actual !== target;
    case 'gt':
      return compareValues(actual, target) > 0;
    case 'gte':
      return compareValues(actual, target) >= 0;
    case 'lt':
      return compareValues(actual, target) < 0;
    case 'lte':
      return compareValues(actual, target) <= 0;
    case 'in':
      return Array.isArray(target) && target.some((v) => String(v) === String(actual) || v === actual);
    case 'between': {
      if (!Array.isArray(target) || target.length !== 2) return false;
      return compareValues(actual, target[0]) >= 0 && compareValues(actual, target[1]) <= 0;
    }
    default:
      return false;
  }
}

function compareValues(a: unknown, b: unknown): number {
  const an = Number(a);
  const bn = Number(b);
  if (!Number.isNaN(an) && !Number.isNaN(bn) && a !== '' && b !== '') {
    return an - bn;
  }
  return String(a ?? '').localeCompare(String(b ?? ''));
}
