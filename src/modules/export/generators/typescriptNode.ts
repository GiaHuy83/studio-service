import {
  type BackendGenerator,
  type BackendGeneratorInput,
  type GeneratedFile,
  generateDomainMigrationSql,
  generateSeedSql,
} from './types.js';
import {
  generateSetupAndRagSyncTs,
  generateSetupMigrationSql,
} from '../setupWizardGenerator.js';

export class TypeScriptNodeGenerator implements BackendGenerator {
  readonly languageId = 'typescript-node';
  readonly displayName = 'TypeScript (Node.js + Hono + pg)';

  generate(input: BackendGeneratorInput): GeneratedFile[] {
    const files: GeneratedFile[] = [];
    const enabled = input.manifest.enabledModules.filter((m) => m.enabled);

    files.push({
      path: 'backend/package.json',
      content: JSON.stringify(
        {
          name: `${input.manifest.projectSlug}-backend`,
          version: '1.0.0',
          type: 'module',
          scripts: { dev: 'tsx watch src/index.ts', build: 'tsc', start: 'node dist/index.js' },
          dependencies: { '@hono/node-server': '^1.13.7', hono: '^4.7.4', pg: '^8.13.1' },
          devDependencies: { '@types/node': '^22.10.0', '@types/pg': '^8.11.10', tsx: '^4.19.2', typescript: '^5.7.3' },
        },
        null,
        2,
      ),
    });

    files.push({
      path: 'backend/Dockerfile',
      content: `FROM node:22-alpine\nWORKDIR /app\nCOPY package.json ./\nRUN npm install\nCOPY . .\nRUN npm run build\nEXPOSE 4000\nCMD ["node", "dist/index.js"]\n`,
    });

    files.push({
      path: 'backend/migrations/001_domain_schema.sql',
      content: generateDomainMigrationSql(input.schemas),
    });

    if (input.includeSeedSql) {
      files.push({
        path: 'backend/migrations/002_seed_data.sql',
        content: generateSeedSql(input.schemas, input.seedRecords),
      });
    }

    files.push({
      path: 'backend/migrations/003_setup_rag_sync.sql',
      content: generateSetupMigrationSql(),
    });

    files.push({
      path: 'backend/src/setupAndRagSync.ts',
      content: generateSetupAndRagSyncTs(input.manifest, input.schemas),
    });

    // Generate typed Core Service Client Wrappers STRICTLY for enabled modules
    const clientMethods = enabled
      .map(
        (m) => `  ${m.name}: {
    baseUrl: \`\${GATEWAY_URL}${m.basePath}\`,
    request: (path: string, init?: RequestInit) => fetch(\`\${GATEWAY_URL}${m.basePath}\${path}\`, init),
  },`,
      )
      .join('\n');

    files.push({
      path: 'backend/src/coreClients.ts',
      content: `const GATEWAY_URL = (process.env.API_GATEWAY_BASE_URL || 'http://localhost:8080').replace(/\\/+$/, '');\n\nexport const coreClients = {\n${clientMethods}\n};\n`,
    });

    // Generate full CRUD routes with exact total-count pagination & async Row-to-RAG Sync hooks
    const routeBlocks = input.schemas
      .map((s) => {
        const fieldNames = s.fields_json.map((f) => f.name);
        const fieldListJson = JSON.stringify(fieldNames);
        return `
app.get('/api/${s.collection_name}', async (c) => {
  const page = Math.max(1, Number(c.req.query('page') || 1));
  const limit = Math.min(100, Math.max(1, Number(c.req.query('limit') || 20)));
  const offset = (page - 1) * limit;
  const cnt = await pool.query('SELECT COUNT(*)::int AS total FROM ${s.collection_name}');
  const total = cnt.rows[0].total;
  const rows = await pool.query('SELECT * FROM ${s.collection_name} ORDER BY created_at DESC LIMIT $1 OFFSET $2', [limit, offset]);
  const totalPages = total === 0 ? 0 : Math.ceil(total / limit);
  return c.json({ items: rows.rows, pagination: { page, limit, total_items: total, total_pages: totalPages, has_next: page < totalPages, has_prev: page > 1 } });
});

app.post('/api/${s.collection_name}', async (c) => {
  const body = (await c.req.json()) as Record<string, unknown>;
  const allowed = ${fieldListJson};
  const cols = allowed.filter((k) => body[k] !== undefined);
  const vals = cols.map((k) => body[k]);
  const placeholders = cols.map((_, i) => \`$\${i + 1}\`).join(', ');
  const sql = cols.length
    ? \`INSERT INTO ${s.collection_name} (\${cols.map((k) => \`"\${k}"\`).join(', ')}) VALUES (\${placeholders}) RETURNING *\`
    : 'INSERT INTO ${s.collection_name} DEFAULT VALUES RETURNING *';
  const res = await pool.query(sql, vals);
  const created = res.rows[0];
  void syncRowToRag(pool, '${s.collection_name}', created);
  return c.json(created, 201);
});

app.put('/api/${s.collection_name}/:id', async (c) => {
  const id = c.req.param('id');
  const body = (await c.req.json()) as Record<string, unknown>;
  const allowed = ${fieldListJson};
  const cols = allowed.filter((k) => body[k] !== undefined);
  if (cols.length === 0) return c.json({ error: 'no updatable fields provided' }, 400);
  const sets = cols.map((k, i) => \`"\${k}" = $\${i + 1}\`).join(', ');
  const vals = [...cols.map((k) => body[k]), id];
  const res = await pool.query(\`UPDATE ${s.collection_name} SET \${sets}, updated_at = NOW() WHERE id = $\${cols.length + 1} RETURNING *\`, vals);
  if (res.rowCount === 0) return c.json({ error: 'not found' }, 404);
  const updated = res.rows[0];
  void syncRowToRag(pool, '${s.collection_name}', updated);
  return c.json(updated);
});

app.delete('/api/${s.collection_name}/:id', async (c) => {
  const id = c.req.param('id');
  const res = await pool.query('DELETE FROM ${s.collection_name} WHERE id = $1', [id]);
  if (res.rowCount === 0) return c.json({ error: 'not found' }, 404);
  void deleteRowFromRag(pool, '${s.collection_name}', id);
  return c.json({ deleted: true, id });
});`;
      })
      .join('\n');

    files.push({
      path: 'backend/src/index.ts',
      content: `import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { Pool } from 'pg';
import { deleteRowFromRag, registerSetupRoutes, syncRowToRag } from './setupAndRagSync.js';

const app = new Hono();
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

app.get('/health', (c) => c.json({ status: 'ok', project: '${input.manifest.projectSlug}' }));
registerSetupRoutes(app, pool);
${routeBlocks}

const port = Number(process.env.PORT || 4000);
serve({ fetch: app.fetch, port }, () => console.log(\`Backend listening on :\${port}\`));
`,
    });

    return files;
  }
}
