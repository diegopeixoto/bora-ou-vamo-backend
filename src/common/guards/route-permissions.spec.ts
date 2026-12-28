import { Role } from '@prisma/client';
import { collectRouteAccess, RouteAccess } from '../../testing/route-access';

/**
 * Rotas que podem ser chamadas sem login. Ao criar uma rota pública nova,
 * inclua aqui de propósito: o teste falha se uma rota ficar aberta por
 * esquecimento do `@Auth()`.
 */
const PUBLIC_ROUTES = [
  'GET /checkouts/:token',
  'GET /checkouts/:token/purchases/:paymentId',
  'GET /content/help',
  'GET /content/privacy',
  'GET /content/terms',
  'GET /events',
  'GET /events/:id',
  'GET /events/:id/distances',
  'GET /events/:id/route',
  'GET /events/calendar',
  'GET /events/featured',
  'GET /events/nearby',
  'GET /health',
  'GET /health/ready',
  'GET /media/file/:purpose/:ownerId/:filename',
  'GET /search',
  'GET /search/suggest',
  'POST /auth/forgot-password',
  'POST /auth/login',
  'POST /auth/otp/send',
  'POST /auth/otp/verify',
  'POST /auth/refresh',
  'POST /auth/register',
  'POST /auth/register/organizer',
  'POST /auth/reset-password',
  'POST /auth/social/apple',
  'POST /auth/social/google',
  'POST /checkouts/:token/purchases',
  'POST /checkouts/:token/quote',
  'POST /payments/webhooks/:provider',
];

describe('permissões das rotas', () => {
  let routes: RouteAccess[];

  beforeAll(() => {
    routes = collectRouteAccess();
  });

  const under = (...prefixes: string[]) =>
    routes.filter(({ route }) => {
      const path = route.split(' ')[1];
      return prefixes.some(
        (prefix) => path === prefix || path.startsWith(`${prefix}/`),
      );
    });

  it('encontra as rotas da API', () => {
    expect(routes.length).toBeGreaterThan(100);
  });

  it('só as rotas listadas são públicas', () => {
    const open = routes.filter((r) => !r.authenticated).map((r) => r.route);
    expect(open.sort()).toEqual([...PUBLIC_ROUTES].sort());
  });

  it('toda rota de /admin exige o papel ADMIN', () => {
    const admin = under('/admin');
    expect(admin.length).toBeGreaterThan(0);
    for (const route of admin) {
      expect(route).toMatchObject({
        authenticated: true,
        rolesEnforced: true,
        roles: [Role.ADMIN],
      });
    }
  });

  it('toda rota do painel do organizador exige o papel ORGANIZER', () => {
    const organizer = under('/organizer', '/organizations');
    expect(organizer.length).toBeGreaterThan(0);
    for (const route of organizer) {
      expect(route).toMatchObject({
        authenticated: true,
        rolesEnforced: true,
        roles: [Role.ORGANIZER],
      });
    }
  });

  it('nenhuma rota declara papéis sem o guard que os verifica', () => {
    const unchecked = routes
      .filter((r) => r.roles.length > 0 && !(r.rolesEnforced && r.authenticated))
      .map((r) => r.route);
    expect(unchecked).toEqual([]);
  });

  it('pagamento e inscrição do atleta exigem login', () => {
    const athlete = [
      ...under('/registrations'),
      ...under('/payments').filter(
        (r) => r.route !== 'POST /payments/webhooks/:provider',
      ),
    ];
    expect(athlete.length).toBeGreaterThan(0);
    expect(athlete.filter((r) => !r.authenticated)).toEqual([]);
  });
});
