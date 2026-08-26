import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  LotStatus,
  Prisma,
  RegistrationStatus,
} from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { AuthenticatedUser } from '../../auth/types/auth.types';
import {
  CheckoutConfig,
  createDefaultCheckoutConfig,
  diffCheckoutConfig,
  generateCheckoutPublicToken,
  normalizeCheckoutConfig,
  summarizeChanges,
} from './checkout-config';
import { PublishCheckoutDto, SaveCheckoutDraftDto } from './dto/checkout.dto';

type EventForCheckout = Prisma.EventGetPayload<{
  include: {
    distances: true;
    lots: true;
  };
}>;

@Injectable()
export class OrganizerCheckoutService {
  constructor(private readonly prisma: PrismaService) {}

  async getOrganizerCheckout(user: AuthenticatedUser, eventId: string) {
    const event = await this.requireEvent(user, eventId);
    const checkout = await this.getOrCreate(event, user);
    return this.toOrganizerDto(event, checkout);
  }

  async saveDraft(
    user: AuthenticatedUser,
    eventId: string,
    dto: SaveCheckoutDraftDto,
  ) {
    const event = await this.requireEvent(user, eventId);
    const checkout = await this.getOrCreate(event, user);
    const draft = normalizeCheckoutConfig(dto.draft);

    const updated = await this.prisma.eventCheckout.update({
      where: { id: checkout.id },
      data: { draft: draft as Prisma.InputJsonValue },
      include: { versions: { orderBy: { publishedAt: 'desc' } } },
    });

    return this.toOrganizerDto(event, updated);
  }

  async discardDraft(user: AuthenticatedUser, eventId: string) {
    const event = await this.requireEvent(user, eventId);
    const checkout = await this.getOrCreate(event, user);
    const published = checkout.published
      ? normalizeCheckoutConfig(checkout.published)
      : createDefaultCheckoutConfig();

    const updated = await this.prisma.eventCheckout.update({
      where: { id: checkout.id },
      data: { draft: published as Prisma.InputJsonValue },
      include: { versions: { orderBy: { publishedAt: 'desc' } } },
    });

    return this.toOrganizerDto(event, updated);
  }

  async publish(
    user: AuthenticatedUser,
    eventId: string,
    dto: PublishCheckoutDto,
  ) {
    const event = await this.requireEvent(user, eventId);
    const checkout = await this.getOrCreate(event, user);
    const draft = normalizeCheckoutConfig(checkout.draft);
    const published = checkout.published
      ? normalizeCheckoutConfig(checkout.published)
      : null;
    const changes = diffCheckoutConfig(published, draft);
    if (changes.length === 0) {
      throw new BadRequestException('Não há alterações para publicar');
    }

    const name = dto.name.trim();
    if (!name) {
      throw new BadRequestException('Informe o nome da versão');
    }

    const publisherName = await this.resolvePublisherName(user);

    const updated = await this.prisma.$transaction(async (tx) => {
      const version = await tx.eventCheckoutVersion.create({
        data: {
          eventId: event.id,
          checkoutId: checkout.id,
          name,
          snapshot: draft as Prisma.InputJsonValue,
          changeSummary: summarizeChanges(changes),
          publishedByUserId: user.id,
          publishedByName: publisherName,
        },
      });

      return tx.eventCheckout.update({
        where: { id: checkout.id },
        data: {
          published: draft as Prisma.InputJsonValue,
          publishedVersionId: version.id,
        },
        include: { versions: { orderBy: { publishedAt: 'desc' } } },
      });
    });

    return this.toOrganizerDto(event, updated);
  }

  async restoreVersion(
    user: AuthenticatedUser,
    eventId: string,
    versionId: string,
  ) {
    const event = await this.requireEvent(user, eventId);
    const checkout = await this.getOrCreate(event, user);
    const version = checkout.versions.find((item) => item.id === versionId);
    if (!version) {
      throw new NotFoundException('Versão não encontrada');
    }

    const snapshot = normalizeCheckoutConfig(version.snapshot);
    const updated = await this.prisma.eventCheckout.update({
      where: { id: checkout.id },
      data: { draft: snapshot as Prisma.InputJsonValue },
      include: { versions: { orderBy: { publishedAt: 'desc' } } },
    });

    return this.toOrganizerDto(event, updated);
  }

  resolveExtrasFromConfig(config: CheckoutConfig, extraIds: string[]) {
    const wanted = new Set(extraIds);
    return config.extras.filter(
      (extra) => extra.enabled && wanted.has(extra.id),
    );
  }

  async getPublishedConfig(eventId: string): Promise<CheckoutConfig> {
    const checkout = await this.prisma.eventCheckout.findUnique({
      where: { eventId },
    });
    if (checkout?.published) {
      return normalizeCheckoutConfig(checkout.published);
    }
    return createDefaultCheckoutConfig();
  }

  private async requireEvent(user: AuthenticatedUser, eventId: string) {
    const membership = await this.prisma.organizationMember.findFirst({
      where: { userId: user.id },
      orderBy: { createdAt: 'asc' },
    });
    if (!membership) {
      throw new NotFoundException('Organização não encontrada para este usuário');
    }

    const event = await this.prisma.event.findFirst({
      where: { id: eventId, deletedAt: null },
      include: {
        distances: { orderBy: { createdAt: 'asc' } },
        lots: { orderBy: { number: 'asc' } },
      },
    });

    if (!event) {
      throw new NotFoundException('Evento não encontrado');
    }
    if (event.organizationId !== membership.organizationId) {
      throw new ForbiddenException('Evento não pertence à sua organização');
    }

    return event;
  }

  private async getOrCreate(
    event: EventForCheckout,
    user: AuthenticatedUser,
  ) {
    const existing = await this.prisma.eventCheckout.findUnique({
      where: { eventId: event.id },
      include: { versions: { orderBy: { publishedAt: 'desc' } } },
    });
    if (existing) return existing;

    const defaults = createDefaultCheckoutConfig();
    const publisherName = await this.resolvePublisherName(user);
    const publicToken = await this.allocatePublicToken();

    return this.prisma.$transaction(async (tx) => {
      const created = await tx.eventCheckout.create({
        data: {
          eventId: event.id,
          publicToken,
          draft: defaults as Prisma.InputJsonValue,
          published: defaults as Prisma.InputJsonValue,
        },
      });

      const version = await tx.eventCheckoutVersion.create({
        data: {
          eventId: event.id,
          checkoutId: created.id,
          name: 'Publicação inicial',
          snapshot: defaults as Prisma.InputJsonValue,
          changeSummary: 'Checkout padrão do evento',
          publishedByUserId: user.id,
          publishedByName: publisherName,
        },
      });

      return tx.eventCheckout.update({
        where: { id: created.id },
        data: { publishedVersionId: version.id },
        include: { versions: { orderBy: { publishedAt: 'desc' } } },
      });
    });
  }

  private async toOrganizerDto(
    event: EventForCheckout,
    checkout: Prisma.EventCheckoutGetPayload<{
      include: { versions: true };
    }>,
  ) {
    const draft = normalizeCheckoutConfig(checkout.draft);
    const published = checkout.published
      ? normalizeCheckoutConfig(checkout.published)
      : null;
    const unpublishedChanges = diffCheckoutConfig(published, draft);
    const openCheckouts = await this.prisma.registration.count({
      where: {
        eventId: event.id,
        status: RegistrationStatus.PENDING_PAYMENT,
      },
    });

    return {
      eventId: event.id,
      publicToken: checkout.publicToken,
      active: checkout.active,
      draft,
      published,
      hasUnpublishedChanges: unpublishedChanges.length > 0,
      unpublishedChanges,
      openCheckouts,
      preview: await this.toPreview(event),
      versions: checkout.versions
        .slice()
        .sort((a, b) => b.publishedAt.getTime() - a.publishedAt.getTime())
        .map((version) => ({
          id: version.id,
          name: version.name,
          changeSummary: version.changeSummary,
          publishedAt: version.publishedAt.toISOString(),
          publishedByName: version.publishedByName,
          conversionBefore: version.conversionBefore,
          conversionAfter: version.conversionAfter,
          visits: version.visits,
          isLive: version.id === checkout.publishedVersionId,
          snapshot: normalizeCheckoutConfig(version.snapshot),
        })),
    };
  }

  private async toPreview(event: EventForCheckout) {
    const confirmedCount = await this.prisma.registration.count({
      where: {
        eventId: event.id,
        status: RegistrationStatus.CONFIRMED,
      },
    });

    const totalVacancies = event.distances.reduce<number | null>(
      (acc, distance) => {
        if (distance.totalVacancies == null) return acc;
        return (acc ?? 0) + distance.totalVacancies;
      },
      null,
    );

    const currentLot =
      event.lots.find((lot) => lot.status === LotStatus.ACTIVE) ??
      event.lots.find((lot) => lot.status === LotStatus.SCHEDULED) ??
      null;
    const nextLot = currentLot
      ? event.lots.find((lot) => lot.number === currentLot.number + 1) ?? null
      : null;

    const priceCents = currentLot?.priceCents ?? event.priceFromCents;
    const remainingSpots =
      totalVacancies == null ? null : Math.max(totalVacancies - confirmedCount, 0);

    return {
      eventId: event.id,
      slug: event.slug,
      title: event.title,
      coverUrl: event.coverUrl,
      startsAt: event.startsAt.toISOString(),
      startTime: event.startTime,
      city: event.city,
      state: event.state,
      place: event.place,
      priceCents,
      confirmedCount,
      remainingSpots,
      allowCoupons: event.allowCoupons,
      acceptPix: event.acceptPix,
      acceptCard: event.acceptCard,
      acceptBoleto: event.acceptBoleto,
      maxCardInstallments: event.maxCardInstallments,
      currentLot: currentLot ? this.toLotPreview(currentLot) : null,
      nextLot: nextLot ? this.toLotPreview(nextLot) : null,
      distanceLabels: event.distances.map((distance) => distance.label),
    };
  }

  private toLotPreview(lot: EventForCheckout['lots'][number]) {
    return {
      id: lot.id,
      number: lot.number,
      name: lot.name,
      priceCents: lot.priceCents,
      endsAt: lot.endsAt?.toISOString() ?? null,
      totalVacancies: lot.totalVacancies,
      soldCount: lot.soldCount,
    };
  }

  private async allocatePublicToken() {
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const publicToken = generateCheckoutPublicToken();
      const exists = await this.prisma.eventCheckout.findUnique({
        where: { publicToken },
        select: { id: true },
      });
      if (!exists) return publicToken;
    }
    throw new BadRequestException('Não foi possível gerar o link público do checkout');
  }

  private async resolvePublisherName(user: AuthenticatedUser) {
    const profile = await this.prisma.profile.findUnique({
      where: { userId: user.id },
      select: { name: true },
    });
    return profile?.name?.trim() || user.email;
  }
}
