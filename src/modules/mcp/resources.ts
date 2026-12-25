import type { McpServer } from '@modelcontextprotocol/server';
import type { McpToolDeps } from './tools.js';

export function registerStudioMcpResources(server: McpServer, deps: McpToolDeps) {
  const { projectId, store, gatewayClient, env } = deps;

  server.registerResource(
    'project-manifest',
    `studio://project/${projectId}/manifest`,
    {
      description: 'Active Control Plane module manifest and non-sensitive tenant config.',
      mimeType: 'application/json',
    },
    async (uri) => {
      const manifest = await gatewayClient.controlPlane.getProjectManifest(projectId);
      return {
        contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(manifest, null, 2) }],
      };
    },
  );

  server.registerResource(
    'preview-errors',
    `studio://project/${projectId}/preview-errors`,
    {
      description: 'Recent unresolved bundler/runtime errors reported by the Sandpack browser preview.',
      mimeType: 'application/json',
    },
    async (uri) => {
      const errors = await store.listPreviewErrors(projectId, true);
      return {
        contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(errors, null, 2) }],
      };
    },
  );

  server.registerResource(
    'sdk-guide',
    `studio://project/${projectId}/sdk-guide`,
    {
      description: 'Copy-paste guide for calling Core Microservices via API Gateway and custom tables via Generic Sandbox CRUD.',
      mimeType: 'text/markdown',
    },
    async (uri) => {
      const guide = [
        `# Studio Prototype Integration Guide (Project ${projectId})`,
        '',
        '## 1. Environment Variables Available in Sandpack',
        '- `import.meta.env.VITE_API_GATEWAY_URL` — Single API Gateway base URL for Core Microservices',
        '- `import.meta.env.VITE_SANDBOX_TOKEN` — Scoped short-lived Publishable/Sandbox Token',
        '- `import.meta.env.VITE_SANDBOX_CRUD_URL` — Generic Sandbox CRUD base URL for custom business tables',
        '',
        '## 2. Calling Custom Business Collections',
        '```ts',
        `const res = await fetch(\`${env.PUBLIC_STUDIO_URL}/api/v1/sandbox/${projectId}/collections/products?page=1&limit=20&sort=-created_at\`, {`,
        '  headers: { Authorization: `Bearer ${import.meta.env.VITE_SANDBOX_TOKEN}` }',
        '});',
        'const { items, pagination } = await res.json();',
        '```',
        '',
        '## 3. Calling Core Services (Auth, Payment, File, Notification, AI Chatbot, Search, Geo)',
        'Always call through `import.meta.env.VITE_API_GATEWAY_URL` with `Authorization: Bearer ${import.meta.env.VITE_SANDBOX_TOKEN}`. NEVER hardcode `sk_live_...` keys.',
        '',
        '## 4. Document Permissions (RBAC) for AI Assistant / Knowledge Base',
        '- Always inspect document sensitivity and include an Access Permission selector (`allowed_roles`) when uploading or editing documents (`PATCH /api/chat/api/v1/documents/{id}/permissions`).',
        '- Always query `/api/chat/api/v1/rag/query` using the authenticated user role (`caller_roles` or a backend-minted `rscope_...` token from `/api/chat/api/v1/auth/scope-token`) so restricted documents are never leaked.',
      ].join('\n');
      return {
        contents: [{ uri: uri.href, mimeType: 'text/markdown', text: guide }],
      };
    },
  );
}
