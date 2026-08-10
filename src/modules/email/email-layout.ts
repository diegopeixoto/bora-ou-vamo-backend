import {
  EMAIL_PROJECT_CODE,
  EMAIL_PROJECT_ID,
  EMAIL_PROJECT_NAME,
  buildEmailMarker,
} from './email.constants';

const BRAND = {
  bg: '#0c0c0c',
  surface: '#141414',
  card: '#1a1a1a',
  border: '#2a2a2a',
  primary: '#ccff00',
  text: '#ffffff',
  muted: '#a8a8a8',
  footerMuted: '#6b6b6b',
};

export const EMAIL_LOGO_CID = 'bv-logo';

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
  <title>${escapeHtml(title)}</title>
  <!--[${EMAIL_PROJECT_CODE}] ${EMAIL_PROJECT_ID} · ${params.templateKey}-->
</head>
<body style="margin:0;padding:0;background:${BRAND.bg};color:${BRAND.text};font-family:Arial,Helvetica,sans-serif;-webkit-font-smoothing:antialiased;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;">
    ${escapeHtml(preheader)} · ref ${escapeHtml(marker)}
  </div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${BRAND.bg};padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:${BRAND.surface};border:1px solid ${BRAND.border};border-radius:16px;overflow:hidden;">
          <tr>
            <td style="padding:28px 28px 20px;border-bottom:1px solid ${BRAND.border};background:${BRAND.card};">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                <tr>
                  <td>
                    <img
                      src="${escapeHtml(logoSrc)}"
                      alt="${escapeHtml(EMAIL_PROJECT_NAME)}"
                      width="74"
                      height="63"
                      style="display:block;height:56px;width:auto;border:0;outline:none;text-decoration:none;"
                    />
                    <p style="margin:10px 0 0;font-size:12px;letter-spacing:1px;color:${BRAND.muted};text-transform:uppercase;">
                      Eventos que te movem
                    </p>
                  </td>
                  <td align="right" valign="top">
                    <span style="display:inline-block;padding:4px 8px;border:1px solid ${BRAND.primary};border-radius:6px;background:#1d220d;color:${BRAND.primary};font-size:10px;font-weight:700;letter-spacing:0.6px;">
                      ${EMAIL_PROJECT_CODE}
                    </span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:28px;font-size:15px;line-height:1.6;color:${BRAND.text};">
              ${params.bodyHtml}
            </td>
          </tr>
          <tr>
            <td style="padding:20px 28px 28px;border-top:1px solid ${BRAND.border};background:${BRAND.card};">
              <p style="margin:0 0 8px;font-size:13px;color:${BRAND.muted};">
                Dúvidas? Responda este e-mail ou fale com o suporte.
              </p>
              <p style="margin:0;font-size:12px;color:${BRAND.footerMuted};">
                © ${new Date().getFullYear()} ${EMAIL_PROJECT_NAME} · Bahia, Brasil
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

export function primaryButton(label: string, href: string): string {
  return `<a href="${escapeHtml(href)}" style="display:inline-block;margin:8px 0;padding:12px 22px;background:${BRAND.primary};color:#111111;text-decoration:none;font-weight:700;font-size:13px;letter-spacing:0.8px;text-transform:uppercase;border-radius:10px;">${escapeHtml(label)}</a>`;
}

export function highlightBox(content: string): string {
  return `<div style="margin:16px 0;padding:16px 18px;border:1px solid ${BRAND.border};border-radius:12px;background:${BRAND.card};">${content}</div>`;
}
