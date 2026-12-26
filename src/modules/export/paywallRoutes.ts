import { Hono } from 'hono';
import type { ApiGatewayClient } from '../../clients/apiGatewayClient.js';
import type { CacheClient } from '../../cache/redis.js';
import type { Env } from '../../config/env.js';
import type { StudioStore } from '../../db/store.js';
import type { PaywallOrder } from '../../db/types.js';
import { requireProjectOwner, type StudioAuthEnv } from '../../middleware/auth.js';
import type { SseHub } from '../../realtime/sseHub.js';
import type { ExportOrchestrator } from './exportOrchestrator.js';
import { issueAndEmailInvoice } from './invoiceService.js';

export interface PaywallRouterDeps {
  env: Env;
  store: StudioStore;
  cache: CacheClient;
  gatewayClient: ApiGatewayClient;
  sseHub: SseHub;
  orchestrator: ExportOrchestrator;
}

// Controlled state machine for paywall_orders (never transition SUCCEEDED back to FAILED/PENDING)
const ALLOWED_ORDER_TRANSITIONS: Record<PaywallOrder['status'], Set<PaywallOrder['status']>> = {
  PENDING: new Set(['SUCCEEDED', 'FAILED', 'EXPIRED']),
  SUCCEEDED: new Set(['REFUNDED']),
  FAILED: new Set([]),
  EXPIRED: new Set([]),
  REFUNDED: new Set([]),
};

export function createPaywallRouter(deps: PaywallRouterDeps): Hono<StudioAuthEnv> {
  const { env, store, cache, gatewayClient, sseHub, orchestrator } = deps;
  const app = new Hono<StudioAuthEnv>();
  const ownerGuard = requireProjectOwner(gatewayClient, store);

  // 1. GET entitlement
  app.get('/projects/:projectId/entitlement', ownerGuard, async (c) => {
    const projectId = c.req.param('projectId')!;
    const session = c.get('session');
    const ent = await store.getOrCreateEntitlement(projectId, session.userId);
    return c.json({
      ...ent,
      paywall_enabled: env.PAYWALL_ENABLED,
      price: env.EXPORT_PRICE_AMOUNT,
      currency: env.EXPORT_CURRENCY,
    });
  });

  // 2. POST checkout (Platform tenant credentials ONLY — strict tenant separation)
  app.post('/projects/:projectId/checkout', ownerGuard, async (c) => {
    const projectId = c.req.param('projectId')!;
    const session = c.get('session');
    const idemKey = (c.req.header('Idempotency-Key') ?? '').trim();
    if (!idemKey) {
      return c.json({ error: 'Idempotency-Key header is required' }, 400);
    }

    const rateCount = await cache.incrWithTtl(`rl:checkout:${session.userId}`, 3600);
    if (rateCount > 10) {
      return c.json({ error: 'Checkout rate limit exceeded (10/hour)' }, 429);
    }

    const ent = await store.getOrCreateEntitlement(projectId, session.userId);
    if (ent.export_unlocked) {
      return c.json({ already_unlocked: true, entitlement: ent }, 200);
    }

    // Idempotent replay
    const existingOrder = await store.getPaywallOrderByIdempotencyKey(idemKey);
    if (existingOrder) {
      return c.json({
        order_id: existingOrder.id,
        checkout_url: existingOrder.checkout_url,
        status: existingOrder.status,
        replayed: true,
      });
    }

    const order = await store.createPaywallOrder({
      project_id: projectId,
      user_id: session.userId,
      idempotency_key: idemKey,
      gateway_payment_id: null,
      provider: env.PLATFORM_PAYMENT_PROVIDER,
      amount: env.EXPORT_PRICE_AMOUNT,
      currency: env.EXPORT_CURRENCY,
      status: 'PENDING',
      checkout_url: '',
      metadata: {
        project_id: projectId,
        user_id: session.userId,
        ...(session.email ? { user_email: session.email } : {}),
      },
    });

    let checkout;
    try {
      checkout = await gatewayClient.platformPayment.createCheckout({
        orderId: order.id,
        idempotencyKey: idemKey,
        amount: Number(order.amount),
        currency: order.currency,
        description: `Unlock Studio Export (${projectId.slice(0, 8)})`,
        returnUrl: `${env.PUBLIC_STUDIO_URL}/projects/${projectId}?checkout=success`,
        cancelUrl: `${env.PUBLIC_STUDIO_URL}/projects/${projectId}?checkout=cancel`,
        callbackUrl: `${env.PUBLIC_STUDIO_URL}/api/v1/webhooks/platform-payment`,
      });
    } catch (err) {
      console.error(`[studio-service] checkout gateway error for order ${order.id}:`, err);
      await store.updatePaywallOrderStatus(order.id, 'FAILED');
      return c.json(
        {
          error: 'Payment gateway unavailable or misconfigured. Please try again later.',
          code: 'PAYMENT_GATEWAY_ERROR',
          order_id: order.id,
        },
        502,
      );
    }

    await store.updatePaywallOrderStatus(order.id, 'PENDING', checkout.gatewayPaymentId, checkout.checkoutUrl);

    return c.json(
      {
        order_id: order.id,
        gateway_payment_id: checkout.gatewayPaymentId,
        checkout_url: checkout.checkoutUrl,
        qr_data: checkout.qrData,
      },
      201,
    );
  });

  // 3. POST /api/v1/webhooks/platform-payment (RAW BODY preservation + HMAC-SHA256 + idempotent state machine)
  app.post('/webhooks/platform-payment', async (c) => {
    const rawBuf = Buffer.from(await c.req.arrayBuffer());
    const sigHeader = c.req.header('X-Payment-Signature') ?? '';

    if (!gatewayClient.platformPayment.verifyWebhookSignature(sigHeader, rawBuf)) {
      return c.json({ error: 'Invalid webhook HMAC-SHA256 signature' }, 401);
    }

    let evt: {
      payment_id?: string;
      status?: PaywallOrder['status'];
    };
    try {
      evt = JSON.parse(rawBuf.toString('utf8')) as { payment_id?: string; status?: PaywallOrder['status'] };
    } catch {
      return c.json({ error: 'Invalid JSON payload' }, 400);
    }

    if (!evt.payment_id || !evt.status) {
      return c.json({ error: 'payment_id and status are required' }, 400);
    }

    const order = await store.getPaywallOrderByGatewayPaymentId(evt.payment_id);
    if (!order) {
      return c.json({ error: 'Paywall order not found' }, 404);
    }

    // Idempotent no-op if already in target state
    if (order.status === evt.status) {
      return c.json({ received: true, idempotent: true, status: order.status });
    }

    // Controlled state machine check (reject SUCCEEDED -> FAILED / PENDING)
    const allowed = ALLOWED_ORDER_TRANSITIONS[order.status];
    if (!allowed || !allowed.has(evt.status)) {
      return c.json(
        { error: `Invalid order state transition: ${order.status} -> ${evt.status}` },
        409,
      );
    }

    await store.updatePaywallOrderStatus(order.id, evt.status);

    if (evt.status === 'SUCCEEDED') {
      await store.unlockProjectExport(order.project_id, order.user_id, 'PAY_PER_EXPORT');
      await store.appendAuditLog({
        project_id: order.project_id,
        actor: 'platform_payment_webhook',
        action: 'export.unlocked',
        details: { order_id: order.id, gateway_payment_id: evt.payment_id, amount: order.amount, currency: order.currency },
      });

      const invoice = await issueAndEmailInvoice({ store, gatewayClient }, order, evt.payment_id);

      sseHub.emit(order.project_id, 'export_unlocked', {
        order_id: order.id,
        invoice_number: invoice.invoiceNumber,
        invoice_file_id: invoice.invoiceFileId,
        invoice_url: invoice.invoiceUrl,
        invoice_emailed: invoice.emailSent,
      });
    }

    return c.json({ received: true, order_id: order.id, status: evt.status });
  });

  // 4. POST export (402 Paywall Guard + Rate Limit 5/hour + ExportOrchestrator)
  app.post('/projects/:projectId/export', ownerGuard, async (c) => {
    const projectId = c.req.param('projectId')!;
    const session = c.get('session');

    const rateCount = await cache.incrWithTtl(`rl:export:${projectId}`, 3600);
    if (rateCount > 5) {
      return c.json({ error: 'Export rate limit exceeded (5/hour/project)' }, 429);
    }

    const ent = await store.getOrCreateEntitlement(projectId, session.userId);
    const limitReached = ent.exports_limit !== null && ent.exports_used >= ent.exports_limit;
    if (env.PAYWALL_ENABLED && (!ent.export_unlocked || limitReached)) {
      return c.json(
        {
          code: 'EXPORT_PAYMENT_REQUIRED',
          price: env.EXPORT_PRICE_AMOUNT,
          currency: env.EXPORT_CURRENCY,
          checkout_endpoint: `/api/v1/projects/${projectId}/checkout`,
        },
        402,
      );
    }

    const body = (await c.req.json()) as {
      target_backend_lang?: string;
      doc_locale?: 'en' | 'vi';
      include_seed_sql?: boolean;
    };
    const lang = body.target_backend_lang ?? 'typescript-node';
    if (!orchestrator.supportedLanguages().includes(lang)) {
      return c.json({ error: `Unsupported target_backend_lang '${lang}'` }, 400);
    }

    const job = await orchestrator.runExport({
      projectId,
      userId: session.userId,
      targetBackendLang: lang,
      docLocale: body.doc_locale ?? env.DEFAULT_LOCALE,
      includeSeedSql: Boolean(body.include_seed_sql),
    });

    const status = job.status === 'READY' ? 200 : 422;
    return c.json(
      {
        job,
        download_endpoint: job.status === 'READY' ? `/api/v1/projects/${projectId}/exports/${job.id}/download` : null,
      },
      status,
    );
  });

  // 5. GET download export ZIP
  app.get('/projects/:projectId/exports/:jobId/download', ownerGuard, async (c) => {
    const projectId = c.req.param('projectId')!;
    const jobId = c.req.param('jobId')!;
    const session = c.get('session');
    const job = await store.getExportJob(projectId, jobId);
    if (!job || job.status !== 'READY') {
      return c.json({ error: 'Export job not found or not ready' }, 404);
    }

    await store.appendAuditLog({
      project_id: projectId,
      actor: session.userId,
      action: 'export.downloaded',
      details: { job_id: job.id },
    });

    if (job.file_service_id.startsWith('local:')) {
      const buf = orchestrator.getLocalArchive(job.id) ?? (await orchestrator.rebuildLocalArchive(job));
      if (!buf) return c.json({ error: 'Archive expired' }, 410);
      return new Response(new Uint8Array(buf), {
        headers: {
          'Content-Type': 'application/zip',
          'Content-Disposition': `attachment; filename="studio-export-${job.id.slice(0, 8)}.zip"`,
        },
      });
    }

    const url = await gatewayClient.platformFiles.getDownloadUrl(job.file_service_id);
    const accept = c.req.header('Accept') ?? '';
    if (c.req.query('format') === 'json' || (accept.includes('application/json') && !accept.includes('text/html'))) {
      return c.json({ download_url: url, expires_in_seconds: env.EXPORT_ZIP_PRESIGN_TTL_SECONDS });
    }
    return c.redirect(url, 302);
  });

  return app;
}
