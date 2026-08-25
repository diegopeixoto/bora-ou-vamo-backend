import {
  EMAIL_PROJECT_CODE,
  EMAIL_PROJECT_ID,
  EMAIL_PROJECT_NAME,
  buildEmailMarker,
} from './email.constants';

const BRAND = {
  bg: '#0a0a0a',
  surface: '#141414',
  card: '#1e1e1e',
  border: '#252525',
  primary: '#ccff00',
  primarySoft: '#1d220d',
  text: '#ffffff',
  muted: '#a8a8a8',
  footerMuted: '#707070',
};

const FONT_DISPLAY =
  "'Bebas Neue',Impact,'Arial Black',Arial,Helvetica,sans-serif";
const FONT_BODY = "Inter,Arial,Helvetica,sans-serif";

export const EMAIL_LOGO_CID = 'bv-logo';

const FOOTER_LINKS = {
  terms: 'https://boraouvamo.com.br/termos',
  privacy: 'https://boraouvamo.com.br/privacidade',
  unsubscribe: 'https://boraouvamo.com.br/preferencias',
};

export function wrapEmailLayout(params: {
  templateKey: string;
  preheader?: string;
  title?: string;
  bodyHtml: string;
  logoSrc?: string;
}): string {
  const marker = buildEmailMarker(params.templateKey);
  const preheader = params.preheader ?? '';
  const title = params.title ?? EMAIL_PROJECT_NAME;
  const logoSrc = params.logoSrc ?? `cid:${EMAIL_LOGO_CID}`;

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="x-bv-project" content="${EMAIL_PROJECT_ID}" />
  <meta name="x-bv-marker" content="${marker}" />
  <meta name="color-scheme" content="dark" />
  <title>${escapeHtml(title)}</title>
  <!--[${EMAIL_PROJECT_CODE}] ${EMAIL_PROJECT_ID} · ${params.templateKey}-->
  <link href="https://fonts.googleapis.com/css2?family=Bebas+Neue&family=Inter:wght@400;600;700&display=swap" rel="stylesheet" />
</head>
<body style="margin:0;padding:0;background:${BRAND.bg};color:${BRAND.text};font-family:${FONT_BODY};-webkit-font-smoothing:antialiased;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;">
    ${escapeHtml(preheader)} · ref ${escapeHtml(marker)}
  </div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${BRAND.bg};padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:${BRAND.surface};border:1px solid ${BRAND.border};border-radius:16px;overflow:hidden;">
          <tr>
            <td style="padding:40px 48px 0;">
              <img
                src="${escapeHtml(logoSrc)}"
                alt="${escapeHtml(EMAIL_PROJECT_NAME)}"
                width="84"
                height="71"
                style="display:block;height:71px;width:84px;border:0;outline:none;text-decoration:none;"
              />
            </td>
          </tr>
          <tr>
            <td style="padding:32px 48px 0;">
              <div style="height:1px;background:${BRAND.border};line-height:1px;font-size:1px;">&nbsp;</div>
            </td>
          </tr>
          <tr>
            <td style="padding:36px 48px 40px;font-size:15px;line-height:1.65;color:${BRAND.text};">
              ${params.bodyHtml}
            </td>
          </tr>
          <tr>
            <td style="padding:0 48px 40px;">
              <div style="height:1px;background:${BRAND.border};line-height:1px;font-size:1px;margin-bottom:22px;">&nbsp;</div>
              <p style="margin:0 0 16px;font-family:${FONT_BODY};font-size:11.5px;line-height:1.6;color:${BRAND.footerMuted};">
                Este é um e-mail automático. Se precisar de ajuda, fale com a gente pelo app — a gente responde em até 2 horas.
              </p>
              <p style="margin:0 0 10px;font-family:${FONT_BODY};font-size:11.5px;line-height:1.4;color:${BRAND.muted};">
                <a href="${FOOTER_LINKS.terms}" style="color:${BRAND.muted};text-decoration:none;">Termos de uso</a>
                &nbsp;&nbsp;·&nbsp;&nbsp;
                <a href="${FOOTER_LINKS.privacy}" style="color:${BRAND.muted};text-decoration:none;">Privacidade</a>
                &nbsp;&nbsp;·&nbsp;&nbsp;
                <a href="${FOOTER_LINKS.unsubscribe}" style="color:${BRAND.muted};text-decoration:none;">Cancelar estes avisos</a>
              </p>
              <p style="margin:0;font-family:${FONT_BODY};font-size:11px;line-height:1.4;color:${BRAND.footerMuted};">
                ${escapeHtml(EMAIL_PROJECT_NAME)} · Salvador, BA
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function applyTemplateVars(
  html: string,
  vars: Record<string, string>,
  options?: { rawKeys?: string[] },
): string {
  return Object.entries(vars).reduce((acc, [key, value]) => {
    const pattern = new RegExp(`\\{\\{\\s*${key}\\s*\\}\\}`, 'g');
    const replacement = options?.rawKeys?.includes(key)
      ? value
      : escapeHtml(value);
    return acc.replace(pattern, replacement);
  }, html);
}

export function emailTitle(
  text: string,
  options?: { accent?: boolean; size?: number },
): string {
  const color = options?.accent ? BRAND.primary : BRAND.text;
  const size = options?.size ?? 38;
  return `<p style="margin:0 0 12px;font-family:${FONT_DISPLAY};font-size:${size}px;line-height:1.15;letter-spacing:0.8px;color:${color};text-transform:uppercase;">${escapeHtml(text)}</p>`;
}

export function emailLead(html: string): string {
  return `<p style="margin:0 0 20px;font-family:${FONT_BODY};font-size:15px;line-height:1.65;color:${BRAND.muted};">${html}</p>`;
}

export function primaryButton(label: string, href: string): string {
  return `<a href="${escapeHtml(href)}" style="display:block;box-sizing:border-box;width:100%;margin:8px 0;padding:16px 22px;background:${BRAND.primary};color:#0a0a0a;text-decoration:none;font-family:${FONT_DISPLAY};font-size:23px;line-height:1.2;letter-spacing:1.2px;text-align:center;text-transform:uppercase;border-radius:29px;">${escapeHtml(label)}</a>`;
}

export function secondaryButton(label: string, href: string): string {
  return `<a href="${escapeHtml(href)}" style="display:block;box-sizing:border-box;width:100%;margin:8px 0;padding:14px 22px;background:transparent;color:${BRAND.text};text-decoration:none;font-family:${FONT_DISPLAY};font-size:21px;line-height:1.2;letter-spacing:1.2px;text-align:center;text-transform:uppercase;border:1px solid #4d4d4d;border-radius:26px;">${escapeHtml(label)}</a>`;
}

export function halfButton(label: string, href: string): string {
  return `<a href="${escapeHtml(href)}" style="display:inline-block;box-sizing:border-box;width:100%;padding:14px 12px;background:transparent;color:${BRAND.text};text-decoration:none;font-family:${FONT_BODY};font-size:11.5px;font-weight:600;line-height:1.2;text-align:center;border:1px solid #4d4d4d;border-radius:10px;">${escapeHtml(label)}</a>`;
}

export function highlightBox(content: string): string {
  return `<div style="margin:16px 0;padding:16px 18px;border:1px solid ${BRAND.border};border-radius:14px;background:${BRAND.card};">${content}</div>`;
}

export function accentBox(content: string): string {
  return `<div style="margin:16px 0;padding:18px;border:1.4px solid ${BRAND.primary};border-radius:14px;background:${BRAND.primarySoft};">${content}</div>`;
}

export function codeBox(params: {
  label?: string;
  code: string;
  hint?: string;
}): string {
  const label = params.label ?? 'SEU CÓDIGO';
  const hint = params.hint ?? 'Vale por 15 minutos';
  return `<div style="margin:20px 0;padding:22px 16px;border:1.4px solid ${BRAND.primary};border-radius:14px;background:${BRAND.primarySoft};text-align:center;">
  <p style="margin:0 0 8px;font-family:${FONT_BODY};font-size:9.5px;font-weight:700;letter-spacing:1.6px;color:${BRAND.primary};text-transform:uppercase;">${escapeHtml(label)}</p>
  <p style="margin:0 0 8px;font-family:${FONT_DISPLAY};font-size:56px;line-height:1;letter-spacing:8px;color:${BRAND.text};">${escapeHtml(params.code)}</p>
  <p style="margin:0;font-family:${FONT_BODY};font-size:12px;color:${BRAND.muted};">${escapeHtml(hint)}</p>
</div>`;
}

export function noticeBox(params: {
  title: string;
  text: string;
  tone?: 'neutral' | 'warning';
}): string {
  const tone = params.tone ?? 'neutral';
  const bg = tone === 'warning' ? '#291c0d' : BRAND.card;
  const border = tone === 'warning' ? '#e8a33d' : BRAND.border;
  return `<div style="margin:20px 0;padding:18px 18px 18px 16px;border:1px solid ${border};border-radius:12px;background:${bg};">
  <p style="margin:0 0 6px;font-family:${FONT_BODY};font-size:13.5px;font-weight:600;color:${BRAND.text};">${escapeHtml(params.title)}</p>
  <p style="margin:0;font-family:${FONT_BODY};font-size:12.5px;line-height:1.55;color:${BRAND.muted};">${escapeHtml(params.text)}</p>
</div>`;
}

export function sectionLabel(text: string): string {
  return `<p style="margin:24px 0 10px;font-family:${FONT_BODY};font-size:9.5px;font-weight:700;letter-spacing:1.6px;color:${BRAND.footerMuted};text-transform:uppercase;">${escapeHtml(text)}</p>`;
}

export function eventCard(params: {
  name: string;
  line1: string;
  line2: string;
  thumbSrc?: string;
}): string {
  const thumb = params.thumbSrc
    ? `<img src="${escapeHtml(params.thumbSrc)}" alt="" width="120" height="84" style="display:block;width:120px;height:84px;object-fit:cover;border-radius:10px;border:0;" />`
    : `<div style="width:120px;height:84px;border-radius:10px;background:${BRAND.card};border:1px solid ${BRAND.border};"></div>`;

  return `<div style="margin:16px 0;padding:16px;border:1px solid ${BRAND.border};border-radius:14px;background:${BRAND.card};">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
    <tr>
      <td width="120" valign="top">${thumb}</td>
      <td width="16"></td>
      <td valign="middle">
        <p style="margin:0 0 6px;font-family:${FONT_DISPLAY};font-size:26px;line-height:1.15;letter-spacing:0.6px;color:${BRAND.text};text-transform:uppercase;">${escapeHtml(params.name)}</p>
        <p style="margin:0 0 4px;font-family:${FONT_BODY};font-size:12.5px;color:${BRAND.primary};">${escapeHtml(params.line1)}</p>
        <p style="margin:0;font-family:${FONT_BODY};font-size:12px;color:${BRAND.footerMuted};">${escapeHtml(params.line2)}</p>
      </td>
    </tr>
  </table>
</div>`;
}

export function ticketBox(params: {
  qrCode: string;
  hint?: string;
}): string {
  const hint = params.hint ?? 'Apresente este código na retirada do kit';
  return `<div style="margin:16px 0;padding:22px 16px;border:1.4px solid ${BRAND.primary};border-radius:14px;background:${BRAND.card};text-align:center;">
  <p style="margin:0 0 12px;font-family:${FONT_BODY};font-size:9.5px;font-weight:700;letter-spacing:1.6px;color:${BRAND.primary};text-transform:uppercase;">SEU INGRESSO</p>
  <div style="display:inline-block;padding:8px;background:#ffffff;border-radius:10px;">
    <img src="https://api.qrserver.com/v1/create-qr-code/?size=144x144&margin=0&data=${encodeURIComponent(params.qrCode.includes('{{') ? 'BV' : params.qrCode)}" alt="QR do ingresso" width="144" height="144" style="display:block;width:144px;height:144px;border:0;" />
  </div>
  <p style="margin:12px 0 0;font-family:${FONT_BODY};font-size:12.5px;color:${BRAND.muted};">${escapeHtml(hint)}</p>
</div>`;
}

export function summaryBox(
  rows: Array<{ label: string; value: string; emphasize?: boolean }>,
): string {
  const lines = rows
    .map((row, index) => {
      const valueColor = row.emphasize ? BRAND.primary : BRAND.text;
      const valueWeight = row.emphasize ? 700 : 600;
      const valueSize = row.emphasize ? '16px' : '12.5px';
      const topPad = index === 0 ? '0' : '10px';
      return `<tr>
  <td style="padding:${topPad} 0 0;font-family:${FONT_BODY};font-size:12px;color:${BRAND.footerMuted};">${escapeHtml(row.label)}</td>
  <td align="right" style="padding:${topPad} 0 0;font-family:${FONT_BODY};font-size:${valueSize};color:${valueColor};font-weight:${valueWeight};">${escapeHtml(row.value)}</td>
</tr>`;
    })
    .join('');

  return `<div style="margin:8px 0 16px;padding:16px;border:1px solid ${BRAND.border};border-radius:14px;background:${BRAND.card};">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${lines}</table>
</div>`;
}

export function checklistItem(title: string, detail: string): string {
  return `<div style="margin:0 0 10px;padding:12px 16px;border:1px solid ${BRAND.border};border-radius:12px;background:${BRAND.card};">
  <p style="margin:0 0 2px;font-family:${FONT_BODY};font-size:13.5px;font-weight:600;color:${BRAND.text};">${escapeHtml(title)}</p>
  <p style="margin:0;font-family:${FONT_BODY};font-size:11.5px;line-height:1.45;color:${BRAND.footerMuted};">${escapeHtml(detail)}</p>
</div>`;
}

export function checkLine(text: string): string {
  return `<p style="margin:0 0 14px;font-family:${FONT_BODY};font-size:13.5px;line-height:1.4;color:${BRAND.muted};">✓&nbsp;&nbsp;${escapeHtml(text)}</p>`;
}

export function verifiedBadge(): string {
  return `<div style="margin:0 0 22px;width:64px;height:64px;border-radius:32px;background:${BRAND.primarySoft};border:1.6px solid ${BRAND.primary};text-align:center;line-height:64px;font-size:28px;color:${BRAND.primary};">✓</div>`;
}

export function weatherBox(params: { title: string; text: string }): string {
  return `<div style="margin:16px 0;padding:18px 18px 18px 16px;border:1.3px solid ${BRAND.primary};border-radius:12px;background:${BRAND.primarySoft};">
  <p style="margin:0 0 6px;font-family:${FONT_BODY};font-size:13.5px;font-weight:600;color:${BRAND.text};">${escapeHtml(params.title)}</p>
  <p style="margin:0;font-family:${FONT_BODY};font-size:12px;line-height:1.55;color:${BRAND.muted};">${escapeHtml(params.text)}</p>
</div>`;
}

export function amountBox(params: {
  label: string;
  amount: string;
  hint: string;
}): string {
  return `<div style="margin:16px 0;padding:20px 18px;border:1.4px solid ${BRAND.primary};border-radius:14px;background:${BRAND.primarySoft};">
  <p style="margin:0 0 6px;font-family:${FONT_BODY};font-size:9.5px;font-weight:700;letter-spacing:1.6px;color:${BRAND.primary};text-transform:uppercase;">${escapeHtml(params.label)}</p>
  <p style="margin:0 0 8px;font-family:${FONT_DISPLAY};font-size:46px;line-height:1;letter-spacing:0.6px;color:${BRAND.text};">${escapeHtml(params.amount)}</p>
  <p style="margin:0;font-family:${FONT_BODY};font-size:12px;color:${BRAND.muted};">${escapeHtml(params.hint)}</p>
</div>`;
}

export function altText(text: string): string {
  return `<p style="margin:12px 0 0;font-family:${FONT_BODY};font-size:12.5px;line-height:1.6;color:${BRAND.footerMuted};">${escapeHtml(text)}</p>`;
}
