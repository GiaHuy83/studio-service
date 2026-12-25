import type { Context, Next } from 'hono';
import type { ApiGatewayClient, VerifiedSession } from '../clients/apiGatewayClient.js';
import type { StudioStore } from '../db/store.js';

export type StudioAuthEnv = {
  Variables: {
    session: VerifiedSession;
  };
};

function extractBearer(c: Context): string {
  const authHdr = c.req.header('Authorization') ?? '';
  if (authHdr.startsWith('Bearer ')) {
    return authHdr.slice(7).trim();
  }
  // Query token fallback is strictly limited to SSE EventSource connections
  if (c.req.method === 'GET' && c.req.path.endsWith('/events')) {
    return (c.req.query('token') ?? '').trim();
  }
  return '';
}

/**
 * Verifies the caller has a valid Studio user session (without requiring a specific projectId yet).
 */
export function requireAuthenticatedUser(gatewayClient: ApiGatewayClient) {
  return async (c: Context<StudioAuthEnv>, next: Next) => {
    const bearer = extractBearer(c);
    if (!bearer) {
      return c.json({ error: 'Unauthorized: missing user Bearer token' }, 401);
    }
    const session = await gatewayClient.controlPlane.verifyUserSession(bearer, '');
    if (!session) {
      return c.json({ error: 'Unauthorized: invalid or expired user session' }, 401);
    }
    c.set('session', session);
    await next();
  };
}

/**
 * Verifies Studio UI user ownership of `:projectId` against svc_studio.workspaces.owner_user_id
 * (or explicit Control Plane projectIds authorization / admin session).
 */
export function requireProjectOwner(gatewayClient: ApiGatewayClient, store: StudioStore) {
  return async (c: Context<StudioAuthEnv>, next: Next) => {
    const projectId = (c.req.param('projectId') ?? '').trim();
    const bearer = extractBearer(c);
    if (!bearer) {
      return c.json({ error: 'Unauthorized: missing user Bearer token' }, 401);
    }
    const session = await gatewayClient.controlPlane.verifyUserSession(bearer, projectId);
    if (!session) {
      return c.json({ error: 'Unauthorized: invalid or expired user session' }, 401);
    }

    if (projectId && !session.isAdmin) {
      const ws = await store.getWorkspaceByProject(projectId);
      if (ws) {
        // Legacy unowned workspaces (owner_user_id === '') are never accessible to regular users
        if (!ws.owner_user_id || ws.owner_user_id !== session.userId) {
          return c.json({ error: 'Forbidden: you do not own this project' }, 403);
        }
      } else if (!session.projectIds.includes(projectId)) {
        return c.json({ error: 'Forbidden: project not found or not owned by you' }, 403);
      }
    }

    c.set('session', session);
    await next();
  };
}
