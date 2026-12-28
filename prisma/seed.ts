import {
  CampaignChannel,
  CouponType,
  DisputeStatus,
  EventModality,
  EventStatus,
  EventVisibility,
  LotStatus,
  PaymentMethod,
  PaymentStatus,
  PayoutStatus,
  Prisma,
  PrismaClient,
  RegistrationStatus,
  Role,
  SupportChannel,
  SupportPriority,
  SupportTicketStatus,
} from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { DEFAULT_EMAIL_TEMPLATES } from '../src/modules/email/email-defaults';
import { buildOrlaRoute } from '../src/modules/events/route-builder';
import {
  createDefaultCheckoutConfig,
  generateCheckoutPublicToken,
  type CheckoutConfig,
} from '../src/modules/organizer/checkout/checkout-config';

const prisma = new PrismaClient();
const ORLA_START = { lat: -13.0104, lng: -38.5325 };

async function upsertLocalUser(params: {
  email: string;
  name: string;
  username: string;
  password: string;
  role: Role;
  onboardingDone: boolean;
  phone?: string;
  bio?: string;
  city?: string;
}) {
  const email = params.email.toLowerCase();
  const passwordHash = await bcrypt.hash(params.password, 12);

  const existing = await prisma.user.findUnique({ where: { email } });

  if (existing) {
    return prisma.user.update({
      where: { id: existing.id },
      data: {
        passwordHash,
        role: params.role,
        phone: params.phone,
        deletedAt: null,
        profile: {
          upsert: {
            create: {
              name: params.name,
              username: params.username,
              bio: params.bio,
              city: params.city,
            },
            update: {
              name: params.name,
              bio: params.bio,
              city: params.city,
            },
          },
        },
        prefs: {
          upsert: {
            create: { onboardingDone: params.onboardingDone },
            update: { onboardingDone: params.onboardingDone },
          },
        },
      },
    });
  }

  return prisma.user.create({
    data: {
      email,
      phone: params.phone,
      passwordHash,
      role: params.role,
      providers: {
        create: {
          provider: 'LOCAL',
          providerUserId: email,
        },
      },
      profile: {
        create: {
          name: params.name,
          username: params.username,
          bio: params.bio,
          city: params.city,
        },
      },
      prefs: {
        create: {
          onboardingDone: params.onboardingDone,
        },
      },
    },
  });
}

function daysFromNow(days: number) {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + days);
  date.setUTCHours(12, 0, 0, 0);
  return date;
}

async function seedRichProducer() {
  const organizer = await upsertLocalUser({
    email: 'marina@boraeventos.com',
    name: 'Marina Santos',
    username: 'marina.santos',
    password: 'bora1234',
    role: Role.ORGANIZER,
    onboardingDone: true,
    phone: '+5571987654321',
    bio: 'Produtora de corridas e eventos esportivos em Salvador e região.',
    city: 'Salvador, BA',
  });

  const cnpj = '42318907000155';
  const organization = await prisma.organization.upsert({
    where: { cnpj },
    create: {
      name: 'Bora Eventos',
      cnpj,
      email: 'contato@boraeventos.com',
      phone: '+557133334444',
      site: 'https://boraeventos.com',
      description:
        'Organizamos corridas de rua, trails e desafios funcionais com foco em experiência do atleta e operação impecável.',
      logoUrl:
        'https://images.unsplash.com/photo-1476480862126-209bfaa8edc8?w=200&auto=format&fit=crop',
      kycStatus: 'APPROVED',
      verifiedAt: new Date(),
      kycSubmittedAt: daysFromNow(-20),
      kycRejectionReason: null,
      kycRejectedDocuments: Prisma.JsonNull,
      kycDocumentUrls: [
        'local://contrato/contrato-social.pdf',
        'local://doc-responsavel/rg-marina.pdf',
        'local://selfie/selfie-marina.jpg',
        'local://comprovante/conta-luz.pdf',
      ],
    },
    update: {
      name: 'Bora Eventos',
      email: 'contato@boraeventos.com',
      phone: '+557133334444',
      site: 'https://boraeventos.com',
      description:
        'Organizamos corridas de rua, trails e desafios funcionais com foco em experiência do atleta e operação impecável.',
      logoUrl:
        'https://images.unsplash.com/photo-1476480862126-209bfaa8edc8?w=200&auto=format&fit=crop',
      deletedAt: null,
      kycStatus: 'APPROVED',
      verifiedAt: new Date(),
      kycSubmittedAt: daysFromNow(-20),
      kycRejectionReason: null,
      kycRejectedDocuments: Prisma.JsonNull,
      kycDocumentUrls: [
        'local://contrato/contrato-social.pdf',
        'local://doc-responsavel/rg-marina.pdf',
        'local://selfie/selfie-marina.jpg',
        'local://comprovante/conta-luz.pdf',
      ],
    },
  });

  await prisma.organizationMember.upsert({
    where: {
      organizationId_userId: {
        organizationId: organization.id,
        userId: organizer.id,
      },
    },
    create: {
      organizationId: organization.id,
      userId: organizer.id,
      role: 'OWNER',
    },
    update: {
      role: 'OWNER',
    },
  });

  await prisma.organizationBankAccount.upsert({
    where: { organizationId: organization.id },
    create: {
      organizationId: organization.id,
      bankName: 'Nubank',
      agency: '0001',
      accountNumber: '12345678',
      accountDigit: '9',
      holderName: 'Bora Eventos LTDA',
      holderDocument: cnpj,
    },
    update: {
      bankName: 'Nubank',
      agency: '0001',
      accountNumber: '12345678',
      accountDigit: '9',
      holderName: 'Bora Eventos LTDA',
      holderDocument: cnpj,
    },
  });

  const cover =
    'https://images.unsplash.com/photo-1452626038306-9bafb1cd6e89?w=1600&auto=format&fit=crop';

  const meiaMaratona = await prisma.event.upsert({
    where: { slug: 'meia-maratona-salvador-2026' },
    create: {
      organizationId: organization.id,
      slug: 'meia-maratona-salvador-2026',
      title: 'Meia Maratona de Salvador 2026',
      description:
        'Percurso panorâmico pela orla, hidratação a cada 3 km, kit premium e medalha exclusiva. Ideal para testar inscrição, check-in e financeiro.',
      modality: EventModality.ROAD_RUN,
      status: EventStatus.PUBLISHED,
      visibility: EventVisibility.PUBLIC,
      startsAt: daysFromNow(45),
      startTime: '05:30',
      city: 'Salvador',
      state: 'BA',
      place: 'Farol da Barra',
      addressStart: 'Av. Oceanica, Farol da Barra',
      addressEnd: 'Farol da Barra',
      latitude: -13.0104,
      longitude: -38.5325,
      coverUrl: cover,
      priceFromCents: 8900,
      registrationOpensAt: daysFromNow(-30),
      registrationClosesAt: daysFromNow(40),
      passFeeToAthlete: true,
      allowCoupons: true,
      allowTransfer: true,
      acceptPix: true,
      acceptCard: true,
      acceptBoleto: false,
    },
    update: {
      organizationId: organization.id,
      title: 'Meia Maratona de Salvador 2026',
      description:
        'Percurso panorâmico pela orla, hidratação a cada 3 km, kit premium e medalha exclusiva. Ideal para testar inscrição, check-in e financeiro.',
      modality: EventModality.ROAD_RUN,
      status: EventStatus.PUBLISHED,
      visibility: EventVisibility.PUBLIC,
      startsAt: daysFromNow(45),
      startTime: '05:30',
      city: 'Salvador',
      state: 'BA',
      place: 'Farol da Barra',
      addressStart: 'Av. Oceanica, Farol da Barra',
      addressEnd: 'Farol da Barra',
      latitude: -13.0104,
      longitude: -38.5325,
      coverUrl: cover,
      priceFromCents: 8900,
      registrationOpensAt: daysFromNow(-30),
      registrationClosesAt: daysFromNow(40),
      deletedAt: null,
    },
  });

  const trailDraft = await prisma.event.upsert({
    where: { slug: 'trail-chapada-rascunho' },
    create: {
      organizationId: organization.id,
      slug: 'trail-chapada-rascunho',
      title: 'Trail Chapada Diamantina (rascunho)',
      description: 'Evento em montagem — use para testar fluxo de rascunho e publicação.',
      modality: EventModality.TRAIL,
      status: EventStatus.DRAFT,
      visibility: EventVisibility.PRIVATE,
      startsAt: daysFromNow(90),
      startTime: '06:00',
      city: 'Lençóis',
      state: 'BA',
      place: 'Portal da Chapada',
      coverUrl:
        'https://images.unsplash.com/photo-1551632811-561732d1e306?w=1600&auto=format&fit=crop',
      priceFromCents: 15000,
      allowCoupons: true,
    },
    update: {
      organizationId: organization.id,
      title: 'Trail Chapada Diamantina (rascunho)',
      status: EventStatus.DRAFT,
      visibility: EventVisibility.PRIVATE,
      startsAt: daysFromNow(90),
      city: 'Lençóis',
      state: 'BA',
      deletedAt: null,
    },
  });

  const desafioPast = await prisma.event.upsert({
    where: { slug: 'desafio-funcional-orla-2026' },
    create: {
      organizationId: organization.id,
      slug: 'desafio-funcional-orla-2026',
      title: 'Desafio Funcional Orla',
      description: 'Evento encerrado — útil para extrato, repasse e histórico.',
      modality: EventModality.FUNCTIONAL,
      status: EventStatus.FINISHED,
      visibility: EventVisibility.PUBLIC,
      startsAt: daysFromNow(-15),
      startTime: '07:00',
      city: 'Salvador',
      state: 'BA',
      place: 'Parque de Pituaçu',
      coverUrl:
        'https://images.unsplash.com/photo-1517836357463-d25dfeac3438?w=1600&auto=format&fit=crop',
      priceFromCents: 5900,
      registrationOpensAt: daysFromNow(-60),
      registrationClosesAt: daysFromNow(-16),
    },
    update: {
      organizationId: organization.id,
      title: 'Desafio Funcional Orla',
      status: EventStatus.FINISHED,
      startsAt: daysFromNow(-15),
      city: 'Salvador',
      state: 'BA',
      deletedAt: null,
    },
  });

  const route21 = buildOrlaRoute({
    startLat: ORLA_START.lat,
    startLng: ORLA_START.lng,
    distanceKm: 21,
    outAndBack: true,
  });
  const route5 = buildOrlaRoute({
    startLat: ORLA_START.lat,
    startLng: ORLA_START.lng,
    distanceKm: 5,
    outAndBack: true,
  });
  const route10 = buildOrlaRoute({
    startLat: ORLA_START.lat,
    startLng: ORLA_START.lng,
    distanceKm: 10,
    outAndBack: true,
  });
  const routeTrail = buildOrlaRoute({
    startLat: -12.5631,
    startLng: -41.39,
    distanceKm: 21,
    outAndBack: false,
  });
  const routeFunc = buildOrlaRoute({
    startLat: -12.961,
    startLng: -38.41,
    distanceKm: 3,
    outAndBack: true,
  });

  await prisma.eventRoute.upsert({
    where: { eventId: meiaMaratona.id },
    create: {
      eventId: meiaMaratona.id,
      distanceLabel: '21 km',
      elevationGain: '180 m',
      eta: '1h40 – 2h30',
      startLabel: 'Largada — Farol da Barra',
      endLabel: 'Chegada — Farol da Barra',
      coordinates: route21.coordinates,
      waypoints: route21.waypoints,
    },
    update: {
      distanceLabel: '21 km',
      elevationGain: '180 m',
      eta: '1h40 – 2h30',
      startLabel: 'Largada — Farol da Barra',
      endLabel: 'Chegada — Farol da Barra',
      coordinates: route21.coordinates,
      waypoints: route21.waypoints,
    },
  });

  await prisma.registration.deleteMany({
    where: {
      eventId: { in: [meiaMaratona.id, desafioPast.id, trailDraft.id] },
    },
  });

  await prisma.eventCheckoutVersion.deleteMany({
    where: { eventId: { in: [meiaMaratona.id, desafioPast.id, trailDraft.id] } },
  });
  await prisma.eventCheckout.deleteMany({
    where: { eventId: { in: [meiaMaratona.id, desafioPast.id, trailDraft.id] } },
  });

  await prisma.eventDistance.deleteMany({
    where: { eventId: { in: [meiaMaratona.id, trailDraft.id, desafioPast.id] } },
  });
  await prisma.eventLot.deleteMany({
    where: { eventId: { in: [meiaMaratona.id, trailDraft.id, desafioPast.id] } },
  });

  const [dist5, dist10, dist21] = await Promise.all([
    prisma.eventDistance.create({
      data: {
        eventId: meiaMaratona.id,
        label: '5 km',
        distanceKm: 5,
        priceCents: 8900,
        totalVacancies: 800,
        waypoints: route5.waypoints,
        coordinates: route5.coordinates,
      },
    }),
    prisma.eventDistance.create({
      data: {
        eventId: meiaMaratona.id,
        label: '10 km',
        distanceKm: 10,
        priceCents: 11900,
        totalVacancies: 1200,
        waypoints: route10.waypoints,
        coordinates: route10.coordinates,
      },
    }),
    prisma.eventDistance.create({
      data: {
        eventId: meiaMaratona.id,
        label: '21 km',
        distanceKm: 21.1,
        priceCents: 15900,
        totalVacancies: 600,
        waypoints: route21.waypoints,
        coordinates: route21.coordinates,
      },
    }),
  ]);

  await prisma.eventDistance.create({
    data: {
      eventId: trailDraft.id,
      label: '21 km trail',
      distanceKm: 21,
      priceCents: 18000,
      totalVacancies: 300,
      waypoints: routeTrail.waypoints,
      coordinates: routeTrail.coordinates,
    },
  });

  const distFunc = await prisma.eventDistance.create({
    data: {
      eventId: desafioPast.id,
      label: 'Circuito funcional',
      distanceKm: 3,
      priceCents: 5900,
      totalVacancies: 200,
      waypoints: routeFunc.waypoints,
      coordinates: routeFunc.coordinates,
    },
  });

  const [lot1, lot2] = await Promise.all([
    prisma.eventLot.create({
      data: {
        eventId: meiaMaratona.id,
        number: 1,
        name: '1º lote',
        priceCents: 8900,
        startsAt: daysFromNow(-30),
        endsAt: daysFromNow(10),
        totalVacancies: 500,
        soldCount: 128,
        status: LotStatus.ACTIVE,
      },
    }),
    prisma.eventLot.create({
      data: {
        eventId: meiaMaratona.id,
        number: 2,
        name: '2º lote',
        priceCents: 11900,
        startsAt: daysFromNow(10),
        endsAt: daysFromNow(40),
        totalVacancies: 700,
        soldCount: 0,
        status: LotStatus.SCHEDULED,
      },
    }),
  ]);

  const lotPast = await prisma.eventLot.create({
    data: {
      eventId: desafioPast.id,
      number: 1,
      name: 'Lote único',
      priceCents: 5900,
      startsAt: daysFromNow(-60),
      endsAt: daysFromNow(-16),
      totalVacancies: 200,
      soldCount: 156,
      status: LotStatus.CLOSED,
    },
  });

  await seedMeiaCheckout(meiaMaratona.id, organizer.id);

  await prisma.coupon.deleteMany({
    where: {
      OR: [
        { code: 'BORA10' },
        { code: 'MEIA20' },
        { code: 'EQUIPE15' },
      ],
    },
  });

  await prisma.coupon.createMany({
    data: [
      {
        organizationId: organization.id,
        code: 'BORA10',
        type: CouponType.PERCENT,
        value: 10,
        maxUses: 200,
        usedCount: 34,
        startsAt: daysFromNow(-40),
        expiresAt: daysFromNow(60),
        active: true,
      },
      {
        organizationId: organization.id,
        eventId: meiaMaratona.id,
        code: 'MEIA20',
        type: CouponType.PERCENT,
        value: 20,
        maxUses: 50,
        usedCount: 12,
        startsAt: daysFromNow(-20),
        expiresAt: daysFromNow(35),
        active: true,
      },
      {
        organizationId: organization.id,
        code: 'EQUIPE15',
        type: CouponType.FIXED,
        value: 1500,
        maxUses: 100,
        usedCount: 8,
        startsAt: daysFromNow(-10),
        expiresAt: daysFromNow(20),
        active: true,
      },
    ],
  });

  const couponMeia = await prisma.coupon.findUniqueOrThrow({
    where: { code: 'MEIA20' },
  });

  const athletes = await Promise.all([
    upsertLocalUser({
      email: 'atleta@bora.com',
      name: 'Atleta Demo',
      username: 'atleta.demo',
      password: '123456',
      role: Role.ATHLETE,
      onboardingDone: true,
      phone: '+5571998877665',
      city: 'Salvador, BA',
      bio: 'Corredor de rua e funcional. Foco em 10K e meia. Treino 5x por semana.',
    }),
    upsertLocalUser({
      email: 'joao.runner@email.com',
      name: 'João Runner',
      username: 'joao.runner',
      password: '123456',
      role: Role.ATHLETE,
      onboardingDone: true,
      phone: '+5571911112222',
      city: 'Lauro de Freitas, BA',
      bio: 'Maratonista amador. Pace médio 5:20.',
    }),
    upsertLocalUser({
      email: 'ana.pace@email.com',
      name: 'Ana Pace',
      username: 'ana.pace',
      password: '123456',
      role: Role.ATHLETE,
      onboardingDone: true,
      phone: '+5571922223333',
      city: 'Salvador, BA',
      bio: 'Trail e corrida de montanha.',
    }),
    upsertLocalUser({
      email: 'carlos.trail@email.com',
      name: 'Carlos Trail',
      username: 'carlos.trail',
      password: '123456',
      role: Role.ATHLETE,
      onboardingDone: true,
      city: 'Feira de Santana, BA',
      bio: 'Crossfit RX e base aeróbica.',
    }),
    upsertLocalUser({
      email: 'bia.sprint@email.com',
      name: 'Bia Sprint',
      username: 'bia.sprint',
      password: '123456',
      role: Role.ATHLETE,
      onboardingDone: true,
      city: 'Camaçari, BA',
      bio: 'Velocista amadora e coach de corrida.',
    }),
    upsertLocalUser({
      email: 'pedro.pending@email.com',
      name: 'Pedro Pendente',
      username: 'pedro.pending',
      password: '123456',
      role: Role.ATHLETE,
      onboardingDone: true,
      city: 'Salvador, BA',
      bio: 'Começando na corrida de rua.',
    }),
  ]);

  const [
    athleteDemo,
    joao,
    ana,
    carlos,
    bia,
    pedro,
  ] = athletes;

  const regs = [
    {
      userId: athleteDemo.id,
      eventId: meiaMaratona.id,
      distanceId: dist10.id,
      lotId: lot1.id,
      status: RegistrationStatus.CONFIRMED,
      qrCode: 'BV-SEED-MM-001',
      bib: '1001',
      kitInfo: 'Camisa M · Número 1001',
      pricePaidCents: 10710,
      emergencyName: 'Maria Demo',
      emergencyPhone: '+5571990001111',
      emergencyRelation: 'Esposa',
      paidAt: daysFromNow(-5),
      checkedInAt: null as Date | null,
      payment: {
        method: PaymentMethod.PIX,
        status: PaymentStatus.PAID,
        amountCents: 10710,
        feeCents: 321,
        discountCents: 1190,
        couponId: couponMeia.id,
      },
    },
    {
      userId: joao.id,
      eventId: meiaMaratona.id,
      distanceId: dist21.id,
      lotId: lot1.id,
      status: RegistrationStatus.CONFIRMED,
      qrCode: 'BV-SEED-MM-002',
      bib: '2102',
      kitInfo: 'Camisa G · Número 2102',
      pricePaidCents: 15900,
      emergencyName: 'Lucia Runner',
      emergencyPhone: '+5571990002222',
      emergencyRelation: 'Mãe',
      paidAt: daysFromNow(-8),
      checkedInAt: null,
      payment: {
        method: PaymentMethod.CARD,
        status: PaymentStatus.PAID,
        amountCents: 15900,
        feeCents: 636,
        discountCents: 0,
        couponId: null as string | null,
      },
    },
    {
      userId: ana.id,
      eventId: meiaMaratona.id,
      distanceId: dist5.id,
      lotId: lot1.id,
      status: RegistrationStatus.CONFIRMED,
      qrCode: 'BV-SEED-MM-003',
      bib: '0503',
      kitInfo: 'Camisa P · Número 0503',
      pricePaidCents: 8900,
      emergencyName: 'Rafael Pace',
      emergencyPhone: '+5571990003333',
      emergencyRelation: 'Irmão',
      paidAt: daysFromNow(-3),
      checkedInAt: daysFromNow(-1),
      payment: {
        method: PaymentMethod.PIX,
        status: PaymentStatus.PAID,
        amountCents: 8900,
        feeCents: 267,
        discountCents: 0,
        couponId: null,
      },
    },
    {
      userId: carlos.id,
      eventId: meiaMaratona.id,
      distanceId: dist10.id,
      lotId: lot1.id,
      status: RegistrationStatus.CANCELLED,
      qrCode: 'BV-SEED-MM-004',
      bib: null as string | null,
      kitInfo: null as string | null,
      pricePaidCents: 0,
      emergencyName: null as string | null,
      emergencyPhone: null as string | null,
      emergencyRelation: null as string | null,
      paidAt: null as Date | null,
      checkedInAt: null,
      payment: {
        method: PaymentMethod.CARD,
        status: PaymentStatus.REFUNDED,
        amountCents: 11900,
        feeCents: 0,
        discountCents: 0,
        couponId: null,
      },
    },
    {
      userId: pedro.id,
      eventId: meiaMaratona.id,
      distanceId: dist5.id,
      lotId: lot1.id,
      status: RegistrationStatus.PENDING_PAYMENT,
      qrCode: 'BV-SEED-MM-005',
      bib: null,
      kitInfo: null,
      pricePaidCents: 0,
      emergencyName: 'Paula Pendente',
      emergencyPhone: '+5571990005555',
      emergencyRelation: 'Esposa',
      paidAt: null,
      checkedInAt: null,
      payment: {
        method: PaymentMethod.PIX,
        status: PaymentStatus.PENDING,
        amountCents: 8900,
        feeCents: 267,
        discountCents: 0,
        couponId: null,
      },
    },
    {
      userId: bia.id,
      eventId: meiaMaratona.id,
      distanceId: dist21.id,
      lotId: lot1.id,
      status: RegistrationStatus.CONFIRMED,
      qrCode: 'BV-SEED-MM-006',
      bib: '2106',
      kitInfo: 'Camisa M · Número 2106',
      pricePaidCents: 14310,
      emergencyName: 'Tiago Sprint',
      emergencyPhone: '+5571990006666',
      emergencyRelation: 'Marido',
      paidAt: daysFromNow(-2),
      checkedInAt: null,
      payment: {
        method: PaymentMethod.PIX,
        status: PaymentStatus.PAID,
        amountCents: 14310,
        feeCents: 429,
        discountCents: 1590,
        couponId: couponMeia.id,
      },
    },
    {
      userId: athleteDemo.id,
      eventId: desafioPast.id,
      distanceId: distFunc.id,
      lotId: lotPast.id,
      status: RegistrationStatus.COMPLETED,
      qrCode: 'BV-SEED-DF-003',
      bib: '44',
      kitInfo: 'Kit funcional · Número 44',
      pricePaidCents: 5900,
      emergencyName: 'Maria Demo',
      emergencyPhone: '+5571990001111',
      emergencyRelation: 'Esposa',
      paidAt: daysFromNow(-28),
      checkedInAt: daysFromNow(-15),
      payment: {
        method: PaymentMethod.PIX,
        status: PaymentStatus.PAID,
        amountCents: 5900,
        feeCents: 177,
        discountCents: 0,
        couponId: null,
      },
    },
    {
      userId: joao.id,
      eventId: desafioPast.id,
      distanceId: distFunc.id,
      lotId: lotPast.id,
      status: RegistrationStatus.COMPLETED,
      qrCode: 'BV-SEED-DF-001',
      bib: '42',
      kitInfo: 'Kit funcional',
      pricePaidCents: 5900,
      emergencyName: 'Lucia Runner',
      emergencyPhone: '+5571990002222',
      emergencyRelation: 'Mãe',
      paidAt: daysFromNow(-25),
      checkedInAt: daysFromNow(-15),
      payment: {
        method: PaymentMethod.PIX,
        status: PaymentStatus.PAID,
        amountCents: 5900,
        feeCents: 177,
        discountCents: 0,
        couponId: null,
      },
    },
    {
      userId: ana.id,
      eventId: desafioPast.id,
      distanceId: distFunc.id,
      lotId: lotPast.id,
      status: RegistrationStatus.COMPLETED,
      qrCode: 'BV-SEED-DF-002',
      bib: '43',
      kitInfo: 'Kit funcional',
      pricePaidCents: 5900,
      emergencyName: 'Rafael Pace',
      emergencyPhone: '+5571990003333',
      emergencyRelation: 'Irmão',
      paidAt: daysFromNow(-22),
      checkedInAt: daysFromNow(-15),
      payment: {
        method: PaymentMethod.CARD,
        status: PaymentStatus.PAID,
        amountCents: 5900,
        feeCents: 236,
        discountCents: 0,
        couponId: null,
      },
    },
  ];

  for (const [index, reg] of regs.entries()) {
    await prisma.registration.create({
      data: {
        userId: reg.userId,
        eventId: reg.eventId,
        distanceId: reg.distanceId,
        lotId: reg.lotId,
        status: reg.status,
        qrCode: reg.qrCode,
        bib: reg.bib,
        kitInfo: reg.kitInfo,
        pricePaidCents: reg.pricePaidCents,
        emergencyName: reg.emergencyName,
        emergencyPhone: reg.emergencyPhone,
        emergencyRelation: reg.emergencyRelation,
        paidAt: reg.paidAt,
        checkedInAt: reg.checkedInAt,
        cancelledAt:
          reg.status === RegistrationStatus.CANCELLED ? daysFromNow(-4) : null,
        payment: {
          create: {
            method: reg.payment.method,
            status: reg.payment.status,
            amountCents: reg.payment.amountCents,
            feeCents: reg.payment.feeCents,
            discountCents: reg.payment.discountCents,
            gatewayProvider: 'stripe',
            gatewayPaymentId: `seed_pay_${index + 1}`,
            idempotencyKey: `seed-idem-${reg.qrCode}`,
            couponId: reg.payment.couponId,
            pixPayload:
              reg.payment.method === PaymentMethod.PIX
                ? `00020126580014br.gov.bcb.pix0136${reg.qrCode}`
                : null,
          },
        },
      },
    });
  }

  await prisma.eventPayout.upsert({
    // Repasse é em lotes (vários por evento): a chave do seed é um id fixo.
    where: { id: 'seed-payout-desafio' },
    create: {
      id: 'seed-payout-desafio',
      organizationId: organization.id,
      eventId: desafioPast.id,
      grossCents: 920400,
      feesCents: 46020,
      netCents: 874380,
      status: PayoutStatus.PAID,
      scheduledFor: daysFromNow(-10),
      paidAt: daysFromNow(-7),
    },
    update: {
      organizationId: organization.id,
      grossCents: 920400,
      feesCents: 46020,
      netCents: 874380,
      status: PayoutStatus.PAID,
      scheduledFor: daysFromNow(-10),
      paidAt: daysFromNow(-7),
    },
  });

  await prisma.eventPayout.upsert({
    where: { id: 'seed-payout-meia' },
    create: {
      id: 'seed-payout-meia',
      organizationId: organization.id,
      eventId: meiaMaratona.id,
      grossCents: 498200,
      feesCents: 24910,
      netCents: 473290,
      status: PayoutStatus.SCHEDULED,
      scheduledFor: daysFromNow(50),
    },
    update: {
      organizationId: organization.id,
      grossCents: 498200,
      feesCents: 24910,
      netCents: 473290,
      status: PayoutStatus.SCHEDULED,
      scheduledFor: daysFromNow(50),
      paidAt: null,
    },
  });

  await prisma.campaign.deleteMany({
    where: {
      organizationId: organization.id,
      subject: {
        in: [
          'Últimas vagas — Meia Maratona',
          'Lembrete de kit e largada',
          'Obrigado por correr conosco',
        ],
      },
    },
  });

  await prisma.campaign.createMany({
    data: [
      {
        organizationId: organization.id,
        eventId: meiaMaratona.id,
        subject: 'Últimas vagas — Meia Maratona',
        body: 'Restam poucas vagas no 1º lote. Garanta sua inscrição com o cupom MEIA20.',
        channel: CampaignChannel.EMAIL,
        audience: 'interessados',
        scheduledFor: daysFromNow(2),
        totalSent: 0,
      },
      {
        organizationId: organization.id,
        eventId: meiaMaratona.id,
        subject: 'Lembrete de kit e largada',
        body: 'Retire o kit no Farol da Barra e chegue com 40 min de antecedência.',
        channel: CampaignChannel.PUSH,
        audience: 'inscritos_confirmados',
        sentAt: daysFromNow(-1),
        totalSent: 312,
        deliveryRate: 0.94,
      },
      {
        organizationId: organization.id,
        eventId: desafioPast.id,
        subject: 'Obrigado por correr conosco',
        body: 'Fotos oficiais e certificado já estão disponíveis no app.',
        channel: CampaignChannel.EMAIL,
        audience: 'inscritos_confirmados',
        sentAt: daysFromNow(-14),
        totalSent: 148,
        deliveryRate: 0.91,
      },
    ],
  });

  return {
    organizer: organizer.email,
    organization: organization.name,
    organizationId: organization.id,
    events: [meiaMaratona.slug, trailDraft.slug, desafioPast.slug],
    athletes: athletes.map((a) => a.email),
  };
}

async function seedPendingKyc() {
  const organizer = await upsertLocalUser({
    email: 'kyc.pendente@boraeventos.com',
    name: 'Carlos Pendente',
    username: 'carlos.pendente',
    password: 'bora1234',
    role: Role.ORGANIZER,
    onboardingDone: true,
    phone: '+5571999887766',
    bio: 'Produtor aguardando análise de KYC.',
    city: 'Lauro de Freitas, BA',
  });

  const cnpj = '11222333000181';
  const organization = await prisma.organization.upsert({
    where: { cnpj },
    create: {
      name: 'Pendente Sports',
      cnpj,
      email: 'contato@pendentesports.com',
      phone: '+557134445555',
      site: 'https://pendentesports.com',
      description:
        'Organização de teste com KYC em análise para validação do painel admin.',
      logoUrl:
        'https://images.unsplash.com/photo-1517649763962-0c623066013b?w=200&auto=format&fit=crop',
      kycStatus: 'IN_REVIEW',
      verifiedAt: null,
      kycRejectionReason: null,
      kycRejectedDocuments: Prisma.JsonNull,
      kycSubmittedAt: daysFromNow(-1),
      kycDocumentUrls: [
        {
          type: 'contrato',
          fileName: 'contrato-social-pendente.jpg',
          url: 'https://images.unsplash.com/photo-1554224155-6726b3ff858f?w=1200&auto=format&fit=crop',
        },
        {
          type: 'doc-responsavel',
          fileName: 'rg-carlos-frente-verso.jpg',
          url: 'https://images.unsplash.com/photo-1586281380349-632531db7ed4?w=1200&auto=format&fit=crop',
        },
        {
          type: 'selfie',
          fileName: 'selfie-carlos.jpg',
          url: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=1200&auto=format&fit=crop',
        },
        {
          type: 'comprovante',
          fileName: 'conta-agua.jpg',
          url: 'https://images.unsplash.com/photo-1450101499163-c8848c66ca85?w=1200&auto=format&fit=crop',
        },
      ],
    },
    update: {
      name: 'Pendente Sports',
      email: 'contato@pendentesports.com',
      phone: '+557134445555',
      site: 'https://pendentesports.com',
      description:
        'Organização de teste com KYC em análise para validação do painel admin.',
      logoUrl:
        'https://images.unsplash.com/photo-1517649763962-0c623066013b?w=200&auto=format&fit=crop',
      deletedAt: null,
      kycStatus: 'IN_REVIEW',
      verifiedAt: null,
      kycRejectionReason: null,
      kycRejectedDocuments: Prisma.JsonNull,
      kycSubmittedAt: daysFromNow(-1),
      kycDocumentUrls: [
        {
          type: 'contrato',
          fileName: 'contrato-social-pendente.jpg',
          url: 'https://images.unsplash.com/photo-1554224155-6726b3ff858f?w=1200&auto=format&fit=crop',
        },
        {
          type: 'doc-responsavel',
          fileName: 'rg-carlos-frente-verso.jpg',
          url: 'https://images.unsplash.com/photo-1586281380349-632531db7ed4?w=1200&auto=format&fit=crop',
        },
        {
          type: 'selfie',
          fileName: 'selfie-carlos.jpg',
          url: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=1200&auto=format&fit=crop',
        },
        {
          type: 'comprovante',
          fileName: 'conta-agua.jpg',
          url: 'https://images.unsplash.com/photo-1450101499163-c8848c66ca85?w=1200&auto=format&fit=crop',
        },
      ],
    },
  });

  await prisma.organizationMember.upsert({
    where: {
      organizationId_userId: {
        organizationId: organization.id,
        userId: organizer.id,
      },
    },
    create: {
      organizationId: organization.id,
      userId: organizer.id,
      role: 'OWNER',
    },
    update: {
      role: 'OWNER',
    },
  });

  return {
    organizer: organizer.email,
    organization: organization.name,
    organizationId: organization.id,
  };
}

// Contas criadas pelo seed de demonstração, com as senhas que estão neste
// repositório. Em produção elas não podem existir com essas senhas.
const DEMO_ACCOUNTS: Array<{ email: string; password: string }> = [
  { email: 'admin@admin.com', password: 'admin123' },
  { email: 'marina@boraeventos.com', password: 'bora1234' },
  { email: 'kyc.pendente@boraeventos.com', password: 'bora1234' },
  { email: 'atleta@bora.com', password: '123456' },
  { email: 'joao.runner@email.com', password: '123456' },
  { email: 'ana.pace@email.com', password: '123456' },
  { email: 'carlos.trail@email.com', password: '123456' },
  { email: 'bia.sprint@email.com', password: '123456' },
  { email: 'pedro.pending@email.com', password: '123456' },
];

const BOOTSTRAP_ADMIN_MIN_PASSWORD_LENGTH = 12;

/**
 * Cria o primeiro admin de um ambiente de produção a partir de
 * ADMIN_BOOTSTRAP_EMAIL / ADMIN_BOOTSTRAP_PASSWORD. Só age quando ainda não
 * existe nenhum admin ativo e nunca altera uma conta existente.
 */
async function bootstrapFirstAdmin() {
  const email = process.env.ADMIN_BOOTSTRAP_EMAIL?.toLowerCase().trim();
  const password = process.env.ADMIN_BOOTSTRAP_PASSWORD;

  const activeAdmins = await prisma.user.count({
    where: { role: Role.ADMIN, deletedAt: null },
  });
  if (activeAdmins > 0) return;

  if (!email || !password) {
    console.warn(
      'Seed: nenhum admin ativo no banco. Defina ADMIN_BOOTSTRAP_EMAIL e ADMIN_BOOTSTRAP_PASSWORD para criar o primeiro admin no próximo boot.',
    );
    return;
  }

  if (
    password.length < BOOTSTRAP_ADMIN_MIN_PASSWORD_LENGTH ||
    DEMO_ACCOUNTS.some((demo) => demo.password === password)
  ) {
    // Avisa em vez de falhar: um erro aqui derrubaria o boot do container.
    console.warn(
      `Seed: admin NÃO criado. ADMIN_BOOTSTRAP_PASSWORD precisa ter pelo menos ${BOOTSTRAP_ADMIN_MIN_PASSWORD_LENGTH} caracteres e não pode ser uma senha de demonstração.`,
    );
    return;
  }

  const domain = email.split('@')[1];
  if (!domain || DEMO_ACCOUNTS.some((demo) => demo.email === email)) {
    console.warn(
      'Seed: admin NÃO criado. ADMIN_BOOTSTRAP_EMAIL precisa ser um e-mail real, diferente das contas de demonstração.',
    );
    return;
  }

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    console.warn(
      `Seed: ${email} já existe e não é admin ativo. Nada foi alterado; promova a conta manualmente ou use outro e-mail.`,
    );
    return;
  }

  const localPart = email
    .split('@')[0]
    .replace(/[^a-z0-9._]/g, '')
    .slice(0, 20);

  await prisma.user.create({
    data: {
      email,
      passwordHash: await bcrypt.hash(password, 12),
      role: Role.ADMIN,
      providers: { create: { provider: 'LOCAL', providerUserId: email } },
      profile: {
        create: {
          name: 'Admin Plataforma',
          username: `admin.${localPart || 'plataforma'}.${Date.now().toString(36)}`,
        },
      },
      prefs: { create: { onboardingDone: true } },
    },
  });

  // O login de admin é restrito ao domínio configurado; sem isto o admin
  // recém-criado poderia ficar preso fora do painel. Não mexe em settings
  // que já existam.
  await prisma.platformSettings.upsert({
    where: { id: 'default' },
    create: { id: 'default', adminEmailDomain: domain },
    update: {},
  });

  console.log(
    `Seed: primeiro admin criado (${email}). Remova ADMIN_BOOTSTRAP_PASSWORD do ambiente depois do primeiro login.`,
  );
}

/** Avisa no log se alguma conta de demonstração ainda usa a senha do repositório. */
async function warnAboutDemoCredentials() {
  const exposed: string[] = [];
  for (const demo of DEMO_ACCOUNTS) {
    const user = await prisma.user.findFirst({
      where: { email: demo.email, deletedAt: null },
      select: { passwordHash: true },
    });
    if (
      user?.passwordHash &&
      (await bcrypt.compare(demo.password, user.passwordHash))
    ) {
      exposed.push(demo.email);
    }
  }

  if (exposed.length > 0) {
    console.warn(
      `ATENÇÃO (segurança): ${exposed.length} conta(s) de demonstração ainda usam a senha pública do repositório: ${exposed.join(', ')}. Troque a senha ou remova essas contas.`,
    );
  }
}

/**
 * Seed de produção: só dados de catálogo (treinos e conquistas) e o primeiro
 * admin. Nenhuma conta, organização ou evento de demonstração.
 */
async function seedProduction() {
  await seedWorkoutsAndAchievements();
  await bootstrapFirstAdmin();
  await warnAboutDemoCredentials();
  console.log('Seed de produção OK (catálogo; sem dados de demonstração).');
}

async function main() {
  const isProduction = process.env.NODE_ENV === 'production';
  const demoRequested = process.env.SEED_DEMO_DATA === 'true';

  if (isProduction && !demoRequested) {
    await seedProduction();
    return;
  }

  if (isProduction) {
    console.warn(
      'ATENÇÃO: SEED_DEMO_DATA=true com NODE_ENV=production. Criando contas de demonstração com senhas públicas (admin@admin.com). Use apenas em homologação.',
    );
  }

  await upsertLocalUser({
    email: 'atleta@bora.com',
    name: 'Atleta Demo',
    username: 'atleta.demo',
    password: '123456',
    role: Role.ATHLETE,
    onboardingDone: true,
    phone: '+5571998877665',
    city: 'Salvador, BA',
    bio: 'Corredor de rua e funcional. Foco em 10K e meia. Treino 5x por semana.',
  });

  const rich = await seedRichProducer();
  const pendingKyc = await seedPendingKyc();

  const admin = await upsertLocalUser({
    email: 'admin@admin.com',
    name: 'Admin Plataforma',
    username: 'admin.plataforma',
    password: 'admin123',
    role: Role.ADMIN,
    onboardingDone: true,
  });

  await prisma.platformSettings.upsert({
    where: { id: 'default' },
    create: {
      id: 'default',
      require2fa: false,
      sessionHours: 8,
      lockoutAfterFailures: 5,
      adminEmailDomainOnly: false,
      adminEmailDomain: 'boraouvamo.com.br',
      notifyNewDeviceEmail: false,
    },
    update: {},
  });

  const disputeCount = await prisma.dispute.count();
  if (disputeCount === 0 && rich.organizationId) {
    await prisma.dispute.create({
      data: {
        organizationId: rich.organizationId,
        orderCode: 'SEED-DSP-001',
        athleteName: 'Atleta Demo',
        eventTitle: 'Evento seed',
        reason: 'Cobrança duplicada (seed)',
        amountCents: 8900,
        status: DisputeStatus.OPEN,
      },
    });
  }

  const ticketCount = await prisma.supportTicket.count();
  if (ticketCount === 0) {
    await prisma.supportTicket.create({
      data: {
        subject: 'Dúvida sobre repasse (seed)',
        fromName: 'Marina Produtora',
        fromEmail: 'marina@boraeventos.com',
        organizationId: rich.organizationId,
        channel: SupportChannel.EMAIL,
        priority: SupportPriority.MEDIUM,
        status: SupportTicketStatus.OPEN,
        body: 'Quando o repasse do último evento será liberado?',
        assignedAdminId: admin.id,
      },
    });
  }

  await seedEmailTemplates();
  await seedWorkoutsAndAchievements();
  await seedAthleteExperienceData();

  console.log('Seed OK:', {
    producer: rich.organizer,
    organization: rich.organization,
    events: rich.events,
    athletes: rich.athletes,
    pendingKyc: {
      producer: pendingKyc.organizer,
      organization: pendingKyc.organization,
      organizationId: pendingKyc.organizationId,
    },
    admin: admin.email,
    emailTemplates: DEFAULT_EMAIL_TEMPLATES.length,
  });
}

async function seedEmailTemplates() {
  for (const tpl of DEFAULT_EMAIL_TEMPLATES) {
    await prisma.emailTemplate.upsert({
      where: { key: tpl.key },
      create: {
        key: tpl.key,
        name: tpl.name,
        description: tpl.description,
        subject: tpl.subject,
        bodyHtml: tpl.bodyHtml,
        variables: tpl.variables,
        active: true,
      },
      update: {
        name: tpl.name,
        description: tpl.description,
        subject: tpl.subject,
        bodyHtml: tpl.bodyHtml,
        variables: tpl.variables,
        active: true,
      },
    });
  }
}

async function seedWorkoutsAndAchievements() {
  const workouts = [
    {
      key: 'corrida-intervalada',
      title: 'CORRIDA INTERVALADA',
      category: 'Corrida',
      type: 'run',
      durationMinutes: 40,
      calories: 420,
      level: 'Intermediário',
      description: 'Aquecimento + tiros de 400m com recuperação ativa.',
      distanceKm: 6,
      exercises: [
        { name: 'Aquecimento leve', sets: '1', reps: '8 min', rest: '—', tip: 'Ritmo conversável.', sortOrder: 0 },
        { name: 'Tiro 400m', sets: '6', reps: '400 m', rest: '90s', tip: 'Cadência alta.', sortOrder: 1 },
        { name: 'Volta à calma', sets: '1', reps: '5 min', rest: '—', tip: 'Caminhada leve.', sortOrder: 2 },
      ],
    },
    {
      key: 'crossfit-wod',
      title: 'CROSSFIT WOD',
      category: 'Crossfit',
      type: 'crossfit',
      durationMinutes: 48,
      calories: 380,
      level: 'Avançado',
      description: 'AMRAP 20 com thrusters, pull-ups e box jumps.',
      distanceKm: null as number | null,
      exercises: [
        { name: 'Thruster', sets: 'AMRAP', reps: '10', rest: '—', tip: 'Quadril baixo.', sortOrder: 0 },
        { name: 'Pull-up', sets: 'AMRAP', reps: '8', rest: '—', tip: 'Use band se necessário.', sortOrder: 1 },
        { name: 'Box jump', sets: 'AMRAP', reps: '12', rest: '—', tip: 'Aterrisse suave.', sortOrder: 2 },
      ],
    },
    {
      key: 'funcional-core',
      title: 'FUNCIONAL CORE',
      category: 'Funcional',
      type: 'functional',
      durationMinutes: 30,
      calories: 260,
      level: 'Iniciante',
      description: 'Circuito de core e estabilidade.',
      distanceKm: null as number | null,
      exercises: [
        { name: 'Prancha', sets: '3', reps: '40s', rest: '20s', tip: 'Quadril alinhado.', sortOrder: 0 },
        { name: 'Dead bug', sets: '3', reps: '10/lado', rest: '30s', tip: 'Lombar no chão.', sortOrder: 1 },
      ],
    },
    {
      key: 'corrida-leve',
      title: 'CORRIDA LEVE',
      category: 'Corrida',
      type: 'run',
      durationMinutes: 35,
      calories: 310,
      level: 'Iniciante',
      description: 'Rodagem contínua em ritmo conversável.',
      distanceKm: 5,
      exercises: [
        { name: 'Aquecimento', sets: '1', reps: '5 min', rest: '—', tip: 'Comece caminhando.', sortOrder: 0 },
        { name: 'Corrida contínua', sets: '1', reps: '25 min', rest: '—', tip: 'Ritmo confortável.', sortOrder: 1 },
        { name: 'Volta à calma', sets: '1', reps: '5 min', rest: '—', tip: 'Caminhada + alongar.', sortOrder: 2 },
      ],
    },
    {
      key: 'mobilidade-full',
      title: 'MOBILIDADE FULL BODY',
      category: 'Funcional',
      type: 'functional',
      durationMinutes: 20,
      calories: 90,
      level: 'Iniciante',
      description: 'Rotina de mobilidade para recuperação.',
      distanceKm: null,
      exercises: [
        { name: 'World’s greatest stretch', sets: '2', reps: '6/lado', rest: '20s', tip: 'Respire fundo.', sortOrder: 0 },
        { name: 'Hip opener', sets: '2', reps: '45s', rest: '20s', tip: 'Evite forçar a lombar.', sortOrder: 1 },
      ],
    },
    {
      key: 'hiit-orla',
      title: 'HIIT ORLA',
      category: 'Funcional',
      type: 'functional',
      durationMinutes: 28,
      calories: 340,
      level: 'Intermediário',
      description: 'Intervalados curtos com foco em potência.',
      distanceKm: 3,
      exercises: [
        { name: 'Sprint 30s', sets: '8', reps: '30s', rest: '30s', tip: 'Máximo esforço.', sortOrder: 0 },
        { name: 'Burpee', sets: '4', reps: '10', rest: '40s', tip: 'Peito no chão.', sortOrder: 1 },
      ],
    },
  ];

  for (const item of workouts) {
    const existing = await prisma.workout.findFirst({
      where: { title: item.title },
    });
    if (existing) continue;

    await prisma.workout.create({
      data: {
        title: item.title,
        category: item.category,
        type: item.type,
        durationMinutes: item.durationMinutes,
        calories: item.calories,
        level: item.level,
        description: item.description,
        distanceKm: item.distanceKm,
        exercises: {
          create: item.exercises,
        },
      },
    });
  }

  const achievements = [
    {
      code: 'FIRST_WORKOUT',
      title: 'Primeiro treino',
      description: 'Finalize sua primeira sessão',
      icon: 'trophy',
    },
    {
      code: 'FIRST_EVENT',
      title: 'Primeira prova',
      description: 'Confirme inscrição em um evento',
      icon: 'medal',
    },
    {
      code: 'STREAK_7',
      title: 'Sequência',
      description: 'Treine 7 dias seguidos',
      icon: 'fire',
    },
    {
      code: 'XP_1000',
      title: 'Meta XP',
      description: 'Acumule 1000 XP',
      icon: 'target',
    },
  ];

  for (const item of achievements) {
    await prisma.achievement.upsert({
      where: { code: item.code },
      create: item,
      update: {
        title: item.title,
        description: item.description,
        icon: item.icon,
      },
    });
  }
}

async function seedAthleteExperienceData() {
  const athlete = await prisma.user.findUnique({
    where: { email: 'atleta@bora.com' },
  });
  if (!athlete) return;

  await prisma.userPrefs.update({
    where: { userId: athlete.id },
    data: {
      onboardingDone: true,
      onboardingModalities: ['corrida', 'funcional', 'crossfit'],
      onboardingGoal: 'consistency',
      showOnRanking: true,
      notifPush: true,
      notifEmail: true,
      notifEventReminders: true,
    },
  });

  const statsByEmail: Record<
    string,
    { xp: number; level: number; levelLabel: string; streakDays: number }
  > = {
    'atleta@bora.com': {
      xp: 2450,
      level: 12,
      levelLabel: 'Intermediário',
      streakDays: 7,
    },
    'joao.runner@email.com': {
      xp: 3250,
      level: 15,
      levelLabel: 'Avançado',
      streakDays: 12,
    },
    'ana.pace@email.com': {
      xp: 2980,
      level: 14,
      levelLabel: 'Avançado',
      streakDays: 9,
    },
    'carlos.trail@email.com': {
      xp: 1840,
      level: 9,
      levelLabel: 'Intermediário',
      streakDays: 3,
    },
    'bia.sprint@email.com': {
      xp: 2640,
      level: 13,
      levelLabel: 'Intermediário',
      streakDays: 5,
    },
    'pedro.pending@email.com': {
      xp: 420,
      level: 3,
      levelLabel: 'Iniciante',
      streakDays: 1,
    },
  };

  for (const [email, stats] of Object.entries(statsByEmail)) {
    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) continue;

    await prisma.userStats.upsert({
      where: { userId: user.id },
      create: {
        userId: user.id,
        xp: stats.xp,
        xpGoal: 3000,
        level: stats.level,
        levelLabel: stats.levelLabel,
        streakDays: stats.streakDays,
        lastWorkoutAt: daysFromNow(-1),
      },
      update: {
        xp: stats.xp,
        xpGoal: 3000,
        level: stats.level,
        levelLabel: stats.levelLabel,
        streakDays: stats.streakDays,
        lastWorkoutAt: daysFromNow(-1),
      },
    });

    await prisma.userPrefs.updateMany({
      where: { userId: user.id },
      data: { showOnRanking: true },
    });
  }

  const workouts = await prisma.workout.findMany({
    where: { active: true },
    orderBy: { title: 'asc' },
  });

  await prisma.workoutSession.deleteMany({ where: { userId: athlete.id } });
  await prisma.xpLedger.deleteMany({ where: { userId: athlete.id } });

  const sessionPlan = [
    { offsetDays: -1, minutes: 36, calories: 320, titleIncludes: 'CORRIDA LEVE' },
    { offsetDays: -2, minutes: 42, calories: 400, titleIncludes: 'CORRIDA INTERVALADA' },
    { offsetDays: -3, minutes: 28, calories: 250, titleIncludes: 'FUNCIONAL CORE' },
    { offsetDays: -5, minutes: 48, calories: 380, titleIncludes: 'CROSSFIT WOD' },
    { offsetDays: -7, minutes: 22, calories: 95, titleIncludes: 'MOBILIDADE' },
    { offsetDays: -8, minutes: 30, calories: 340, titleIncludes: 'HIIT ORLA' },
    { offsetDays: -10, minutes: 35, calories: 300, titleIncludes: 'CORRIDA LEVE' },
    { offsetDays: -12, minutes: 40, calories: 410, titleIncludes: 'CORRIDA INTERVALADA' },
  ];

  for (const plan of sessionPlan) {
    const workout =
      workouts.find((item) => item.title.includes(plan.titleIncludes)) ??
      workouts[0];
    if (!workout) continue;

    const finishedAt = daysFromNow(plan.offsetDays);
    const startedAt = new Date(finishedAt);
    startedAt.setUTCMinutes(startedAt.getUTCMinutes() - plan.minutes);

    const session = await prisma.workoutSession.create({
      data: {
        userId: athlete.id,
        workoutId: workout.id,
        status: 'finished',
        startedAt,
        finishedAt,
        durationMinutes: plan.minutes,
        calories: plan.calories,
        xpEarned: 50,
      },
    });

    await prisma.xpLedger.create({
      data: {
        userId: athlete.id,
        amount: 50,
        reason: 'workout_finished',
        refType: 'WorkoutSession',
        refId: session.id,
      },
    });
  }

  const achievementCodes = ['FIRST_WORKOUT', 'FIRST_EVENT', 'STREAK_7', 'XP_1000'];
  for (const code of achievementCodes) {
    const achievement = await prisma.achievement.findUnique({ where: { code } });
    if (!achievement) continue;
    await prisma.userAchievement.upsert({
      where: {
        userId_achievementId: {
          userId: athlete.id,
          achievementId: achievement.id,
        },
      },
      create: {
        userId: athlete.id,
        achievementId: achievement.id,
        unlockedAt: daysFromNow(-10),
      },
      update: {},
    });
  }

  const organization = await prisma.organization.findFirst({
    where: { cnpj: '42318907000155' },
  });
  if (!organization) return;

  const extraEvents = [
    {
      slug: 'bahia-throwdown-2026',
      title: 'Bahia Throwdown 2026',
      description: 'Competição de CrossFit com heats eliminatórios e final no domingo.',
      modality: EventModality.CROSSFIT,
      startsAt: daysFromNow(20),
      startTime: '08:00',
      city: 'Salvador',
      state: 'BA',
      place: 'Arena Fonte Nova',
      coverUrl:
        'https://images.unsplash.com/photo-1517836357463-d25dfeac3438?w=1600&auto=format&fit=crop',
      priceFromCents: 12900,
      distanceLabel: 'RX / Scaled',
      lotName: 'Lote 1',
      lotNumber: 1,
    },
    {
      slug: 'corrida-noturna-orla-2026',
      title: 'Corrida Noturna da Orla',
      description: '5K e 10K com largada ao pôr do sol e kit com camisa dry-fit.',
      modality: EventModality.ROAD_RUN,
      startsAt: daysFromNow(32),
      startTime: '17:30',
      city: 'Salvador',
      state: 'BA',
      place: 'Farol da Barra',
      coverUrl:
        'https://images.unsplash.com/photo-1476480862126-209bfaa8edc8?w=1600&auto=format&fit=crop',
      priceFromCents: 6900,
      distanceLabel: '5 km',
      lotName: 'Lote único',
      lotNumber: 1,
    },
    {
      slug: 'treino-coletivo-funcional-2026',
      title: 'Treino Coletivo Funcional',
      description: 'Circuito aberto na praia com coaches convidados.',
      modality: EventModality.FUNCTIONAL,
      startsAt: daysFromNow(12),
      startTime: '06:30',
      city: 'Salvador',
      state: 'BA',
      place: 'Praia do Porto da Barra',
      coverUrl:
        'https://images.unsplash.com/photo-1571019614242-c5c5dee9f50b?w=1600&auto=format&fit=crop',
      priceFromCents: 3900,
      distanceLabel: '45 min',
      lotName: 'Inscrição aberta',
      lotNumber: 1,
    },
  ];

  for (const item of extraEvents) {
    const event = await prisma.event.upsert({
      where: { slug: item.slug },
      create: {
        organizationId: organization.id,
        slug: item.slug,
        title: item.title,
        description: item.description,
        modality: item.modality,
        status: EventStatus.PUBLISHED,
        visibility: EventVisibility.PUBLIC,
        startsAt: item.startsAt,
        startTime: item.startTime,
        city: item.city,
        state: item.state,
        place: item.place,
        coverUrl: item.coverUrl,
        priceFromCents: item.priceFromCents,
        registrationOpensAt: daysFromNow(-15),
        registrationClosesAt: daysFromNow(
          Math.max(1, Math.floor((item.startsAt.getTime() - Date.now()) / 86400000) - 1),
        ),
        acceptPix: true,
        acceptCard: true,
        allowCoupons: true,
      },
      update: {
        organizationId: organization.id,
        title: item.title,
        description: item.description,
        modality: item.modality,
        status: EventStatus.PUBLISHED,
        visibility: EventVisibility.PUBLIC,
        startsAt: item.startsAt,
        startTime: item.startTime,
        city: item.city,
        state: item.state,
        place: item.place,
        coverUrl: item.coverUrl,
        priceFromCents: item.priceFromCents,
        deletedAt: null,
      },
    });

    await prisma.registration.deleteMany({ where: { eventId: event.id } });
    await prisma.eventDistance.deleteMany({ where: { eventId: event.id } });
    await prisma.eventLot.deleteMany({ where: { eventId: event.id } });

    const distance = await prisma.eventDistance.create({
      data: {
        eventId: event.id,
        label: item.distanceLabel,
        distanceKm:
          item.modality === EventModality.ROAD_RUN
            ? 5
            : item.modality === EventModality.FUNCTIONAL
              ? 3
              : null,
        priceCents: item.priceFromCents,
        totalVacancies: 400,
      },
    });

    const lot = await prisma.eventLot.create({
      data: {
        eventId: event.id,
        number: item.lotNumber,
        name: item.lotName,
        priceCents: item.priceFromCents,
        totalVacancies: 400,
        soldCount: 42,
        status: LotStatus.ACTIVE,
        startsAt: daysFromNow(-15),
        endsAt: daysFromNow(10),
      },
    });

    const existingCheckout = await prisma.eventCheckout.findUnique({
      where: { eventId: event.id },
    });
    if (!existingCheckout) {
      const checkoutConfig = createDefaultCheckoutConfig();
      await prisma.eventCheckout.create({
        data: {
          eventId: event.id,
          publicToken: generateCheckoutPublicToken(),
          draft: checkoutConfig as Prisma.InputJsonValue,
          published: checkoutConfig as Prisma.InputJsonValue,
        },
      });
    }

    if (item.slug === 'treino-coletivo-funcional-2026') {
      await prisma.registration.create({
        data: {
          userId: athlete.id,
          eventId: event.id,
          distanceId: distance.id,
          lotId: lot.id,
          status: RegistrationStatus.CONFIRMED,
          qrCode: 'BV-SEED-TF-001',
          bib: '88',
          kitInfo: 'Colete · Número 88',
          pricePaidCents: item.priceFromCents,
          emergencyName: 'Maria Demo',
          emergencyPhone: '+5571990001111',
          emergencyRelation: 'Esposa',
          paidAt: daysFromNow(-2),
          payment: {
            create: {
              method: PaymentMethod.PIX,
              status: PaymentStatus.PAID,
              amountCents: item.priceFromCents,
              feeCents: 0,
              discountCents: 0,
              gatewayProvider: 'stripe',
              gatewayPaymentId: 'seed_pay_treino_func',
              idempotencyKey: 'seed-idem-BV-SEED-TF-001',
              pixPayload: '00020126580014br.gov.bcb.pix0136BV-SEED-TF-001',
            },
          },
        },
      });
    }
  }
}

async function seedMeiaCheckout(eventId: string, publisherUserId: string) {
  const extras = [
    {
      id: 'extra-fotos',
      type: 'photos' as const,
      title: 'Leve também: suas fotos oficiais da prova',
      description:
        'Todas as fotos em que você aparece, sem marca d\'água, liberadas em até 48 h depois da prova.',
      priceCents: 2990,
      costCents: 400,
      maxQuantity: null,
      enabled: true,
    },
    {
      id: 'extra-camiseta',
      type: 'shirt' as const,
      title: 'Camiseta extra',
      description: 'Mais uma camiseta oficial no mesmo tamanho da inscrição.',
      priceCents: 6900,
      costCents: 2200,
      maxQuantity: null,
      enabled: true,
    },
    {
      id: 'extra-seguro',
      type: 'insurance' as const,
      title: 'Seguro do atleta',
      description: 'Cobertura no percurso para imprevistos no dia da prova.',
      priceCents: 1200,
      costCents: 400,
      maxQuantity: null,
      enabled: true,
    },
    {
      id: 'extra-translado',
      type: 'transfer' as const,
      title: 'Translado ida e volta',
      description: 'Van da praça até a largada, com horário marcado.',
      priceCents: 3500,
      costCents: 1800,
      maxQuantity: 80,
      enabled: false,
    },
  ];

  const published: CheckoutConfig = structuredClone({
    ...createDefaultCheckoutConfig(),
    extras,
  });
  published.blocks.coupon.enabled = false;
  published.blocks.banner.enabled = true;
  published.fields.shirtSize = true;

  const draft: CheckoutConfig = structuredClone(published);
  draft.blocks.coupon.enabled = true;
  draft.blocks.banner.enabled = false;

  const checkout = await prisma.eventCheckout.create({
    data: {
      eventId,
      publicToken: generateCheckoutPublicToken(),
      draft: draft as Prisma.InputJsonValue,
      published: published as Prisma.InputJsonValue,
    },
  });

  const versions = [
    {
      name: 'Publicação inicial',
      changeSummary: 'Checkout padrão do evento',
      publishedAt: daysFromNow(-104),
      conversionBefore: null,
      conversionAfter: 2.9,
      visits: 420,
    },
    {
      name: 'Menos campos',
      changeSummary: 'Tipo sanguíneo e estimativa de tempo desligados',
      publishedAt: daysFromNow(-89),
      conversionBefore: 2.9,
      conversionAfter: 3.6,
      visits: 610,
    },
    {
      name: 'Cronômetro do lote 2',
      changeSummary: 'Cronômetro ligado · texto alterado',
      publishedAt: daysFromNow(-84),
      conversionBefore: 3.6,
      conversionAfter: 4.1,
      visits: 740,
    },
    {
      name: 'Fotos oficiais no checkout',
      changeSummary: 'Order bump “Fotos oficiais” criado',
      publishedAt: daysFromNow(0),
      conversionBefore: 4.1,
      conversionAfter: 4.8,
      visits: 180,
    },
  ];

  const createdVersions = [];
  for (const version of versions) {
    createdVersions.push(
      await prisma.eventCheckoutVersion.create({
        data: {
          eventId,
          checkoutId: checkout.id,
          name: version.name,
          snapshot: published as Prisma.InputJsonValue,
          changeSummary: version.changeSummary,
          publishedAt: version.publishedAt,
          publishedByUserId: publisherUserId,
          publishedByName: 'Marina Santos',
          conversionBefore: version.conversionBefore,
          conversionAfter: version.conversionAfter,
          visits: version.visits,
        },
      }),
    );
  }

  const live = createdVersions[createdVersions.length - 1];
  await prisma.eventCheckout.update({
    where: { id: checkout.id },
    data: { publishedVersionId: live.id },
  });
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
