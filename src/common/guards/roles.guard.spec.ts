import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Role } from '@prisma/client';
import { RolesGuard } from './roles.guard';

function contextFor(user?: { role: Role }): ExecutionContext {
  return {
    getHandler: () => undefined,
    getClass: () => undefined,
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  } as unknown as ExecutionContext;
}

function guardRequiring(roles: Role[] | undefined): RolesGuard {
  const reflector = {
    getAllAndOverride: jest.fn().mockReturnValue(roles),
  } as unknown as Reflector;
  return new RolesGuard(reflector);
}

describe('RolesGuard', () => {
  it('libera rotas sem papel exigido', () => {
    expect(guardRequiring(undefined).canActivate(contextFor())).toBe(true);
    expect(guardRequiring([]).canActivate(contextFor())).toBe(true);
  });

  it('nega quando não há usuário autenticado', () => {
    expect(() =>
      guardRequiring([Role.ORGANIZER]).canActivate(contextFor()),
    ).toThrow(ForbiddenException);
  });

  it('libera o usuário que tem o papel exigido', () => {
    expect(
      guardRequiring([Role.ORGANIZER]).canActivate(
        contextFor({ role: Role.ORGANIZER }),
      ),
    ).toBe(true);
  });

  it('nega o usuário com papel diferente do exigido', () => {
    expect(() =>
      guardRequiring([Role.ORGANIZER]).canActivate(
        contextFor({ role: Role.ATHLETE }),
      ),
    ).toThrow('Papel insuficiente para este recurso');
  });

  it('libera o ADMIN em qualquer rota com papel exigido', () => {
    expect(
      guardRequiring([Role.ORGANIZER]).canActivate(
        contextFor({ role: Role.ADMIN }),
      ),
    ).toBe(true);
  });
});
