/** Identificador único do projeto nos e-mails (domínio compartilhado com outros apps). */
export const EMAIL_PROJECT_ID = 'bora-ou-vamo';
export const EMAIL_PROJECT_CODE = 'BV';
export const EMAIL_PROJECT_NAME = 'Bora ou Vamo';

export const EMAIL_HEADER_PROJECT = 'X-BV-Project';
export const EMAIL_HEADER_TEMPLATE = 'X-BV-Template';
export const EMAIL_HEADER_MARKER = 'X-BV-Marker';

export function buildEmailMarker(templateKey: string): string {
  return `${EMAIL_PROJECT_CODE}:${EMAIL_PROJECT_ID}:${templateKey}`;
}
