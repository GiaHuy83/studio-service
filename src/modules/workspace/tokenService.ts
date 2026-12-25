import crypto from 'node:crypto';
import type { CacheClient } from '../../cache/redis.js';
import type { Env } from '../../config/env.js';
import type { StudioStore } from '../../db/store.js';
import type { McpScope, McpTokenRecord } from '../../db/types.js';

export interface GeneratedMcpToken {
  record: McpTokenRecord;
  plaintextToken: string; // Shown ONCE on creation
  snippets: {
    cursor: Record<string, unknown>;
    claudeCode: Record<string, unknown>;
    windsurf: Record<string, unknown>;
  };
}

export class TokenService {
  constructor(
    private readonly store: StudioStore,
    private readonly cache: CacheClient,
    private readonly env: Env,
  ) {}

  hashToken(plaintext: string): string {
    return crypto
      .createHmac('sha256', this.env.TOKEN_HASH_PEPPER)
      .update(plaintext)
      .digest('hex');
  }

  async createToken(
    projectId: string,
    actor: string,
    name = 'Default MCP Token',
    scopes: McpScope[] = ['read', 'write', 'seed'],
  ): Promise<GeneratedMcpToken> {
    const raw = crypto.randomBytes(24).toString('hex');
    const plaintextToken = `mcp_live_${raw}`;
    const tokenPrefix = `mcp_live_${raw.slice(0, 6)}`;
    const tokenHash = this.hashToken(plaintextToken);

    const record = await this.store.createMcpToken({
      projectId,
      name,
      tokenPrefix,
      tokenHash,
      scopes,
      expiresAt: null,
    });

    await this.store.appendAuditLog({
      project_id: projectId,
      actor,
      action: 'mcp_token.created',
      details: { token_id: record.id, prefix: tokenPrefix, scopes },
    });

    return {
      record,
      plaintextToken,
      snippets: this.buildIdeSnippets(projectId, plaintextToken),
    };
  }

  async verifyBearerToken(
    plaintext: string,
    expectedProjectId: string,
  ): Promise<{ valid: true; token: McpTokenRecord } | { valid: false; status: 401 | 403; reason: string }> {
    if (!plaintext || !plaintext.startsWith('mcp_live_')) {
      return { valid: false, status: 401, reason: 'Invalid or missing MCP bearer token' };
    }
    const candidateHash = this.hashToken(plaintext);
    const cacheKey = `mcp_tok:${candidateHash}`;
    let record: McpTokenRecord | null = null;
    const cachedJson = await this.cache.get(cacheKey);
    if (cachedJson) {
      try {
        record = JSON.parse(cachedJson) as McpTokenRecord;
      } catch {
        record = null;
      }
    }
    if (!record) {
      record = await this.store.findMcpTokenByHash(candidateHash);
      if (record && !record.revoked_at) {
        await this.cache.set(cacheKey, JSON.stringify(record), 30);
      }
    }
    if (!record) {
      return { valid: false, status: 401, reason: 'Unknown MCP token' };
    }

    // Timing-safe hash comparison
    const a = Buffer.from(record.token_hash, 'utf8');
    const b = Buffer.from(candidateHash, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return { valid: false, status: 401, reason: 'Invalid MCP token' };
    }
    if (record.revoked_at || (await this.cache.get(`mcp_revoked:${record.id}`))) {
      return { valid: false, status: 401, reason: 'MCP token has been revoked' };
    }
    if (record.expires_at && new Date(record.expires_at).getTime() <= Date.now()) {
      return { valid: false, status: 401, reason: 'MCP token has expired' };
    }
    if (record.project_id !== expectedProjectId) {
      return { valid: false, status: 403, reason: 'MCP token does not match target projectId' };
    }

    // Throttled last_used_at update (max once per 60s via Redis/cache to save DB writes)
    const throttleKey = `token_touch:${record.id}`;
    const touched = await this.cache.get(throttleKey);
    if (!touched) {
      await this.cache.set(throttleKey, '1', 60);
      this.store.touchMcpTokenLastUsed(record.id).catch(() => undefined);
    }

    return { valid: true, token: record };
  }

  async revokeToken(projectId: string, tokenId: string, actor: string): Promise<boolean> {
    const ok = await this.store.revokeMcpToken(projectId, tokenId);
    if (ok) {
      await this.cache.set(`mcp_revoked:${tokenId}`, '1', 120);
      await this.store.appendAuditLog({
        project_id: projectId,
        actor,
        action: 'mcp_token.revoked',
        details: { token_id: tokenId },
      });
    }
    return ok;
  }

  buildIdeSnippets(projectId: string, tokenPlaceholder = '<YOUR_MCP_TOKEN>') {
    const endpoint = `${this.env.PUBLIC_STUDIO_URL}/mcp/${projectId}`;
    return {
      cursor: {
        mcpServers: {
          [`studio-${projectId.slice(0, 8)}`]: {
            url: endpoint,
            headers: {
              Authorization: `Bearer ${tokenPlaceholder}`,
            },
          },
        },
      },
      claudeCode: {
        mcpServers: {
          [`studio-${projectId.slice(0, 8)}`]: {
            type: 'http',
            url: endpoint,
            headers: {
              Authorization: `Bearer ${tokenPlaceholder}`,
            },
          },
        },
      },
      windsurf: {
        mcpServers: {
          [`studio-${projectId.slice(0, 8)}`]: {
            serverUrl: endpoint,
            headers: {
              Authorization: `Bearer ${tokenPlaceholder}`,
            },
          },
        },
      },
    };
  }
}
