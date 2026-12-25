import { AnimatePresence, motion } from 'framer-motion';
import { ArrowRight, ArrowUpRight, Check, Menu, Terminal, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { Locale } from '../i18n';

interface Props {
  locale: Locale;
  onLocaleChange: (loc: Locale) => void;
  apiBase: string;
  defaultProjectId: string;
  authError: string | null;
  onTokenLogin: (projectId: string, token: string) => void;
}

function GoogleIcon() {
  return (
    <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h6.44a5.5 5.5 0 0 1-2.39 3.61v3h3.87c2.26-2.08 3.57-5.15 3.57-8.64Z" />
      <path fill="#34A853" d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.87-3c-1.07.72-2.44 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.95H1.28v3.09A12 12 0 0 0 12 24Z" />
      <path fill="#FBBC05" d="M5.28 14.29A7.2 7.2 0 0 1 4.9 12c0-.79.14-1.56.38-2.29V6.62H1.28a12 12 0 0 0 0 10.76l4-3.09Z" />
      <path fill="#EA4335" d="M12 4.76c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.28 6.62l4 3.09C6.23 6.87 8.88 4.76 12 4.76Z" />
    </svg>
  );
}

function GitHubIcon() {
  return (
    <svg className="h-4 w-4 fill-current" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 .5C5.65.5.5 5.65.5 12a11.5 11.5 0 0 0 7.86 10.92c.58.11.79-.25.79-.56v-2.17c-3.2.7-3.88-1.36-3.88-1.36-.52-1.33-1.28-1.69-1.28-1.69-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.2 1.77 1.2 1.03 1.76 2.7 1.25 3.36.96.1-.75.4-1.25.73-1.54-2.56-.29-5.25-1.28-5.25-5.7 0-1.26.45-2.29 1.19-3.1-.12-.29-.52-1.47.11-3.06 0 0 .97-.31 3.17 1.18a10.95 10.95 0 0 1 5.78 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.77.11 3.06.74.81 1.19 1.84 1.19 3.1 0 4.43-2.69 5.41-5.26 5.69.41.36.78 1.06.78 2.14v3.17c0 .31.21.68.8.56A11.5 11.5 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z" />
    </svg>
  );
}

const DARK_MODES = [
  {
    key: 'Agents',
    titleEn: 'Autonomous MCP v2 Agents',
    titleVi: 'AI Agent qua Remote MCP v2',
    descEn: 'Connect Cursor, Claude Code, and Windsurf over stateless Streamable HTTP (2026-07-28) with 10 Zod-validated tools.',
    descVi: 'Kết nối Cursor, Claude Code, Windsurf qua Streamable HTTP stateless với 10 công cụ chuẩn Zod v4.',
    snippet: `POST /mcp/demo-shop HTTP/1.1\nMCP-Protocol-Version: 2026-07-28\nMcp-Method: tools/call\nMcp-Name: define_entity_schemas\n\n→ 200 OK { "collections": ["products", "orders"], "version": 4 }`,
  },
  {
    key: 'Code',
    titleEn: 'Zero-Lock-In Multi-Language Export',
    titleVi: 'Xuất Mã Nguồn Đa Ngôn Ngữ Sạch',
    descEn: 'Generate clean TypeScript (Hono), C# (.NET 9), or Go (Fiber) backends + dynamic docker-compose.yml verified by Hard-Fail SecretScrubber.',
    descVi: 'Sinh trọn bộ Backend Node / .NET 9 / Go + docker-compose.yml động, kiểm duyệt tuyệt đối bởi Hard-Fail SecretScrubber.',
    snippet: `studio.export({\n  target_backend_lang: "go",\n  doc_locale: "vi",\n  include_seed_sql: true\n})\n\n✓ SecretScrubber: 0 leaks found\n✓ Archive ready: studio-export-a91f.zip`,
  },
  {
    key: 'Studio',
    titleEn: 'Instant Sandpack & Live Core Services',
    titleVi: 'Preview Sandpack & 6+ Microservices Thật',
    descEn: 'Compile React + Tailwind in-browser at zero server cost, wired live to Auth OIDC, PayOS, R2 Storage, AI RAG, Meilisearch & OSRM.',
    descVi: 'Biên dịch React + Tailwind ngay trên trình duyệt, kết nối trực tiếp Auth, PayOS, R2, AI RAG, Search & Geo.',
    snippet: `SSE ← workspace_updated (Synced v5)\nSandbox CRUD: 42 records • exact total_items\nSandpack Preview: 180ms hot-reload\nSelf-Heal Feed: 0 unresolved errors`,
  },
];

export function LandingPage({
  locale,
  onLocaleChange,
  apiBase,
  defaultProjectId,
  authError,
  onTokenLogin,
}: Props) {
  const isVi = locale === 'vi';
  const [darkIdx, setDarkIdx] = useState(1); // Highlight "Code" by default like the reference
  const [loginOpen, setLoginOpen] = useState(Boolean(authError));
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  useEffect(() => {
    const t = setInterval(() => setDarkIdx((i) => (i + 1) % DARK_MODES.length), 4500);
    return () => clearInterval(t);
  }, []);

  const activeDark = DARK_MODES[darkIdx]!;

  const startOAuth = (provider: 'google' | 'github') => {
    const query = defaultProjectId ? `?projectId=${encodeURIComponent(defaultProjectId)}` : '';
    window.location.href = `${apiBase}/api/v1/auth/login/${provider}${query}`;
  };

  return (
    <div className="min-h-full bg-white text-[#0a0a0b] antialiased selection:bg-[#E10613] selection:text-white">
      {/* 1. SWISS EDITORIAL NAVBAR */}
      <header className="sticky top-0 z-40 border-b border-neutral-200 bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-6 py-3.5">
          <div className="flex items-center gap-2.5">
            <span className="flex h-5 w-5 items-center justify-center bg-[#E10613] text-[10px] font-black text-white">
              C
            </span>
            <span className="text-sm font-bold tracking-tight text-[#0a0a0b]">Core</span>
            <span className="font-mono text-[10px] uppercase tracking-widest text-neutral-400">/ Studio</span>
          </div>

          <nav className="hidden items-center gap-7 text-xs font-medium text-neutral-600 md:flex">
            <a href="#systems" className="transition hover:text-[#0a0a0b]">
              {isVi ? 'Hệ thống' : 'Systems'}
            </a>
            <a href="#architecture" className="transition hover:text-[#0a0a0b]">
              {isVi ? 'Kiến trúc' : 'Architecture'}
            </a>
            <a href="#intelligence" className="transition hover:text-[#0a0a0b]">
              {isVi ? 'Nền tảng' : 'Platform'}
            </a>
            <a href="#ecosystem" className="transition hover:text-[#0a0a0b]">
              {isVi ? 'Modules' : 'Modules'}
            </a>
          </nav>

          <div className="flex items-center gap-2.5">
            <div className="flex border border-neutral-200 text-[11px] font-semibold">
              <button
                type="button"
                onClick={() => onLocaleChange('en')}
                className={`px-2 py-1 transition ${locale === 'en' ? 'bg-[#0a0a0b] text-white' : 'text-neutral-500 hover:text-[#0a0a0b]'}`}
              >
                EN
              </button>
              <button
                type="button"
                onClick={() => onLocaleChange('vi')}
                className={`px-2 py-1 transition ${locale === 'vi' ? 'bg-[#0a0a0b] text-white' : 'text-neutral-500 hover:text-[#0a0a0b]'}`}
              >
                VI
              </button>
            </div>

            <button
              type="button"
              onClick={() => setLoginOpen(true)}
              className="hidden border border-neutral-300 px-3.5 py-1.5 text-xs font-semibold text-[#0a0a0b] transition hover:border-[#0a0a0b] sm:inline-block"
            >
              {isVi ? 'Đăng nhập' : 'Sign In'}
            </button>

            <button
              type="button"
              onClick={() => setLoginOpen(true)}
              className="bg-[#E10613] px-3 sm:px-4 py-1.5 text-xs font-semibold text-white transition hover:bg-[#c10510]"
            >
              {isVi ? 'Mở Studio' : 'Start Building'}
            </button>

            <button
              type="button"
              aria-label="Toggle navigation menu"
              onClick={() => setMobileNavOpen((v) => !v)}
              className="inline-flex items-center justify-center border border-neutral-200 p-1.5 text-[#0a0a0b] md:hidden"
            >
              {mobileNavOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
          </div>
        </div>
        {mobileNavOpen && (
          <nav className="flex flex-col gap-2 border-t border-neutral-200 bg-white px-6 py-3 text-xs font-medium text-neutral-700 md:hidden">
            <a href="#systems" onClick={() => setMobileNavOpen(false)} className="py-1 hover:text-[#0a0a0b]">
              {isVi ? 'Hệ thống' : 'Systems'}
            </a>
            <a href="#architecture" onClick={() => setMobileNavOpen(false)} className="py-1 hover:text-[#0a0a0b]">
              {isVi ? 'Kiến trúc' : 'Architecture'}
            </a>
            <a href="#intelligence" onClick={() => setMobileNavOpen(false)} className="py-1 hover:text-[#0a0a0b]">
              {isVi ? 'Nền tảng' : 'Platform'}
            </a>
            <a href="#ecosystem" onClick={() => setMobileNavOpen(false)} className="py-1 hover:text-[#0a0a0b]">
              {isVi ? 'Modules' : 'Modules'}
            </a>
          </nav>
        )}
      </header>

      {/* 2. HERO SECTION (Slide 4: "Build intelligence at the core.") */}
      <section className="relative overflow-hidden border-b border-neutral-200 bg-white">
        {authError && (
          <div className="border-b border-rose-200 bg-rose-50 px-6 py-2.5 text-center text-xs font-medium text-rose-700">
            {authError}
          </div>
        )}

        <div className="mx-auto grid max-w-7xl grid-cols-1 gap-8 sm:gap-10 px-4 sm:px-6 pb-12 sm:pb-16 pt-10 sm:pt-16 lg:grid-cols-12 lg:items-end lg:pt-24">
          <div className="lg:col-span-7">
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.45 }}
              className="mb-5 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.2em] text-[#E10613]"
            >
              <span className="h-2 w-2 bg-[#E10613]" />
              MCP v2 · 2026-07-28 · Sandpack Studio
            </motion.div>

            <motion.h1
              initial={{ opacity: 0, y: 26 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
              className="text-4xl font-bold tracking-[-0.04em] text-[#0a0a0b] sm:text-7xl lg:text-[82px] lg:leading-[0.98]"
            >
              {isVi ? (
                <>
                  Xây dựng lõi
                  <br />
                  thông minh
                  <br />
                  ngay từ đầu.
                </>
              ) : (
                <>
                  Build
                  <br />
                  intelligence at
                  <br />
                  the core.
                </>
              )}
            </motion.h1>
          </div>

          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.65, delay: 0.14 }}
            className="space-y-6 lg:col-span-5 lg:pb-2"
          >
            <p className="max-w-md text-sm leading-relaxed text-neutral-600 sm:text-base">
              {isVi
                ? 'Kết nối AI coding agent của bạn qua Remote MCP v2, preview tức thì bằng Sandpack trên 6+ Core Microservices thật và xuất mã nguồn sạch không khóa nền tảng.'
                : 'Connect your AI coding agents over Remote MCP v2, preview live in Sandpack against 6+ real Core Microservices, and export clean, vendor-lock-in-free production code.'}
            </p>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => setLoginOpen(true)}
                className="inline-flex items-center gap-2 bg-[#0a0a0b] px-5 py-3 text-xs font-semibold uppercase tracking-wider text-white transition hover:bg-[#E10613]"
              >
                {isVi ? 'Mở Studio Workspace' : 'Launch Studio'}
                <ArrowRight className="h-3.5 w-3.5" />
              </button>

              <button
                type="button"
                onClick={() => startOAuth('google')}
                className="inline-flex items-center gap-2 border border-neutral-300 bg-white px-4 py-3 text-xs font-semibold text-[#0a0a0b] transition hover:border-[#0a0a0b]"
              >
                <GoogleIcon />
                Google
              </button>

              <button
                type="button"
                onClick={() => startOAuth('github')}
                className="inline-flex items-center gap-2 border border-neutral-300 bg-white px-4 py-3 text-xs font-semibold text-[#0a0a0b] transition hover:border-[#0a0a0b]"
              >
                <GitHubIcon />
                GitHub
              </button>
            </div>
          </motion.div>
        </div>

        {/* Cinematic Crimson Red Kinetic Strip (Bottom of Hero like Slide 4) */}
        <div className="relative overflow-hidden bg-[#E10613] py-6 text-white">
          <div className="animate-marquee flex w-max items-center gap-12 whitespace-nowrap font-mono text-xs font-bold uppercase tracking-[0.25em]">
            {Array.from({ length: 2 }).map((_, dup) => (
              <div key={dup} className="flex items-center gap-12">
                <span>REMOTE MCP V2 (2026-07-28)</span>
                <span>●</span>
                <span>SANDPACK ZERO-BUILD PREVIEW</span>
                <span>●</span>
                <span>SINGLE API GATEWAY</span>
                <span>●</span>
                <span>HARD-FAIL SECRETSCRUBBER</span>
                <span>●</span>
                <span>NODE / .NET 9 / GO EXPORT</span>
                <span>●</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 3. SYSTEMS SECTION (Slide 2: "The systems behind intelligent work.") */}
      <section id="systems" className="border-b border-neutral-200 bg-white py-24">
        <div className="mx-auto max-w-7xl px-6">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            className="max-w-xl"
          >
            <div className="mb-3 h-1 w-8 bg-[#E10613]" />
            <h2 className="text-3xl font-bold tracking-[-0.03em] text-[#0a0a0b] sm:text-5xl">
              {isVi ? 'Hệ thống phía sau quy trình thông minh.' : 'The systems behind intelligent work.'}
            </h2>
          </motion.div>

          <div className="mt-16 grid grid-cols-1 gap-10 border-t border-neutral-200 pt-10 md:grid-cols-3">
            {[
              {
                num: '01',
                title: isVi ? 'Điều phối AI Agent chuẩn xác' : 'Turn AI prompts into live systems',
                desc: isVi
                  ? 'Cấp MCP Token theo từng dự án. Cursor, Claude Code, Windsurf đọc thẳng manifest, khai báo bảng và đẩy code realtime.'
                  : 'Issue per-project MCP tokens. Cursor, Claude Code, and Windsurf inspect manifests, define schemas, and push live files.',
              },
              {
                num: '02',
                title: isVi ? 'Tách biệt hoàn toàn Sandbox & Production' : 'Strict Tenant & Sandbox Isolation',
                desc: isVi
                  ? 'Trình duyệt Sandpack chỉ nhận Publishable Token ngắn hạn. Khóa Platform và dữ liệu thanh toán tách biệt tuyệt đối.'
                  : 'Sandpack previews receive short-lived scoped tokens only. Platform billing keys never touch browser or MCP payloads.',
              },
              {
                num: '03',
                title: isVi ? 'Xuất trọn bộ mã nguồn không khóa nền tảng' : 'Export clean code. Own everything.',
                desc: isVi
                  ? 'Một cú click xuất Frontend, Backend (Node / .NET 9 / Go), SQL migration và docker-compose.yml đúng các module đang bật.'
                  : 'One-click export delivers Frontend, Backend (Node / .NET 9 / Go), SQL migrations, and dynamic docker-compose.yml.',
              },
            ].map((item, idx) => (
              <motion.div
                key={item.num}
                initial={{ opacity: 0, y: 18 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ delay: idx * 0.08 }}
                className="flex flex-col justify-between"
              >
                <div>
                  <span className="font-mono text-xs font-bold text-[#E10613]">{item.num}</span>
                  <h3 className="mt-3 text-lg font-bold tracking-tight text-[#0a0a0b]">{item.title}</h3>
                  <p className="mt-2.5 text-sm leading-relaxed text-neutral-600">{item.desc}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setLoginOpen(true)}
                  className="mt-6 inline-flex items-center gap-1 text-xs font-semibold text-[#0a0a0b] transition hover:text-[#E10613]"
                >
                  {isVi ? 'Khám phá ngay' : 'Explore'}
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </button>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* 4. ARCHITECTURE FLOW DIAGRAM (Slide 3 & Slide 7: "What moves work forward.") */}
      <section id="architecture" className="editorial-dots border-b border-neutral-200 bg-[#fafafa] py-24">
        <div className="mx-auto max-w-7xl px-6">
          <div className="flex flex-col justify-between gap-6 md:flex-row md:items-end">
            <div>
              <div className="mb-3 flex items-center gap-2 font-mono text-[11px] font-bold uppercase tracking-widest text-[#E10613]">
                <span className="h-1.5 w-1.5 bg-[#E10613]" />
                Single Gateway Pipeline
              </div>
              <h2 className="text-3xl font-bold tracking-[-0.03em] text-[#0a0a0b] sm:text-5xl">
                {isVi ? 'Luồng kiến trúc vận hành liền mạch.' : 'What moves work forward.'}
              </h2>
            </div>
            <p className="max-w-sm text-xs leading-relaxed text-neutral-600">
              {isVi
                ? 'Mọi yêu cầu từ AI Agent, Sandpack Preview đến Export Engine đều đi qua một đường ống kiểm soát tập trung.'
                : 'Every call from AI Agents, Sandpack Live Preview, and Export Engine flows through one governed pipeline.'}
            </p>
          </div>

          {/* Interactive SVG Flow Diagram (White cards + Animated Crimson Red Lines + Red Pill Node) */}
          <div className="mt-14 overflow-x-auto border border-neutral-200 bg-white p-8 shadow-sm">
            <div className="flex min-w-[740px] items-center justify-between gap-3">
              {[
                { label: 'AI Agent', sub: 'Cursor / Claude' },
                { label: 'Remote MCP v2', sub: 'POST /mcp/:id' },
                { label: 'Sandpack + CRUD', sub: 'Live Preview' },
                { label: 'SecretScrubber', sub: 'Hard-Fail Scan', highlight: true },
                { label: 'Production .zip', sub: 'Node / .NET / Go' },
              ].map((node, i, arr) => (
                <div key={node.label} className="flex flex-1 items-center">
                  <motion.div
                    whileHover={{ y: -3 }}
                    className={`w-full border px-4 py-3.5 text-center transition ${
                      node.highlight
                        ? 'border-[#E10613] bg-[#E10613] text-white shadow-lg shadow-[#E10613]/25'
                        : 'border-neutral-300 bg-white text-[#0a0a0b] hover:border-[#0a0a0b]'
                    }`}
                  >
                    <div className="text-xs font-bold tracking-tight">{node.label}</div>
                    <div className={`mt-0.5 font-mono text-[10px] ${node.highlight ? 'text-white/85' : 'text-neutral-500'}`}>
                      {node.sub}
                    </div>
                  </motion.div>

                  {i < arr.length - 1 && (
                    <svg className="mx-1 h-4 w-10 shrink-0" viewBox="0 0 40 16" fill="none">
                      <line x1="0" y1="8" x2="36" y2="8" stroke="#E10613" strokeWidth="1.5" className="animate-beam" />
                      <circle cx="36" cy="8" r="2.5" fill="#E10613" />
                    </svg>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="mt-10 grid grid-cols-2 gap-6 md:grid-cols-4">
            {[
              { k: '10 MCP Tools', v: isVi ? 'Đọc manifest, khai báo bảng, đẩy code & tự sửa lỗi' : 'Read manifests, define schemas, push code & self-heal' },
              { k: '8 Filter Ops', v: isVi ? 'eq, neq, gt, gte, lt, lte, in, between + exact count' : 'eq, neq, gt, gte, lt, lte, in, between + exact count' },
              { k: '3 Backends', v: isVi ? 'TypeScript (Hono), C# (.NET 9), Go (Fiber)' : 'TypeScript (Hono), C# (.NET 9), Go (Fiber)' },
              { k: '0 Secret Leaks', v: isVi ? 'Chặn cứng export nếu phát hiện key hoặc URI thật' : 'Hard-aborts archive if any real key or URI matches' },
            ].map((stat) => (
              <div key={stat.k} className="border-l-2 border-[#E10613] pl-4">
                <div className="text-sm font-bold text-[#0a0a0b]">{stat.k}</div>
                <p className="mt-1 text-xs leading-relaxed text-neutral-600">{stat.v}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 5. PITCH-BLACK KINETIC SECTION (Slide 5: "Everything you need to build with intelligence.") */}
      <section id="intelligence" className="bg-[#08080a] py-28 text-white">
        <div className="mx-auto grid max-w-7xl grid-cols-1 gap-14 px-6 lg:grid-cols-12 lg:items-center">
          <div className="lg:col-span-6">
            <div className="mb-4 font-mono text-[11px] uppercase tracking-[0.2em] text-[#E10613]">
              Core Platform Architecture
            </div>
            <h2 className="text-2xl font-semibold tracking-tight text-white sm:text-3xl">
              {isVi ? 'Mọi thứ bạn cần để xây dựng bằng trí tuệ.' : 'Everything you need to build with intelligence.'}
            </h2>

            <div className="mt-10 space-y-2">
              {DARK_MODES.map((m, idx) => {
                const active = idx === darkIdx;
                return (
                  <button
                    key={m.key}
                    type="button"
                    onClick={() => setDarkIdx(idx)}
                    className="group block w-full text-left"
                  >
                    <div
                      className={`text-4xl font-bold tracking-[-0.04em] transition duration-300 sm:text-7xl ${
                        active ? 'text-white' : 'text-neutral-700 hover:text-neutral-400'
                      }`}
                    >
                      {m.key}
                    </div>
                    <div className="mt-2 h-[2px] w-full bg-neutral-800">
                      {active && (
                        <motion.div
                          layoutId="darkActiveBar"
                          className="h-full bg-gradient-to-r from-[#E10613] to-rose-400"
                          transition={{ type: 'spring', stiffness: 300, damping: 30 }}
                        />
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="lg:col-span-6">
            <AnimatePresence mode="wait">
              <motion.div
                key={activeDark.key}
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -16 }}
                transition={{ duration: 0.3 }}
                className="border border-neutral-800 bg-[#101014] p-7"
              >
                <div className="flex items-center justify-between border-b border-neutral-800 pb-4">
                  <span className="flex items-center gap-2 font-mono text-xs text-[#E10613]">
                    <Terminal className="h-4 w-4" />
                    {activeDark.key.toUpperCase()} ENGINE
                  </span>
                  <span className="flex items-center gap-1 font-mono text-[11px] text-emerald-400">
                    <Check className="h-3.5 w-3.5" /> PRODUCTION READY
                  </span>
                </div>

                <h3 className="mt-5 text-xl font-bold text-white">
                  {isVi ? activeDark.titleVi : activeDark.titleEn}
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-neutral-400">
                  {isVi ? activeDark.descVi : activeDark.descEn}
                </p>

                <pre className="mt-6 overflow-x-auto border border-neutral-800 bg-black p-4 font-mono text-xs leading-relaxed text-neutral-300">
                  {activeDark.snippet}
                </pre>
              </motion.div>
            </AnimatePresence>
          </div>
        </div>
      </section>

      {/* 6. ECOSYSTEM STRIP (Slide 6: "Built for ambitious teams." + Center Crimson Square) */}
      <section id="ecosystem" className="border-b border-neutral-200 bg-white py-24">
        <div className="mx-auto max-w-5xl px-6 text-center">
          <div className="mx-auto mb-5 flex h-8 w-8 items-center justify-center rounded-full border-2 border-dashed border-[#E10613]" />
          <h2 className="text-3xl font-bold tracking-[-0.03em] text-[#0a0a0b] sm:text-4xl">
            {isVi ? 'Thiết kế cho những đội ngũ tham vọng.' : 'Built for ambitious teams.'}
          </h2>
          <p className="mx-auto mt-3 max-w-xl text-sm text-neutral-600">
            {isVi
              ? 'Từ startup tinh gọn đến nền tảng đa dịch vụ — cắm trực tiếp toàn bộ hệ sinh thái Core Microservices qua một API Gateway duy nhất.'
              : 'From lean startups to multi-tenant platforms — connect the full Core Microservices ecosystem through one unified API Gateway.'}
          </p>

          <div className="mt-14 grid grid-cols-2 items-center border-y border-neutral-200 sm:grid-cols-7">
            {[
              { name: 'Aegis Auth', active: false },
              { name: 'PayOS / Stripe', active: false },
              { name: 'R2 Storage', active: false },
              { name: 'Studio', active: true },
              { name: 'AI RAG', active: false },
              { name: 'Meilisearch', active: false },
              { name: 'OSRM Geo', active: false },
            ].map((m) => (
              <div
                key={m.name}
                className={`flex h-24 items-center justify-center px-3 text-xs font-bold tracking-tight transition ${
                  m.active
                    ? 'bg-[#E10613] text-sm text-white shadow-xl shadow-[#E10613]/25'
                    : 'text-neutral-700 hover:bg-neutral-50 hover:text-[#0a0a0b]'
                }`}
              >
                {m.name}
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 7. SIGNATURE CRIMSON-RED ARCHITECTURAL FOOTER (Slide 1: Giant Black Wordmark on Red) */}
      <footer className="bg-white pt-16">
        <div className="mx-auto grid max-w-7xl grid-cols-2 gap-8 px-6 pb-14 text-xs md:grid-cols-5">
          <div className="col-span-2 md:col-span-2">
            <div className="flex items-center gap-2">
              <span className="flex h-5 w-5 items-center justify-center bg-[#E10613] text-[10px] font-black text-white">
                C
              </span>
              <span className="text-sm font-bold text-[#0a0a0b]">Core Studio</span>
            </div>
            <p className="mt-3 max-w-xs text-neutral-500">
              {isVi
                ? 'Không gian phát triển AI-native với Remote MCP v2, Sandpack Live Preview và Export Engine không khóa nền tảng.'
                : 'AI-native prototyping studio with Remote MCP v2, Sandpack Live Preview, and vendor-free Export Engine.'}
            </p>
          </div>

          <div className="space-y-2 text-neutral-600">
            <div className="font-bold text-[#0a0a0b]">Platform</div>
            <div>Remote MCP v2</div>
            <div>Sandpack Preview</div>
            <div>Sandbox CRUD</div>
          </div>

          <div className="space-y-2 text-neutral-600">
            <div className="font-bold text-[#0a0a0b]">Core Modules</div>
            <div>Aegis Auth OIDC</div>
            <div>Payment Gateway</div>
            <div>File & AI RAG</div>
          </div>

          <div className="space-y-2 text-neutral-600">
            <div className="font-bold text-[#0a0a0b]">Access</div>
            <button type="button" onClick={() => setLoginOpen(true)} className="block hover:text-[#E10613]">
              Sign In
            </button>
            <button type="button" onClick={() => startOAuth('google')} className="block hover:text-[#E10613]">
              Google OAuth
            </button>
            <button type="button" onClick={() => startOAuth('github')} className="block hover:text-[#E10613]">
              GitHub OAuth
            </button>
          </div>
        </div>

        {/* Giant Editorial Red Block + Black Wordmark */}
        <div className="overflow-hidden bg-[#E10613] px-6 pt-6">
          <div className="mx-auto max-w-7xl">
            <div className="select-none text-[22vw] font-black leading-[0.8] tracking-[-0.06em] text-[#0a0a0b] sm:text-[180px] lg:text-[220px]">
              Core
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-black/15 py-4 text-[11px] font-medium text-black/80">
              <span>© {new Date().getFullYear()} Core Platform Studio. All rights reserved.</span>
              <span className="font-mono">MCP 2026-07-28 · SINGLE GATEWAY · ZERO LOCK-IN</span>
            </div>
          </div>
        </div>
      </footer>

      {/* SWISS EDITORIAL LOGIN MODAL (Google & GitHub OAuth via Aegis Auth) */}
      <AnimatePresence>
        {loginOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
          >
            <motion.div
              initial={{ opacity: 0, y: 16, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 12, scale: 0.97 }}
              className="w-full max-w-sm border border-neutral-200 bg-white p-6 shadow-2xl"
            >
              <div className="flex items-start justify-between border-b border-neutral-200 pb-4">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="h-2.5 w-2.5 bg-[#E10613]" />
                    <h2 className="text-base font-bold tracking-tight text-[#0a0a0b]">
                      {isVi ? 'Đăng nhập vào Core Studio' : 'Sign in to Core Studio'}
                    </h2>
                  </div>
                  <p className="mt-1 text-xs text-neutral-500">
                    {isVi ? 'Đăng nhập để mở không gian làm việc của bạn' : 'Sign in to access your workspace'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setLoginOpen(false)}
                  className="p-1 text-neutral-400 hover:text-[#0a0a0b]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {authError && (
                <div className="mt-4 border-l-2 border-[#E10613] bg-rose-50 px-3 py-2 text-xs text-rose-700">
                  {authError}
                </div>
              )}

              <div className="mt-6 space-y-3">
                <button
                  type="button"
                  onClick={() => startOAuth('google')}
                  className="flex w-full items-center justify-center gap-2.5 border border-neutral-300 bg-white px-4 py-3 text-xs font-bold uppercase tracking-wider text-[#0a0a0b] transition hover:border-[#0a0a0b]"
                >
                  <GoogleIcon />
                  {isVi ? 'Tiếp tục với Google' : 'Continue with Google'}
                </button>
                <button
                  type="button"
                  onClick={() => startOAuth('github')}
                  className="flex w-full items-center justify-center gap-2.5 bg-[#0a0a0b] px-4 py-3 text-xs font-bold uppercase tracking-wider text-white transition hover:bg-[#E10613]"
                >
                  <GitHubIcon />
                  {isVi ? 'Tiếp tục với GitHub' : 'Continue with GitHub'}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
