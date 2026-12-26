import { describe, expect, it } from 'vitest';
import { toStableUuid } from '../src/db/store.js';
import { createTestHarness, signWebhook } from './testHelpers.js';

const PROJECT_ID = '55555555-5555-5555-5555-555555555555';

describe('Paywall Guard, Idempotent HMAC Webhook & Tenant Credential Isolation', () => {
  it('returns 402 Payment Required when project export is locked', async () => {
    const { app } = createTestHarness({ PAYWALL_ENABLED: true });

    const res = await app.request(`/api/v1/projects/${PROJECT_ID}/export`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer valid-user-jwt',
      },
      body: JSON.stringify({ target_backend_lang: 'typescript-node' }),
    });
    expect(res.status).toBe(402);
    const body = (await res.json()) as { code: string; price: number; checkout_endpoint: string };
    expect(body.code).toBe('EXPORT_PAYMENT_REQUIRED');
    expect(body.price).toBe(190000);
    expect(body.checkout_endpoint).toContain(`/projects/${PROJECT_ID}/checkout`);
  });

  it('uses PLATFORM_API_GATEWAY_KEY for checkout and enforces idempotent HMAC webhook state machine', async () => {
    const { app, env, tracker, store } = createTestHarness({ PAYWALL_ENABLED: true });

    // 1. Studio preview endpoint MUST NOT expose PLATFORM_API_GATEWAY_KEY
    const studioRes = await app.request(`/api/v1/projects/${PROJECT_ID}/studio`, {
      headers: { Authorization: 'Bearer valid-user-jwt' },
    });
    const studioText = await studioRes.text();
    expect(studioText).not.toContain(env.PLATFORM_API_GATEWAY_KEY);
    expect(studioText).not.toContain(env.STUDIO_CONTROL_PLANE_KEY);

    // 2. Create checkout with Idempotency-Key
    const chkRes = await app.request(`/api/v1/projects/${PROJECT_ID}/checkout`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer valid-user-jwt',
        'Idempotency-Key': 'idem-order-001',
      },
    });
    expect(chkRes.status).toBe(201);
    expect(tracker.checkoutApiKeyUsed).toBe(env.PLATFORM_API_GATEWAY_KEY);
    const chkBody = (await chkRes.json()) as { gateway_payment_id: string };

    // 3. Reject invalid HMAC signature
    const rawSuccess = JSON.stringify({ payment_id: chkBody.gateway_payment_id, status: 'SUCCEEDED' });
    const badSigRes = await app.request('/api/v1/webhooks/platform-payment', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Payment-Signature': 'deadbeef' },
      body: rawSuccess,
    });
    expect(badSigRes.status).toBe(401);

    // 4. Valid HMAC transitions PENDING -> SUCCEEDED, unlocks export, uploads invoice to File Service & emails via Notification Service
    const goodSig = signWebhook(rawSuccess, env.PLATFORM_PAYMENT_WEBHOOK_SECRET);
    const okRes = await app.request('/api/v1/webhooks/platform-payment', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Payment-Signature': goodSig },
      body: rawSuccess,
    });
    expect(okRes.status).toBe(200);
    const ent = await store.getOrCreateEntitlement(PROJECT_ID, 'user-owner-001');
    expect(ent.export_unlocked).toBe(true);

    // Verify invoice uploaded to File Service
    expect(tracker.uploadedFiles).toHaveLength(1);
    expect(tracker.uploadedFiles[0].filename).toMatch(/^inv-\d{8}-[a-f0-9]{8}\.html$/);
    expect(tracker.uploadedFiles[0].mimeType).toContain('text/html');

    // Verify invoice email dispatched via Notification Service with deterministic Idempotency-Key
    expect(tracker.sentNotifications).toHaveLength(1);
    expect(tracker.sentNotifications[0].recipient).toBe('owner@example.com');
    expect(tracker.sentNotifications[0].idempotencyKey).toMatch(/^invoice:/);
    expect(tracker.sentNotifications[0].body).toContain('https://files.example.test/download/');
    expect(tracker.sentNotifications[0].body).toContain('190.000 VND');

    // 5. Idempotent replay of SUCCEEDED returns 200 idempotent: true without duplicating invoice or email
    const replayRes = await app.request('/api/v1/webhooks/platform-payment', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Payment-Signature': goodSig },
      body: rawSuccess,
    });
    expect(replayRes.status).toBe(200);
    expect(((await replayRes.json()) as { idempotent: boolean }).idempotent).toBe(true);
    expect(tracker.uploadedFiles).toHaveLength(1);
    expect(tracker.sentNotifications).toHaveLength(1);

    // 6. Out-of-order SUCCEEDED -> FAILED MUST be rejected (409)
    const rawFailed = JSON.stringify({ payment_id: chkBody.gateway_payment_id, status: 'FAILED' });
    const failSig = signWebhook(rawFailed, env.PLATFORM_PAYMENT_WEBHOOK_SECRET);
    const invalidTransition = await app.request('/api/v1/webhooks/platform-payment', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Payment-Signature': failSig },
      body: rawFailed,
    });
    expect(invalidTransition.status).toBe(409);
  });

  it('includes paywall config in /studio entitlement and redirects browser export downloads to File Service URL', async () => {
    const { app } = createTestHarness({
      PAYWALL_ENABLED: false,
      EXPORT_PRICE_AMOUNT: 99000,
      EXPORT_CURRENCY: 'VND',
    });

    const studioRes = await app.request(`/api/v1/projects/${PROJECT_ID}/studio`, {
      headers: { Authorization: 'Bearer valid-user-jwt' },
    });
    expect(studioRes.status).toBe(200);
    const studioBody = (await studioRes.json()) as {
      entitlement: { paywall_enabled: boolean; price: number; currency: string };
    };
    expect(studioBody.entitlement.paywall_enabled).toBe(false);
    expect(studioBody.entitlement.price).toBe(99000);
    expect(studioBody.entitlement.currency).toBe('VND');

    const expRes = await app.request(`/api/v1/projects/${PROJECT_ID}/export`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer valid-user-jwt',
      },
      body: JSON.stringify({ target_backend_lang: 'typescript-node' }),
    });
    expect(expRes.status).toBe(200);
    const expBody = (await expRes.json()) as { download_endpoint: string };

    // Browser navigation (<a href=...>) receives 302 redirect to the signed ZIP download URL
    const dlBrowserRes = await app.request(expBody.download_endpoint, {
      headers: {
        Authorization: 'Bearer valid-user-jwt',
        Accept: 'text/html,application/xhtml+xml,*/*;q=0.8',
      },
    });
    expect(dlBrowserRes.status).toBe(302);
    expect(dlBrowserRes.headers.get('Location')).toContain('https://files.example.test/download/');

    // API clients requesting ?format=json still receive the JSON envelope
    const dlJsonRes = await app.request(`${expBody.download_endpoint}?format=json`, {
      headers: { Authorization: 'Bearer valid-user-jwt' },
    });
    expect(dlJsonRes.status).toBe(200);
    const dlJson = (await dlJsonRes.json()) as { download_url: string };
    expect(dlJson.download_url).toContain('https://files.example.test/download/');
  });

  it('normalizes non-UUID OIDC sub identifiers with toStableUuid and returns 502 (marking order FAILED) when payment gateway fails', async () => {
    const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const validUuid = '12345678-1234-4123-8123-123456789abc';
    expect(toStableUuid(validUuid)).toBe(validUuid);

    const oidcSub = 'Cg0xMDg0OTIzODQ5MTIzEgZnb29nbGU';
    const converted = toStableUuid(oidcSub);
    expect(converted).toMatch(uuidRe);
    expect(toStableUuid(oidcSub)).toBe(converted);
    expect(toStableUuid('other-google-sub')).not.toBe(converted);

    const { app, store, gatewayClient } = createTestHarness({ PAYWALL_ENABLED: true });
    gatewayClient.platformPayment.createCheckout = async () => {
      throw new Error('Platform payment checkout failed: HTTP 401 unauthorized');
    };

    const res = await app.request(`/api/v1/projects/${PROJECT_ID}/checkout`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer valid-user-jwt',
        'Idempotency-Key': 'idem-gateway-fail-001',
      },
    });
    expect(res.status).toBe(502);
    const body = (await res.json()) as { code: string; order_id: string; error: string };
    expect(body.code).toBe('PAYMENT_GATEWAY_ERROR');
    expect(body.error).not.toContain('401');

    const failedOrder = await store.getPaywallOrderByIdempotencyKey('idem-gateway-fail-001');
    expect(failedOrder?.status).toBe('FAILED');
  });
});
