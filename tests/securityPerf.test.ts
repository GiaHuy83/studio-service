import { describe, expect, it } from 'vitest';
import { createTestHarness } from './testHelpers.js';

const PROJECT_ID = '55555555-5555-5555-5555-555555555555';

describe('Security, Performance & Render Free Resilience', () => {
  it('restricts ?token= query auth strictly to SSE /events and rejects it on REST endpoints', async () => {
    const { app } = createTestHarness();

    const restRes = await app.request(`/api/v1/projects/${PROJECT_ID}/studio?token=valid-user-jwt`);
    expect(restRes.status).toBe(401);

    const sseRes = await app.request(`/api/v1/projects/${PROJECT_ID}/events?token=valid-user-jwt`);
    expect(sseRes.status).toBe(200);
    expect(sseRes.headers.get('content-type')).toContain('text/event-stream');
    await sseRes.body?.cancel();
  });

  it('rejects payloads larger than 2MB on /api/* with 413', async () => {
    const { app } = createTestHarness();
    const oversized = JSON.stringify({ data: 'x'.repeat(2 * 1024 * 1024 + 1024) });

    const res = await app.request(`/api/v1/projects/${PROJECT_ID}/preview-errors`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer valid-user-jwt',
      },
      body: oversized,
    });
    expect(res.status).toBe(413);
  });

  it('blocks OAuth state replay attacks with single-use jti consumption', async () => {
    const { app } = createTestHarness();

    const loginRes = await app.request('/api/v1/auth/login/google');
    expect(loginRes.status).toBe(302);
    const location = loginRes.headers.get('location') ?? '';
    const state = new URL(location).searchParams.get('state');
    expect(state).toBeTruthy();

    // First callback consumes jti (even if downstream token exchange fails in isolated test)
    const cb1 = await app.request(`/api/v1/auth/callback?code=dummy&state=${encodeURIComponent(state!)}`);
    expect(cb1.status).toBe(302);
    expect(cb1.headers.get('location')).not.toContain('already+consumed');

    // Second callback with the exact same state MUST be rejected as replayed
    const cb2 = await app.request(`/api/v1/auth/callback?code=dummy&state=${encodeURIComponent(state!)}`);
    expect(cb2.status).toBe(302);
    expect(cb2.headers.get('location')).toContain('already+consumed');
  });

  it('caches verified MCP tokens and enforces instant 0ms revocation via tombstone', async () => {
    const { tokenService } = createTestHarness();

    const created = await tokenService.createToken(PROJECT_ID, 'user-1', 'Test Key');
    const first = await tokenService.verifyBearerToken(created.plaintextToken, PROJECT_ID);
    expect(first.valid).toBe(true);

    // Second call hits 30s cache
    const second = await tokenService.verifyBearerToken(created.plaintextToken, PROJECT_ID);
    expect(second.valid).toBe(true);

    // Revoke must invalidate immediately via tombstone
    const revoked = await tokenService.revokeToken(PROJECT_ID, created.record.id, 'user-1');
    expect(revoked).toBe(true);

    const afterRevoke = await tokenService.verifyBearerToken(created.plaintextToken, PROJECT_ID);
    expect(afterRevoke.valid).toBe(false);
    if (!afterRevoke.valid) {
      expect(afterRevoke.status).toBe(401);
    }
  });

  it('rebuilds local export archive seamlessly after cache eviction (Render spin-down)', async () => {
    const { orchestrator, store } = createTestHarness({ PAYWALL_ENABLED: false });

    const job = await orchestrator.runExport({
      projectId: PROJECT_ID,
      userId: 'user-1',
      targetBackendLang: 'typescript-node',
      docLocale: 'en',
      includeSeedSql: false,
    });
    expect(job.status).toBe('READY');

    // Simulate memory wipe after Render spin-down
    orchestrator.clearLocalArchiveCache();
    expect(orchestrator.getLocalArchive(job.id)).toBeUndefined();

    const rebuilt = await orchestrator.rebuildLocalArchive(job);
    expect(rebuilt).toBeTruthy();
    expect(rebuilt!.byteLength).toBeGreaterThan(200);
    // PK\x03\x04 ZIP header signature
    expect(rebuilt!.subarray(0, 2).toString('utf8')).toBe('PK');
  });
});
