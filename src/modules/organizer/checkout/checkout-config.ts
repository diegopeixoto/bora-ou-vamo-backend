import { randomBytes } from 'crypto';

export const CHECKOUT_BLOCK_IDS = [
  'summary',
  'athleteData',
  'payment',
  'timer',
  'remainingSpots',
  'socialProof',
  'coupon',
  'banner',
  'shirtSize',
  'emergencyContact',
  'waiver',
  'team',
  'bloodType',
  'estimatedTime',
  'orderBumps',
  'thankYou',
  'addToCalendar',
  'backRedirect',
] as const;

export type CheckoutBlockId = (typeof CHECKOUT_BLOCK_IDS)[number];

export type CheckoutTimerMode = 'until_lot_change' | 'fixed_per_visit' | 'until_event';
export type CheckoutTimerColor = 'lime' | 'orange' | 'red' | 'white';
export type CheckoutTimerExpire =
  | 'raise_price'
  | 'hide_bar'
  | 'close_registration';

export type CheckoutExtraType =
  | 'photos'
  | 'shirt'
  | 'kit'
  | 'insurance'
  | 'transfer'
  | 'other';

export type CheckoutExtra = {
  id: string;
  type: CheckoutExtraType;
  title: string;
  description: string;
  priceCents: number;
  costCents: number;
  maxQuantity: number | null;
  enabled: boolean;
};

export type CheckoutBlockState = {
  enabled: boolean;
  order: number;
};

export type CheckoutConfig = {
  blocks: Record<CheckoutBlockId, CheckoutBlockState>;
  timer: {
    mode: CheckoutTimerMode;
    text: string;
    color: CheckoutTimerColor;
    onExpire: CheckoutTimerExpire;
    fixedSeconds: number;
  };
  fields: {
    phone: boolean;
    birthDate: boolean;
    shirtSize: boolean;
    emergencyContact: boolean;
    team: boolean;
    bloodType: boolean;
    estimatedTime: boolean;
  };
  extras: CheckoutExtra[];
  thankYouMessage: string;
  backRedirectUrl: string;
};

export const LOCKED_BLOCK_IDS: CheckoutBlockId[] = [
  'summary',
  'athleteData',
  'payment',
  'waiver',
];

const TIMER_MODES: CheckoutTimerMode[] = [
  'until_lot_change',
  'fixed_per_visit',
  'until_event',
];
const TIMER_COLORS: CheckoutTimerColor[] = ['lime', 'orange', 'red', 'white'];
const TIMER_EXPIRES: CheckoutTimerExpire[] = [
  'raise_price',
  'hide_bar',
  'close_registration',
];
const EXTRA_TYPES: CheckoutExtraType[] = [
  'photos',
  'shirt',
  'kit',
  'insurance',
  'transfer',
  'other',
];

function defaultBlocks(): Record<CheckoutBlockId, CheckoutBlockState> {
  return {
    summary: { enabled: true, order: 0 },
    athleteData: { enabled: true, order: 1 },
    payment: { enabled: true, order: 2 },
    timer: { enabled: true, order: 3 },
    remainingSpots: { enabled: true, order: 4 },
    socialProof: { enabled: true, order: 5 },
    coupon: { enabled: true, order: 6 },
    banner: { enabled: false, order: 7 },
    shirtSize: { enabled: true, order: 8 },
    emergencyContact: { enabled: true, order: 9 },
    waiver: { enabled: true, order: 10 },
    team: { enabled: true, order: 11 },
    bloodType: { enabled: false, order: 12 },
    estimatedTime: { enabled: false, order: 13 },
    orderBumps: { enabled: true, order: 14 },
    thankYou: { enabled: true, order: 15 },
    addToCalendar: { enabled: true, order: 16 },
    backRedirect: { enabled: false, order: 17 },
  };
}

export function createDefaultCheckoutConfig(): CheckoutConfig {
  return {
    blocks: defaultBlocks(),
    timer: {
      mode: 'until_lot_change',
      text: 'para o Lote 2 acabar',
      color: 'lime',
      onExpire: 'raise_price',
      fixedSeconds: 900,
    },
    fields: {
      phone: true,
      birthDate: true,
      shirtSize: true,
      emergencyContact: true,
      team: true,
      bloodType: false,
      estimatedTime: false,
    },
    extras: [],
    thankYouMessage: 'Inscrição confirmada. Te vemos na largada.',
    backRedirectUrl: '',
  };
}

function asRecord(value: unknown): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}

function asBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function asString(value: unknown, fallback: string): string {
  return typeof value === 'string' ? value : fallback;
}

function asNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function inList<T extends string>(value: unknown, list: readonly T[], fallback: T): T {
  return typeof value === 'string' && (list as readonly string[]).includes(value)
    ? (value as T)
    : fallback;
}

function sanitizeExtra(raw: unknown, index: number): CheckoutExtra | null {
  const row = asRecord(raw);
  const title = asString(row.title, '').trim();
  if (!title) return null;
  const priceCents = Math.max(0, Math.round(asNumber(row.priceCents, 0)));
  const costCents = Math.max(0, Math.round(asNumber(row.costCents, 0)));
  const maxQuantity =
    row.maxQuantity === null || row.maxQuantity === undefined
      ? null
      : Math.max(1, Math.round(asNumber(row.maxQuantity, 1)));
  return {
    id: asString(row.id, `extra-${index + 1}`).slice(0, 64),
    type: inList(row.type, EXTRA_TYPES, 'other'),
    title: title.slice(0, 120),
    description: asString(row.description, '').slice(0, 280),
    priceCents,
    costCents,
    maxQuantity,
    enabled: asBoolean(row.enabled, true),
  };
}

export function normalizeCheckoutConfig(input: unknown): CheckoutConfig {
  const defaults = createDefaultCheckoutConfig();
  const raw = asRecord(input);
  const rawBlocks = asRecord(raw.blocks);
  const rawTimer = asRecord(raw.timer);
  const rawFields = asRecord(raw.fields);
  const blocks = { ...defaults.blocks };

  for (const id of CHECKOUT_BLOCK_IDS) {
    const incoming = asRecord(rawBlocks[id]);
    const locked = LOCKED_BLOCK_IDS.includes(id);
    blocks[id] = {
      enabled: locked ? true : asBoolean(incoming.enabled, defaults.blocks[id].enabled),
      order: Math.round(asNumber(incoming.order, defaults.blocks[id].order)),
    };
  }

  blocks.shirtSize.enabled = asBoolean(rawFields.shirtSize, blocks.shirtSize.enabled);
  blocks.emergencyContact.enabled = asBoolean(
    rawFields.emergencyContact,
    blocks.emergencyContact.enabled,
  );
  blocks.team.enabled = asBoolean(rawFields.team, blocks.team.enabled);
  blocks.bloodType.enabled = asBoolean(rawFields.bloodType, blocks.bloodType.enabled);
  blocks.estimatedTime.enabled = asBoolean(
    rawFields.estimatedTime,
    blocks.estimatedTime.enabled,
  );

  const extrasRaw = Array.isArray(raw.extras) ? raw.extras : [];
  const extras = extrasRaw
    .map((item, index) => sanitizeExtra(item, index))
    .filter((item): item is CheckoutExtra => item !== null)
    .slice(0, 20);

  return {
    blocks,
    timer: {
      mode: inList(rawTimer.mode, TIMER_MODES, defaults.timer.mode),
      text: asString(rawTimer.text, defaults.timer.text).slice(0, 80),
      color: inList(rawTimer.color, TIMER_COLORS, defaults.timer.color),
      onExpire: inList(rawTimer.onExpire, TIMER_EXPIRES, defaults.timer.onExpire),
      fixedSeconds: Math.max(60, Math.round(asNumber(rawTimer.fixedSeconds, 900))),
    },
    fields: {
      phone: asBoolean(rawFields.phone, defaults.fields.phone),
      birthDate: asBoolean(rawFields.birthDate, defaults.fields.birthDate),
      shirtSize: blocks.shirtSize.enabled,
      emergencyContact: blocks.emergencyContact.enabled,
      team: blocks.team.enabled,
      bloodType: blocks.bloodType.enabled,
      estimatedTime: blocks.estimatedTime.enabled,
    },
    extras,
    thankYouMessage: asString(raw.thankYouMessage, defaults.thankYouMessage).slice(0, 280),
    backRedirectUrl: asString(raw.backRedirectUrl, '').slice(0, 500),
  };
}

export type CheckoutChange = {
  key: string;
  label: string;
};

export function diffCheckoutConfig(
  published: CheckoutConfig | null,
  draft: CheckoutConfig,
): CheckoutChange[] {
  if (!published) {
    return [{ key: 'initial', label: 'Checkout padrão do evento' }];
  }

  const changes: CheckoutChange[] = [];
  for (const id of CHECKOUT_BLOCK_IDS) {
    if (published.blocks[id].enabled !== draft.blocks[id].enabled) {
      const label = BLOCK_LABELS[id];
      changes.push({
        key: `block:${id}`,
        label: draft.blocks[id].enabled
          ? `${label} ligado`
          : `${label} desligado`,
      });
    }
  }

  if (published.timer.mode !== draft.timer.mode) {
    changes.push({ key: 'timer.mode', label: 'Modo do cronômetro alterado' });
  }
  if (published.timer.text !== draft.timer.text) {
    changes.push({ key: 'timer.text', label: 'Texto do cronômetro alterado' });
  }
  if (published.timer.color !== draft.timer.color) {
    changes.push({ key: 'timer.color', label: 'Cor da faixa alterada' });
  }
  if (published.timer.onExpire !== draft.timer.onExpire) {
    changes.push({ key: 'timer.expire', label: 'Ação ao zerar o cronômetro alterada' });
  }

  const publishedExtras = new Map(published.extras.map((extra) => [extra.id, extra]));
  const draftExtras = new Map(draft.extras.map((extra) => [extra.id, extra]));

  for (const extra of draft.extras) {
    const previous = publishedExtras.get(extra.id);
    if (!previous) {
      changes.push({
        key: `extra:new:${extra.id}`,
        label: `Order bump “${extra.title}” criado`,
      });
      continue;
    }
    if (previous.enabled !== extra.enabled) {
      changes.push({
        key: `extra:toggle:${extra.id}`,
        label: extra.enabled
          ? `Order bump “${extra.title}” ligado`
          : `Order bump “${extra.title}” pausado`,
      });
    }
    if (previous.priceCents !== extra.priceCents || previous.title !== extra.title) {
      changes.push({
        key: `extra:edit:${extra.id}`,
        label: `Order bump “${extra.title}” alterado`,
      });
    }
  }

  for (const extra of published.extras) {
    if (!draftExtras.has(extra.id)) {
      changes.push({
        key: `extra:del:${extra.id}`,
        label: `Order bump “${extra.title}” removido`,
      });
    }
  }

  if (published.thankYouMessage !== draft.thankYouMessage) {
    changes.push({ key: 'thankYou', label: 'Mensagem de obrigado alterada' });
  }
  if (published.backRedirectUrl !== draft.backRedirectUrl) {
    changes.push({ key: 'backRedirect', label: 'Back-redirect alterado' });
  }

  return changes;
}

export const BLOCK_LABELS: Record<CheckoutBlockId, string> = {
  summary: 'Resumo da inscrição',
  athleteData: 'Dados do atleta',
  payment: 'Pagamento',
  timer: 'Cronômetro do lote',
  remainingSpots: 'Vagas restantes',
  socialProof: 'Prova social',
  coupon: 'Cupom',
  banner: 'Banner',
  shirtSize: 'Tamanho da camiseta',
  emergencyContact: 'Contato de emergência',
  waiver: 'Termo de responsabilidade',
  team: 'Equipe ou assessoria',
  bloodType: 'Tipo sanguíneo',
  estimatedTime: 'Estimativa de tempo',
  orderBumps: 'Order bumps',
  thankYou: 'Mensagem de obrigado',
  addToCalendar: 'Adicionar ao calendário',
  backRedirect: 'Back-redirect',
};

export function summarizeChanges(changes: CheckoutChange[]): string {
  if (changes.length === 0) return 'Sem alterações';
  return changes.map((change) => change.label).join(' · ');
}

export function generateCheckoutPublicToken(): string {
  return randomBytes(24).toString('base64url');
}

export function toPublicCheckoutConfig(config: CheckoutConfig) {
  return {
    ...config,
    extras: config.extras
      .filter((extra) => extra.enabled)
      .map((extra) => ({
        id: extra.id,
        type: extra.type,
        title: extra.title,
        description: extra.description,
        priceCents: extra.priceCents,
        maxQuantity: extra.maxQuantity,
        enabled: extra.enabled,
      })),
  };
}
