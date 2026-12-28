import { UnauthorizedException } from '@nestjs/common';
import { createConfigMock } from '../../../testing/config-mock';
import { JwtStrategy } from './jwt.strategy';

describe('JwtStrategy', () => {
  const strategy = new JwtStrategy(
    createConfigMock({ JWT_ACCESS_SECRET: 'segredo-de-teste' }),
  );
  const payload = {
    sub: 'user-1',
    email: 'ana@teste.com',
    role: 'ATHLETE',
    sessionId: 'sessao-1',
  };

  it('devolve o usuário autenticado a partir do token de acesso', () => {
    expect(strategy.validate(payload)).toEqual({
      id: 'user-1',
      email: 'ana@teste.com',
      role: 'ATHLETE',
      sessionId: 'sessao-1',
    });
  });

  it('recusa token sem sessão', () => {
    expect(() => strategy.validate({ ...payload, sessionId: '' })).toThrow(
      UnauthorizedException,
    );
  });

  it('recusa token emitido para outra finalidade, como definir senha', () => {
    expect(() =>
      strategy.validate({ ...payload, purpose: 'password-setup' }),
    ).toThrow(UnauthorizedException);
  });

  it('exige o segredo do JWT configurado', () => {
    expect(() => new JwtStrategy(createConfigMock())).toThrow();
  });
});
