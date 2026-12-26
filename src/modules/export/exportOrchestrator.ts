import archiver from 'archiver';
import { PassThrough } from 'node:stream';
import type { ApiGatewayClient } from '../../clients/apiGatewayClient.js';
import type { Env } from '../../config/env.js';
import enDict from '../../config/i18n/en.json' with { type: 'json' };
import viDict from '../../config/i18n/vi.json' with { type: 'json' };
import type { StudioStore } from '../../db/store.js';
import type { ExportJob, SandboxRecord } from '../../db/types.js';
import type { SseHub } from '../../realtime/sseHub.js';
import {
  blueprintToEnabledModules,
  buildAssemblyGuide,
  normalizeBlueprint,
} from '../workspace/blueprint.js';
import { generateComposeBundle } from './composeGenerator.js';
import { CSharpDotnetGenerator } from './generators/csharpDotnet.js';
import { GoFiberGenerator } from './generators/goFiber.js';
import type { BackendGenerator, GeneratedFile } from './generators/types.js';
import { TypeScriptNodeGenerator } from './generators/typescriptNode.js';
import { scanExportFiles } from './secretScrubber.js';
import { generateSetupWizardFrontendTsx } from './setupWizardGenerator.js';

export interface ExportRequest {
  projectId: string;
  userId: string;
  targetBackendLang: string;
  docLocale?: 'en' | 'vi';
  includeSeedSql?: boolean;
}

export class ExportOrchestrator {
  private readonly generators = new Map<string, BackendGenerator>();
  private readonly localArchiveCache = new Map<string, { buf: Buffer; expiresAt: number }>();

  constructor(
    private readonly store: StudioStore,
    private readonly gatewayClient: ApiGatewayClient,
    private readonly sseHub: SseHub,
    private readonly env: Env,
  ) {
    this.registerGenerator(new TypeScriptNodeGenerator());
    this.registerGenerator(new CSharpDotnetGenerator());
    this.registerGenerator(new GoFiberGenerator());
  }

  registerGenerator(gen: BackendGenerator) {
    this.generators.set(gen.languageId, gen);
  }

  supportedLanguages(): string[] {
    return [...this.generators.keys()];
  }

  getLocalArchive(jobId: string): Buffer | undefined {
    const hit = this.localArchiveCache.get(jobId);
    if (!hit) return undefined;
    if (Date.now() > hit.expiresAt) {
      this.localArchiveCache.delete(jobId);
      return undefined;
    }
    return hit.buf;
  }

  clearLocalArchiveCache(): void {
    this.localArchiveCache.clear();
  }

  private cacheLocalArchive(jobId: string, buf: Buffer): void {
    if (this.localArchiveCache.size >= 10) {
      const oldestKey = this.localArchiveCache.keys().next().value;
      if (oldestKey) this.localArchiveCache.delete(oldestKey);
    }
    this.localArchiveCache.set(jobId, { buf, expiresAt: Date.now() + 15 * 60 * 1000 });
  }

  private async assembleArchiveFiles(req: {
    projectId: string;
    targetBackendLang: string;
    docLocale?: 'en' | 'vi';
    includeSeedSql?: boolean;
  }): Promise<{ archiveFiles: GeneratedFile[]; projectSlug: string }> {
    const generator = this.generators.get(req.targetBackendLang);
    if (!generator) {
      throw new Error(`Unsupported target_backend_lang: ${req.targetBackendLang}`);
    }
    const locale = req.docLocale === 'vi' ? 'vi' : 'en';
    const rawManifest = await this.gatewayClient.controlPlane.getProjectManifest(req.projectId);
    const ws = await this.store.getWorkspaceByProject(req.projectId);
    const blueprint = normalizeBlueprint(ws?.module_blueprint);
    const hasCustomBlueprint = Boolean(ws?.module_blueprint && Object.keys(ws.module_blueprint).length > 0);
    const manifest = hasCustomBlueprint
      ? { ...rawManifest, enabledModules: blueprintToEnabledModules(blueprint) }
      : rawManifest;
    const wsFiles = ws ? await this.store.listWorkspaceFiles(ws.id) : [];
    const schemas = await this.store.listEntitySchemas(req.projectId);

    const seedRecords: Record<string, SandboxRecord[]> = {};
    if (req.includeSeedSql) {
      for (const s of schemas) {
        const paged = await this.store.querySandboxRecords(
          req.projectId,
          s.collection_name,
          { q: '', filters: [], sorts: [], page: 1, limit: 100 },
          s,
        );
        seedRecords[s.collection_name] = paged.items;
      }
    }

    const archiveFiles: GeneratedFile[] = [];
    const addedPaths = new Set<string>();
    for (const f of wsFiles) {
      if (f.path.startsWith('/backend/') || f.path.startsWith('/infra/')) continue;
      const cleanContent = f.content
        .replaceAll(this.env.PUBLIC_STUDIO_URL, '${import.meta.env.VITE_API_BASE_URL}')
        .replace(/\bsbx_[a-zA-Z0-9_-]{12,}\b/g, 'YOUR_SANDBOX_TOKEN');
      const stripped = f.path.replace(/^\/+/, '');
      const targetPath = stripped.startsWith('frontend/') ? stripped : `frontend/${stripped}`;
      archiveFiles.push({ path: targetPath, content: cleanContent });
      addedPaths.add(targetPath);
    }
    if (!addedPaths.has('frontend/.env.example')) {
      archiveFiles.push({
        path: 'frontend/.env.example',
        content: 'VITE_API_BASE_URL=http://localhost:8080/api/app\nVITE_API_GATEWAY_URL=http://localhost:8080\n',
      });
    }
    if (!addedPaths.has('frontend/src/config/modules.ts')) {
      archiveFiles.push({
        path: 'frontend/src/config/modules.ts',
        content: `// Generated from Core Studio Module Blueprint\nexport const MODULE_BLUEPRINT = ${JSON.stringify(blueprint, null, 2)} as const;\n`,
      });
    }
    if (!addedPaths.has('frontend/src/lib/apiClient.ts')) {
      archiveFiles.push({
        path: 'frontend/src/lib/apiClient.ts',
        content: `export const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:8080/api/app';\nexport const API_GATEWAY_URL = import.meta.env.VITE_API_GATEWAY_URL || 'http://localhost:8080';\n\nexport async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {\n  const res = await fetch(\`\${API_BASE_URL}\${path}\`, { ...init, headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) } });\n  if (!res.ok) throw new Error(\`HTTP \${res.status}\`);\n  return res.json() as Promise<T>;\n}\n`,
      });
    }
    if (!addedPaths.has('frontend/src/pages/SetupWizard.tsx')) {
      archiveFiles.push({
        path: 'frontend/src/pages/SetupWizard.tsx',
        content: generateSetupWizardFrontendTsx(manifest, locale),
      });
    }
    if (!wsFiles.some((f) => f.path === '/package.json')) {
      archiveFiles.push({
        path: 'frontend/package.json',
        content: JSON.stringify(
          {
            name: `${manifest.projectSlug}-frontend`,
            private: true,
            type: 'module',
            scripts: { dev: 'vite', build: 'vite build' },
            dependencies: { react: '^18.3.1', 'react-dom': '^18.3.1', ...(ws?.dependencies_json ?? {}) },
            devDependencies: { vite: '^6.0.0', '@vitejs/plugin-react': '^4.3.4', typescript: '^5.7.3' },
          },
          null,
          2,
        ),
      });
    }

    archiveFiles.push(
      ...generator.generate({
        manifest,
        schemas,
        seedRecords,
        includeSeedSql: Boolean(req.includeSeedSql),
      }),
    );

    const compose = generateComposeBundle(manifest);
    archiveFiles.push({ path: 'docker-compose.yml', content: compose.dockerComposeYml });
    archiveFiles.push({ path: 'gateway/Caddyfile', content: compose.caddyfile });
    archiveFiles.push({ path: '.env.example', content: compose.envExample });

    const dict = locale === 'vi' ? viDict : enDict;
    const enabledList = manifest.enabledModules
      .filter((m) => m.enabled)
      .map((m) => `- **${m.name}** (${m.basePath}${m.provider ? ` — ${m.provider}` : ''})`)
      .join('\n');
    archiveFiles.push({
      path: 'README.md',
      content: `# ${manifest.projectName} — ${dict.readmeTitle}\n\n${dict.readmeIntro}\n\n## ${dict.enabledModulesHeading}\n${enabledList || '- None'}\n\n## ${dict.quickStartHeading}\n1. ${dict.stepEnv}\n2. ${dict.stepMigrate}\n3. ${dict.stepDocker}\n`,
    });
    const assemblyGuide = buildAssemblyGuide(blueprint);
    const consolesSection =
      assemblyGuide.admin_consoles_after_export.length > 0
        ? `\n## ${locale === 'vi' ? 'Cổng quản trị dịch vụ (Nhập Client ID / Secret & API Keys)' : 'Service Admin Consoles (Enter Client ID / Secret & API Keys)'}\n` +
          assemblyGuide.admin_consoles_after_export
            .map((c) => `- **${c.module}**: \`${c.local_url}\` — ${c.purpose}`)
            .join('\n') +
          '\n'
        : '';
    archiveFiles.push({
      path: 'SETUP_CHECKLIST.md',
      content: `# ${dict.checklistTitle}\n\n- [ ] ${dict.checklistSecrets}\n- [ ] ${dict.checklistWebhooks}\n- [ ] ${dict.checklistCors}\n- [ ] ${locale === 'vi' ? 'Mở trang First-Run Setup Wizard (`frontend/src/pages/SetupWizard.tsx` → `/api/setup/status`) để kiểm tra kết nối DB/Gateway, tick chọn bảng & cột đồng bộ RAG và xuất bản sao CSV lên R2.' : 'Open the First-Run Setup Wizard (`frontend/src/pages/SetupWizard.tsx` → `/api/setup/status`) to test DB/Gateway connections, toggle database tables/columns for AI RAG sync, and trigger R2 CSV snapshots.'}\n${consolesSection}`,
    });

    return { archiveFiles, projectSlug: manifest.projectSlug };
  }

  /** Re-assembles a READY local export ZIP on demand (e.g. after Render Free spin-down). */
  async rebuildLocalArchive(job: ExportJob): Promise<Buffer | null> {
    if (job.status !== 'READY') return null;
    const { archiveFiles } = await this.assembleArchiveFiles({
      projectId: job.project_id,
      targetBackendLang: job.target_backend_lang,
      docLocale: job.doc_locale === 'vi' ? 'vi' : 'en',
      includeSeedSql: true,
    });
    const tokens = await this.store.listMcpTokens(job.project_id);
    const report = scanExportFiles(archiveFiles, this.env, tokens.map((t) => t.token_hash));
    if (!report.passed) return null;
    const zipBuffer = await createZipBuffer(archiveFiles);
    this.cacheLocalArchive(job.id, zipBuffer);
    return zipBuffer;
  }

  async runExport(req: ExportRequest): Promise<ExportJob> {
    const generator = this.generators.get(req.targetBackendLang);
    if (!generator) {
      throw new Error(`Unsupported target_backend_lang: ${req.targetBackendLang}`);
    }

    const locale = req.docLocale === 'vi' ? 'vi' : 'en';
    let job = await this.store.createExportJob({
      project_id: req.projectId,
      requested_by: req.userId,
      target_backend_lang: req.targetBackendLang,
      doc_locale: locale,
      status: 'ASSEMBLING',
      file_service_id: '',
      file_count: 0,
      archive_size_bytes: 0,
      scrubber_report: {},
      error_message: '',
    });

    const emitStatus = (status: ExportJob['status'], extra: Record<string, unknown> = {}) => {
      this.sseHub.emit(req.projectId, 'export_job_updated', { job_id: job.id, status, ...extra });
    };
    emitStatus('ASSEMBLING');

    try {
      const { archiveFiles, projectSlug } = await this.assembleArchiveFiles(req);

      // Step D: Mandatory Hard-Fail SecretScrubber over EVERY file
      await this.store.updateExportJob(job.id, { status: 'SCRUBBING' });
      emitStatus('SCRUBBING');

      const tokens = await this.store.listMcpTokens(req.projectId);
      const activeHashes = tokens.map((t) => t.token_hash);
      const report = scanExportFiles(archiveFiles, this.env, activeHashes);

      if (!report.passed) {
        const failedJob = await this.store.updateExportJob(job.id, {
          status: 'FAILED',
          scrubber_report: report as unknown as Record<string, unknown>,
          error_message: `SecretScrubber blocked export: ${report.findings.length} secret finding(s) detected`,
        });
        await this.store.appendAuditLog({
          project_id: req.projectId,
          actor: req.userId,
          action: 'export.scrubber_blocked',
          details: { job_id: job.id, findings: report.findings },
        });
        emitStatus('FAILED', { reason: 'secret_scrubber_blocked' });
        return failedJob!;
      }

      // Step F: Stream-zip via archiver & upload via File Service
      await this.store.updateExportJob(job.id, { status: 'UPLOADING', scrubber_report: report as unknown as Record<string, unknown> });
      emitStatus('UPLOADING');

      const zipBuffer = await createZipBuffer(archiveFiles);
      const fileName = `${projectSlug}-${req.targetBackendLang}-${job.id.slice(0, 8)}.zip`;

      let fileServiceId = `local:${job.id}`;
      try {
        const uploaded = await this.gatewayClient.platformFiles.uploadExportArchive(fileName, zipBuffer);
        fileServiceId = uploaded.fileId;
      } catch {
        // Standalone fallback when external File Service isn't running locally
        this.cacheLocalArchive(job.id, zipBuffer);
      }

      const readyJob = await this.store.updateExportJob(job.id, {
        status: 'READY',
        file_service_id: fileServiceId,
        file_count: archiveFiles.length,
        archive_size_bytes: zipBuffer.byteLength,
      });
      await this.store.incrementExportsUsed(req.projectId);
      await this.store.appendAuditLog({
        project_id: req.projectId,
        actor: req.userId,
        action: 'export.completed',
        details: { job_id: job.id, lang: req.targetBackendLang, files: archiveFiles.length, bytes: zipBuffer.byteLength },
      });
      emitStatus('READY', { file_count: archiveFiles.length, archive_size_bytes: zipBuffer.byteLength });
      return readyJob!;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const failed = await this.store.updateExportJob(job.id, { status: 'FAILED', error_message: msg });
      emitStatus('FAILED', { error: msg });
      return failed ?? job;
    }
  }
}

async function createZipBuffer(files: GeneratedFile[]): Promise<Buffer> {
  return new Promise<Buffer>((resolve, reject) => {
    const archive = archiver('zip', { zlib: { level: 9 } });
    const stream = new PassThrough();
    const chunks: Buffer[] = [];
    stream.on('data', (chunk: Buffer) => chunks.push(chunk));
    stream.on('end', () => resolve(Buffer.concat(chunks)));
    stream.on('error', reject);
    archive.on('error', reject);
    archive.pipe(stream);
    for (const f of files) {
      archive.append(f.content, { name: f.path });
    }
    void archive.finalize();
  });
}
