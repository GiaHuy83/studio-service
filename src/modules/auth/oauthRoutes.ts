import crypto from 'node:crypto';
import { Hono } from 'hono';
import type { CacheClient } from '../../cache/redis.js';
import type { Env } from '../../config/env.js';

export interface OAuthRouterDeps {
  env: Env;
  cache: CacheClient;
}

function base64Url(buf: Buffer): string {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(str: string): Buffer {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (str.length % 4)) % 4);
  return Buffer.from(padded, 'base64');
}

function sealState(payload: object, secret: string): string {
  const key = crypto.createHash('sha256').update(`studio-oauth:${secret}`).digest();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(JSON.stringify(payload), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${base64Url(iv)}.${base64Url(tag)}.${base64Url(enc)}`;
}

function unsealState<T>(token: string, secret: string): T | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [ivB64, tagB64, encB64] = parts;
    const key = crypto.createHash('sha256').update(`studio-oauth:${secret}`).digest();
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, fromBase64Url(ivB64!));
    decipher.setAuthTag(fromBase64Url(tagB64!));
    const dec = Buffer.concat([decipher.update(fromBase64Url(encB64!)), decipher.final()]);
    return JSON.parse(dec.toString('utf8')) as T;
  } catch {
    return null;
  }
}

/**
 * Integrates Studio Web UI with the Core Platform Auth App (OIDC / OAuth2 + PKCE)
 * for Google & GitHub Sign-In without duplicating user management.
 *
 * Routes:
 *   GET /api/v1/auth/providers
 *   GET /api/v1/auth/login/:provider   (provider: google | github)
 *   GET /api/v1/auth/callback
 */
export function createOAuthRouter(deps: OAuthRouterDeps): Hono {
  const { env, cache } = deps;
  const app = new Hono();

  const redirectUri = `${env.PUBLIC_STUDIO_URL}/api/v1/auth/callback`;

  app.get('/auth/providers', (c) => {
    return c.json({
      auth_base_url: env.AUTH_SERVICE_PUBLIC_URL,
      redirect_uri: redirectUri,
      client_id: env.AUTH_CLIENT_ID,
      providers: [
        { id: 'google', connector_id: env.AUTH_GOOGLE_CONNECTOR_ID, login_url: '/api/v1/auth/login/google' },
        { id: 'github', connector_id: env.AUTH_GITHUB_CONNECTOR_ID, login_url: '/api/v1/auth/login/github' },
      ],
    });
  });

  const checkOAuthRate = async (c: { req: { header: (name: string) => string | undefined } }): Promise<boolean> => {
    const ip =
      c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ||
      c.req.header('cf-connecting-ip') ||
      'unknown';
    const hits = await cache.incrWithTtl(`oauth:ip:${ip}`, 60);
    return hits <= 30;
  };

  app.get('/auth/login/:provider', async (c) => {
    if (!(await checkOAuthRate(c))) {
      return c.json({ error: 'Too many authentication attempts. Please try again later.' }, 429);
    }
    const provider = c.req.param('provider').toLowerCase();
    const connectorId =
      provider === 'google'
        ? env.AUTH_GOOGLE_CONNECTOR_ID
        : provider === 'github'
          ? env.AUTH_GITHUB_CONNECTOR_ID
          : '';

    if (!connectorId) {
      return c.json({ error: `Unsupported OAuth provider '${provider}'. Expected 'google' or 'github'.` }, 400);
    }

    const projectId = (c.req.query('projectId') ?? '').trim();
    const jti = base64Url(crypto.randomBytes(16));
    const codeVerifier = base64Url(crypto.randomBytes(32));
    const codeChallenge = base64Url(crypto.createHash('sha256').update(codeVerifier).digest());

    // Stateless AES-256-GCM sealed state: survives Render restarts & multi-instance without Redis
    const state = sealState(
      { jti, codeVerifier, projectId, provider, exp: Date.now() + 10 * 60 * 1000 },
      env.TOKEN_HASH_PEPPER,
    );

    const authorizeUrl = new URL(`${env.AUTH_SERVICE_PUBLIC_URL}/auth`);
    authorizeUrl.searchParams.set('client_id', env.AUTH_CLIENT_ID);
    authorizeUrl.searchParams.set('redirect_uri', redirectUri);
    authorizeUrl.searchParams.set('response_type', 'code');
    authorizeUrl.searchParams.set('scope', 'openid profile email');
    authorizeUrl.searchParams.set('state', state);
    authorizeUrl.searchParams.set('connector_id', connectorId);
    authorizeUrl.searchParams.set('code_challenge', codeChallenge);
    authorizeUrl.searchParams.set('code_challenge_method', 'S256');

    return c.redirect(authorizeUrl.toString(), 302);
  });

  app.get('/auth/callback', async (c) => {
    if (!(await checkOAuthRate(c))) {
      return c.json({ error: 'Too many authentication attempts. Please try again later.' }, 429);
    }
    const error = c.req.query('error');
    const errorDesc = c.req.query('error_description');
    if (error) {
      const hash = new URLSearchParams({ auth_error: errorDesc || error }).toString();
      return c.redirect(`${env.PUBLIC_STUDIO_URL}/#${hash}`, 302);
    }

    const code = c.req.query('code') ?? '';
    const state = c.req.query('state') ?? '';
    if (!code || !state) {
      const hash = new URLSearchParams({ auth_error: 'Missing OAuth code or state' }).toString();
      return c.redirect(`${env.PUBLIC_STUDIO_URL}/#${hash}`, 302);
    }

    const saved = unsealState<{ jti?: string; codeVerifier: string; projectId: string; provider: string; exp: number }>(
      state,
      env.TOKEN_HASH_PEPPER,
    );
    if (!saved || Date.now() > saved.exp) {
      const hash = new URLSearchParams({ auth_error: 'OAuth state expired or invalid. Please try signing in again.' }).toString();
      return c.redirect(`${env.PUBLIC_STUDIO_URL}/#${hash}`, 302);
    }
    if (saved.jti) {
      const usedKey = `oauth:used:${saved.jti}`;
      if (await cache.get(usedKey)) {
        const hash = new URLSearchParams({ auth_error: 'OAuth state already consumed. Please sign in again.' }).toString();
        return c.redirect(`${env.PUBLIC_STUDIO_URL}/#${hash}`, 302);
      }
      await cache.set(usedKey, '1', 600);
    }

    const form = new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri,
      client_id: env.AUTH_CLIENT_ID,
      code_verifier: saved.codeVerifier,
    });
    if (env.AUTH_CLIENT_SECRET) {
      form.set('client_secret', env.AUTH_CLIENT_SECRET);
    }

    try {
      const tokenRes = await fetch(`${env.AUTH_SERVICE_PUBLIC_URL}/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
        body: form.toString(),
      });

      if (!tokenRes.ok) {
        const msg = await tokenRes.text().catch(() => `HTTP ${tokenRes.status}`);
        const hash = new URLSearchParams({ auth_error: `Auth token exchange failed: ${msg.slice(0, 160)}` }).toString();
        return c.redirect(`${env.PUBLIC_STUDIO_URL}/#${hash}`, 302);
      }

      const tokenData = (await tokenRes.json()) as { access_token?: string; id_token?: string };
      const token = tokenData.access_token || tokenData.id_token || '';
      if (!token) {
        const hash = new URLSearchParams({ auth_error: 'Auth server returned no access_token' }).toString();
        return c.redirect(`${env.PUBLIC_STUDIO_URL}/#${hash}`, 302);
      }

      // Pass token in URL hash fragment so it is never sent to server/proxy logs.
      // Only include project_id if explicitly requested; otherwise Studio loads/creates the user's own workspace.
      const hashEntries: Record<string, string> = {
        auth_token: token,
        auth_provider: saved.provider,
      };
      if (saved.projectId) {
        hashEntries.project_id = saved.projectId;
      }
      const hash = new URLSearchParams(hashEntries).toString();
      return c.redirect(`${env.PUBLIC_STUDIO_URL}/#${hash}`, 302);
    } catch (err) {
      const hash = new URLSearchParams({
        auth_error: `Cannot reach Auth App: ${err instanceof Error ? err.message : 'network error'}`,
      }).toString();
      return c.redirect(`${env.PUBLIC_STUDIO_URL}/#${hash}`, 302);
    }
  });

  // Direct API login (Email + Password) calling Aegis Auth POST /token (grant_type=password) — NO UI redirect!
  app.post('/auth/login-password', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { email?: string; password?: string };
    const email = (body.email ?? '').trim().toLowerCase();
    const password = body.password ?? '';
    if (!email || !password) {
      return c.json({ error: 'Email and password are required' }, 400);
    }

    // Brute-force protection: max 15 attempts per 5 minutes per IP + email
    const clientIp = (c.req.header('x-forwarded-for') ?? 'unknown').split(',')[0]?.trim() ?? 'unknown';
    const rlKey = `rl:login:${crypto.createHash('sha256').update(`${clientIp}:${email}`).digest('hex').slice(0, 20)}`;
    const attempts = await cache.incrWithTtl(rlKey, 300);
    if (attempts > 15) {
      return c.json({ error: 'Too many login attempts. Please wait 5 minutes and try again.' }, 429);
    }

    const form = new URLSearchParams({
      grant_type: 'password',
      username: email,
      password,
      client_id: env.AUTH_CLIENT_ID,
      scope: 'openid profile email',
    });
    if (env.AUTH_CLIENT_SECRET) {
      form.set('client_secret', env.AUTH_CLIENT_SECRET);
    }

    try {
      const res = await fetch(`${env.AUTH_SERVICE_PUBLIC_URL}/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
        body: form.toString(),
      });
      const data = (await res.json().catch(() => ({}))) as {
        access_token?: string;
        id_token?: string;
        error?: string;
        error_description?: string;
      };
      if (!res.ok) {
        return c.json(
          { error: data.error_description || data.error || `Auth App rejected login (HTTP ${res.status})` },
          res.status === 400 || res.status === 401 ? 401 : 502,
        );
      }
      const token = data.access_token || data.id_token || '';
      if (!token) {
        return c.json({ error: 'Auth App returned no access_token' }, 502);
      }
      return c.json({ access_token: token });
    } catch (err) {
      return c.json({ error: `Cannot reach Auth App: ${err instanceof Error ? err.message : 'network error'}` }, 502);
    }
  });

  return app;
}
