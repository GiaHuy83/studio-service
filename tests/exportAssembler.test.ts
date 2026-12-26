import { describe, expect, it } from 'vitest';
import { generateComposeBundle } from '../src/modules/export/composeGenerator.js';
import { TypeScriptNodeGenerator } from '../src/modules/export/generators/typescriptNode.js';
import {
  buildDefaultRagSyncRules,
  generateSetupWizardFrontendTsx,
} from '../src/modules/export/setupWizardGenerator.js';
import { createTestHarness } from './testHelpers.js';

const PROJECT_ID = '77777777-7777-7777-7777-777777777777';

describe('Dynamic docker-compose.yml & Multi-Language Export Assembler', () => {
  it('renders docker-compose.yml and Caddyfile strictly for enabled modules only', () => {
    const bundle = generateComposeBundle({
      projectId: PROJECT_ID,
      projectSlug: 'my-store',
      projectName: 'My Store',
      enabledModules: [
        { name: 'auth', enabled: true, basePath: '/api/auth', summary: 'Auth', endpoints: [] },
        { name: 'payment', enabled: true, basePath: '/api/payments', summary: 'Payment', endpoints: [] },
      ],
      nonSensitiveConfig: {},
    });

    const compose = bundle.dockerComposeYml;
    const caddy = bundle.caddyfile;
    const envExample = bundle.envExample;

    // Enabled modules MUST appear
    expect(compose).toContain('auth-service:');
    expect(compose).toContain('payment-service:');
    expect(caddy).toContain('/api/auth/*');
    expect(caddy).toContain('/api/payments/*');
    expect(envExample).toContain('PAYOS_CLIENT_ID=');

    // Disabled modules MUST NOT appear
    expect(compose).not.toContain('notification-service:');
    expect(compose).not.toContain('file-service:');
    expect(compose).not.toContain('ai-chatbot-service:');
    expect(compose).not.toContain('geo-service:');
    expect(caddy).not.toContain('/api/files/*');
    expect(envExample).not.toContain('R2_ACCESS_KEY_ID=');
  });

  it('assembles, scrubs, and uploads clean .zip exports for typescript-node, csharp-dotnet, and go', async () => {
    const { workspaceService, store, orchestrator, tracker } = createTestHarness({ PAYWALL_ENABLED: false });

    await workspaceService.upsertFiles(PROJECT_ID, 'demo-shop', {
      files: [{ path: '/src/App.tsx', content: 'export default function App() { return <div>Clean App</div>; }' }],
      updatedBy: 'MCP',
    });
    await store.upsertEntitySchemas(PROJECT_ID, [
      {
        collection_name: 'orders',
        display_name: 'Orders',
        fields_json: [
          { name: 'customer_email', type: 'string', required: true },
          { name: 'total_amount', type: 'number', required: true },
        ],
        searchable_fields: ['customer_email'],
        filterable_fields: ['total_amount'],
        sortable_fields: ['total_amount'],
      },
    ]);
    await store.insertSandboxRecords(
      PROJECT_ID,
      'orders',
      [{ customer_email: 'buyer@example.com', total_amount: 250000 }],
      new Date(Date.now() + 3600_000),
    );

    for (const [lang, locale] of [
      ['typescript-node', 'en'],
      ['csharp-dotnet', 'vi'],
      ['go', 'en'],
    ] as const) {
      const job = await orchestrator.runExport({
        projectId: PROJECT_ID,
        userId: 'user-owner-001',
        targetBackendLang: lang,
        docLocale: locale,
        includeSeedSql: true,
      });
      expect(job.status).toBe('READY');
      expect(job.scrubber_report?.passed).toBe(true);
      expect(job.archive_size_bytes).toBeGreaterThan(500);
      expect(job.file_count).toBeGreaterThan(8);
    }

    expect(tracker.uploadedFiles).toHaveLength(3);
  });

  it('generates First-Run Setup Wizard, Row-to-RAG Sync hooks, and R2 CSV Snapshot while excluding PII columns', () => {
    const schemas = [
      {
        id: 'schema-1',
        project_id: PROJECT_ID,
        collection_name: 'products',
        display_name: 'Products',
        fields_json: [
          { name: 'name', type: 'string' as const, required: true },
          { name: 'price', type: 'number' as const, required: true },
          { name: 'supplier_phone', type: 'string' as const, required: false },
          { name: 'internal_secret_token', type: 'string' as const, required: false },
        ],
        searchable_fields: ['name'],
        filterable_fields: ['price'],
        sortable_fields: ['price'],
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
    ];

    const rules = buildDefaultRagSyncRules(schemas);
    expect(rules.products.enabled).toBe(true);
    expect(rules.products.fields).toEqual(['name', 'price']);
    expect(rules.products.fields).not.toContain('supplier_phone');
    expect(rules.products.fields).not.toContain('internal_secret_token');

    const manifest = {
      projectId: PROJECT_ID,
      projectSlug: 'my-store',
      projectName: 'My Store',
      enabledModules: [
        { name: 'ai-chatbot', enabled: true, basePath: '/api/chat', summary: 'RAG', endpoints: [] },
        { name: 'file', enabled: true, basePath: '/api/files', summary: 'Files', endpoints: [] },
      ],
      nonSensitiveConfig: {},
    };

    const gen = new TypeScriptNodeGenerator();
    const files = gen.generate({ manifest, schemas, seedRecords: {}, includeSeedSql: false });
    const byPath = new Map(files.map((f) => [f.path, f.content]));

    expect(byPath.get('backend/migrations/003_setup_rag_sync.sql')).toContain('app_setup_config');
    expect(byPath.get('backend/src/setupAndRagSync.ts')).toContain('/api/setup/sync-now');
    expect(byPath.get('backend/src/setupAndRagSync.ts')).toContain('/api/setup/snapshot-r2');
    expect(byPath.get('backend/src/setupAndRagSync.ts')).toContain('upsert_by_source: true');
    expect(byPath.get('backend/src/index.ts')).toContain('registerSetupRoutes(app, pool)');
    expect(byPath.get('backend/src/index.ts')).toContain("syncRowToRag(pool, 'products'");
    expect(byPath.get('backend/src/index.ts')).toContain("deleteRowFromRag(pool, 'products'");

    const wizardVi = generateSetupWizardFrontendTsx(manifest, 'vi');
    expect(wizardVi).toContain('THIẾT LẬP HỆ THỐNG LẦN ĐẦU');
    expect(wizardVi).toContain('/api/setup/snapshot-r2');
  });
});
