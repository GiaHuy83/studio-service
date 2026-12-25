import fs from 'node:fs';
import path from 'node:path';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { compress } from 'hono/compress';
import { cors } from 'hono/cors';
import type { CacheClient } from './cache/redis.js';
import type { ApiGatewayClient } from './clients/apiGatewayClient.js';
import type { Env } from './config/env.js';
import type { StudioStore } from './db/store.js';
import { ExportOrchestrator } from './modules/export/exportOrchestrator.js';
import { createOAuthRouter } from './modules/auth/oauthRoutes.js';
import { createPaywallRouter } from './modules/export/paywallRoutes.js';
import { createMcpRouter } from './modules/mcp/mcpServer.js';
import { createSandboxRouter } from './modules/sandbox/sandboxRoutes.js';
import { createStudioRouter } from './modules/workspace/studioRoutes.js';
import { TokenService } from './modules/workspace/tokenService.js';
import { WorkspaceService } from './modules/workspace/workspaceService.js';
import { SseHub } from './realtime/sseHub.js';

export interface AppContext {
  app: Hono;
  env: Env;
  store: StudioStore;
  cache: CacheClient;
  gatewayClient: ApiGatewayClient;
  sseHub: SseHub;
  tokenService: TokenService;
  workspaceService: WorkspaceService;
  orchestrator: ExportOrchestrator;
}

export function createStudioApp(deps: {
  env: Env;
  store: StudioStore;
  cache: CacheClient;
  gatewayClient: ApiGatewayClient;
  sseHub?: SseHub;
}): AppContext {
  const sseHub = deps.sseHub ?? new SseHub();
  const tokenService = new TokenService(deps.store, deps.cache, deps.env);
  const workspaceService = new WorkspaceService(deps.store, sseHub, deps.env);
  const orchestrator = new ExportOrchestrator(deps.store, deps.gatewayClient, sseHub, deps.env);

  const app = new Hono();

  // Gzip/Deflate compression for API & static assets (skip SSE /events streams)
  const gzip = compress();
  app.use('*', async (c, next) => {
    if (c.req.path.endsWith('/events')) {
      return next();
    }
    return gzip(c, next);
  });

  // Global HTTP Security Headers
  app.use('*', async (c, next) => {
    await next();
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('X-Frame-Options', 'DENY');
    c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
    c.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    if (deps.env.NODE_ENV === 'production') {
      c.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
  });

  // Request size limit (2MB) on API & MCP routes to prevent memory exhaustion on 512MB instances
  const payloadLimit = bodyLimit({
    maxSize: 2 * 1024 * 1024,
    onError: (c) => c.json({ error: 'Payload too large (max 2MB)' }, 413),
  });
  app.use('/api/*', payloadLimit);
  app.use('/mcp/*', payloadLimit);

  // Unified CORS:
  // - `/api/v1/sandbox/*` allows `*` so Sandpack preview iframes (*.csb.app / codesandbox.io) can call Sandbox CRUD with `sbx_...` token
  // - All other `/api/*` routes enforce STUDIO_UI_ORIGINS allowlist
  app.use(
    '/api/*',
    cors({
      origin: (origin, c) => {
        if (c.req.path.startsWith('/api/v1/sandbox/')) return '*';
        if (!origin) return '*';
        return deps.env.studioUiOriginList.includes(origin) ? origin : '';
      },
      allowHeaders: ['Authorization', 'Content-Type', 'Idempotency-Key', 'X-Sandbox-Token', 'X-Studio-Admin-Secret', 'X-Payment-Signature'],
      allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    }),
  );

  // Global error handler (never leak raw secrets or stack traces in production)
  app.onError((err, c) => {
    console.error(`[studio-service] ${c.req.method} ${c.req.path} ->`, err);
    const status = (err as { status?: number }).status ?? 500;
    const message = status >= 500 && deps.env.NODE_ENV === 'production' ? 'Internal Server Error' : err.message;
    return c.json({ error: message }, status as 400 | 401 | 403 | 404 | 409 | 422 | 500);
  });

  app.get('/health', async (c) => {
    try {
      await deps.store.ping();
      return c.json({
        status: 'ok',
        service: 'studio-service',
        schema: deps.env.DB_SCHEMA,
        mcp_spec: '2026-07-28',
        legacy_sse_compat: deps.env.ENABLE_LEGACY_SSE_COMPAT,
      });
    } catch (err) {
      return c.json({ status: 'unhealthy', error: err instanceof Error ? err.message : 'db error' }, 503);
    }
  });

  // Mount Remote MCP v2 Streamable HTTP (`POST /mcp/:projectId`)
  app.route(
    '/mcp',
    createMcpRouter({
      env: deps.env,
      store: deps.store,
      cache: deps.cache,
      tokenService,
      workspaceService,
      gatewayClient: deps.gatewayClient,
      sseHub,
    }),
  );

  // Mount Auth App OIDC OAuth2 routes (Google & GitHub Sign-In)
  app.route('/api/v1', createOAuthRouter({ env: deps.env, cache: deps.cache }));

  // Mount Generic Sandbox CRUD + Internal Cleanup (`/api/v1/sandbox/...` & `/api/v1/internal/cleanup-expired`)
  app.route('/api/v1', createSandboxRouter({ env: deps.env, store: deps.store, cache: deps.cache }));

  // Mount Studio Management, MCP Tokens, Warmup, SSE & Preview Errors
  app.route(
    '/api/v1',
    createStudioRouter({
      env: deps.env,
      store: deps.store,
      gatewayClient: deps.gatewayClient,
      tokenService,
      workspaceService,
      sseHub,
    }),
  );

  // Mount Paywall, Webhook Receiver & Export Engine
  app.route(
    '/api/v1',
    createPaywallRouter({
      env: deps.env,
      store: deps.store,
      cache: deps.cache,
      gatewayClient: deps.gatewayClient,
      sseHub,
      orchestrator,
    }),
  );

  // Serve built Studio Web UI (/web/dist) with immutable asset caching & RAM-cached index.html
  const webDistDir = path.resolve(process.cwd(), 'web', 'dist');
  if (fs.existsSync(webDistDir)) {
    const indexHtmlPath = path.join(webDistDir, 'index.html');
    const cachedIndexHtml = fs.existsSync(indexHtmlPath) ? fs.readFileSync(indexHtmlPath, 'utf8') : null;

    app.use('/assets/*', async (c, next) => {
      await next();
      c.header('Cache-Control', 'public, max-age=31536000, immutable');
    });
    app.use('/assets/*', serveStatic({ root: './web/dist' }));
    app.get('*', async (c, next) => {
      if (c.req.path.startsWith('/api/') || c.req.path.startsWith('/mcp/') || c.req.path === '/health') {
        return next();
      }
      if (cachedIndexHtml) {
        c.header('Cache-Control', 'no-cache');
        c.header(
          'Content-Security-Policy',
          "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval' https://*.codesandbox.io https://*.sandpack.io; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob: https:; connect-src 'self' https: wss:; frame-src 'self' https://*.codesandbox.io https://*.sandpack.io blob:;",
        );
        return c.html(cachedIndexHtml);
      }
      return next();
    });
  }

  return {
    app,
    env: deps.env,
    store: deps.store,
    cache: deps.cache,
    gatewayClient: deps.gatewayClient,
    sseHub,
    tokenService,
    workspaceService,
    orchestrator,
  };
}
