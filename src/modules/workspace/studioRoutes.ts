import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import type { ApiGatewayClient } from '../../clients/apiGatewayClient.js';
import type { Env } from '../../config/env.js';
import type { StudioStore } from '../../db/store.js';
import type { McpScope } from '../../db/types.js';
import { requireAuthenticatedUser, requireProjectOwner, type StudioAuthEnv } from '../../middleware/auth.js';
import type { SseHub } from '../../realtime/sseHub.js';
import { PathGuardError } from './pathGuard.js';
import type { TokenService } from './tokenService.js';
import type { WorkspaceService } from './workspaceService.js';
import {
  blueprintToEnabledModules,
  buildAssemblyGuide,
  normalizeBlueprint,
  type ModuleBlueprint,
} from './blueprint.js';
import { scaffoldWorkspaceFromBlueprint } from './blueprintScaffolder.js';

export interface StudioRouterDeps {
  env: Env;
  store: StudioStore;
  gatewayClient: ApiGatewayClient;
  tokenService: TokenService;
  workspaceService: WorkspaceService;
  sseHub: SseHub;
}

export function createStudioRouter(deps: StudioRouterDeps): Hono<StudioAuthEnv> {
  const { env, store, gatewayClient, tokenService, workspaceService, sseHub } = deps;
  const app = new Hono<StudioAuthEnv>();
  const authGuard = requireAuthenticatedUser(gatewayClient);
  const ownerGuard = requireProjectOwner(gatewayClient, store);

  // GET /api/v1/my-projects — lists the signed-in user's isolated workspaces (auto-creates a default one on first login)
  app.get('/my-projects', authGuard, async (c) => {
    const session = c.get('session');
    const workspaces = await workspaceService.getOrCreateDefaultWorkspacesForUser(session.userId, session.email);
    return c.json({
      user: {
        id: session.userId,
        email: session.email,
        is_admin: Boolean(session.isAdmin),
      },
      projects: workspaces.map((w) => ({
        project_id: w.project_id,
        project_slug: w.project_slug,
        project_name: w.project_name || w.project_slug,
        version: w.version,
        updated_at: w.updated_at,
      })),
    });
  });

  // POST /api/v1/my-projects — creates a new isolated workspace owned by the signed-in user
  app.post('/my-projects', authGuard, async (c) => {
    const session = c.get('session');
    const body = (await c.req.json().catch(() => ({}))) as { name?: string };
    try {
      const created = await workspaceService.createProjectForUser(
        session.userId,
        session.email,
        typeof body.name === 'string' ? body.name : '',
      );
      return c.json(
        {
          project_id: created.project_id,
          project_slug: created.project_slug,
          project_name: created.project_name || created.project_slug,
          version: created.version,
          updated_at: created.updated_at,
        },
        201,
      );
    } catch (err) {
      if (err instanceof PathGuardError) {
        const status = err.message.includes('Maximum projects') ? 429 : 400;
        return c.json({ error: err.message }, status);
      }
      throw err;
    }
  });

  // GET /api/v1/projects/:projectId/studio — parallelized DB reads + cached manifest/sandbox token
  app.get('/projects/:projectId/studio', ownerGuard, async (c) => {
    const projectId = c.req.param('projectId')!;
    const session = c.get('session');

    // Parallelize manifest + sandbox token issuance
    const [manifest, sandboxToken] = await Promise.all([
      gatewayClient.controlPlane.getProjectManifest(projectId),
      gatewayClient.controlPlane.issueSandboxToken(projectId),
    ]);

    const workspace = await workspaceService.ensureWorkspace(projectId, manifest.projectSlug, {
      userId: session.userId,
      email: session.email,
      projectName: manifest.projectName,
    });

    // Parallelize all 6 independent Supabase queries (1 RTT instead of 6!)
    const [files, schemas, recordCounts, tokens, previewErrors, entitlement] = await Promise.all([
      store.listWorkspaceFiles(workspace.id),
      store.listEntitySchemas(projectId),
      store.countSandboxRecordsByCollection(projectId),
      store.listMcpTokens(projectId),
      store.listPreviewErrors(projectId, true),
      store.getOrCreateEntitlement(projectId, session.userId),
    ]);
    const blueprint = normalizeBlueprint(workspace.module_blueprint);
    const isGenericFallbackName = manifest.projectName.startsWith('Studio Project (');
    const resolvedManifest = {
      ...manifest,
      projectName: isGenericFallbackName && workspace.project_name ? workspace.project_name : manifest.projectName,
      projectSlug: isGenericFallbackName && workspace.project_slug ? workspace.project_slug : manifest.projectSlug,
    };
    const effectiveManifest =
      workspace.module_blueprint && Object.keys(workspace.module_blueprint).length > 0
        ? { ...resolvedManifest, enabledModules: blueprintToEnabledModules(blueprint) }
        : resolvedManifest;

    return c.json({
      manifest: effectiveManifest,
      blueprint,
      assembly_guide: buildAssemblyGuide(blueprint),
      workspace,
      files,
      schemas,
      record_counts: recordCounts,
      mcp_tokens: tokens.map((t) => ({
        id: t.id,
        name: t.name,
        token_prefix: t.token_prefix,
        scopes: t.scopes,
        last_used_at: t.last_used_at,
        revoked_at: t.revoked_at,
        created_at: t.created_at,
      })),
      preview_errors: previewErrors,
      entitlement: {
        ...entitlement,
        paywall_enabled: env.PAYWALL_ENABLED,
        price: env.EXPORT_PRICE_AMOUNT,
        currency: env.EXPORT_CURRENCY,
      },
      sandbox: {
        token: sandboxToken.token,
        expires_at: sandboxToken.expiresAt,
        api_gateway_url: env.API_GATEWAY_BASE_URL,
        sandbox_crud_url: `${env.PUBLIC_STUDIO_URL}/api/v1/sandbox/${projectId}/collections`,
      },
    });
  });

  // GET /api/v1/projects/:projectId/blueprint — fetch saved module assembly blueprint
  app.get('/projects/:projectId/blueprint', ownerGuard, async (c) => {
    const projectId = c.req.param('projectId')!;
    const session = c.get('session');
    const ws = await workspaceService.ensureWorkspace(projectId, `project-${projectId.slice(0, 8)}`, {
      userId: session.userId,
      email: session.email,
    });
    const blueprint = normalizeBlueprint(ws.module_blueprint);
    return c.json({
      blueprint,
      enabled_modules: blueprintToEnabledModules(blueprint),
      assembly_guide: buildAssemblyGuide(blueprint),
    });
  });

  // PUT /api/v1/projects/:projectId/blueprint — save module selections & auto-scaffold live Sandpack UI
  app.put('/projects/:projectId/blueprint', ownerGuard, async (c) => {
    const projectId = c.req.param('projectId')!;
    const session = c.get('session');
    const body = (await c.req.json().catch(() => ({}))) as Partial<ModuleBlueprint> & { auto_scaffold?: boolean };
    const ws = await workspaceService.ensureWorkspace(projectId, `project-${projectId.slice(0, 8)}`, {
      userId: session.userId,
      email: session.email,
    });
    const blueprint = normalizeBlueprint(body);
    await store.updateWorkspaceMeta(ws.id, {
      module_blueprint: blueprint as unknown as Record<string, unknown>,
      bumpVersion: true,
    });

    if (body.auto_scaffold !== false) {
      const schemas = await store.listEntitySchemas(projectId);
      const generatedFiles = scaffoldWorkspaceFromBlueprint(blueprint, {
        projectId,
        projectSlug: ws.project_slug,
        projectName: ws.project_slug,
        schemas,
      });

      // Remove stale legacy root /src/* or disabled-module /backend/* /infra/* files so the FE/BE tree stays clean
      const existing = await store.listWorkspaceFiles(ws.id);
      const nextPaths = new Set(generatedFiles.map((f) => f.path));
      const stalePaths = existing
        .map((f) => f.path)
        .filter(
          (p) =>
            !nextPaths.has(p) &&
            (p === '/src/App.tsx' ||
              p === '/src/config/modules.ts' ||
              p.startsWith('/backend/') ||
              p.startsWith('/infra/')),
        );
      if (stalePaths.length > 0) {
        await store.deleteWorkspaceFiles(ws.id, stalePaths);
      }

      await workspaceService.upsertFiles(projectId, ws.project_slug, {
        files: generatedFiles,
        entry_file: '/frontend/src/App.tsx',
        updatedBy: 'SYSTEM',
      });
    } else {
      sseHub.emit(projectId, 'workspace_updated', { reason: 'blueprint_updated' });
    }

    return c.json({
      blueprint,
      enabled_modules: blueprintToEnabledModules(blueprint),
      assembly_guide: buildAssemblyGuide(blueprint),
      scaffolded: body.auto_scaffold !== false,
    });
  });

  // POST /api/v1/projects/:projectId/mcp-tokens
  app.post('/projects/:projectId/mcp-tokens', ownerGuard, async (c) => {
    const projectId = c.req.param('projectId')!;
    const session = c.get('session');
    const body = (await c.req.json().catch(() => ({}))) as { name?: string; scopes?: McpScope[] };
    const created = await tokenService.createToken(
      projectId,
      session.userId,
      body.name ?? 'IDE Agent Token',
      body.scopes ?? ['read', 'write', 'seed'],
    );
    return c.json(
      {
        id: created.record.id,
        name: created.record.name,
        token_prefix: created.record.token_prefix,
        scopes: created.record.scopes,
        plaintext_token: created.plaintextToken,
        snippets: created.snippets,
      },
      201,
    );
  });

  // DELETE /api/v1/projects/:projectId/mcp-tokens/:tokenId
  app.delete('/projects/:projectId/mcp-tokens/:tokenId', ownerGuard, async (c) => {
    const ok = await tokenService.revokeToken(c.req.param('projectId')!, c.req.param('tokenId')!, c.get('session').userId);
    if (!ok) return c.json({ error: 'Token not found' }, 404);
    return c.json({ revoked: true });
  });

  // GET /api/v1/projects/:projectId/mcp-snippets
  app.get('/projects/:projectId/mcp-snippets', ownerGuard, (c) => {
    return c.json(tokenService.buildIdeSnippets(c.req.param('projectId')!));
  });

  // POST /api/v1/projects/:projectId/warmup
  app.post('/projects/:projectId/warmup', ownerGuard, async (c) => {
    const res = await gatewayClient.warmupProjectServices(c.req.param('projectId')!);
    return c.json(res);
  });

  // GET /api/v1/projects/:projectId/events — Authenticated SSE with 25s heartbeat
  app.get('/projects/:projectId/events', ownerGuard, (c) => {
    const projectId = c.req.param('projectId')!;
    return streamSSE(c, async (stream) => {
      await stream.writeSSE({ event: 'connected', data: JSON.stringify({ projectId, timestamp: new Date().toISOString() }) });

      const unsub = sseHub.subscribe(projectId, (evt) => {
        void stream.writeSSE({ event: evt.type, data: JSON.stringify(evt) });
      });

      const hb = setInterval(() => {
        void stream.writeSSE({ event: 'heartbeat', data: JSON.stringify({ ts: Date.now() }) });
      }, 25_000);

      await new Promise<void>((resolve) => {
        stream.onAbort(() => {
          clearInterval(hb);
          unsub();
          resolve();
        });
      });
    });
  });

  // POST /api/v1/projects/:projectId/preview-errors — Receives Sandpack compile/runtime errors
  app.post('/projects/:projectId/preview-errors', ownerGuard, async (c) => {
    const projectId = c.req.param('projectId')!;
    const body = (await c.req.json()) as {
      source?: 'BUNDLER' | 'RUNTIME' | 'NETWORK';
      file_path?: string;
      line?: number | null;
      message?: string;
      stack?: string;
    };
    if (!body.message) return c.json({ error: 'message is required' }, 400);
    const rec = await store.addPreviewError({
      project_id: projectId,
      source: body.source ?? 'RUNTIME',
      file_path: (body.file_path ?? '').slice(0, 256),
      line: typeof body.line === 'number' ? body.line : null,
      message: body.message.slice(0, 2000),
      stack: (body.stack ?? '').slice(0, 4000),
    });
    sseHub.emit(projectId, 'preview_error', { id: rec.id, source: rec.source, message: rec.message });
    return c.json(rec, 201);
  });

  return app;
}
