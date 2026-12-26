import crypto from 'node:crypto';
import type { ApiGatewayClient, ProjectManifest } from '../src/clients/apiGatewayClient.js';
import { signSandboxToken, verifyPaymentWebhookHmac } from '../src/clients/apiGatewayClient.js';
import { MemoryCache } from '../src/cache/redis.js';
import type { Env } from '../src/config/env.js';
import { MemoryStudioStore } from '../src/db/store.js';
import { createStudioApp } from '../src/app.js';

export function makeTestEnv(overrides: Partial<Env> = {}): Env {
  const base: Env = {
    PORT: 8090,
    NODE_ENV: 'test',
    PUBLIC_STUDIO_URL: 'http://localhost:8090',
    STUDIO_UI_ORIGINS: 'http://localhost:5173',
    MCP_ALLOWED_ORIGINS: 'http://localhost:5173,https://cursor.sh',
    STUDIO_ADMIN_SECRET: 'test-studio-admin-secret-123456',
    TOKEN_HASH_PEPPER: 'test-token-pepper-1234567890',
    DATABASE_URL: 'postgresql://postgres:supersecretdbpass@db.example.supabase.co:6543/postgres?pgbouncer=true',
    DIRECT_URL: 'postgresql://postgres:supersecretdbpass@db.example.supabase.co:5432/postgres',
    DB_SCHEMA: 'svc_studio',
    DB_POOL_MAX: 5,
    UPSTASH_REDIS_URL: 'rediss://default:supersecretredispass@example.upstash.io:6379',
    REDIS_KEY_PREFIX: 'studio:',
    API_GATEWAY_BASE_URL: 'https://gateway.example.test',
    API_GATEWAY_TIMEOUT_MS: 5000,
    STUDIO_CONTROL_PLANE_KEY: 'cp-internal-key-secret-99999',
    PLATFORM_API_GATEWAY_KEY: 'plat-key-secret-88888-revenue',
    PLATFORM_PAYMENT_PROVIDER: 'payos',
    PLATFORM_PAYMENT_WEBHOOK_SECRET: 'whsec_test_platform_secret_777',
    PLATFORM_DEFAULT_FILE_BUCKET: 'studio-exports',
    AUTH_SERVICE_PUBLIC_URL: 'https://auth.example.test',
    AUTH_CLIENT_ID: 'studio-web',
    AUTH_CLIENT_SECRET: '',
    AUTH_GOOGLE_CONNECTOR_ID: 'google',
    AUTH_GITHUB_CONNECTOR_ID: 'github',
    PAYWALL_ENABLED: true,
    EXPORT_PRICE_AMOUNT: 190000,
    EXPORT_CURRENCY: 'VND',
    MAX_FILES_PER_WORKSPACE: 150,
    MAX_SINGLE_FILE_BYTES: 524288,
    MAX_COLLECTIONS_PER_PROJECT: 20,
    MAX_RECORDS_PER_COLLECTION: 50,
    MAX_TOTAL_SANDBOX_RECORDS_PER_PROJECT: 500,
    SANDBOX_TTL_HOURS: 48,
    EXPORT_ZIP_PRESIGN_TTL_SECONDS: 900,
    ENABLE_LEGACY_SSE_COMPAT: false,
    DEFAULT_LOCALE: 'en',
    studioUiOriginList: ['http://localhost:5173'],
    mcpAllowedOriginList: ['http://localhost:5173', 'https://cursor.sh'],
    ...overrides,
  };
  return base;
}

export interface FakeGatewayTracker {
  checkoutApiKeyUsed: string | null;
  uploadedFiles: Array<{ filename: string; size: number; mimeType?: string }>;
  sentNotifications: Array<{
    idempotencyKey: string;
    recipient: string;
    subject: string;
    body: string;
    metadata?: Record<string, string>;
  }>;
}

export function createFakeGatewayClient(
  env: Env,
  manifestOverrides?: Partial<ProjectManifest>,
): { client: ApiGatewayClient; tracker: FakeGatewayTracker } {
  const tracker: FakeGatewayTracker = {
    checkoutApiKeyUsed: null,
    uploadedFiles: [],
    sentNotifications: [],
  };

  const client: ApiGatewayClient = {
    controlPlane: {
      async getProjectManifest(projectId: string): Promise<ProjectManifest> {
        return {
          projectId,
          projectSlug: 'demo-shop',
          projectName: 'Demo Shop',
          enabledModules: [
            {
              name: 'auth',
              enabled: true,
              basePath: '/api/auth',
              summary: 'JWT Auth',
              endpoints: [{ method: 'POST', path: '/api/auth/login', summary: 'Login' }],
            },
            {
              name: 'payment',
              enabled: true,
              basePath: '/api/payments',
              summary: 'PayOS / Stripe',
              endpoints: [{ method: 'POST', path: '/api/payments', summary: 'Create payment' }],
            },
            {
              name: 'file',
              enabled: true,
              basePath: '/api/files',
              summary: 'R2 & Supabase Storage',
              endpoints: [{ method: 'POST', path: '/api/files/presign', summary: 'Presign upload' }],
            },
          ],
          nonSensitiveConfig: {
            payment_provider: 'payos',
            file_provider: 'r2',
          },
          ...manifestOverrides,
        };
      },
      async issueSandboxToken(projectId: string) {
        return signSandboxToken(projectId, env.TOKEN_HASH_PEPPER, 3600);
      },
      async verifyUserSession(bearerToken: string, projectId: string) {
        if (bearerToken === 'invalid-user') return null;
        return {
          userId: 'user-owner-001',
          email: 'owner@example.com',
          projectIds: [projectId],
        };
      },
    },
    platformPayment: {
      async createCheckout(req) {
        tracker.checkoutApiKeyUsed = env.PLATFORM_API_GATEWAY_KEY;
        return {
          gatewayPaymentId: `pay_${req.orderId.slice(0, 8)}`,
          checkoutUrl: `https://pay.example.test/checkout/${req.orderId}`,
          qrData: `QR:${req.orderId}`,
        };
      },
      verifyWebhookSignature(signatureHeader: string, rawBody: Buffer) {
        return verifyPaymentWebhookHmac(env.PLATFORM_PAYMENT_WEBHOOK_SECRET, signatureHeader, rawBody);
      },
    },
    platformFiles: {
      async uploadFile(filename: string, buffer: Buffer, mimeType: string) {
        tracker.uploadedFiles.push({ filename, size: buffer.length, mimeType });
        const fileId = `file_${crypto.randomBytes(4).toString('hex')}`;
        return { fileId, downloadUrl: `https://files.example.test/download/${fileId}?expires=900` };
      },
      async uploadExportArchive(filename: string, buffer: Buffer) {
        tracker.uploadedFiles.push({ filename, size: buffer.length, mimeType: 'application/zip' });
        const fileId = `file_${crypto.randomBytes(4).toString('hex')}`;
        return { fileId, downloadUrl: `https://files.example.test/download/${fileId}?expires=900` };
      },
      async getDownloadUrl(fileId: string) {
        return `https://files.example.test/download/${fileId}?expires=900`;
      },
    },
    platformNotification: {
      async sendEmail(req) {
        tracker.sentNotifications.push({
          idempotencyKey: req.idempotencyKey,
          recipient: req.recipient,
          subject: req.subject,
          body: req.body,
          metadata: req.metadata,
        });
        return { notificationId: `notif_${crypto.randomBytes(4).toString('hex')}`, status: 'SENT' };
      },
    },
    async warmupProjectServices() {
      return { warmed: true, cached: false };
    },
  };

  return { client, tracker };
}

export function createTestHarness(envOverrides: Partial<Env> = {}, manifestOverrides?: Partial<ProjectManifest>) {
  const env = makeTestEnv(envOverrides);
  const store = new MemoryStudioStore();
  const cache = new MemoryCache();
  const { client: gatewayClient, tracker } = createFakeGatewayClient(env, manifestOverrides);
  const ctx = createStudioApp({ env, store, cache, gatewayClient });
  return { ...ctx, env, store, cache, gatewayClient, tracker };
}

export function signWebhook(payload: string, secret: string): string {
  const ts = Math.floor(Date.now() / 1000);
  const sig = crypto.createHmac('sha256', secret).update(`${ts}.`).update(payload).digest('hex');
  return `t=${ts},v1=${sig}`;
}
