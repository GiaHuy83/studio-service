import type { ApiGatewayClient } from '../../clients/apiGatewayClient.js';
import type { StudioStore } from '../../db/store.js';
import type { PaywallOrder } from '../../db/types.js';

export interface InvoiceIssueResult {
  invoiceNumber: string;
  invoiceFileId: string | null;
  invoiceUrl: string | null;
  emailSent: boolean;
  recipient: string | null;
}

function escapeHtml(s: string): string {
  return s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function formatMoney(amount: number, currency: string): string {
  const cur = (currency || 'VND').toUpperCase();
  if (cur === 'VND') {
    return `${new Intl.NumberFormat('vi-VN').format(amount)} VND`;
  }
  return `${new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(amount)} ${cur}`;
}

export function buildInvoiceNumber(orderId: string, now = new Date()): string {
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  const d = String(now.getUTCDate()).padStart(2, '0');
  return `INV-${y}${m}${d}-${orderId.slice(0, 8).toUpperCase()}`;
}

export function buildInvoiceHtml(params: {
  invoiceNumber: string;
  orderId: string;
  gatewayPaymentId: string;
  projectId: string;
  buyerEmail: string;
  provider: string;
  amount: number;
  currency: string;
  paidAtIso: string;
}): string {
  const formattedAmount = formatMoney(params.amount, params.currency);
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Invoice ${escapeHtml(params.invoiceNumber)}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif; background: #ffffff; color: #0a0a0a; margin: 0; padding: 40px 24px; }
    .sheet { max-width: 720px; margin: 0 auto; border: 1px solid #e5e5e5; padding: 40px; }
    .top { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #0a0a0a; padding-bottom: 20px; margin-bottom: 28px; }
    .brand { font-size: 20px; font-weight: 800; letter-spacing: -0.02em; }
    .brand-dot { display: inline-block; width: 10px; height: 10px; background: #e10600; margin-right: 8px; }
    .badge { display: inline-block; background: #0a0a0a; color: #ffffff; font-size: 11px; font-weight: 700; letter-spacing: 0.08em; padding: 4px 10px; text-transform: uppercase; }
    .meta { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-bottom: 28px; font-size: 13px; }
    .meta-label { color: #737373; font-size: 11px; text-transform: uppercase; letter-spacing: 0.06em; margin-bottom: 4px; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 24px; font-size: 14px; }
    th, td { text-align: left; padding: 12px 8px; border-bottom: 1px solid #e5e5e5; }
    th { font-size: 11px; text-transform: uppercase; letter-spacing: 0.06em; color: #737373; }
    .right { text-align: right; }
    .total-row td { border-top: 2px solid #0a0a0a; border-bottom: none; font-weight: 800; font-size: 16px; padding-top: 16px; }
    .footer { color: #737373; font-size: 12px; border-top: 1px solid #e5e5e5; padding-top: 16px; }
  </style>
</head>
<body>
  <div class="sheet">
    <div class="top">
      <div>
        <div class="brand"><span class="brand-dot"></span>Core Platform Studio</div>
        <div style="color:#737373;font-size:12px;margin-top:4px;">Payment Receipt &amp; Tax Invoice</div>
      </div>
      <div style="text-align:right;">
        <div class="badge">PAID</div>
        <div style="font-family:monospace;font-size:13px;margin-top:8px;">${escapeHtml(params.invoiceNumber)}</div>
      </div>
    </div>
    <div class="meta">
      <div>
        <div class="meta-label">Billed To</div>
        <div><strong>${escapeHtml(params.buyerEmail || 'Studio Customer')}</strong></div>
        <div style="color:#737373;margin-top:4px;">Project ID: <code>${escapeHtml(params.projectId)}</code></div>
      </div>
      <div>
        <div class="meta-label">Payment Details</div>
        <div>Paid At: ${escapeHtml(params.paidAtIso)}</div>
        <div>Provider: ${escapeHtml(params.provider.toUpperCase())}</div>
        <div>Transaction: <code>${escapeHtml(params.gatewayPaymentId)}</code></div>
        <div>Order ID: <code>${escapeHtml(params.orderId)}</code></div>
      </div>
    </div>
    <table>
      <thead>
        <tr>
          <th>Description</th>
          <th class="right">Qty</th>
          <th class="right">Amount</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>Production Source Code Export Unlock (Full-Stack Template + Docker Compose)</td>
          <td class="right">1</td>
          <td class="right">${escapeHtml(formattedAmount)}</td>
        </tr>
        <tr class="total-row">
          <td colspan="2">Total Paid</td>
          <td class="right">${escapeHtml(formattedAmount)}</td>
        </tr>
      </tbody>
    </table>
    <div class="footer">
      Thank you for building with Core Platform Studio. Keep this invoice for your records.
    </div>
  </div>
</body>
</html>`;
}

export function buildInvoiceEmailHtml(params: {
  invoiceNumber: string;
  orderId: string;
  projectId: string;
  amount: number;
  currency: string;
  provider: string;
  paidAtIso: string;
  invoiceUrl: string | null;
}): string {
  const formattedAmount = formatMoney(params.amount, params.currency);
  const btnHtml = params.invoiceUrl
    ? `<p style="margin:24px 0;"><a href="${escapeHtml(params.invoiceUrl)}" style="display:inline-block;background:#e10600;color:#ffffff;text-decoration:none;font-weight:700;padding:12px 20px;font-size:14px;">Download Invoice (${escapeHtml(params.invoiceNumber)})</a></p>`
    : '';
  return `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:600px;margin:0 auto;padding:24px;color:#0a0a0a;border:1px solid #e5e5e5;">
  <h2 style="margin:0 0 8px;">Payment Confirmed — Export Unlocked</h2>
  <p style="color:#525252;margin:0 0 20px;">Your payment for Core Platform Studio has been confirmed. You can now export and download your full-stack production template.</p>
  <table style="width:100%;border-collapse:collapse;font-size:14px;margin-bottom:16px;">
    <tr><td style="padding:8px 0;color:#737373;">Invoice Number</td><td style="padding:8px 0;text-align:right;font-weight:700;">${escapeHtml(params.invoiceNumber)}</td></tr>
    <tr><td style="padding:8px 0;color:#737373;">Order ID</td><td style="padding:8px 0;text-align:right;font-family:monospace;">${escapeHtml(params.orderId)}</td></tr>
    <tr><td style="padding:8px 0;color:#737373;">Project</td><td style="padding:8px 0;text-align:right;font-family:monospace;">${escapeHtml(params.projectId)}</td></tr>
    <tr><td style="padding:8px 0;color:#737373;">Payment Method</td><td style="padding:8px 0;text-align:right;">${escapeHtml(params.provider.toUpperCase())}</td></tr>
    <tr><td style="padding:8px 0;color:#737373;border-top:1px solid #e5e5e5;">Total Paid</td><td style="padding:8px 0;text-align:right;font-weight:800;border-top:1px solid #e5e5e5;">${escapeHtml(formattedAmount)}</td></tr>
  </table>
  ${btnHtml}
  <p style="color:#737373;font-size:12px;margin-top:20px;">Paid at ${escapeHtml(params.paidAtIso)} • Core Platform Studio</p>
</div>`;
}

/**
 * Best-effort post-payment invoice issuance & email delivery:
 * 1. Generates an HTML invoice and uploads it to File Service via API Gateway.
 * 2. Sends the invoice email via Notification Service with Idempotency-Key `invoice:<orderId>`.
 * Never throws so payment unlock & webhook acknowledgment remain 100% resilient.
 */
export async function issueAndEmailInvoice(
  deps: { store: StudioStore; gatewayClient: ApiGatewayClient },
  order: PaywallOrder,
  gatewayPaymentId: string,
): Promise<InvoiceIssueResult> {
  const paidAtIso = new Date().toISOString();
  const invoiceNumber = buildInvoiceNumber(order.id);
  const rawEmail = typeof order.metadata?.user_email === 'string' ? order.metadata.user_email.trim() : '';
  const buyerEmail = rawEmail.includes('@') ? rawEmail : '';

  let invoiceFileId: string | null = null;
  let invoiceUrl: string | null = null;

  const invoiceHtml = buildInvoiceHtml({
    invoiceNumber,
    orderId: order.id,
    gatewayPaymentId,
    projectId: order.project_id,
    buyerEmail,
    provider: order.provider,
    amount: Number(order.amount),
    currency: order.currency,
    paidAtIso,
  });

  // 1. Store invoice file via File Service (Single Gateway Rule + PLATFORM_API_GATEWAY_KEY)
  try {
    const fileName = `${invoiceNumber.toLowerCase()}.html`;
    const uploaded = await deps.gatewayClient.platformFiles.uploadFile(
      fileName,
      Buffer.from(invoiceHtml, 'utf8'),
      'text/html; charset=utf-8',
    );
    invoiceFileId = uploaded.fileId;
    invoiceUrl = uploaded.downloadUrl;

    await deps.store.updatePaywallOrderStatus(order.id, 'SUCCEEDED', undefined, undefined, {
      invoice_number: invoiceNumber,
      invoice_file_id: invoiceFileId,
      invoice_issued_at: paidAtIso,
    });
    await deps.store.appendAuditLog({
      project_id: order.project_id,
      actor: 'platform_payment_webhook',
      action: 'invoice.issued',
      details: { order_id: order.id, invoice_number: invoiceNumber, invoice_file_id: invoiceFileId },
    });
  } catch (err) {
    console.warn(`[studio-service] invoice upload to file-service failed for order ${order.id}:`, err);
  }

  // 2. Email invoice via Notification Service (idempotent per order)
  let emailSent = false;
  if (buyerEmail) {
    try {
      const emailBody = buildInvoiceEmailHtml({
        invoiceNumber,
        orderId: order.id,
        projectId: order.project_id,
        amount: Number(order.amount),
        currency: order.currency,
        provider: order.provider,
        paidAtIso,
        invoiceUrl,
      });
      await deps.gatewayClient.platformNotification.sendEmail({
        idempotencyKey: `invoice:${order.id}`,
        recipient: buyerEmail,
        subject: `[Core Studio] Invoice ${invoiceNumber} — Payment Confirmed`,
        body: emailBody,
        format: 'html',
        metadata: {
          order_id: order.id,
          project_id: order.project_id,
          invoice_number: invoiceNumber,
          ...(invoiceFileId ? { invoice_file_id: invoiceFileId } : {}),
        },
      });
      emailSent = true;
      await deps.store.appendAuditLog({
        project_id: order.project_id,
        actor: 'platform_payment_webhook',
        action: 'invoice.emailed',
        details: { order_id: order.id, invoice_number: invoiceNumber, recipient: buyerEmail },
      });
    } catch (err) {
      console.warn(`[studio-service] invoice email dispatch failed for order ${order.id}:`, err);
    }
  }

  return {
    invoiceNumber,
    invoiceFileId,
    invoiceUrl,
    emailSent,
    recipient: buyerEmail || null,
  };
}
