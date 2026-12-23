import type { EntitySchema } from '../../db/types.js';
import { generateComposeBundle } from '../export/composeGenerator.js';
import { TypeScriptNodeGenerator } from '../export/generators/typescriptNode.js';
import { blueprintToEnabledModules, type ModuleBlueprint } from './blueprint.js';

export interface ScaffoldOptions {
  projectId?: string;
  projectSlug?: string;
  projectName?: string;
  schemas?: EntitySchema[];
}

const tsBackendGenerator = new TypeScriptNodeGenerator();

/**
 * Generates a full-stack workspace cleanly separated into:
 *   - `/frontend/...` (Interactive React Sandpack app + module config + API client)
 *   - `/backend/...`  (Hono + pg API routes, SQL schema migration, & enabled Core Service clients)
 *   - `/infra/...`    (Dynamic docker-compose.yml, gateway/Caddyfile, & .env.example)
 */
export function scaffoldWorkspaceFromBlueprint(
  bp: ModuleBlueprint,
  opts: ScaffoldOptions = {},
): Array<{ path: string; content: string }> {
  const modulesConfigTs = `export const MODULE_BLUEPRINT = ${JSON.stringify(bp, null, 2)} as const;
`;

  const appTsx = `import React, { useEffect, useState } from 'react';
import { STUDIO_ENV } from './studio-env';
import { MODULE_BLUEPRINT } from './config/modules';

interface Product {
  id: string;
  data: { name: string; sku: string; category: string; price: number; stock: number; featured?: boolean };
}
interface Order {
  id: string;
  data: { order_code: string; customer_name: string; customer_email: string; total_amount: number; status: string };
}
interface AlertItem {
  id: string;
  channel: string;
  title: string;
  detail: string;
  time: string;
}
interface MediaItem {
  id: string;
  name: string;
  sizeKb: number;
  previewUrl?: string;
}

const fmtVnd = (n: number) =>
  new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(n);

const GoogleSvg = () => (
  <svg width="16" height="16" viewBox="0 0 24 24">
    <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h6.44a5.5 5.5 0 0 1-2.39 3.61v3h3.87c2.26-2.08 3.57-5.15 3.57-8.64Z"/>
    <path fill="#34A853" d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.87-3c-1.07.72-2.44 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.95H1.28v3.09A12 12 0 0 0 12 24Z"/>
    <path fill="#FBBC05" d="M5.28 14.29A7.2 7.2 0 0 1 4.9 12c0-.79.14-1.56.38-2.29V6.62H1.28a12 12 0 0 0 0 10.76l4-3.09Z"/>
    <path fill="#EA4335" d="M12 4.76c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.28 6.62l4 3.09C6.23 6.87 8.88 4.76 12 4.76Z"/>
  </svg>
);

const GitHubSvg = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
    <path d="M12 .5C5.65.5.5 5.65.5 12a11.5 11.5 0 0 0 7.86 10.92c.58.11.79-.25.79-.56v-2.17c-3.2.7-3.88-1.36-3.88-1.36-.52-1.33-1.28-1.69-1.28-1.69-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.2 1.77 1.2 1.03 1.76 2.7 1.25 3.36.96.1-.75.4-1.25.73-1.54-2.56-.29-5.25-1.28-5.25-5.7 0-1.26.45-2.29 1.19-3.1-.12-.29-.52-1.47.11-3.06 0 0 .97-.31 3.17 1.18a10.95 10.95 0 0 1 5.78 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.77.11 3.06.74.81 1.19 1.84 1.19 3.1 0 4.43-2.69 5.41-5.26 5.69.41.36.78 1.06.78 2.14v3.17c0 .31.21.68.8.56A11.5 11.5 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z"/>
  </svg>
);

const FacebookSvg = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
    <path d="M24 12.07C24 5.41 18.63 0 12 0S0 5.4 0 12.07C0 18.1 4.39 23.1 10.13 24v-8.44H7.08v-3.49h3.04V9.41c0-3.02 1.8-4.7 4.54-4.7 1.31 0 2.68.24 2.68.24v2.97h-1.51c-1.49 0-1.95.93-1.95 1.89v2.26h3.32l-.53 3.49h-2.8V24C19.62 23.1 24 18.1 24 12.07Z"/>
  </svg>
);

const BellSvg = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
    <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/>
    <path d="M13.73 21a2 2 0 0 1-3.46 0"/>
  </svg>
);

export default function App() {
  const bp = MODULE_BLUEPRINT;
  const [tab, setTab] = useState<'home' | 'products' | 'orders' | 'messages' | 'shipping' | 'files'>('home');
  const [products, setProducts] = useState<Product[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [totalProducts, setTotalProducts] = useState(0);
  const [totalOrders, setTotalOrders] = useState(0);
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('ALL');
  const [priceRange, setPriceRange] = useState('ALL');
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState<{ title: string; subtitle?: string } | null>(null);

  // 03 Interactive Email & Message Composer
  const [msgChannel, setMsgChannel] = useState<string>(bp.notification.channels[0] || 'email_resend');
  const [msgRecipient, setMsgRecipient] = useState('customer@example.com');
  const [msgSubject, setMsgSubject] = useState('Welcome to Core Store');
  const [msgBody, setMsgBody] = useState('Your account is ready. Thank you for joining us!');

  // 01 Auth
  const [authOpen, setAuthOpen] = useState(false);
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPass, setLoginPass] = useState('');
  const [signedInUser, setSignedInUser] = useState<string | null>(null);

  // 02 Checkout Modal
  const [checkoutProduct, setCheckoutProduct] = useState<Product | null>(null);
  const [selectedPayProvider, setSelectedPayProvider] = useState<string>(bp.payment.providers[0] || 'payos');
  const [paying, setPaying] = useState(false);

  // 03 Notification Bell Center
  const [bellOpen, setBellOpen] = useState(false);
  const [alerts, setAlerts] = useState<AlertItem[]>([]);

  // 04 Media Gallery
  const [mediaFiles, setMediaFiles] = useState<MediaItem[]>([]);

  // 05 AI Assistant + Knowledge Docs
  const [chatOpen, setChatOpen] = useState(false);
  const [chatModel, setChatModel] = useState<string>(bp.chatbot.llm_providers[0] || 'gemini');
  const [chatInput, setChatInput] = useState('');
  const [docs, setDocs] = useState<Array<{ name: string; text: string }>>([]);
  const [chatMsgs, setChatMsgs] = useState<Array<{ role: 'ai' | 'user'; text: string }>>([
    { role: 'ai', text: 'Hi! Ask me about any product or attach a .txt/.md document to test knowledge search.' },
  ]);

  // 07 Shipping Calculator
  const [destAddress, setDestAddress] = useState('District 1, Ho Chi Minh City');
  const [weightKg, setWeightKg] = useState(1.5);
  const [shippingQuote, setShippingQuote] = useState<{ km: number; fee: number } | null>({ km: 6.4, fee: 28000 });

  const authHeaders = {
    'Content-Type': 'application/json',
    Authorization: \`Bearer \${STUDIO_ENV.VITE_SANDBOX_TOKEN}\`,
  };

  const pushAlert = (title: string, detail: string) => {
    setToast({ title, subtitle: detail });
    setTimeout(() => setToast(null), 3200);
    if (bp.notification.enabled) {
      const ch = bp.notification.channels[0] || 'email';
      setAlerts((prev) => [
        { id: String(Date.now() + Math.random()), channel: ch, title, detail, time: new Date().toLocaleTimeString() },
        ...prev,
      ]);
    }
  };

  const fetchProducts = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ sort: '-price', limit: '20' });
      if (q.trim()) params.set('q', q.trim());
      if (category !== 'ALL') params.set('filter[category][eq]', category);
      if (priceRange === 'UNDER_3M') params.set('filter[price][lt]', '3000000');
      if (priceRange === '3M_10M') params.set('filter[price][between]', '3000000,10000000');
      if (priceRange === 'OVER_10M') params.set('filter[price][gt]', '10000000');
      const res = await fetch(\`\${STUDIO_ENV.VITE_SANDBOX_CRUD_URL}/products?\${params.toString()}\`, { headers: authHeaders });
      const json = await res.json();
      setProducts(json.items || []);
      setTotalProducts(json.pagination?.total_items ?? 0);
    } catch {
      setProducts([]);
    } finally {
      setLoading(false);
    }
  };

  const fetchOrders = async () => {
    try {
      const res = await fetch(\`\${STUDIO_ENV.VITE_SANDBOX_CRUD_URL}/orders?sort=-total_amount&limit=20\`, { headers: authHeaders });
      const json = await res.json();
      setOrders(json.items || []);
      setTotalOrders(json.pagination?.total_items ?? 0);
    } catch {
      setOrders([]);
    }
  };

  useEffect(() => { fetchProducts(); }, [q, category, priceRange]);
  useEffect(() => { fetchOrders(); }, []);

  const submitCheckout = async (status: 'PENDING' | 'PAID') => {
    if (!checkoutProduct) return;
    setPaying(true);
    try {
      const code = \`ORD-\${Math.floor(1000 + Math.random() * 9000)}\`;
      const res = await fetch(\`\${STUDIO_ENV.VITE_SANDBOX_CRUD_URL}/orders\`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          order_code: code,
          customer_name: signedInUser || 'Guest Customer',
          customer_email: signedInUser || 'guest@store.app',
          total_amount: checkoutProduct.data.price,
          status,
        }),
      });
      if (res.ok) {
        pushAlert(
          status === 'PAID' ? \`Payment succeeded (\${code})\` : \`Order \${code} created\`,
          \`\${checkoutProduct.data.name} · \${selectedPayProvider.toUpperCase()}\`,
        );
        setCheckoutProduct(null);
        fetchOrders();
      }
    } finally {
      setPaying(false);
    }
  };

  const markOrderPaid = async (o: Order) => {
    const res = await fetch(\`\${STUDIO_ENV.VITE_SANDBOX_CRUD_URL}/orders/\${o.id}\`, {
      method: 'PATCH',
      headers: authHeaders,
      body: JSON.stringify({ status: 'PAID' }),
    });
    if (res.ok) {
      pushAlert('Payment confirmed', \`\${o.data.order_code} marked as Paid\`);
      fetchOrders();
    }
  };

  const handleUploadMedia = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const isImage = file.type.startsWith('image/');
    const item: MediaItem = {
      id: String(Date.now()),
      name: file.name,
      sizeKb: Math.max(1, Math.round(file.size / 1024)),
      previewUrl: isImage ? URL.createObjectURL(file) : undefined,
    };
    setMediaFiles((prev) => [item, ...prev]);
    pushAlert('File uploaded', \`\${file.name} (\${item.sizeKb} KB)\`);
  };

  const handleUploadKnowledgeDoc = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setDocs((prev) => [...prev, { name: file.name, text }]);
    setChatMsgs((prev) => [...prev, { role: 'ai', text: \`Indexed "\${file.name}" (\${text.length} chars). Ask me anything from this document!\` }]);
  };

  const sendChat = (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatInput.trim()) return;
    const prompt = chatInput.trim();
    const words = prompt.toLowerCase().split(/\\s+/).filter((w) => w.length > 2);
    let reply = \`Found \${totalProducts} products in store matching your query.\`;
    for (const d of docs) {
      const hitLine = d.text.split(/\\r?\\n/).find((line) => words.some((w) => line.toLowerCase().includes(w)));
      if (hitLine) {
        reply = \`From "\${d.name}": "\${hitLine.trim().slice(0, 140)}"\`;
        break;
      }
    }
    const prodHit = products.find((p) => words.some((w) => p.data.name.toLowerCase().includes(w)));
    if (prodHit && docs.length === 0) {
      reply = \`\${prodHit.data.name} is \${fmtVnd(prodHit.data.price)} (\${prodHit.data.stock} in stock).\`;
    }
    setChatMsgs((prev) => [...prev, { role: 'user', text: prompt }, { role: 'ai', text: reply }]);
    setChatInput('');
  };

  const totalRevenue = orders.reduce((acc, o) => acc + (Number(o.data.total_amount) || 0), 0);

  return (
    <div className="cs-root" style={{ fontFamily: 'Inter, system-ui, sans-serif', background: '#fff', color: '#0a0a0b', minHeight: '100vh', position: 'relative' }}>
      <style>{\`
        * { box-sizing: border-box; }
        .cs-header { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 10px; padding: 12px 20px; border-bottom: 1px solid #ececec; }
        .cs-nav { display: flex; align-items: center; gap: 4px; overflow-x: auto; max-width: 100%; scrollbar-width: none; }
        .cs-nav::-webkit-scrollbar { display: none; }
        .cs-kpi { display: grid; grid-template-columns: repeat(3, 1fr); border-bottom: 1px solid #ececec; }
        .cs-kpi-cell { padding: 14px 20px; border-right: 1px solid #ececec; min-width: 0; }
        .cs-kpi-cell:last-child { border-right: none; }
        .cs-main { padding: 20px; }
        .cs-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); gap: 14px; }
        .cs-order-row { display: flex; justify-content: space-between; align-items: center; padding: 14px 16px; border-bottom: 1px solid #ececec; gap: 10px; }
        .cs-chat-box { width: 320px; max-width: calc(100vw - 24px); }
        @media (max-width: 540px) {
          .cs-header { padding: 10px 12px; gap: 8px; }
          .cs-kpi-cell { padding: 10px 10px; }
          .cs-kpi-val { font-size: 15px !important; }
          .cs-main { padding: 12px; }
          .cs-grid { grid-template-columns: 1fr; gap: 10px; }
          .cs-order-row { flex-direction: column; align-items: flex-start; padding: 12px; }
        }
      \`}</style>
      {/* Clean Navigation Header */}
      <header className="cs-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ background: '#E10613', color: '#fff', width: 22, height: 22, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontWeight: 900, fontSize: 11 }}>C</span>
          <strong style={{ fontSize: 14, letterSpacing: '-0.02em' }}>Core Store</strong>
        </div>

        <nav className="cs-nav">
          <button onClick={() => setTab('home')} style={{ padding: '6px 12px', fontSize: 12, fontWeight: 600, border: 'none', borderBottom: tab === 'home' ? '2px solid #E10613' : '2px solid transparent', background: 'transparent', color: tab === 'home' ? '#0a0a0b' : '#737373', cursor: 'pointer' }}>
            Home
          </button>
          <button onClick={() => setTab('products')} style={{ padding: '6px 12px', fontSize: 12, fontWeight: 600, border: 'none', borderBottom: tab === 'products' ? '2px solid #E10613' : '2px solid transparent', background: 'transparent', color: tab === 'products' ? '#0a0a0b' : '#737373', cursor: 'pointer' }}>
            Catalog ({totalProducts})
          </button>
          <button onClick={() => setTab('orders')} style={{ padding: '6px 12px', fontSize: 12, fontWeight: 600, border: 'none', borderBottom: tab === 'orders' ? '2px solid #E10613' : '2px solid transparent', background: 'transparent', color: tab === 'orders' ? '#0a0a0b' : '#737373', cursor: 'pointer' }}>
            Orders ({totalOrders})
          </button>
          {bp.notification.enabled && (
            <button onClick={() => setTab('messages')} style={{ padding: '6px 12px', fontSize: 12, fontWeight: 600, border: 'none', borderBottom: tab === 'messages' ? '2px solid #E10613' : '2px solid transparent', background: 'transparent', color: tab === 'messages' ? '#0a0a0b' : '#737373', cursor: 'pointer' }}>
              Messages
            </button>
          )}
          {bp.file.enabled && (
            <button onClick={() => setTab('files')} style={{ padding: '6px 12px', fontSize: 12, fontWeight: 600, border: 'none', borderBottom: tab === 'files' ? '2px solid #E10613' : '2px solid transparent', background: 'transparent', color: tab === 'files' ? '#0a0a0b' : '#737373', cursor: 'pointer' }}>
              Media ({mediaFiles.length})
            </button>
          )}
          {bp.geo.enabled && (
            <button onClick={() => setTab('shipping')} style={{ padding: '6px 12px', fontSize: 12, fontWeight: 600, border: 'none', borderBottom: tab === 'shipping' ? '2px solid #E10613' : '2px solid transparent', background: 'transparent', color: tab === 'shipping' ? '#0a0a0b' : '#737373', cursor: 'pointer' }}>
              Shipping
            </button>
          )}
          {bp.notification.enabled && (
            <div style={{ position: 'relative' }}>
              <button onClick={() => setBellOpen((o) => !o)} title="Notifications" style={{ position: 'relative', padding: '7px 9px', border: '1px solid #e5e5e5', background: '#fff', color: '#0a0a0b', cursor: 'pointer', display: 'inline-flex', alignItems: 'center' }}>
                <BellSvg />
                {alerts.length > 0 && (
                  <span style={{ position: 'absolute', top: -5, right: -5, background: '#E10613', color: '#fff', fontSize: 9, fontWeight: 800, padding: '1px 5px', borderRadius: 99 }}>
                    {alerts.length}
                  </span>
                )}
              </button>
              {bellOpen && (
                <div style={{ position: 'absolute', right: 0, top: 38, width: 280, background: '#fff', border: '1px solid #e5e5e5', boxShadow: '0 16px 40px rgba(0,0,0,0.14)', zIndex: 55 }}>
                  <div style={{ padding: '10px 12px', borderBottom: '1px solid #ececec', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12, fontWeight: 700 }}>
                    <span>Notifications</span>
                    <button onClick={() => setAlerts([])} style={{ background: 'none', border: 'none', fontSize: 11, color: '#737373', cursor: 'pointer' }}>Clear</button>
                  </div>
                  <div style={{ maxHeight: 220, overflowY: 'auto' }}>
                    {alerts.length === 0 ? (
                      <div style={{ padding: 14, fontSize: 12, color: '#737373' }}>No notifications yet. Place an order or sign in to test alerts.</div>
                    ) : (
                      alerts.map((a) => (
                        <div key={a.id} style={{ padding: '10px 12px', borderBottom: '1px solid #f5f5f5', fontSize: 12 }}>
                          <div style={{ fontWeight: 700 }}>{a.title}</div>
                          <div style={{ color: '#525252', fontSize: 11, marginTop: 2 }}>{a.detail}</div>
                          <div style={{ color: '#a3a3a3', fontSize: 10, marginTop: 3 }}>{a.time}</div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
          {bp.auth.enabled && (
            <button
              onClick={() => setAuthOpen(true)}
              style={{ marginLeft: 4, padding: '7px 14px', fontSize: 12, fontWeight: 600, border: 'none', background: '#0a0a0b', color: '#fff', cursor: 'pointer' }}
            >
              {signedInUser ? signedInUser : 'Sign In'}
            </button>
          )}
        </nav>
      </header>

      {/* Clean KPI Overview */}
      <div className="cs-kpi">
        <div className="cs-kpi-cell">
          <div style={{ fontSize: 11, color: '#737373', fontWeight: 500 }}>Products</div>
          <div className="cs-kpi-val" style={{ fontSize: 20, fontWeight: 800, marginTop: 2 }}>{totalProducts}</div>
        </div>
        <div className="cs-kpi-cell">
          <div style={{ fontSize: 11, color: '#737373', fontWeight: 500 }}>Orders</div>
          <div className="cs-kpi-val" style={{ fontSize: 20, fontWeight: 800, marginTop: 2 }}>{totalOrders}</div>
        </div>
        <div className="cs-kpi-cell">
          <div style={{ fontSize: 11, color: '#737373', fontWeight: 500 }}>Revenue</div>
          <div className="cs-kpi-val" style={{ fontSize: 18, fontWeight: 800, marginTop: 2, color: '#E10613', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{fmtVnd(totalRevenue)}</div>
        </div>
      </div>

      {/* Main Content */}
      <main className="cs-main">
        {tab === 'home' && (
          <div style={{ maxWidth: 820, margin: '8px auto 0' }}>
            <div style={{ border: '1px solid #ececec', borderTop: '3px solid #E10613', padding: '32px 28px', background: '#fff' }}>
              <div style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.16em', color: '#E10613' }}>
                Modern Commerce Experience
              </div>
              <h1 style={{ fontSize: 34, fontWeight: 800, letterSpacing: '-0.03em', lineHeight: 1.1, margin: '12px 0 12px' }}>
                Everything your customers need, in one clean workspace.
              </h1>
              <p style={{ fontSize: 14, color: '#525252', lineHeight: 1.6, maxWidth: 560, margin: '0 0 22px' }}>
                Browse curated products, check out seamlessly, send instant customer emails and alerts, manage files, and estimate delivery fees right from this live storefront.
              </p>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                <button
                  onClick={() => setTab('products')}
                  style={{ padding: '11px 20px', background: '#E10613', color: '#fff', border: 'none', fontSize: 12, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', cursor: 'pointer' }}
                >
                  Explore Catalog
                </button>
                {bp.auth.enabled && (
                  <button
                    onClick={() => setAuthOpen(true)}
                    style={{ padding: '11px 20px', background: '#0a0a0b', color: '#fff', border: 'none', fontSize: 12, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', cursor: 'pointer' }}
                  >
                    {signedInUser ? \`Signed in as \${signedInUser}\` : 'Sign In'}
                  </button>
                )}
                {bp.notification.enabled && (
                  <button
                    onClick={() => setTab('messages')}
                    style={{ padding: '11px 18px', background: '#fff', color: '#0a0a0b', border: '1px solid #d4d4d4', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
                  >
                    Try Email & Alerts
                  </button>
                )}
              </div>
            </div>

            <div className="cs-grid" style={{ marginTop: 18 }}>
              <div onClick={() => setTab('products')} style={{ border: '1px solid #e5e5e5', padding: 18, cursor: 'pointer', background: '#fafafa' }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: '#E10613' }}>01</div>
                <div style={{ fontSize: 14, fontWeight: 700, marginTop: 6 }}>Storefront & Checkout</div>
                <div style={{ fontSize: 12, color: '#525252', marginTop: 4 }}>Search products, place an order, and preview instant QR payment.</div>
              </div>
              {bp.notification.enabled && (
                <div onClick={() => setTab('messages')} style={{ border: '1px solid #e5e5e5', padding: 18, cursor: 'pointer', background: '#fafafa' }}>
                  <div style={{ fontSize: 11, fontWeight: 700, color: '#E10613' }}>02</div>
                  <div style={{ fontSize: 14, fontWeight: 700, marginTop: 6 }}>Email & Instant Alerts</div>
                  <div style={{ fontSize: 12, color: '#525252', marginTop: 4 }}>Send test emails or team alerts and inspect delivery logs live.</div>
                </div>
              )}
              {bp.file.enabled && (
                <div onClick={() => setTab('files')} style={{ border: '1px solid #e5e5e5', padding: 18, cursor: 'pointer', background: '#fafafa' }}>
                  <div style={{ fontSize: 11, fontWeight: 700, color: '#E10613' }}>03</div>
                  <div style={{ fontSize: 14, fontWeight: 700, marginTop: 6 }}>Media & Documents</div>
                  <div style={{ fontSize: 12, color: '#525252', marginTop: 4 }}>Upload product images or files with immediate gallery preview.</div>
                </div>
              )}
            </div>
          </div>
        )}

        {tab === 'messages' && bp.notification.enabled && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 18, maxWidth: 820 }}>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!msgRecipient.trim() || !msgSubject.trim()) return;
                const label =
                  msgChannel === 'email_resend' || msgChannel === 'smtp'
                    ? 'Email'
                    : msgChannel === 'discord'
                      ? 'Team Chat'
                      : 'Telegram';
                pushAlert(\`\${label} sent to \${msgRecipient.trim()}\`, \`\${msgSubject.trim()} — \${msgBody.trim().slice(0, 70)}\`);
              }}
              style={{ border: '1px solid #e5e5e5', padding: 20, background: '#fff' }}
            >
              <h3 style={{ margin: '0 0 4px', fontSize: 16, fontWeight: 800 }}>Send Email or Message</h3>
              <p style={{ margin: '0 0 16px', fontSize: 12, color: '#525252' }}>
                Test how customer emails and team notifications are delivered.
              </p>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 14 }}>
                {bp.notification.channels.map((ch) => {
                  const label = ch === 'email_resend' ? 'Email' : ch === 'smtp' ? 'Backup Email' : ch === 'discord' ? 'Team Chat' : 'Telegram';
                  return (
                    <button
                      key={ch}
                      type="button"
                      onClick={() => setMsgChannel(ch)}
                      style={{
                        padding: '6px 12px',
                        fontSize: 12,
                        fontWeight: 600,
                        cursor: 'pointer',
                        border: '1px solid',
                        borderColor: msgChannel === ch ? '#0a0a0b' : '#d4d4d4',
                        background: msgChannel === ch ? '#0a0a0b' : '#fff',
                        color: msgChannel === ch ? '#fff' : '#0a0a0b',
                      }}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>

              <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 10 }}>
                Recipient
                <input
                  required
                  value={msgRecipient}
                  onChange={(e) => setMsgRecipient(e.target.value)}
                  placeholder="customer@example.com"
                  style={{ display: 'block', width: '100%', marginTop: 4, padding: '8px 10px', fontSize: 13, border: '1px solid #d4d4d4' }}
                />
              </label>

              <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 10 }}>
                Subject
                <input
                  required
                  value={msgSubject}
                  onChange={(e) => setMsgSubject(e.target.value)}
                  style={{ display: 'block', width: '100%', marginTop: 4, padding: '8px 10px', fontSize: 13, border: '1px solid #d4d4d4' }}
                />
              </label>

              <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 14 }}>
                Message
                <textarea
                  rows={3}
                  value={msgBody}
                  onChange={(e) => setMsgBody(e.target.value)}
                  style={{ display: 'block', width: '100%', marginTop: 4, padding: '8px 10px', fontSize: 13, border: '1px solid #d4d4d4', fontFamily: 'inherit' }}
                />
              </label>

              <button
                type="submit"
                style={{ width: '100%', padding: '10px 14px', background: '#E10613', color: '#fff', border: 'none', fontSize: 12, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', cursor: 'pointer' }}
              >
                Send Message
              </button>
            </form>

            <div style={{ border: '1px solid #e5e5e5', padding: 20, background: '#fafafa' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                <strong style={{ fontSize: 14 }}>Sent History ({alerts.length})</strong>
                {alerts.length > 0 && (
                  <button onClick={() => setAlerts([])} style={{ background: 'none', border: 'none', fontSize: 11, color: '#737373', cursor: 'pointer' }}>
                    Clear
                  </button>
                )}
              </div>
              {alerts.length === 0 ? (
                <p style={{ fontSize: 12, color: '#737373', margin: 0 }}>
                  Send a test email or alert on the left to see delivery confirmation appear here immediately.
                </p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {alerts.map((a) => (
                    <div key={a.id} style={{ border: '1px solid #e5e5e5', borderLeft: '3px solid #E10613', background: '#fff', padding: 10 }}>
                      <div style={{ fontSize: 12, fontWeight: 700 }}>{a.title}</div>
                      <div style={{ fontSize: 11, color: '#525252', marginTop: 2 }}>{a.detail}</div>
                      <div style={{ fontSize: 10, color: '#a3a3a3', marginTop: 4 }}>Delivered · {a.time}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {tab === 'products' && (
          <>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginBottom: 20 }}>
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search products..."
                style={{ flex: 1, minWidth: 180, padding: '9px 12px', fontSize: 13, border: '1px solid #d4d4d4', outline: 'none' }}
              />
              <select value={category} onChange={(e) => setCategory(e.target.value)} style={{ padding: '9px 12px', fontSize: 13, border: '1px solid #d4d4d4', background: '#fff' }}>
                <option value="ALL">All Categories</option>
                <option value="Hardware">Hardware</option>
                <option value="Accessories">Accessories</option>
                <option value="Workspace">Workspace</option>
              </select>
              {bp.search.enabled && (
                <select value={priceRange} onChange={(e) => setPriceRange(e.target.value)} style={{ padding: '9px 12px', fontSize: 13, border: '1px solid #0a0a0b', background: '#fff' }}>
                  <option value="ALL">Any Price</option>
                  <option value="UNDER_3M">Under 3M ₫</option>
                  <option value="3M_10M">3M – 10M ₫</option>
                  <option value="OVER_10M">Over 10M ₫</option>
                </select>
              )}
            </div>

            {loading ? (
              <p style={{ fontSize: 13, color: '#737373' }}>Loading catalog...</p>
            ) : (
              <div className="cs-grid">
                {products.map((p) => (
                  <div key={p.id} style={{ border: '1px solid #e5e5e5', padding: 16, display: 'flex', flexDirection: 'column', justifyContent: 'space-between', background: '#fff' }}>
                    <div>
                      <div style={{ fontSize: 11, color: '#737373', fontWeight: 600 }}>{p.data.category}</div>
                      <h3 style={{ fontSize: 14, fontWeight: 700, margin: '6px 0 6px', lineHeight: 1.35 }}>{p.data.name}</h3>
                      <div style={{ fontSize: 16, fontWeight: 800 }}>{fmtVnd(p.data.price)}</div>
                    </div>
                    <button
                      onClick={() => setCheckoutProduct(p)}
                      style={{ marginTop: 14, width: '100%', padding: '9px 12px', background: '#E10613', color: '#fff', border: 'none', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
                    >
                      Buy Now
                    </button>
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        {tab === 'orders' && (
          <div style={{ border: '1px solid #e5e5e5' }}>
            {orders.map((o) => (
              <div key={o.id} className="cs-order-row">
                <div>
                  <div style={{ fontSize: 13, fontWeight: 700 }}>{o.data.order_code}</div>
                  <div style={{ fontSize: 12, color: '#525252', marginTop: 2 }}>{o.data.customer_name} · {o.data.customer_email}</div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <strong style={{ fontSize: 13 }}>{fmtVnd(o.data.total_amount)}</strong>
                  <span style={{ fontSize: 11, fontWeight: 700, padding: '3px 8px', background: o.data.status === 'PAID' ? '#0a0a0b' : '#fef2f2', color: o.data.status === 'PAID' ? '#fff' : '#E10613' }}>
                    {o.data.status}
                  </span>
                  {o.data.status === 'PENDING' && (
                    <button onClick={() => markOrderPaid(o)} style={{ padding: '5px 10px', background: '#E10613', color: '#fff', border: 'none', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>
                      Confirm Paid
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {tab === 'files' && bp.file.enabled && (
          <div style={{ maxWidth: 640 }}>
            <div style={{ border: '1px dashed #a3a3a3', padding: 24, textAlign: 'center', background: '#fafafa' }}>
              <h3 style={{ margin: 0, fontSize: 15, fontWeight: 700 }}>Upload Images or Files</h3>
              <p style={{ fontSize: 12, color: '#525252', margin: '6px 0 14px' }}>Choose a file from your computer to preview it immediately.</p>
              <input type="file" onChange={handleUploadMedia} style={{ fontSize: 12 }} />
            </div>
            {mediaFiles.length > 0 && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 12, marginTop: 16 }}>
                {mediaFiles.map((f) => (
                  <div key={f.id} style={{ border: '1px solid #e5e5e5', padding: 10 }}>
                    {f.previewUrl ? (
                      <img src={f.previewUrl} alt={f.name} style={{ width: '100%', height: 90, objectFit: 'cover', marginBottom: 8 }} />
                    ) : (
                      <div style={{ height: 90, background: '#f5f5f5', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, color: '#737373', marginBottom: 8 }}>FILE</div>
                    )}
                    <div style={{ fontSize: 12, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{f.name}</div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 4, fontSize: 11, color: '#737373' }}>
                      <span>{f.sizeKb} KB</span>
                      <button onClick={() => setMediaFiles((prev) => prev.filter((x) => x.id !== f.id))} style={{ background: 'none', border: 'none', color: '#E10613', cursor: 'pointer', fontSize: 11 }}>Remove</button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === 'shipping' && bp.geo.enabled && (
          <div style={{ border: '1px solid #e5e5e5', padding: 24, maxWidth: 540 }}>
            <h3 style={{ margin: '0 0 12px', fontSize: 16, fontWeight: 700 }}>Estimate Shipping Fee</h3>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <input value={destAddress} onChange={(e) => setDestAddress(e.target.value)} placeholder="Delivery address" style={{ flex: 1, padding: 9, fontSize: 13, border: '1px solid #d4d4d4' }} />
              <input type="number" step="0.5" value={weightKg} onChange={(e) => setWeightKg(Number(e.target.value))} style={{ width: 84, padding: 9, fontSize: 13, border: '1px solid #d4d4d4' }} />
              <button onClick={() => setShippingQuote({ km: +(3 + (destAddress.length % 12) * 0.8).toFixed(1), fee: Math.round(18000 + weightKg * 5000 + (destAddress.length % 12) * 2500) })} style={{ padding: '9px 16px', background: '#0a0a0b', color: '#fff', border: 'none', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
                Calculate
              </button>
            </div>
            {shippingQuote && (
              <div style={{ marginTop: 16, padding: 14, background: '#fafafa', borderLeft: '3px solid #E10613', fontSize: 13 }}>
                Estimated distance: <strong>{shippingQuote.km} km</strong> · Delivery fee: <strong style={{ color: '#E10613' }}>{fmtVnd(shippingQuote.fee)}</strong>
              </div>
            )}
          </div>
        )}
      </main>

      {/* Floating Toast Notification */}
      {toast && (
        <div style={{ position: 'fixed', top: 18, right: 18, zIndex: 70, background: '#0a0a0b', color: '#fff', padding: '12px 16px', minWidth: 240, boxShadow: '0 12px 32px rgba(0,0,0,0.22)', borderLeft: '3px solid #E10613', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 14 }}>
          <div>
            <div style={{ fontSize: 13, fontWeight: 700 }}>{toast.title}</div>
            {toast.subtitle && <div style={{ fontSize: 11, color: '#a3a3a3', marginTop: 2 }}>{toast.subtitle}</div>}
          </div>
          <button onClick={() => setToast(null)} style={{ background: 'none', border: 'none', color: '#a3a3a3', cursor: 'pointer', fontSize: 14, lineHeight: 1 }}>×</button>
        </div>
      )}

      {/* Checkout Modal (02 Payments) */}
      {checkoutProduct && (
        <div onClick={() => setCheckoutProduct(null)} style={{ position: 'fixed', inset: 0, zIndex: 60, background: 'rgba(10,10,11,0.55)', backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
          <div onClick={(e) => e.stopPropagation()} style={{ background: '#fff', border: '1px solid #e5e5e5', padding: 26, width: '100%', maxWidth: 400, boxShadow: '0 24px 60px rgba(0,0,0,0.22)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <strong style={{ fontSize: 17 }}>Checkout</strong>
              <button onClick={() => setCheckoutProduct(null)} style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 18, color: '#737373' }}>×</button>
            </div>
            <div style={{ padding: 14, background: '#fafafa', border: '1px solid #ececec', marginBottom: 16 }}>
              <div style={{ fontSize: 13, fontWeight: 700 }}>{checkoutProduct.data.name}</div>
              <div style={{ fontSize: 18, fontWeight: 800, color: '#E10613', marginTop: 4 }}>{fmtVnd(checkoutProduct.data.price)}</div>
            </div>
            {bp.payment.enabled && (
              <div style={{ marginBottom: 16 }}>
                <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 8 }}>Select payment method</div>
                <div style={{ display: 'flex', gap: 8 }}>
                  {bp.payment.providers.map((p) => (
                    <button key={p} onClick={() => setSelectedPayProvider(p)} style={{ flex: 1, padding: '9px 10px', fontSize: 12, fontWeight: 700, border: selectedPayProvider === p ? '2px solid #E10613' : '1px solid #d4d4d4', background: selectedPayProvider === p ? '#fef2f2' : '#fff', color: '#0a0a0b', cursor: 'pointer' }}>
                      {p.toUpperCase()}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div style={{ display: 'flex', gap: 8 }}>
              <button disabled={paying} onClick={() => submitCheckout('PENDING')} style={{ flex: 1, padding: '10px', border: '1px solid #0a0a0b', background: '#fff', color: '#0a0a0b', fontWeight: 700, fontSize: 12, cursor: 'pointer' }}>
                Pay Later
              </button>
              <button disabled={paying} onClick={() => submitCheckout('PAID')} style={{ flex: 1, padding: '10px', border: 'none', background: '#E10613', color: '#fff', fontWeight: 700, fontSize: 12, cursor: 'pointer' }}>
                {paying ? 'Processing...' : 'Pay Now'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Sign In Modal with Brand Icons (01 Auth) */}
      {authOpen && bp.auth.enabled && (
        <div onClick={() => setAuthOpen(false)} style={{ position: 'fixed', inset: 0, zIndex: 60, background: 'rgba(10,10,11,0.55)', backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
          <div onClick={(e) => e.stopPropagation()} style={{ background: '#fff', border: '1px solid #e5e5e5', padding: 28, width: '100%', maxWidth: 380, boxShadow: '0 24px 60px rgba(0,0,0,0.2)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 18 }}>
              <div>
                <div style={{ fontSize: 18, fontWeight: 800, letterSpacing: '-0.02em' }}>Welcome back</div>
                <div style={{ fontSize: 12, color: '#737373', marginTop: 2 }}>Sign in to continue to your account</div>
              </div>
              <button onClick={() => setAuthOpen(false)} style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 18, color: '#737373' }}>×</button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {bp.auth.login_methods.includes('google') && (
                <button onClick={() => { setSignedInUser('user@gmail.com'); setAuthOpen(false); pushAlert('Signed in', 'Connected with Google'); }} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, padding: '11px 14px', border: '1px solid #d4d4d4', background: '#fff', color: '#0a0a0b', fontWeight: 600, fontSize: 13, cursor: 'pointer' }}>
                  <GoogleSvg /> Continue with Google
                </button>
              )}
              {bp.auth.login_methods.includes('github') && (
                <button onClick={() => { setSignedInUser('dev@github.com'); setAuthOpen(false); pushAlert('Signed in', 'Connected with GitHub'); }} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, padding: '11px 14px', border: 'none', background: '#0a0a0b', color: '#fff', fontWeight: 600, fontSize: 13, cursor: 'pointer' }}>
                  <GitHubSvg /> Continue with GitHub
                </button>
              )}
              {bp.auth.login_methods.includes('facebook') && (
                <button onClick={() => { setSignedInUser('member@facebook.com'); setAuthOpen(false); pushAlert('Signed in', 'Connected with Facebook'); }} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, padding: '11px 14px', border: 'none', background: '#1877F2', color: '#fff', fontWeight: 600, fontSize: 13, cursor: 'pointer' }}>
                  <FacebookSvg /> Continue with Facebook
                </button>
              )}
            </div>

            {bp.auth.login_methods.includes('email_password') && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  setSignedInUser(loginEmail || 'member@store.app');
                  setAuthOpen(false);
                  pushAlert('Signed in', loginEmail || 'member@store.app');
                }}
                style={{ marginTop: 18, paddingTop: 18, borderTop: '1px solid #ececec', display: 'flex', flexDirection: 'column', gap: 10 }}
              >
                <input type="email" required value={loginEmail} onChange={(e) => setLoginEmail(e.target.value)} placeholder="Email address" style={{ padding: '10px 12px', fontSize: 13, border: '1px solid #d4d4d4', outline: 'none' }} />
                <input type="password" required value={loginPass} onChange={(e) => setLoginPass(e.target.value)} placeholder="Password" style={{ padding: '10px 12px', fontSize: 13, border: '1px solid #d4d4d4', outline: 'none' }} />
                <button type="submit" style={{ padding: '11px 14px', border: 'none', background: '#E10613', color: '#fff', fontWeight: 700, fontSize: 13, cursor: 'pointer' }}>
                  Sign In
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Floating AI Assistant with Doc Upload (05 AI Assistant) */}
      {bp.chatbot.enabled && (
        <div style={{ position: 'fixed', right: 20, bottom: 20, zIndex: 40 }}>
          {chatOpen ? (
            <div className="cs-chat-box" style={{ border: '1px solid #e5e5e5', background: '#fff', boxShadow: '0 20px 50px rgba(0,0,0,0.18)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 14px', background: '#0a0a0b', color: '#fff' }}>
                <strong style={{ fontSize: 13 }}>AI Assistant</strong>
                <button onClick={() => setChatOpen(false)} style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer', fontSize: 16 }}>×</button>
              </div>
              <div style={{ padding: '8px 12px', borderBottom: '1px solid #ececec', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                <div style={{ display: 'flex', gap: 4 }}>
                  {bp.chatbot.llm_providers.map((m) => (
                    <button key={m} onClick={() => setChatModel(m)} style={{ fontSize: 10, fontWeight: 700, padding: '3px 7px', border: '1px solid #d4d4d4', background: chatModel === m ? '#0a0a0b' : '#fff', color: chatModel === m ? '#fff' : '#0a0a0b', cursor: 'pointer' }}>{m.toUpperCase()}</button>
                  ))}
                </div>
                <label style={{ fontSize: 11, color: '#E10613', fontWeight: 600, cursor: 'pointer' }}>
                  + Add Doc
                  <input type="file" accept=".txt,.md,.json,.csv" onChange={handleUploadKnowledgeDoc} style={{ display: 'none' }} />
                </label>
              </div>
              <div style={{ maxHeight: 210, overflowY: 'auto', padding: 12, fontSize: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
                {chatMsgs.map((m, i) => (
                  <div key={i} style={{ alignSelf: m.role === 'user' ? 'flex-end' : 'flex-start', background: m.role === 'user' ? '#0a0a0b' : '#f5f5f5', color: m.role === 'user' ? '#fff' : '#0a0a0b', padding: '8px 10px', maxWidth: '85%', lineHeight: 1.45 }}>{m.text}</div>
                ))}
              </div>
              <form onSubmit={sendChat} style={{ display: 'flex', borderTop: '1px solid #ececec' }}>
                <input value={chatInput} onChange={(e) => setChatInput(e.target.value)} placeholder="Ask a question..." style={{ flex: 1, padding: '10px 12px', fontSize: 12, border: 'none', outline: 'none' }} />
                <button type="submit" style={{ padding: '0 14px', background: '#E10613', color: '#fff', border: 'none', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>Send</button>
              </form>
            </div>
          ) : (
            <button onClick={() => setChatOpen(true)} style={{ padding: '11px 16px', background: '#0a0a0b', color: '#fff', border: 'none', fontSize: 12, fontWeight: 700, cursor: 'pointer', boxShadow: '0 10px 25px rgba(0,0,0,0.22)' }}>
              AI Assistant
            </button>
          )}
        </div>
      )}
    </div>
  );
}
`;

  const projectId = opts.projectId ?? '00000000-0000-0000-0000-000000000001';
  const projectSlug = opts.projectSlug ?? 'studio-app';
  const projectName = opts.projectName ?? 'Core Studio App';
  const schemas = opts.schemas ?? [];
  const enabledModules = blueprintToEnabledModules(bp);

  const manifest = {
    projectId,
    projectSlug,
    projectName,
    enabledModules,
    publicConfig: {
      payment_provider: bp.payment.providers[0] ?? 'payos',
      file_provider: bp.file.provider,
    },
  };

  // 1. Frontend files (/frontend/...)
  const apiClientTs = `export const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:8080/api/app';
export const API_GATEWAY_URL = import.meta.env.VITE_API_GATEWAY_URL || 'http://localhost:8080';

export async function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(\`\${API_BASE_URL}\${path}\`, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) },
  });
  if (!res.ok) throw new Error(\`HTTP \${res.status}\`);
  return res.json() as Promise<T>;
}
`;

  const frontendFiles: Array<{ path: string; content: string }> = [
    { path: '/frontend/src/config/modules.ts', content: modulesConfigTs },
    { path: '/frontend/src/lib/apiClient.ts', content: apiClientTs },
    { path: '/frontend/src/App.tsx', content: appTsx },
  ];

  // 2. Backend files (/backend/...) generated from active modules + entity schemas
  const backendFiles = tsBackendGenerator
    .generate({
      manifest,
      schemas,
      seedRecords: {},
      includeSeedSql: false,
    })
    .map((f) => ({
      path: f.path.startsWith('/') ? f.path : `/${f.path}`,
      content: f.content,
    }));

  // 3. Infrastructure files (/infra/...)
  const compose = generateComposeBundle(manifest);
  const infraFiles: Array<{ path: string; content: string }> = [
    { path: '/infra/docker-compose.yml', content: compose.dockerComposeYml },
    { path: '/infra/gateway/Caddyfile', content: compose.caddyfile },
    { path: '/infra/.env.example', content: compose.envExample },
  ];

  return [...frontendFiles, ...backendFiles, ...infraFiles];
}
