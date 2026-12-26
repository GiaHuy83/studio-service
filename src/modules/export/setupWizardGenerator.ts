import type { EntitySchema } from '../../db/types.js';
import type { ProjectManifest } from '../../clients/apiGatewayClient.js';

export interface DefaultRagSyncRule {
  enabled: boolean;
  fields: string[];
  roles: string[];
  category_path: string;
}

const SENSITIVE_FIELD_RE = /(password|passwd|secret|token|hash|salt|private_key|api_key|ssn|card_number|cvv|phone)/i;

/** Builds sensible initial RAG sync rules per entity schema, automatically excluding sensitive columns. */
export function buildDefaultRagSyncRules(schemas: EntitySchema[]): Record<string, DefaultRagSyncRule> {
  const rules: Record<string, DefaultRagSyncRule> = {};
  for (const s of schemas) {
    const safeFields = s.fields_json
      .map((f) => f.name)
      .filter((name) => !SENSITIVE_FIELD_RE.test(name));
    rules[s.collection_name] = {
      enabled: safeFields.length > 0,
      fields: safeFields,
      roles: ['*'],
      category_path: `db/${s.collection_name}`,
    };
  }
  return rules;
}

/** Idempotent SQL migration storing First-Run Setup settings & Table/Column RAG Sync rules. */
export function generateSetupMigrationSql(): string {
  return `-- First-Run Setup Wizard & Config-Driven Row-to-RAG Sync State
CREATE TABLE IF NOT EXISTS app_setup_config (
  id                     INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  setup_completed        BOOLEAN NOT NULL DEFAULT FALSE,
  api_gateway_url        TEXT NOT NULL DEFAULT '',
  rag_namespace          TEXT NOT NULL DEFAULT 'default',
  rag_sync_rules         JSONB NOT NULL DEFAULT '{}'::jsonb,
  last_sync_at           TIMESTAMPTZ,
  last_snapshot_at       TIMESTAMPTZ,
  last_snapshot_file_id  TEXT NOT NULL DEFAULT '',
  updated_at             TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO app_setup_config (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
`;
}

/** Generates backend/src/setupAndRagSync.ts: Setup Wizard API, Incremental Row-to-RAG Sync, and R2 CSV Snapshot. */
export function generateSetupAndRagSyncTs(manifest: ProjectManifest, schemas: EntitySchema[]): string {
  const defaultRules = buildDefaultRagSyncRules(schemas);
  const enabledModules = manifest.enabledModules.filter((m) => m.enabled).map((m) => m.name);

  return `import { Hono } from 'hono';
import type { Pool } from 'pg';

export interface RagSyncRule {
  enabled: boolean;
  fields: string[];
  roles: string[];
  category_path: string;
}

export interface SetupConfigRow {
  setup_completed: boolean;
  api_gateway_url: string;
  rag_namespace: string;
  rag_sync_rules: Record<string, RagSyncRule>;
  last_sync_at: string | null;
  last_snapshot_at: string | null;
  last_snapshot_file_id: string;
}

const DEFAULT_RAG_RULES: Record<string, RagSyncRule> = ${JSON.stringify(defaultRules, null, 2)};
const ENABLED_MODULES: string[] = ${JSON.stringify(enabledModules)};
const IDENT_RE = /^[a-z_][a-z0-9_]{0,62}$/;

function gatewayBaseUrl(override?: string): string {
  const raw = (override || process.env.API_GATEWAY_BASE_URL || 'http://localhost:8080').trim();
  return raw.replace(/\\/+$/, '');
}

function ragApiKey(): string {
  return (process.env.RAG_API_KEY || process.env.API_GATEWAY_KEY || '').trim();
}

function fileApiKey(): string {
  return (process.env.FILE_SERVICE_API_KEY || process.env.API_GATEWAY_KEY || '').trim();
}

async function ensureSetupTable(pool: Pool): Promise<void> {
  await pool.query(\`
    CREATE TABLE IF NOT EXISTS app_setup_config (
      id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
      setup_completed BOOLEAN NOT NULL DEFAULT FALSE,
      api_gateway_url TEXT NOT NULL DEFAULT '',
      rag_namespace TEXT NOT NULL DEFAULT 'default',
      rag_sync_rules JSONB NOT NULL DEFAULT '{}'::jsonb,
      last_sync_at TIMESTAMPTZ,
      last_snapshot_at TIMESTAMPTZ,
      last_snapshot_file_id TEXT NOT NULL DEFAULT '',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    INSERT INTO app_setup_config (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
  \`);
}

export async function loadSetupConfig(pool: Pool): Promise<SetupConfigRow> {
  await ensureSetupTable(pool);
  const res = await pool.query('SELECT * FROM app_setup_config WHERE id = 1');
  const row = res.rows[0] || {};
  const savedRules = (row.rag_sync_rules && Object.keys(row.rag_sync_rules).length > 0)
    ? row.rag_sync_rules
    : DEFAULT_RAG_RULES;
  return {
    setup_completed: Boolean(row.setup_completed),
    api_gateway_url: row.api_gateway_url || gatewayBaseUrl(),
    rag_namespace: row.rag_namespace || '${manifest.projectSlug}',
    rag_sync_rules: savedRules,
    last_sync_at: row.last_sync_at ? new Date(row.last_sync_at).toISOString() : null,
    last_snapshot_at: row.last_snapshot_at ? new Date(row.last_snapshot_at).toISOString() : null,
    last_snapshot_file_id: row.last_snapshot_file_id || '',
  };
}

/** Discovers user tables & columns from PostgreSQL information_schema (excluding internal setup tables). */
export async function discoverDatabaseTables(pool: Pool): Promise<Array<{ name: string; columns: string[] }>> {
  const res = await pool.query(\`
    SELECT table_name, column_name
    FROM information_schema.columns
    WHERE table_schema = current_schema()
      AND table_name NOT IN ('app_setup_config', 'schema_migrations')
    ORDER BY table_name, ordinal_position
  \`);
  const map = new Map<string, string[]>();
  for (const r of res.rows) {
    const t = String(r.table_name);
    const col = String(r.column_name);
    if (!map.has(t)) map.set(t, []);
    map.get(t)!.push(col);
  }
  return [...map.entries()].map(([name, columns]) => ({ name, columns }));
}

/** Formats a single DB row into a clean Markdown card containing ONLY toggled columns. */
export function renderRowMarkdown(table: string, row: Record<string, unknown>, fields: string[]): string {
  const id = String(row.id ?? 'unknown');
  const titleField = fields.find((f) => ['name', 'title', 'label', 'sku', 'email'].includes(f.toLowerCase()));
  const heading = titleField && row[titleField] ? String(row[titleField]) : \`\${table} #\${id}\`;
  const lines: string[] = [\`# \${heading}\`, '', \`- **Table**: \${table}\`, \`- **Record ID**: \${id}\`];
  for (const f of fields) {
    const val = row[f];
    if (val === undefined || val === null || val === '') continue;
    const text = typeof val === 'object' ? JSON.stringify(val) : String(val);
    lines.push(\`- **\${f}**: \${text}\`);
  }
  return lines.join('\\n');
}

/**
 * Incremental Row-to-RAG Sync: called asynchronously after INSERT/UPDATE on any business table.
 * Only embeds the single changed row (via rag-service upsert_by_source + content_hash dedupe).
 */
export async function syncRowToRag(pool: Pool, table: string, row: Record<string, unknown>): Promise<void> {
  try {
    const key = ragApiKey();
    if (!key) return;
    const cfg = await loadSetupConfig(pool);
    const rule = cfg.rag_sync_rules[table];
    if (!rule || !rule.enabled || !Array.isArray(rule.fields) || rule.fields.length === 0) return;

    const id = String(row.id ?? '');
    if (!id) return;

    const markdown = renderRowMarkdown(table, row, rule.fields);
    const gw = gatewayBaseUrl(cfg.api_gateway_url);
    const res = await fetch(\`\${gw}/api/chat/api/v1/documents\`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-API-Key': key },
      body: JSON.stringify({
        namespace: cfg.rag_namespace || '${manifest.projectSlug}',
        title: \`\${table} #\${id}\`,
        source: \`db:\${table}:\${id}\`,
        category_path: rule.category_path || \`db/\${table}\`,
        allowed_roles: rule.roles?.length ? rule.roles : ['*'],
        upsert_by_source: true,
        content: markdown,
      }),
    });
    if (!res.ok) {
      console.warn(\`[rag-sync] failed syncing \${table}#\${id}: HTTP \${res.status}\`);
    }
  } catch (err) {
    console.warn(\`[rag-sync] error syncing \${table}:\`, err);
  }
}

/** Deletes a single row's RAG document when deleted from PostgreSQL. */
export async function deleteRowFromRag(pool: Pool, table: string, rowId: string): Promise<void> {
  try {
    const key = ragApiKey();
    if (!key || !rowId) return;
    const cfg = await loadSetupConfig(pool);
    const gw = gatewayBaseUrl(cfg.api_gateway_url);
    const search = encodeURIComponent(\`db:\${table}:\${rowId}\`);
    const listRes = await fetch(
      \`\${gw}/api/chat/api/v1/documents?namespace=\${encodeURIComponent(cfg.rag_namespace)}&search=\${search}&limit=5\`,
      { headers: { 'X-API-Key': key, 'X-RAG-Admin': 'true' } },
    );
    if (!listRes.ok) return;
    const data = (await listRes.json()) as { items?: Array<{ id: string; source: string }> };
    const match = (data.items || []).find((d) => d.source === \`db:\${table}:\${rowId}\`);
    if (match) {
      await fetch(\`\${gw}/api/chat/api/v1/documents/\${encodeURIComponent(match.id)}\`, {
        method: 'DELETE',
        headers: { 'X-API-Key': key },
      });
    }
  } catch (err) {
    console.warn(\`[rag-sync] error deleting \${table}#\${rowId}:\`, err);
  }
}

function escapeCsvCell(val: unknown): string {
  const s = val === null || val === undefined ? '' : typeof val === 'object' ? JSON.stringify(val) : String(val);
  if (/[",\\n\\r]/.test(s)) return '"' + s.replaceAll('"', '""') + '"';
  return s;
}

/** Mounts First-Run Setup Wizard, Connection Tester, Bulk RAG Sync, and R2 CSV Snapshot routes. */
export function registerSetupRoutes(app: Hono, pool: Pool): void {
  const requireSetupAccess = async (c: any): Promise<Response | null> => {
    const cfg = await loadSetupConfig(pool);
    const secret = (process.env.SETUP_ADMIN_SECRET || '').trim();
    if (!cfg.setup_completed) return null; // Open during first-run setup
    if (!secret) return null;
    const provided = (c.req.header('X-Setup-Secret') || '').trim();
    if (provided !== secret) {
      return c.json({ error: 'Setup locked. Provide X-Setup-Secret header to modify.' }, 403);
    }
    return null;
  };

  app.get('/api/setup/status', async (c) => {
    const cfg = await loadSetupConfig(pool);
    const tables = await discoverDatabaseTables(pool);
    return c.json({
      project: '${manifest.projectSlug}',
      enabled_modules: ENABLED_MODULES,
      setup_completed: cfg.setup_completed,
      api_gateway_url: cfg.api_gateway_url,
      rag_namespace: cfg.rag_namespace,
      rag_sync_rules: cfg.rag_sync_rules,
      last_sync_at: cfg.last_sync_at,
      last_snapshot_at: cfg.last_snapshot_at,
      last_snapshot_file_id: cfg.last_snapshot_file_id,
      tables: tables.map((t) => ({
        name: t.name,
        columns: t.columns,
        rule: cfg.rag_sync_rules[t.name] || {
          enabled: false,
          fields: t.columns.filter((col) => !/(password|secret|token|hash|phone)/i.test(col)),
          roles: ['*'],
          category_path: \`db/\${t.name}\`,
        },
      })),
    });
  });

  app.post('/api/setup/test-connections', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { api_gateway_url?: string };
    const gw = gatewayBaseUrl(body.api_gateway_url);
    const checks: Array<{ name: string; ok: boolean; detail: string; latency_ms: number }> = [];

    const runCheck = async (name: string, fn: () => Promise<string>) => {
      const t0 = Date.now();
      try {
        const detail = await fn();
        checks.push({ name, ok: true, detail, latency_ms: Date.now() - t0 });
      } catch (e: any) {
        checks.push({ name, ok: false, detail: e?.message || String(e), latency_ms: Date.now() - t0 });
      }
    };

    await runCheck('PostgreSQL Database', async () => {
      await pool.query('SELECT 1');
      return 'Connected';
    });
    await runCheck('API Gateway', async () => {
      const r = await fetch(\`\${gw}/health\`, { signal: AbortSignal.timeout(5000) });
      if (!r.ok) throw new Error(\`HTTP \${r.status}\`);
      return \`Healthy (\${gw})\`;
    });
    await runCheck('RAG AI Service', async () => {
      const r = await fetch(\`\${gw}/api/chat/health\`, { signal: AbortSignal.timeout(5000) });
      if (!r.ok) throw new Error(\`HTTP \${r.status}\`);
      const j = (await r.json()) as { default_chat?: string };
      return \`Ready (chat: \${j.default_chat || 'not set'})\`;
    });
    await runCheck('Cloud File Storage (R2/Supabase)', async () => {
      const r = await fetch(\`\${gw}/api/files/health\`, { signal: AbortSignal.timeout(5000) });
      if (!r.ok) throw new Error(\`HTTP \${r.status}\`);
      const j = (await r.json()) as { default_provider?: string };
      return \`Ready (\${j.default_provider || 'configured'})\`;
    });

    return c.json({ checks });
  });

  app.put('/api/setup/config', async (c) => {
    const denied = await requireSetupAccess(c);
    if (denied) return denied;
    const body = (await c.req.json()) as {
      api_gateway_url?: string;
      rag_namespace?: string;
      rag_sync_rules?: Record<string, RagSyncRule>;
      setup_completed?: boolean;
    };
    const cfg = await loadSetupConfig(pool);
    const nextGw = (body.api_gateway_url ?? cfg.api_gateway_url).trim();
    const nextNs = (body.rag_namespace ?? cfg.rag_namespace).trim() || '${manifest.projectSlug}';
    const nextRules = body.rag_sync_rules ?? cfg.rag_sync_rules;
    const completed = body.setup_completed ?? true;

    await pool.query(
      \`UPDATE app_setup_config
       SET setup_completed = $1, api_gateway_url = $2, rag_namespace = $3, rag_sync_rules = $4::jsonb, updated_at = NOW()
       WHERE id = 1\`,
      [completed, nextGw, nextNs, JSON.stringify(nextRules)],
    );
    return c.json({ saved: true, setup_completed: completed, rag_namespace: nextNs });
  });

  app.post('/api/setup/sync-now', async (c) => {
    const denied = await requireSetupAccess(c);
    if (denied) return denied;
    const cfg = await loadSetupConfig(pool);
    const discovered = await discoverDatabaseTables(pool);
    const validTables = new Map(discovered.map((t) => [t.name, new Set(t.columns)]));

    let synced = 0;
    let skipped = 0;
    for (const [table, rule] of Object.entries(cfg.rag_sync_rules)) {
      if (!rule.enabled || !IDENT_RE.test(table)) {
        skipped++;
        continue;
      }
      const cols = validTables.get(table);
      if (!cols) continue;
      const safeFields = (rule.fields || []).filter((f) => IDENT_RE.test(f) && cols.has(f));
      if (safeFields.length === 0) continue;

      const selectCols = Array.from(new Set(['id', ...safeFields])).map((col) => \`"\${col}"\`).join(', ');
      const rows = await pool.query(\`SELECT \${selectCols} FROM "\${table}" LIMIT 500\`);
      for (const row of rows.rows) {
        await syncRowToRag(pool, table, row);
        synced++;
      }
    }
    await pool.query('UPDATE app_setup_config SET last_sync_at = NOW(), updated_at = NOW() WHERE id = 1');
    return c.json({ ok: true, synced_rows: synced, skipped_tables: skipped });
  });

  app.post('/api/setup/snapshot-r2', async (c) => {
    const denied = await requireSetupAccess(c);
    if (denied) return denied;
    const fKey = fileApiKey();
    if (!fKey) {
      return c.json({ error: 'FILE_SERVICE_API_KEY is not configured in backend .env' }, 400);
    }
    const cfg = await loadSetupConfig(pool);
    const discovered = await discoverDatabaseTables(pool);
    const validTables = new Map(discovered.map((t) => [t.name, new Set(t.columns)]));
    const csvSections: string[] = [];
    let totalRows = 0;

    for (const [table, rule] of Object.entries(cfg.rag_sync_rules)) {
      if (!rule.enabled || !IDENT_RE.test(table)) continue;
      const cols = validTables.get(table);
      if (!cols) continue;
      const safeFields = (rule.fields || []).filter((f) => IDENT_RE.test(f) && cols.has(f));
      if (safeFields.length === 0) continue;

      const selectCols = Array.from(new Set(['id', ...safeFields]));
      const sqlCols = selectCols.map((col) => \`"\${col}"\`).join(', ');
      const rows = await pool.query(\`SELECT \${sqlCols} FROM "\${table}" LIMIT 2000\`);
      csvSections.push(\`# table=\${table} roles=\${(rule.roles || ['*']).join('|')}\`);
      csvSections.push(selectCols.join(','));
      for (const row of rows.rows) {
        csvSections.push(selectCols.map((col) => escapeCsvCell(row[col])).join(','));
        totalRows++;
      }
      csvSections.push('');
    }

    const csvPayload = csvSections.join('\\n');
    const bytes = new TextEncoder().encode(csvPayload);
    const gw = gatewayBaseUrl(cfg.api_gateway_url);
    const filename = \`\${cfg.rag_namespace}-rag-snapshot-\${Date.now()}.csv\`;

    const preRes = await fetch(\`\${gw}/api/files/api/v1/files/presign-upload\`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-API-Key': fKey },
      body: JSON.stringify({
        filename,
        mime_type: 'text/csv',
        size_bytes: bytes.byteLength,
        visibility: 'PRIVATE',
        tenant_id: cfg.rag_namespace,
        metadata: { purpose: 'rag_snapshot', rows: String(totalRows) },
      }),
    });
    if (!preRes.ok) {
      return c.json({ error: \`File Service presign failed: HTTP \${preRes.status}\` }, 502);
    }
    const pre = (await preRes.json()) as { file_id: string; upload_url: string; method?: string; headers?: Record<string, string> };

    const upRes = await fetch(pre.upload_url, {
      method: pre.method || 'PUT',
      headers: { 'Content-Type': 'text/csv', ...(pre.headers || {}) },
      body: bytes,
    });
    if (!upRes.ok) {
      return c.json({ error: \`Cloud storage upload failed: HTTP \${upRes.status}\` }, 502);
    }

    await fetch(\`\${gw}/api/files/api/v1/files/\${encodeURIComponent(pre.file_id)}/confirm\`, {
      method: 'POST',
      headers: { 'X-API-Key': fKey },
    });

    await pool.query(
      'UPDATE app_setup_config SET last_snapshot_at = NOW(), last_snapshot_file_id = $1, updated_at = NOW() WHERE id = 1',
      [pre.file_id],
    );
    return c.json({ ok: true, file_id: pre.file_id, filename, rows: totalRows, bytes: bytes.byteLength });
  });
}
`;
}

/** Generates frontend/src/pages/SetupWizard.tsx — Swiss-Editorial First-Run Setup & RAG Column Toggle UI. */
export function generateSetupWizardFrontendTsx(manifest: ProjectManifest, locale: 'en' | 'vi'): string {
  const isVi = locale === 'vi';
  return `import React, { useEffect, useState } from 'react';
import { API_BASE_URL } from '../lib/apiClient';

interface RagRule {
  enabled: boolean;
  fields: string[];
  roles: string[];
  category_path: string;
}

interface TableInfo {
  name: string;
  columns: string[];
  rule: RagRule;
}

interface CheckItem {
  name: string;
  ok: boolean;
  detail: string;
  latency_ms: number;
}

const ROLE_PRESETS = ['*', 'employee', 'staff', 'hr', 'finance', 'admin'];
const SENSITIVE_RE = /(password|passwd|secret|token|hash|salt|private_key|api_key|phone|ssn)/i;

export default function SetupWizard() {
  const [loading, setLoading] = useState(true);
  const [gatewayUrl, setGatewayUrl] = useState('http://localhost:8080');
  const [namespace, setNamespace] = useState('${manifest.projectSlug}');
  const [tables, setTables] = useState<TableInfo[]>([]);
  const [rules, setRules] = useState<Record<string, RagRule>>({});
  const [checks, setChecks] = useState<CheckItem[]>([]);
  const [statusMsg, setStatusMsg] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch(\`\${API_BASE_URL}/api/setup/status\`)
      .then((r) => r.json())
      .then((data) => {
        setGatewayUrl(data.api_gateway_url || 'http://localhost:8080');
        setNamespace(data.rag_namespace || '${manifest.projectSlug}');
        const list: TableInfo[] = data.tables || [];
        setTables(list);
        const init: Record<string, RagRule> = {};
        for (const t of list) init[t.name] = t.rule;
        setRules(init);
      })
      .catch((e) => setStatusMsg(String(e)))
      .finally(() => setLoading(false));
  }, []);

  const toggleTable = (name: string) => {
    setRules((prev) => ({
      ...prev,
      [name]: { ...prev[name], enabled: !prev[name]?.enabled },
    }));
  };

  const toggleColumn = (table: string, col: string) => {
    setRules((prev) => {
      const cur = prev[table];
      const has = cur.fields.includes(col);
      const nextFields = has ? cur.fields.filter((f) => f !== col) : [...cur.fields, col];
      return { ...prev, [table]: { ...cur, fields: nextFields } };
    });
  };

  const toggleRole = (table: string, role: string) => {
    setRules((prev) => {
      const cur = prev[table];
      if (role === '*') return { ...prev, [table]: { ...cur, roles: ['*'] } };
      const base = cur.roles.filter((r) => r !== '*');
      const next = base.includes(role) ? base.filter((r) => r !== role) : [...base, role];
      return { ...prev, [table]: { ...cur, roles: next.length ? next : ['*'] } };
    });
  };

  const runHealthChecks = async () => {
    setBusy(true);
    setStatusMsg('');
    try {
      const res = await fetch(\`\${API_BASE_URL}/api/setup/test-connections\`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ api_gateway_url: gatewayUrl }),
      });
      const data = await res.json();
      setChecks(data.checks || []);
    } finally {
      setBusy(false);
    }
  };

  const saveAndSync = async () => {
    setBusy(true);
    setStatusMsg('${isVi ? 'Đang lưu cấu hình & đồng bộ dữ liệu sang Trợ lý AI...' : 'Saving configuration and syncing selected columns to AI Search...'}');
    try {
      await fetch(\`\${API_BASE_URL}/api/setup/config\`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          api_gateway_url: gatewayUrl,
          rag_namespace: namespace,
          rag_sync_rules: rules,
          setup_completed: true,
        }),
      });
      const syncRes = await fetch(\`\${API_BASE_URL}/api/setup/sync-now\`, { method: 'POST' });
      const syncData = await syncRes.json();
      setStatusMsg(
        \`${isVi ? 'Hoàn tất! Đã đồng bộ' : 'Done! Synced'} \${syncData.synced_rows ?? 0} ${isVi ? 'bản ghi theo đúng các cột đã chọn.' : 'records using your selected columns.'}\`,
      );
    } catch (e: any) {
      setStatusMsg(e?.message || 'Sync failed');
    } finally {
      setBusy(false);
    }
  };

  const exportCloudSnapshot = async () => {
    setBusy(true);
    setStatusMsg('${isVi ? 'Đang xuất bản sao CSV lên Cloud Storage...' : 'Uploading CSV backup snapshot to Cloud Storage...'}');
    try {
      const res = await fetch(\`\${API_BASE_URL}/api/setup/snapshot-r2\`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || \`HTTP \${res.status}\`);
      setStatusMsg(\`${isVi ? 'Đã sao lưu thành công:' : 'Snapshot uploaded:'} \${data.filename} (\${data.rows} rows, file_id: \${data.file_id})\`);
    } catch (e: any) {
      setStatusMsg(e?.message || 'Snapshot failed');
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return <div style={{ padding: 32, fontFamily: 'sans-serif' }}>${isVi ? 'Đang tải cấu hình hệ thống...' : 'Loading system setup...'}</div>;
  }

  return (
    <div style={{ maxWidth: 960, margin: '0 auto', padding: '32px 20px', fontFamily: 'Inter, system-ui, sans-serif', color: '#0A0A0A', background: '#FFFFFF' }}>
      <div style={{ borderBottom: '2px solid #0A0A0A', paddingBottom: 16, marginBottom: 28 }}>
        <div style={{ fontSize: 12, letterSpacing: '0.1em', textTransform: 'uppercase', color: '#E10600', fontWeight: 700 }}>
          ${isVi ? 'THIẾT LẬP HỆ THỐNG LẦN ĐẦU' : 'FIRST-RUN SYSTEM SETUP'}
        </div>
        <h1 style={{ margin: '6px 0 4px', fontSize: 28, fontWeight: 800 }}>${manifest.projectName}</h1>
        <p style={{ margin: 0, color: '#52525B', fontSize: 14 }}>
          ${isVi ? 'Kiểm tra kết nối dịch vụ, chọn bảng & cột cho Trợ lý AI đọc, và bật đồng bộ tự động mỗi khi dữ liệu thay đổi.' : 'Verify service connections, pick which database tables and columns AI Search can read, and enable automatic row sync.'}
        </p>
      </div>

      {/* Step 1: Connections */}
      <section style={{ border: '1px solid #E5E7EB', padding: 20, marginBottom: 24 }}>
        <h2 style={{ margin: '0 0 12px', fontSize: 16, fontWeight: 700 }}>1. ${isVi ? 'Kết nối Hạ tầng & Dịch vụ' : 'Service Connections'}</h2>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr auto', gap: 12, alignItems: 'end' }}>
          <div>
            <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>API Gateway URL</label>
            <input value={gatewayUrl} onChange={(e) => setGatewayUrl(e.target.value)} style={{ width: '100%', padding: '8px 10px', border: '1px solid #D4D4D8' }} />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>${isVi ? 'Không gian dữ liệu AI (Namespace)' : 'AI Knowledge Namespace'}</label>
            <input value={namespace} onChange={(e) => setNamespace(e.target.value)} style={{ width: '100%', padding: '8px 10px', border: '1px solid #D4D4D8' }} />
          </div>
          <button disabled={busy} onClick={runHealthChecks} style={{ padding: '9px 16px', background: '#0A0A0A', color: '#FFF', border: 'none', fontWeight: 600, cursor: 'pointer' }}>
            ${isVi ? 'Kiểm tra kết nối' : 'Test Connections'}
          </button>
        </div>
        {checks.length > 0 && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10, marginTop: 14 }}>
            {checks.map((ch) => (
              <div key={ch.name} style={{ padding: 10, border: \`1px solid \${ch.ok ? '#16A34A' : '#E10600'}\`, background: ch.ok ? '#F0FDF4' : '#FEF2F2', fontSize: 13 }}>
                <div style={{ fontWeight: 700 }}>{ch.ok ? '✓' : '✕'} {ch.name}</div>
                <div style={{ color: '#52525B', fontSize: 12 }}>{ch.detail} ({ch.latency_ms}ms)</div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Step 2: Table & Column RAG Toggles */}
      <section style={{ border: '1px solid #E5E7EB', padding: 20, marginBottom: 24 }}>
        <h2 style={{ margin: '0 0 6px', fontSize: 16, fontWeight: 700 }}>2. ${isVi ? 'Chọn Bảng, Cột & Quyền truy cập cho Trợ lý AI' : 'Select Tables, Columns & Access Roles for AI'}</h2>
        <p style={{ margin: '0 0 16px', fontSize: 13, color: '#52525B' }}>
          ${isVi ? 'Chỉ các cột được đánh dấu mới được đồng bộ từng dòng sang AI khi bạn thêm/sửa dữ liệu. Các cột nhạy cảm (mật khẩu, số điện thoại, key) được tự động tắt.' : 'Only checked columns are synced row-by-row to AI when records change. Sensitive fields (passwords, tokens, phone numbers) are unchecked by default.'}
        </p>

        {tables.map((t) => {
          const rule = rules[t.name] || t.rule;
          return (
            <div key={t.name} style={{ border: '1px solid #E5E7EB', padding: 14, marginBottom: 12, background: rule.enabled ? '#FFFFFF' : '#FAFAFA' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, cursor: 'pointer' }}>
                  <input type="checkbox" checked={rule.enabled} onChange={() => toggleTable(t.name)} />
                  <span>{t.name}</span>
                </label>
                <span style={{ fontSize: 12, color: '#52525B' }}>{rule.fields.length}/{t.columns.length} ${isVi ? 'cột được bật' : 'columns enabled'}</span>
              </div>

              {rule.enabled && (
                <>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
                    {t.columns.map((col) => {
                      const active = rule.fields.includes(col);
                      const isSensitive = SENSITIVE_RE.test(col);
                      return (
                        <button
                          key={col}
                          type="button"
                          onClick={() => toggleColumn(t.name, col)}
                          style={{
                            padding: '4px 10px',
                            fontSize: 12,
                            cursor: 'pointer',
                            border: active ? '1px solid #0A0A0A' : '1px solid #D4D4D8',
                            background: active ? '#0A0A0A' : '#FFFFFF',
                            color: active ? '#FFFFFF' : isSensitive ? '#E10600' : '#3F3F46',
                          }}
                        >
                          {active ? '✓ ' : ''}{col}{isSensitive ? ' ⚠' : ''}
                        </button>
                      );
                    })}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', fontSize: 12 }}>
                    <span style={{ color: '#52525B', fontWeight: 600 }}>${isVi ? 'Quyền xem:' : 'Allowed roles:'}</span>
                    {ROLE_PRESETS.map((r) => {
                      const on = rule.roles.includes(r);
                      return (
                        <button
                          key={r}
                          type="button"
                          onClick={() => toggleRole(t.name, r)}
                          style={{
                            padding: '2px 8px',
                            fontSize: 11,
                            cursor: 'pointer',
                            border: on ? '1px solid #E10600' : '1px solid #D4D4D8',
                            background: on ? '#FEF2F2' : '#FFFFFF',
                            color: on ? '#E10600' : '#52525B',
                            fontWeight: on ? 700 : 400,
                          }}
                        >
                          {r === '*' ? '${isVi ? 'Công khai (*)' : 'Public (*)'}' : r}
                        </button>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          );
        })}
      </section>

      {/* Step 3: Actions */}
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
        <button disabled={busy} onClick={saveAndSync} style={{ padding: '12px 22px', background: '#E10600', color: '#FFFFFF', border: 'none', fontWeight: 700, cursor: 'pointer' }}>
          ${isVi ? 'Lưu cấu hình & Đồng bộ AI ngay' : 'Save Setup & Sync to AI Now'}
        </button>
        <button disabled={busy} onClick={exportCloudSnapshot} style={{ padding: '12px 18px', background: '#FFFFFF', color: '#0A0A0A', border: '1px solid #0A0A0A', fontWeight: 600, cursor: 'pointer' }}>
          ${isVi ? 'Xuất bản sao CSV lên Cloud Storage (R2)' : 'Export CSV Backup Snapshot to Cloud (R2)'}
        </button>
      </div>

      {statusMsg && (
        <div style={{ marginTop: 16, padding: 12, borderLeft: '3px solid #E10600', background: '#F9FAFB', fontSize: 13 }}>
          {statusMsg}
        </div>
      )}
    </div>
  );
}
`;
}
