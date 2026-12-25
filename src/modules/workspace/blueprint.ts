import type { ModuleManifestSummary } from '../../clients/apiGatewayClient.js';

export type AuthLoginMethod = 'email_password' | 'google' | 'github' | 'facebook';
export type PaymentProviderOption = 'payos' | 'vnpay' | 'stripe';
export type NotificationChannelOption = 'email_resend' | 'smtp' | 'discord' | 'telegram';
export type FileProviderOption = 'r2' | 'supabase';
export type RagModelOption = 'gemini' | 'openai' | 'claude';

export interface ModuleBlueprint {
  auth: {
    enabled: boolean;
    login_methods: AuthLoginMethod[];
    include_admin_console: boolean;
  };
  payment: {
    enabled: boolean;
    providers: PaymentProviderOption[];
    include_admin_portal: boolean;
  };
  notification: {
    enabled: boolean;
    channels: NotificationChannelOption[];
    include_admin_portal: boolean;
  };
  file: {
    enabled: boolean;
    provider: FileProviderOption;
  };
  chatbot: {
    enabled: boolean;
    llm_providers: RagModelOption[];
    enable_doc_upload: boolean;
  };
  search: {
    enabled: boolean;
    engine: 'meilisearch_postgres_fallback';
  };
  geo: {
    enabled: boolean;
    enable_shipping_fee: boolean;
  };
}

export const DEFAULT_MODULE_BLUEPRINT: ModuleBlueprint = {
  auth: {
    enabled: true,
    login_methods: ['email_password', 'google', 'github'],
    include_admin_console: true,
  },
  payment: {
    enabled: true,
    providers: ['payos'],
    include_admin_portal: true,
  },
  notification: {
    enabled: true,
    channels: ['email_resend', 'discord'],
    include_admin_portal: true,
  },
  file: {
    enabled: true,
    provider: 'r2',
  },
  chatbot: {
    enabled: false,
    llm_providers: ['gemini'],
    enable_doc_upload: true,
  },
  search: {
    enabled: false,
    engine: 'meilisearch_postgres_fallback',
  },
  geo: {
    enabled: false,
    enable_shipping_fee: true,
  },
};

export function normalizeBlueprint(raw?: Partial<ModuleBlueprint> | Record<string, unknown> | null): ModuleBlueprint {
  const r = (raw ?? {}) as Partial<ModuleBlueprint>;
  return {
    auth: {
      enabled: r.auth?.enabled ?? DEFAULT_MODULE_BLUEPRINT.auth.enabled,
      login_methods:
        Array.isArray(r.auth?.login_methods) && r.auth.login_methods.length > 0
          ? r.auth.login_methods
          : DEFAULT_MODULE_BLUEPRINT.auth.login_methods,
      include_admin_console: r.auth?.include_admin_console ?? true,
    },
    payment: {
      enabled: r.payment?.enabled ?? DEFAULT_MODULE_BLUEPRINT.payment.enabled,
      providers:
        Array.isArray(r.payment?.providers) && r.payment.providers.length > 0
          ? r.payment.providers
          : DEFAULT_MODULE_BLUEPRINT.payment.providers,
      include_admin_portal: r.payment?.include_admin_portal ?? true,
    },
    notification: {
      enabled: r.notification?.enabled ?? DEFAULT_MODULE_BLUEPRINT.notification.enabled,
      channels:
        Array.isArray(r.notification?.channels) && r.notification.channels.length > 0
          ? r.notification.channels
          : DEFAULT_MODULE_BLUEPRINT.notification.channels,
      include_admin_portal: r.notification?.include_admin_portal ?? true,
    },
    file: {
      enabled: r.file?.enabled ?? DEFAULT_MODULE_BLUEPRINT.file.enabled,
      provider: r.file?.provider ?? DEFAULT_MODULE_BLUEPRINT.file.provider,
    },
    chatbot: {
      enabled: r.chatbot?.enabled ?? DEFAULT_MODULE_BLUEPRINT.chatbot.enabled,
      llm_providers:
        Array.isArray(r.chatbot?.llm_providers) && r.chatbot.llm_providers.length > 0
          ? r.chatbot.llm_providers
          : DEFAULT_MODULE_BLUEPRINT.chatbot.llm_providers,
      enable_doc_upload: r.chatbot?.enable_doc_upload ?? true,
    },
    search: {
      enabled: r.search?.enabled ?? DEFAULT_MODULE_BLUEPRINT.search.enabled,
      engine: 'meilisearch_postgres_fallback',
    },
    geo: {
      enabled: r.geo?.enabled ?? DEFAULT_MODULE_BLUEPRINT.geo.enabled,
      enable_shipping_fee: r.geo?.enable_shipping_fee ?? true,
    },
  };
}

/** Converts a user's ModuleBlueprint into enabled ModuleManifestSummary items for MCP & Export. */
export function blueprintToEnabledModules(bp: ModuleBlueprint): ModuleManifestSummary[] {
  const out: ModuleManifestSummary[] = [];
  if (bp.auth.enabled) {
    out.push({
      name: 'auth',
      enabled: true,
      basePath: '/api/auth',
      summary: `Aegis Auth OIDC (${bp.auth.login_methods.join(', ')}) + Admin Console`,
      endpoints: [
        'GET /api/auth/auth?connector_id=google|github',
        'POST /api/auth/token (grant_type=password|authorization_code)',
        'GET /api/auth/userinfo',
        'GET /api/auth/console (Admin Portal to configure OAuth Client ID/Secret)',
      ],
    });
  }
  if (bp.payment.enabled) {
    out.push({
      name: 'payment',
      enabled: true,
      provider: bp.payment.providers.join(','),
      basePath: '/api/payments',
      summary: `Payment Gateway (${bp.payment.providers.join(', ')}) + Key/Transaction Portal`,
      endpoints: [
        'POST /api/payments/api/v1/payments (Idempotency-Key)',
        'GET /api/payments/api/v1/payments/{id}',
        'POST /api/payments/api/v1/webhooks/{provider}',
      ],
    });
  }
  if (bp.notification.enabled) {
    out.push({
      name: 'notification',
      enabled: true,
      provider: bp.notification.channels.join(','),
      basePath: '/api/notifications',
      summary: `Notification Service (${bp.notification.channels.join(', ')}) + Admin Portal`,
      endpoints: [
        'POST /api/notifications/api/v1/notifications',
        'POST /api/notifications/api/v1/notifications/batch',
      ],
    });
  }
  if (bp.file.enabled) {
    out.push({
      name: 'file',
      enabled: true,
      provider: bp.file.provider,
      basePath: '/api/files',
      summary: `Multi-Cloud File Service (${bp.file.provider})`,
      endpoints: [
        'POST /api/files/api/v1/files/presign-upload',
        'POST /api/files/api/v1/files/{id}/confirm',
        'GET /api/files/api/v1/files/{id}/url',
      ],
    });
  }
  if (bp.chatbot.enabled) {
    out.push({
      name: 'chatbot',
      enabled: true,
      provider: bp.chatbot.llm_providers.join(','),
      basePath: '/api/chat',
      summary: `AI RAG Chatbot (${bp.chatbot.llm_providers.join(', ')}) + Doc Ingestion + RBAC`,
      endpoints: [
        'POST /api/chat/api/v1/documents (ingest with allowed_roles)',
        'POST /api/chat/api/v1/documents/upload (PDF/Image OCR upload with allowed_roles)',
        'PATCH /api/chat/api/v1/documents/{id}/permissions (update document allowed_roles)',
        'POST /api/chat/api/v1/auth/scope-token (mint role-locked rscope_ token)',
        'POST /api/chat/api/v1/rag/query (RAG query with caller_roles & web_search_mode)',
      ],
    });
  }
  if (bp.search.enabled) {
    out.push({
      name: 'search',
      enabled: true,
      basePath: '/api/search',
      summary: 'Unified Search (Meilisearch + Postgres Fallback)',
      endpoints: ['GET /api/search?q=...&filter[field][op]=...&sort=...&page=1&limit=20'],
    });
  }
  if (bp.geo.enabled) {
    out.push({
      name: 'geo',
      enabled: true,
      basePath: '/api/geo',
      summary: 'OSRM Routing, Geocoding & Shipping Fee Calculator',
      endpoints: [
        'POST /api/geo/api/v1/geo/route',
        'POST /api/geo/api/v1/geo/shipping-fee',
        'GET /api/geo/api/v1/geo/geocode?q=...',
      ],
    });
  }
  return out;
}

export interface DesignSystemContract {
  style: string;
  palette: {
    background: string;
    surface: string;
    ink: string;
    muted_ink: string;
    accent: string;
    border: string;
  };
  typography: {
    font_family: string;
    heading_weight: number;
    border_radius: string;
  };
  strict_ui_copy_rules: {
    no_technical_jargon: boolean;
    forbidden_ui_words: string[];
    guidance: string;
  };
}

export const DEFAULT_DESIGN_SYSTEM: DesignSystemContract = {
  style: 'Clean Industry Minimalist (High-Contrast Editorial)',
  palette: {
    background: '#FFFFFF',
    surface: '#FAFAFA',
    ink: '#0A0A0B',
    muted_ink: '#525252',
    accent: '#E10613',
    border: '#E5E5E5',
  },
  typography: {
    font_family: 'Inter, system-ui, -apple-system, sans-serif',
    heading_weight: 800,
    border_radius: '0px',
  },
  strict_ui_copy_rules: {
    no_technical_jargon: true,
    forbidden_ui_words: [
      'MCP',
      'API',
      'OIDC',
      'PKCE',
      'JWT',
      'JSONB',
      'CRUD',
      'POST',
      'GET',
      'PATCH',
      'Webhook',
      'Sandbox',
      'Endpoint',
      'PayOS',
      'Resend',
      'SMTP',
      'Cloudflare R2',
      'Supabase',
      'Meilisearch',
      'OSRM',
      'RAG',
      'Vector',
    ],
    guidance:
      'NEVER display technical terms, backend provider names, HTTP verbs, or developer jargon anywhere in visible UI labels, headings, badges, or buttons. Use universal, friendly end-user copy (e.g. "Sign In", "Pay Now", "Send Email", "Upload Files", "AI Assistant", "Search", "Delivery Fee") so the app looks like a real consumer/SaaS product.',
  },
};

/** Generates structured instructions for AI Coding Agents & Export SETUP_CHECKLIST. */
export function buildAssemblyGuide(bp: ModuleBlueprint): {
  design_system: DesignSystemContract;
  required_pages: Array<{ page: string; purpose: string }>;
  agent_steps: string[];
  admin_consoles_after_export: Array<{ module: string; local_url: string; purpose: string }>;
} {
  const requiredPages: Array<{ page: string; purpose: string }> = [
    {
      page: 'Home / Landing Page',
      purpose:
        'Clean, modern hero section introducing the product with a clear value proposition, key highlights, and primary CTA buttons to explore the app or sign in.',
    },
  ];

  const steps: string[] = [
    'FOLLOW DESIGN SYSTEM STRICTLY: Use the exact colors in `design_system.palette` (#FFFFFF background, #FAFAFA surface, #0A0A0B text, #E10613 primary accent, #E5E5E5 borders) and keep the layout spacious, clean, and industry-standard.',
    'ZERO TECHNICAL JARGON ON UI: Never show words like MCP, API, CRUD, POST, PATCH, Sandbox, OIDC, Webhook, PayOS, R2, OSRM, RAG, or database names on buttons, badges, or headings. Write natural end-user copy.',
    'STRUCTURE AS A COMPLETE MULTI-VIEW PRODUCT: Always build a Home/Landing view, a Login modal/page, and dedicated interactive views so the user can test every enabled feature live.',
    'If the user wants different login methods or modules, ask them first and call `configure_project_modules`.',
  ];
  const consoles: Array<{ module: string; local_url: string; purpose: string }> = [];

  if (bp.auth.enabled) {
    requiredPages.push({
      page: 'Sign In / Account Modal or Page',
      purpose: `Render ONLY the user's selected login options [${bp.auth.login_methods.join(', ')}] with clean brand icons (Google, GitHub, Facebook) and/or Email & Password form.`,
    });
    steps.push(
      `AUTH ENABLED: Build a clean Sign In screen containing ONLY [${bp.auth.login_methods.join(', ')}]. Wire OAuth buttons to \`\${VITE_API_GATEWAY_URL}/api/auth/auth?connector_id=<provider>\` and Email/Password to \`POST \${VITE_API_GATEWAY_URL}/api/auth/token\`.`,
    );
    if (bp.auth.include_admin_console) {
      consoles.push({
        module: 'Auth Service',
        local_url: 'http://localhost:8080/api/auth/console',
        purpose: `Configure OAuth Client ID & Secret for [${bp.auth.login_methods.join(', ')}] and manage users/clients.`,
      });
    }
  }
  if (bp.payment.enabled) {
    requiredPages.push({
      page: 'Catalog / Checkout & Orders',
      purpose: 'Interactive product/service cards with a Checkout modal (QR payment + order confirmation) and an Orders history view.',
    });
    steps.push(
      `PAYMENT ENABLED: Build a Checkout modal supporting [${bp.payment.providers.join(', ')}] calling \`POST \${VITE_API_GATEWAY_URL}/api/payments/api/v1/payments\` with an \`Idempotency-Key\` header. Label providers cleanly (e.g. "Bank QR", "Card", "E-Wallet").`,
    );
    if (bp.payment.include_admin_portal) {
      consoles.push({
        module: 'Payment Gateway Portal',
        local_url: 'http://localhost:8080/api/payments/',
        purpose: `Enter provider keys (${bp.payment.providers.join(', ')}) and monitor live payment transactions & webhooks.`,
      });
    }
  }
  if (bp.notification.enabled) {
    requiredPages.push({
      page: 'Messages & Email Demo',
      purpose: `Interactive form where users can enter a recipient email/channel (${bp.notification.channels.join(', ')}), subject, and message, click "Send", and see a live delivery log + notification bell.`,
    });
    steps.push(
      `NOTIFICATION ENABLED: Include BOTH a Notification Bell and an interactive "Send Email / Message" demo view (${bp.notification.channels.join(', ')}) wired to \`POST \${VITE_API_GATEWAY_URL}/api/notifications/api/v1/notifications\`.`,
    );
    if (bp.notification.include_admin_portal) {
      consoles.push({
        module: 'Notification Portal',
        local_url: 'http://localhost:8080/api/notifications/',
        purpose: `Configure ${bp.notification.channels.join(', ')} credentials, templates, and view delivery logs.`,
      });
    }
  }
  if (bp.file.enabled) {
    requiredPages.push({
      page: 'Media & Files',
      purpose: 'Interactive drag/select file & image uploader with instant thumbnail gallery preview.',
    });
    steps.push(
      `FILE STORAGE ENABLED: Build a clean Media/File upload view calling \`POST \${VITE_API_GATEWAY_URL}/api/files/api/v1/files/presign-upload\` with instant preview.`,
    );
  }
  if (bp.chatbot.enabled) {
    requiredPages.push({
      page: 'AI Assistant',
      purpose: 'Floating or dedicated AI Assistant chat with document upload (.pdf/.png/.md/.txt), Access Permission selector (Who can ask), and optional Live Web toggle.',
    });
    steps.push(
      `AI ASSISTANT ENABLED: Include an interactive AI Assistant chat + document upload wired to \`/api/chat/api/v1/documents\`, \`/api/chat/api/v1/documents/upload\`, and \`/api/chat/api/v1/rag/query\`, with an optional "Include Web Results" toggle (\`web_search_mode\`).`,
      `CRITICAL DOCUMENT PERMISSION (RBAC) RULE: Whenever users upload or manage documents, provide a simple Access Permission picker (e.g. "Everyone", "Customers", "Staff", "Managers" — no technical jargon) wired to \`allowed_roles\` and \`PATCH /api/chat/api/v1/documents/{id}/permissions\`. When querying or browsing documents, ALWAYS inspect permissions and pass the user's \`caller_roles\` (or a backend-minted \`rscope_\` token from \`POST /api/chat/api/v1/auth/scope-token\`) so restricted documents are never exposed to unauthorized roles.`,
    );
    consoles.push({
      module: 'AI Assistant Service',
      local_url: 'http://localhost:8080/api/chat/',
      purpose: `Insert AI provider API keys (${bp.chatbot.llm_providers.join(', ')}), manage document permissions (allowed_roles), and configure RBAC role policies.`,
    });
  }
  if (bp.search.enabled) {
    steps.push(
      'SEARCH ENABLED: Add live keyword search, category filter, price range filter, and sort controls directly on the main listing view.',
    );
  }
  if (bp.geo.enabled) {
    requiredPages.push({
      page: 'Delivery & Shipping Estimator',
      purpose: 'Interactive address + package weight form that estimates distance, delivery time, and shipping fee.',
    });
    steps.push(
      `SHIPPING ENABLED: Add a Delivery Fee Estimator view calling \`POST \${VITE_API_GATEWAY_URL}/api/geo/api/v1/geo/shipping-fee\`.`,
    );
  }

  return {
    design_system: DEFAULT_DESIGN_SYSTEM,
    required_pages: requiredPages,
    agent_steps: steps,
    admin_consoles_after_export: consoles,
  };
}
