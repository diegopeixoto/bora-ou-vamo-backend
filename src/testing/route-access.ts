import { RequestMethod } from '@nestjs/common';
import { GUARDS_METADATA, METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { readdirSync } from 'fs';
import { join } from 'path';
import { RolesGuard } from '../common/guards/roles.guard';
import { ROLES_KEY } from '../common/decorators/roles.decorator';
import { JwtAuthGuard } from '../modules/auth/guards/jwt-auth.guard';

export type RouteAccess = {
  /** Ex.: `POST /payments/checkout` */
  route: string;
  controller: string;
  /** Exige usuário autenticado (JwtAuthGuard). */
  authenticated: boolean;
  /** Papéis exigidos; vazio quando basta estar autenticado ou a rota é pública. */
  roles: string[];
  /** RolesGuard aplicado, ou seja, os papéis são de fato verificados. */
  rolesEnforced: boolean;
};

type Controller = { name: string; prototype: Record<string, unknown> };

function controllerFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return controllerFiles(full);
    return entry.name.endsWith('.controller.ts') ? [full] : [];
  });
}

function normalize(...parts: string[]) {
  const path = parts
    .flatMap((part) => part.split('/'))
    .filter(Boolean)
    .join('/');
  return `/${path}`;
}

/**
 * Lê os metadados do Nest de todos os `*.controller.ts` em `src/modules` e
 * devolve, rota por rota, quais guards e papéis protegem cada uma.
 */
export function collectRouteAccess(): RouteAccess[] {
  const modulesDir = join(__dirname, '..', 'modules');
  const routes: RouteAccess[] = [];

  for (const file of controllerFiles(modulesDir)) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const exported = Object.values(require(file) as Record<string, unknown>);
    for (const candidate of exported) {
      if (typeof candidate !== 'function') continue;
      const basePath = Reflect.getMetadata(PATH_METADATA, candidate) as unknown;
      if (typeof basePath !== 'string') continue;
      const controller = candidate as unknown as Controller;
      const classGuards =
        (Reflect.getMetadata(GUARDS_METADATA, controller) as unknown[]) ?? [];
      const classRoles =
        (Reflect.getMetadata(ROLES_KEY, controller) as string[]) ?? [];

      for (const name of Object.getOwnPropertyNames(controller.prototype)) {
        const handler = controller.prototype[name];
        if (typeof handler !== 'function') continue;
        const method = Reflect.getMetadata(METHOD_METADATA, handler) as
          | RequestMethod
          | undefined;
        if (method === undefined) continue;
        const path = Reflect.getMetadata(PATH_METADATA, handler) as string;
        const guards = [
          ...classGuards,
          ...((Reflect.getMetadata(GUARDS_METADATA, handler) as unknown[]) ?? []),
        ];
        const handlerRoles = Reflect.getMetadata(ROLES_KEY, handler) as
          | string[]
          | undefined;

        routes.push({
          route: `${RequestMethod[method]} ${normalize(basePath, path)}`,
          controller: controller.name,
          authenticated: guards.includes(JwtAuthGuard),
          roles: handlerRoles ?? classRoles,
          rolesEnforced: guards.includes(RolesGuard),
        });
      }
    }
  }

  return routes.sort((a, b) => a.route.localeCompare(b.route));
}
