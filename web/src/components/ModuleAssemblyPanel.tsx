import { Check, Save } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ModuleBlueprint } from '../api/studioApi';
import type { Locale } from '../i18n';

interface Props {
  locale: Locale;
  blueprint: ModuleBlueprint;
  adminConsoles: Array<{ module: string; local_url: string; purpose: string }>;
  onSave: (bp: ModuleBlueprint) => Promise<void>;
}

function toggleItem<T extends string>(list: T[], item: T): T[] {
  if (list.includes(item)) {
    return list.length > 1 ? list.filter((x) => x !== item) : list;
  }
  return [...list, item];
}

export function ModuleAssemblyPanel({ locale, blueprint, onSave }: Props) {
  const isVi = locale === 'vi';
  const [draft, setDraft] = useState<ModuleBlueprint>(blueprint);
  const [saving, setSaving] = useState(false);
  const [savedToast, setSavedToast] = useState(false);

  useEffect(() => {
    setDraft(blueprint);
  }, [blueprint]);

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSave(draft);
      setSavedToast(true);
      setTimeout(() => setSavedToast(false), 2200);
    } finally {
      setSaving(false);
    }
  };

  const chip = (active: boolean) =>
    `px-2.5 py-1 text-xs font-medium border transition cursor-pointer ${
      active
        ? 'border-[#0a0a0b] bg-[#0a0a0b] text-white'
        : 'border-neutral-300 bg-white text-neutral-600 hover:border-[#0a0a0b] hover:text-[#0a0a0b]'
    }`;

  return (
    <div className="space-y-4 p-5 text-sm">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold tracking-tight text-[#0a0a0b]">
            {isVi ? 'Tính năng ứng dụng' : 'App Modules'}
          </h2>
          <p className="mt-0.5 text-xs text-neutral-500">
            {isVi ? 'Chọn các tính năng muốn bật cho ứng dụng của bạn.' : 'Select the features you want in your app.'}
          </p>
        </div>

        <button
          type="button"
          disabled={saving}
          onClick={handleSave}
          className="flex shrink-0 items-center gap-1.5 bg-[#E10613] px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-[#c10510] disabled:opacity-50"
        >
          {savedToast ? <Check className="h-3.5 w-3.5" /> : <Save className="h-3.5 w-3.5" />}
          {saving
            ? isVi
              ? 'Đang cập nhật...'
              : 'Updating...'
            : savedToast
              ? isVi
                ? 'Đã cập nhật'
                : 'Updated'
              : isVi
                ? 'Lưu & Cập nhật'
                : 'Save & Update'}
        </button>
      </div>

      {/* 01 · Authentication */}
      <div className="border border-neutral-200 bg-white p-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="text-xs font-bold text-[#0a0a0b]">01 · {isVi ? 'Đăng nhập & Tài khoản' : 'Authentication'}</div>
            <div className="text-xs text-neutral-500">
              {isVi ? 'Chọn các phương thức đăng nhập hiển thị trên ứng dụng.' : 'Choose sign-in methods for your users.'}
            </div>
          </div>
          <input
            type="checkbox"
            checked={draft.auth.enabled}
            onChange={(e) => setDraft({ ...draft, auth: { ...draft.auth, enabled: e.target.checked } })}
            className="h-4 w-4 accent-[#E10613]"
          />
        </div>
        {draft.auth.enabled && (
          <div className="mt-3 flex flex-wrap gap-1.5 border-t border-neutral-100 pt-3">
            {(
              [
                ['email_password', 'Email & Password'],
                ['google', 'Google'],
                ['github', 'GitHub'],
                ['facebook', 'Facebook'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() =>
                  setDraft({
                    ...draft,
                    auth: { ...draft.auth, login_methods: toggleItem(draft.auth.login_methods, key) },
                  })
                }
                className={chip(draft.auth.login_methods.includes(key))}
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* 02 · Payments */}
      <div className="border border-neutral-200 bg-white p-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="text-xs font-bold text-[#0a0a0b]">02 · {isVi ? 'Thanh toán' : 'Payments'}</div>
            <div className="text-xs text-neutral-500">
              {isVi ? 'Chọn cổng thanh toán cho đơn hàng.' : 'Select checkout payment providers.'}
            </div>
          </div>
          <input
            type="checkbox"
            checked={draft.payment.enabled}
            onChange={(e) => setDraft({ ...draft, payment: { ...draft.payment, enabled: e.target.checked } })}
            className="h-4 w-4 accent-[#E10613]"
          />
        </div>
        {draft.payment.enabled && (
          <div className="mt-3 flex flex-wrap gap-1.5 border-t border-neutral-100 pt-3">
            {(['payos', 'vnpay', 'stripe'] as const).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() =>
                  setDraft({
                    ...draft,
                    payment: { ...draft.payment, providers: toggleItem(draft.payment.providers, p) },
                  })
                }
                className={chip(draft.payment.providers.includes(p))}
              >
                {p.toUpperCase()}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* 03 · Notifications */}
      <div className="border border-neutral-200 bg-white p-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="text-xs font-bold text-[#0a0a0b]">03 · {isVi ? 'Thông báo' : 'Notifications'}</div>
            <div className="text-xs text-neutral-500">
              {isVi ? 'Gửi email OTP và thông báo đơn hàng tự động.' : 'Send transactional emails and instant alerts.'}
            </div>
          </div>
          <input
            type="checkbox"
            checked={draft.notification.enabled}
            onChange={(e) => setDraft({ ...draft, notification: { ...draft.notification, enabled: e.target.checked } })}
            className="h-4 w-4 accent-[#E10613]"
          />
        </div>
        {draft.notification.enabled && (
          <div className="mt-3 flex flex-wrap gap-1.5 border-t border-neutral-100 pt-3">
            {(
              [
                ['email_resend', 'Email'],
                ['smtp', 'Custom SMTP'],
                ['discord', 'Discord'],
                ['telegram', 'Telegram'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() =>
                  setDraft({
                    ...draft,
                    notification: { ...draft.notification, channels: toggleItem(draft.notification.channels, k) },
                  })
                }
                className={chip(draft.notification.channels.includes(k))}
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* 04 – 07 Grid */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="border border-neutral-200 bg-white p-3.5">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <span className="text-xs font-bold text-[#0a0a0b]">04 · {isVi ? 'Lưu trữ tệp' : 'File Storage'}</span>
            <input
              type="checkbox"
              checked={draft.file.enabled}
              onChange={(e) => setDraft({ ...draft, file: { ...draft.file, enabled: e.target.checked } })}
              className="h-4 w-4 accent-[#E10613]"
            />
          </div>
          {draft.file.enabled && (
            <div className="mt-2.5 flex gap-1.5">
              {(['r2', 'supabase'] as const).map((fp) => (
                <button
                  key={fp}
                  type="button"
                  onClick={() => setDraft({ ...draft, file: { ...draft.file, provider: fp } })}
                  className={chip(draft.file.provider === fp)}
                >
                  {fp === 'r2' ? 'Cloud Storage' : 'Built-in Storage'}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="border border-neutral-200 bg-white p-3.5">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <span className="text-xs font-bold text-[#0a0a0b]">05 · {isVi ? 'Trợ lý AI' : 'AI Assistant'}</span>
            <input
              type="checkbox"
              checked={draft.chatbot.enabled}
              onChange={(e) => setDraft({ ...draft, chatbot: { ...draft.chatbot, enabled: e.target.checked } })}
              className="h-4 w-4 accent-[#E10613]"
            />
          </div>
          {draft.chatbot.enabled && (
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {(['gemini', 'openai', 'claude'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() =>
                    setDraft({
                      ...draft,
                      chatbot: { ...draft.chatbot, llm_providers: toggleItem(draft.chatbot.llm_providers, m) },
                    })
                  }
                  className={chip(draft.chatbot.llm_providers.includes(m))}
                >
                  {m.toUpperCase()}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between border border-neutral-200 bg-white p-3.5">
          <div>
            <div className="text-xs font-bold text-[#0a0a0b]">06 · {isVi ? 'Tìm kiếm thông minh' : 'Smart Search'}</div>
            <div className="text-[11px] text-neutral-500">{isVi ? 'Tìm nhanh & lọc nhiều điều kiện' : 'Instant search & filters'}</div>
          </div>
          <input
            type="checkbox"
            checked={draft.search.enabled}
            onChange={(e) => setDraft({ ...draft, search: { ...draft.search, enabled: e.target.checked } })}
            className="h-4 w-4 accent-[#E10613]"
          />
        </div>

        <div className="flex items-center justify-between border border-neutral-200 bg-white p-3.5">
          <div>
            <div className="text-xs font-bold text-[#0a0a0b]">07 · {isVi ? 'Giao hàng & Phí ship' : 'Delivery & Shipping'}</div>
            <div className="text-[11px] text-neutral-500">{isVi ? 'Tính khoảng cách & phí vận chuyển' : 'Distance & fee calculator'}</div>
          </div>
          <input
            type="checkbox"
            checked={draft.geo.enabled}
            onChange={(e) => setDraft({ ...draft, geo: { ...draft.geo, enabled: e.target.checked } })}
            className="h-4 w-4 accent-[#E10613]"
          />
        </div>
      </div>
    </div>
  );
}
