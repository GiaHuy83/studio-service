import crypto from 'node:crypto';
import type { CacheClient } from '../cache/redis.js';
import type { Env } from '../config/env.js';

export interface ModuleManifestSummary {
  name: string; // auth | payment | notification | file | chatbot | search | geo
  enabled: boolean;
  provider?: string;
  basePath: string; // Gateway relative path, e.g. /api/payments
  summary?: string;
  endpoints: string[];
  openapiUrl?: string;
}

export interface ProjectManifest {
  projectId: string;
  projectSlug: string;
  projectName: string;
  enabledModules: ModuleManifestSummary[];
  /** Strictly non-sensitive tenant config options (e.g. payment_provider: "payos", file_provider: "r2"). */
  publicConfig: Record<string, unknown>;
}

export interface SandboxTokenResponse {
  token: string; // sbx_... short-lived publishable token
  expiresAt: string;
  scopes: string[];
}

export interface VerifiedSession {
  userId: string;
  email: string;
  projectIds: string[];
  isAdmin?: boolean;
}

export interface PlatformCheckoutRequest {
  orderId: string;
  idempotencyKey: string;
  amount: number;
  currency: string;
  description: string;
  returnUrl: string;
  cancelUrl: string;
  callbackUrl: string;
}

export interface PlatformCheckoutResponse {
  gatewayPaymentId: string;
  checkoutUrl: string;
  qrData?: string;
}

export interface ApiGatewayClient {
  controlPlane: {
    getProjectManifest(projectId: string): Promise<ProjectManifest>;
    issueSandboxToken(projectId: string): Promise<SandboxTokenResponse>;
    verifyUserSession(bearerToken: string, projectId: string): Promise<VerifiedSession | null>;
  };
  platformPayment: {
    createCheckout(req: PlatformCheckoutRequest): Promise<PlatformCheckoutResponse>;
    verifyWebhookSignature(signatureHeader: string, rawBody: Buffer): boolean;
  };
  platformFiles: {
    uploadFile(fileName: string, buffer: Buffer, mimeType: string): Promise<{ fileId: string; downloadUrl: string }>;
    uploadExportArchive(fileName: string, zipBuffer: Buffer): Promise<{ fileId: string; downloadUrl: string }>;
    getDownloadUrl(fileId: string): Promise<string>;
  };
  platformNotification: {
    sendEmail(req: {
      idempotencyKey: string;
      recipient: string;
      subject: string;
      body: string;
      format?: 'html' | 'markdown' | 'text';
      metadata?: Record<string, string>;
    }): Promise<{ notificationId?: string; status?: string }>;
  };
  warmupProjectServices(projectId: string): Promise<{ warmed: boolean; cached: boolean }>;
}

const SECRET_KEY_RE = /(secret|password|token|private|api_key|checksum|hash_secret|master_key)/i;

/** Recursively strips any sensitive keys before returning Control Plane config to MCP or Browser. */
export function stripSensitiveKeys(obj: Record<string, unknown>): Record<string, unknown> {
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (SECRET_KEY_RE.test(k)) continue;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      clean[k] = stripSensitiveKeys(v as Record<string, unknown>);
    } else {
      clean[k] = v;
    }
  }
  return clean;
}

/**
 * Signs a short-lived, project-scoped Sandbox Token (`sbx_<proj8>_<expUnix>_<hmac32>`)
 * using HMAC-SHA256 so forged or expired sandbox tokens cannot access Generic Sandbox CRUD.
 */
export function signSandboxToken(projectId: string, pepper: string, ttlSeconds = 5400): { token: string; expiresAt: string } {
  const expUnix = Math.floor(Date.now() / 1000) + ttlSeconds;
  const sig = crypto
    .createHmac('sha256', pepper)
    .update(`sbx:${projectId}:${expUnix}`)
    .digest('hex')
    .slice(0, 32);
  return {
    token: `sbx_${projectId.slice(0, 8)}_${expUnix}_${sig}`,
    expiresAt: new Date(expUnix * 1000).toISOString(),
  };
}

/**
 * Verifies a project-scoped Sandbox Token using timing-safe HMAC comparison + expiration check.
 */
export function verifySandboxToken(token: string, projectId: string, pepper: string): boolean {
  if (!token || !pepper || !token.startsWith('sbx_')) return false;
  const parts = token.split('_');
  if (parts.length !== 4) return false;
  const [, projPrefix, expStr, providedSig] = parts;
  if (projPrefix !== projectId.slice(0, 8)) return false;
  const expUnix = Number(expStr);
  if (!Number.isInteger(expUnix) || expUnix <= Math.floor(Date.now() / 1000)) return false;
  const expectedSig = crypto
    .createHmac('sha256', pepper)
    .update(`sbx:${projectId}:${expUnix}`)
    .digest('hex')
    .slice(0, 32);
  const a = Buffer.from(providedSig ?? '');
  const b = Buffer.from(expectedSig);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/**
 * Verifies X-Payment-Signature (`t=<unix>,v1=<hex_hmac_sha256>`) using constant-time comparison
 * and enforces a ±5 minute timestamp replay window.
 */
export function verifyPaymentWebhookHmac(secret: string, header: string, rawBody: Buffer, maxSkewSeconds = 300): boolean {
  if (!header || !secret) return false;
  let ts = '';
  let sig = '';
  for (const part of header.split(',')) {
    const [k, v] = part.trim().split('=');
    if (k === 't') ts = v ?? '';
    if (k === 'v1') sig = v ?? '';
  }
  if (!ts || !sig) return false;
  const tsNum = Number(ts);
  if (!Number.isInteger(tsNum) || Math.abs(Math.floor(Date.now() / 1000) - tsNum) > maxSkewSeconds) {
    return false;
  }
  const expected = crypto
    .createHmac('sha256', secret)
    .update(`${ts}.`)
    .update(rawBody)
    .digest('hex');
  const a = Buffer.from(sig.toLowerCase());
  const b = Buffer.from(expected.toLowerCase());
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/**
 * Production ApiGatewayClient enforcing the Single Gateway Rule:
 * ALL Control Plane, Payment, File, and Warmup requests go exclusively through API_GATEWAY_BASE_URL.
 */
export class HttpApiGatewayClient implements ApiGatewayClient {
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly localExportBlobs = new Map<string, Buffer>();

  constructor(
    private readonly env: Env,
    private readonly cache: CacheClient,
  ) {
    this.baseUrl = env.API_GATEWAY_BASE_URL;
    this.timeoutMs = env.API_GATEWAY_TIMEOUT_MS;
  }

  private async fetchWithRetry(
    path: string,
    init: RequestInit,
    retryable: boolean,
    timeoutOverrideMs?: number,
  ): Promise<Response> {
    const maxAttempts = retryable ? 3 : 1;
    const timeout = timeoutOverrideMs ?? this.timeoutMs;
    let lastErr: unknown;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeout);
      try {
        const res = await fetch(`${this.baseUrl}${path}`, { ...init, signal: controller.signal });
        clearTimeout(timer);
        if (retryable && [502, 503, 504].includes(res.status) && attempt < maxAttempts) {
          await sleep(150 * attempt + Math.floor(Math.random() * 100));
          continue;
        }
        return res;
      } catch (err) {
        clearTimeout(timer);
        lastErr = err;
        if (!retryable || attempt >= maxAttempts) throw err;
        await sleep(150 * attempt);
      }
    }
    throw lastErr;
  }

  controlPlane = {
    getProjectManifest: async (projectId: string): Promise<ProjectManifest> => {
      const cacheKey = `manifest:${projectId}`;
      const cached = await this.cache.get(cacheKey);
      if (cached) return JSON.parse(cached) as ProjectManifest;

      // Circuit breaker: skip waiting if Control Plane Gateway was recently unreachable
      const cpDown = await this.cache.get('gw:cp_down');
      if (!cpDown) {
        try {
          const res = await this.fetchWithRetry(
            `/api/control-plane/internal/config/${encodeURIComponent(projectId)}`,
            {
              method: 'GET',
              headers: { 'X-Internal-Secret': this.env.STUDIO_CONTROL_PLANE_KEY },
            },
            false,
            Math.min(this.timeoutMs, 1500),
          );
          if (res.ok) {
            const data = (await res.json()) as {
              project_id: string;
              slug: string;
              name?: string;
              config?: Record<string, unknown>;
              enabled_modules?: ModuleManifestSummary[];
            };

            const manifest: ProjectManifest = {
              projectId: data.project_id ?? projectId,
              projectSlug: data.slug ?? 'project',
              projectName: data.name ?? data.slug ?? 'Project',
              enabledModules: data.enabled_modules ?? inferModulesFromConfig(data.config ?? {}),
              publicConfig: stripSensitiveKeys(data.config ?? {}),
            };
            await this.cache.set(cacheKey, JSON.stringify(manifest), 300);
            return manifest;
          }
          await this.cache.set('gw:cp_down', '1', 300);
        } catch {
          await this.cache.set('gw:cp_down', '1', 300);
        }
      }

      const fallback: ProjectManifest = {
        projectId,
        projectSlug: `project-${projectId.slice(0, 8)}`,
        projectName: `Studio Project (${projectId.slice(0, 8)})`,
        enabledModules: inferModulesFromConfig({
          payment_provider: this.env.PLATFORM_PAYMENT_PROVIDER,
          file_provider: 'r2',
          notification_enabled: true,
        }),
        publicConfig: {
          payment_provider: this.env.PLATFORM_PAYMENT_PROVIDER,
          file_provider: 'r2',
        },
      };
      await this.cache.set(cacheKey, JSON.stringify(fallback), 300);
      return fallback;
    },

    issueSandboxToken: async (projectId: string): Promise<SandboxTokenResponse> => {
      const cacheKey = `sandbox_token:${projectId}`;
      const cached = await this.cache.get(cacheKey);
      if (cached) return JSON.parse(cached) as SandboxTokenResponse;

      const cpDown = await this.cache.get('gw:cp_down');
      if (!cpDown) {
        try {
          const res = await this.fetchWithRetry(
            `/api/control-plane/internal/projects/${encodeURIComponent(projectId)}/sandbox-token`,
            {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'X-Internal-Secret': this.env.STUDIO_CONTROL_PLANE_KEY,
              },
              body: JSON.stringify({ ttl_seconds: 5400, scopes: ['sandbox:read', 'sandbox:write'] }),
            },
            false,
            Math.min(this.timeoutMs, 1500),
          );
          if (res.ok) {
            const tok = (await res.json()) as SandboxTokenResponse;
            await this.cache.set(cacheKey, JSON.stringify(tok), 1800);
            return tok;
          }
          await this.cache.set('gw:cp_down', '1', 300);
        } catch {
          await this.cache.set('gw:cp_down', '1', 300);
        }
      }

      const signed = signSandboxToken(projectId, this.env.TOKEN_HASH_PEPPER, 5400);
      const out: SandboxTokenResponse = {
        token: signed.token,
        expiresAt: signed.expiresAt,
        scopes: ['sandbox:read', 'sandbox:write'],
      };
      await this.cache.set(cacheKey, JSON.stringify(out), 1800);
      return out;
    },

    verifyUserSession: async (bearerToken: string, projectId: string): Promise<VerifiedSession | null> => {
      if (!bearerToken) return null;

      // Allow timing-safe Studio Admin Secret for direct standalone Studio access
      const providedBuf = Buffer.from(bearerToken);
      const adminBuf = Buffer.from(this.env.STUDIO_ADMIN_SECRET);
      if (providedBuf.length === adminBuf.length && crypto.timingSafeEqual(providedBuf, adminBuf)) {
        return {
          userId: '00000000-0000-0000-0000-000000000001',
          email: 'studio-admin@local',
          projectIds: [],
          isAdmin: true,
        };
      }

      // Verify OIDC access_token / id_token directly against Auth App /userinfo (cached 2 min)
      // IMPORTANT: Never echo requested projectId into projectIds — ownership is checked in requireProjectOwner against svc_studio.workspaces.owner_user_id.
      if (this.env.AUTH_SERVICE_PUBLIC_URL) {
        const tokenHash = crypto.createHash('sha256').update(bearerToken).digest('hex').slice(0, 24);
        const cacheKey = `auth:userinfo:${tokenHash}`;
        const cached = await this.cache.get(cacheKey);
        if (cached) {
          const u = JSON.parse(cached) as { userId: string; email?: string };
          return { userId: u.userId, email: u.email ?? '', projectIds: [], isAdmin: false };
        }
        try {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), Math.min(this.timeoutMs, 3000));
          const uRes = await fetch(`${this.env.AUTH_SERVICE_PUBLIC_URL}/userinfo`, {
            method: 'GET',
            headers: { Authorization: `Bearer ${bearerToken}`, Accept: 'application/json' },
            signal: controller.signal,
          });
          clearTimeout(timer);
          if (uRes.ok) {
            const profile = (await uRes.json()) as { sub?: string; email?: string };
            if (profile.sub) {
              await this.cache.set(cacheKey, JSON.stringify({ userId: profile.sub, email: profile.email ?? '' }), 600);
              return { userId: profile.sub, email: profile.email ?? '', projectIds: [], isAdmin: false };
            }
          }
        } catch {
          // Fall through to Control Plane verification
        }
      }

      try {
        const res = await this.fetchWithRetry(
          `/api/control-plane/internal/verify-session`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Internal-Secret': this.env.STUDIO_CONTROL_PLANE_KEY,
            },
            body: JSON.stringify({ token: bearerToken, project_id: projectId }),
          },
          true,
        );
        if (!res.ok) return null;
        return (await res.json()) as VerifiedSession;
      } catch {
        return null;
      }
    },
  };

  platformPayment = {
    createCheckout: async (req: PlatformCheckoutRequest): Promise<PlatformCheckoutResponse> => {
      // STRICT ISOLATION: Uses PLATFORM_API_GATEWAY_KEY (Platform's own tenant), NEVER user sandbox keys!
      const res = await this.fetchWithRetry(
        `/api/payments/api/v1/payments`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-API-Key': this.env.PLATFORM_API_GATEWAY_KEY,
            'Idempotency-Key': req.idempotencyKey,
          },
          body: JSON.stringify({
            provider: this.env.PLATFORM_PAYMENT_PROVIDER,
            merchant_order_id: req.orderId,
            amount: Number(req.amount),
            currency: req.currency,
            description: req.description,
            return_url: req.returnUrl,
            cancel_url: req.cancelUrl,
            callback_url: req.callbackUrl,
          }),
        },
        true,
        Math.max(this.timeoutMs, 20_000),
      );
      if (!res.ok) {
        const body = await res.text();
        throw new Error(`Platform payment checkout failed: HTTP ${res.status} ${body}`);
      }
      const data = (await res.json()) as { id: string; checkout_url: string; qr_data?: string };
      return {
        gatewayPaymentId: data.id,
        checkoutUrl: data.checkout_url,
        qrData: data.qr_data,
      };
    },

    verifyWebhookSignature: (signatureHeader: string, rawBody: Buffer): boolean => {
      return verifyPaymentWebhookHmac(this.env.PLATFORM_PAYMENT_WEBHOOK_SECRET, signatureHeader, rawBody);
    },
  };

  platformFiles = {
    uploadFile: async (
      fileName: string,
      buffer: Buffer,
      mimeType: string,
    ): Promise<{ fileId: string; downloadUrl: string }> => {
      // Presign -> PUT -> Confirm via File Service behind API_GATEWAY_BASE_URL using PLATFORM_API_GATEWAY_KEY
      const presignRes = await this.fetchWithRetry(
        `/api/files/api/v1/files/presign-upload`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-API-Key': this.env.PLATFORM_API_GATEWAY_KEY,
          },
          body: JSON.stringify({
            tenant_id: this.env.PLATFORM_DEFAULT_FILE_BUCKET,
            filename: fileName,
            mime_type: mimeType,
            size_bytes: buffer.byteLength,
            visibility: 'PRIVATE',
          }),
        },
        false,
      );
      if (!presignRes.ok) {
        throw new Error(`Platform File Service presign failed: HTTP ${presignRes.status}`);
      }
      const presign = (await presignRes.json()) as { file_id: string; upload_url: string };
      const putRes = await fetch(presign.upload_url, {
        method: 'PUT',
        headers: { 'Content-Type': mimeType },
        body: new Uint8Array(buffer),
      });
      if (!putRes.ok) {
        throw new Error(`Platform File Service direct upload failed: HTTP ${putRes.status}`);
      }
      await this.fetchWithRetry(
        `/api/files/api/v1/files/${encodeURIComponent(presign.file_id)}/confirm`,
        {
          method: 'POST',
          headers: { 'X-API-Key': this.env.PLATFORM_API_GATEWAY_KEY },
        },
        false,
      );
      const downloadUrl = await this.platformFiles.getDownloadUrl(presign.file_id);
      return { fileId: presign.file_id, downloadUrl };
    },

    uploadExportArchive: async (fileName: string, zipBuffer: Buffer): Promise<{ fileId: string; downloadUrl: string }> => {
      return this.platformFiles.uploadFile(fileName, zipBuffer, 'application/zip');
    },

    getDownloadUrl: async (fileId: string): Promise<string> => {
      const res = await this.fetchWithRetry(
        `/api/files/api/v1/files/${encodeURIComponent(fileId)}/url?ttl=${this.env.EXPORT_ZIP_PRESIGN_TTL_SECONDS}`,
        {
          method: 'GET',
          headers: { 'X-API-Key': this.env.PLATFORM_API_GATEWAY_KEY },
        },
        true,
      );
      if (!res.ok) {
        throw new Error(`Platform File Service download URL failed: HTTP ${res.status}`);
      }
      const data = (await res.json()) as { url: string };
      return data.url;
    },
  };

  platformNotification = {
    sendEmail: async (req: {
      idempotencyKey: string;
      recipient: string;
      subject: string;
      body: string;
      format?: 'html' | 'markdown' | 'text';
      metadata?: Record<string, string>;
    }): Promise<{ notificationId?: string; status?: string }> => {
      const res = await this.fetchWithRetry(
        `/api/notifications/api/v1/notifications`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-API-Key': this.env.PLATFORM_API_GATEWAY_KEY,
            'Idempotency-Key': req.idempotencyKey,
          },
          body: JSON.stringify({
            channel: 'EMAIL',
            recipient: req.recipient,
            subject: req.subject,
            body: req.body,
            format: req.format ?? 'html',
            metadata: req.metadata,
          }),
        },
        true,
      );
      if (!res.ok) {
        const text = await res.text();
        throw new Error(`Platform Notification Service failed: HTTP ${res.status} ${text}`);
      }
      const data = (await res.json()) as { id?: string; status?: string };
      return { notificationId: data.id, status: data.status };
    },
  };

  async warmupProjectServices(projectId: string): Promise<{ warmed: boolean; cached: boolean }> {
    const key = `warmup:${projectId}`;
    const recent = await this.cache.get(key);
    if (recent) return { warmed: true, cached: true };
    await this.cache.set(key, '1', 300);
    await this.fetchWithRetry('/health', { method: 'GET' }, false).catch(() => undefined);
    return { warmed: true, cached: false };
  }
}

export function inferModulesFromConfig(cfg: Record<string, unknown>): ModuleManifestSummary[] {
  const mods: ModuleManifestSummary[] = [
    { name: 'auth', enabled: cfg.auth_enabled !== false, basePath: '/api/auth', endpoints: ['POST /login', 'POST /register', 'GET /userinfo'] },
  ];
  if (cfg.payment_provider) {
    mods.push({
      name: 'payment',
      enabled: true,
      provider: String(cfg.payment_provider),
      basePath: '/api/payments',
      endpoints: ['POST /api/v1/payments', 'GET /api/v1/payments/{id}'],
    });
  }
  if (cfg.file_provider) {
    mods.push({
      name: 'file',
      enabled: true,
      provider: String(cfg.file_provider),
      basePath: '/api/files',
      endpoints: ['POST /api/v1/files/presign-upload', 'POST /api/v1/files/{id}/confirm', 'GET /api/v1/files/{id}/url'],
    });
  }
  if (cfg.notification_enabled !== false) {
    mods.push({
      name: 'notification',
      enabled: true,
      basePath: '/api/notifications',
      endpoints: ['POST /api/v1/notifications', 'GET /api/v1/notifications/{id}'],
    });
  }
  if (cfg.chatbot_enabled) {
    mods.push({
      name: 'chatbot',
      enabled: true,
      basePath: '/api/chat',
      endpoints: ['POST /api/v1/documents', 'POST /api/v1/rag/query'],
    });
  }
  if (cfg.search_enabled) {
    mods.push({
      name: 'search',
      enabled: true,
      basePath: '/api/search',
      endpoints: ['POST /indexes/{index}/search'],
    });
  }
  if (cfg.geo_enabled) {
    mods.push({
      name: 'geo',
      enabled: true,
      basePath: '/api/geo',
      endpoints: ['POST /api/v1/geo/route', 'POST /api/v1/geo/shipping-fee'],
    });
  }
  return mods;
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}
