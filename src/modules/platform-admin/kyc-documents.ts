export const KYC_DOC_LABELS: Record<string, string> = {
  contrato: 'Contrato social ou MEI',
  'doc-responsavel': 'Documento do responsável',
  selfie: 'Selfie com o documento',
  comprovante: 'Comprovante de endereço',
};

export const KYC_DOC_ORDER = [
  'contrato',
  'doc-responsavel',
  'selfie',
  'comprovante',
] as const;

export type KycRejectedDocument = {
  type: string;
  reason: string;
  label: string;
};

export function kycDocLabel(type: string): string {
  return KYC_DOC_LABELS[type] ?? type;
}

export function parseKycRejectedDocuments(raw: unknown): KycRejectedDocument[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => {
      if (!item || typeof item !== 'object') return null;
      const row = item as { type?: string; reason?: string };
      const type = typeof row.type === 'string' ? row.type.trim() : '';
      const reason = typeof row.reason === 'string' ? row.reason.trim() : '';
      if (!type || reason.length < 5) return null;
      return { type, reason, label: kycDocLabel(type) };
    })
    .filter((item): item is KycRejectedDocument => item !== null);
}

export function buildKycRejectionMotivo(
  observation: string | null | undefined,
  rejectedDocuments: KycRejectedDocument[],
): string {
  const parts: string[] = [];
  const obs = observation?.trim();
  if (obs) parts.push(obs);
  for (const doc of rejectedDocuments) {
    parts.push(`${doc.label}: ${doc.reason}`);
  }
  return parts.join('\n');
}

export type ParsedKycDocument = {
  type: string;
  label: string;
  fileName: string;
  url: string | null;
  kind: 'image' | 'pdf' | 'other';
};

function detectKind(fileNameOrUrl: string): 'image' | 'pdf' | 'other' {
  const value = fileNameOrUrl.toLowerCase();
  if (value.includes('.pdf') || value.includes('application/pdf')) return 'pdf';
  if (/\.(png|jpe?g|gif|webp|bmp)(\?|$)/i.test(value)) return 'image';
  if (value.startsWith('http') && !value.includes('.pdf')) return 'image';
  return 'other';
}

function labelForType(type: string, index: number): string {
  if (KYC_DOC_LABELS[type]) return KYC_DOC_LABELS[type];
  const fallbackType = KYC_DOC_ORDER[index];
  if (fallbackType && KYC_DOC_LABELS[fallbackType]) {
    return KYC_DOC_LABELS[fallbackType];
  }
  return `Documento ${index + 1}`;
}

function parseSingle(raw: unknown, index: number): ParsedKycDocument {
  if (typeof raw === 'string') {
    if (raw.startsWith('local://')) {
      const rest = raw.slice('local://'.length);
      const slash = rest.indexOf('/');
      const type = slash >= 0 ? rest.slice(0, slash) : rest || `doc-${index + 1}`;
      const fileName = slash >= 0 ? rest.slice(slash + 1) : rest;
      const maybeUrl =
        fileName.startsWith('http://') || fileName.startsWith('https://')
          ? fileName
          : null;
      return {
        type,
        label: labelForType(type, index),
        fileName: maybeUrl ? maybeUrl.split('/').pop() || fileName : fileName,
        url: maybeUrl,
        kind: detectKind(fileName),
      };
    }

    const type = KYC_DOC_ORDER[index] ?? `doc-${index + 1}`;
    const fileName = raw.split('/').pop()?.split('?')[0] || `documento-${index + 1}`;
    return {
      type,
      label: labelForType(type, index),
      fileName,
      url: raw.startsWith('http://') || raw.startsWith('https://') ? raw : null,
      kind: detectKind(raw),
    };
  }

  if (raw && typeof raw === 'object') {
    const item = raw as {
      type?: string;
      label?: string;
      fileName?: string;
      url?: string;
    };
    const type = item.type || KYC_DOC_ORDER[index] || `doc-${index + 1}`;
    const url =
      item.url && (item.url.startsWith('http://') || item.url.startsWith('https://'))
        ? item.url
        : null;
    const fileName = item.fileName || url?.split('/').pop() || `documento-${index + 1}`;
    return {
      type,
      label: item.label || labelForType(type, index),
      fileName,
      url,
      kind: detectKind(url || fileName),
    };
  }

  const type = KYC_DOC_ORDER[index] ?? `doc-${index + 1}`;
  return {
    type,
    label: labelForType(type, index),
    fileName: `documento-${index + 1}`,
    url: null,
    kind: 'other',
  };
}

export function parseKycDocuments(raw: unknown): ParsedKycDocument[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((item, index) => parseSingle(item, index));
}

export function toKycDocumentUrls(raw: unknown): string[] | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  return raw.map((item) => {
    if (typeof item === 'string') return item;
    if (item && typeof item === 'object' && 'url' in item) {
      const url = (item as { url?: string }).url;
      return typeof url === 'string' ? url : String(item);
    }
    return String(item);
  });
}
