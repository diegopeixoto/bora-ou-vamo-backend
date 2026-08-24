import { BibAssignmentMode, Prisma } from '@prisma/client';

type Tx = Prisma.TransactionClient;

/**
 * Atribui número de peito se o evento estiver em modo AUTO e a inscrição ainda não tiver bib.
 * Usa UPDATE ... RETURNING no contador do evento para evitar duplicata sob concorrência.
 */
export async function assignBibIfNeeded(
  tx: Tx,
  registrationId: string,
): Promise<string | null> {
  const registration = await tx.registration.findUnique({
    where: { id: registrationId },
    select: {
      id: true,
      bib: true,
      event: {
        select: {
          id: true,
          bibEnabled: true,
          bibMode: true,
        },
      },
    },
  });

  if (!registration) return null;
  if (registration.bib) return registration.bib;

  const event = registration.event;
  if (!event.bibEnabled || event.bibMode !== BibAssignmentMode.AUTO) {
    return null;
  }

  for (let attempt = 0; attempt < 8; attempt += 1) {
    const rows = await tx.$queryRaw<Array<{ assigned: number }>>`
      UPDATE "Event"
      SET "bibNextNumber" = COALESCE("bibNextNumber", "bibStartNumber", 1) + 1
      WHERE id = ${event.id}::uuid
        AND "bibEnabled" = true
        AND "bibMode" = 'AUTO'::"BibAssignmentMode"
      RETURNING ("bibNextNumber" - 1)::int AS assigned
    `;

    const assigned = rows[0]?.assigned;
    if (assigned == null || !Number.isFinite(assigned)) {
      return null;
    }

    const bib = String(assigned);
    try {
      await tx.registration.update({
        where: { id: registrationId },
        data: { bib },
      });
      return bib;
    } catch (error) {
      if (!isUniqueConstraintError(error)) {
        throw error;
      }
    }
  }

  throw new Error('Não foi possível atribuir um número de peito disponível');
}

function isUniqueConstraintError(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2002'
  );
}

export function resolveBibConfigForWrite(input: {
  bibEnabled?: boolean;
  bibMode?: BibAssignmentMode | null;
  bibStartNumber?: number | null;
  existing?: {
    bibEnabled: boolean;
    bibMode: BibAssignmentMode | null;
    bibStartNumber: number | null;
    bibNextNumber: number | null;
  };
}): {
  bibEnabled: boolean;
  bibMode: BibAssignmentMode | null;
  bibStartNumber: number | null;
  bibNextNumber: number | null;
} {
  const enabled =
    input.bibEnabled !== undefined
      ? Boolean(input.bibEnabled)
      : Boolean(input.existing?.bibEnabled);

  if (!enabled) {
    return {
      bibEnabled: false,
      bibMode: null,
      bibStartNumber: null,
      bibNextNumber: null,
    };
  }

  const mode =
    input.bibMode !== undefined && input.bibMode !== null
      ? input.bibMode
      : (input.existing?.bibMode ?? BibAssignmentMode.AUTO);

  const rawStart =
    input.bibStartNumber !== undefined
      ? input.bibStartNumber
      : (input.existing?.bibStartNumber ?? null);

  const startNormalized =
    mode === BibAssignmentMode.AUTO
      ? Math.max(1, Math.floor(rawStart ?? 1))
      : rawStart != null && rawStart > 0
        ? Math.floor(rawStart)
        : null;

  let next = input.existing?.bibNextNumber ?? null;
  if (mode === BibAssignmentMode.AUTO && next == null) {
    next = startNormalized ?? 1;
  }

  return {
    bibEnabled: true,
    bibMode: mode,
    bibStartNumber: startNormalized,
    bibNextNumber: mode === BibAssignmentMode.AUTO ? (next ?? startNormalized ?? 1) : next,
  };
}
