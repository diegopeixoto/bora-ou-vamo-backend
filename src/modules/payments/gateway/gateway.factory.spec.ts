import {
  buildPaymentGatewayRegistry,
  resolvePaymentRoutes,
} from './gateway.factory';

const env = (values: Record<string, string>) => (key: string) => values[key];

const PAGARME = {
  PAGARME_SECRET_KEY: 'sk_test_x',
  PAGARME_PUBLIC_KEY: 'pk_test_x',
  PAGARME_WEBHOOK_USER: 'bora',
  PAGARME_WEBHOOK_PASSWORD: 'segredo',
};
const MERCADOPAGO = {
  MERCADOPAGO_ACCESS_TOKEN: 'APP_USR-token',
  MERCADOPAGO_PUBLIC_KEY: 'APP_USR-pk',
  MERCADOPAGO_WEBHOOK_SECRET: 'segredo',
};

describe('gateways por meio de pagamento', () => {
  it('usa o sandbox em tudo quando nada foi configurado', () => {
    const registry = buildPaymentGatewayRegistry(env({}));
    expect(registry.forMethod('pix').provider).toBe('sandbox');
    expect(registry.forMethod('credit_card').provider).toBe('sandbox');
    expect(registry.sandboxOnly).toBe(true);
  });

  it('PAYMENT_PROVIDER vale para todos os meios', () => {
    expect(resolvePaymentRoutes(env({ PAYMENT_PROVIDER: 'pagarme' }))).toEqual({
      pix: 'pagarme',
      credit_card: 'pagarme',
    });
  });

  it('PAYMENT_PROVIDER_CARD troca só o provedor do cartão', () => {
    const registry = buildPaymentGatewayRegistry(
      env({
        PAYMENT_PROVIDER: 'pagarme',
        PAYMENT_PROVIDER_CARD: 'mercadopago',
        ...PAGARME,
        ...MERCADOPAGO,
      }),
    );
    expect(registry.forMethod('pix').provider).toBe('pagarme');
    expect(registry.forMethod('credit_card').provider).toBe('mercadopago');
    expect(registry.forMethod('credit_card').publicKey).toBe('APP_USR-pk');
    expect(registry.sandboxOnly).toBe(false);
  });

  it('mantém disponível para webhook e estorno o provedor com credenciais que não cobra mais nenhum meio', () => {
    const registry = buildPaymentGatewayRegistry(
      env({ PAYMENT_PROVIDER: 'pagarme', ...PAGARME, ...MERCADOPAGO }),
    );
    expect(registry.forMethod('credit_card').provider).toBe('pagarme');
    expect(registry.byProvider('mercadopago')?.provider).toBe('mercadopago');
  });

  it('não conhece provedor sem credenciais nem provedor inexistente', () => {
    const registry = buildPaymentGatewayRegistry(
      env({ PAYMENT_PROVIDER: 'pagarme', ...PAGARME }),
    );
    expect(registry.byProvider('mercadopago')).toBeNull();
    expect(registry.byProvider('infinitepay')).toBeNull();
    expect(registry.byProvider(null)).toBeNull();
  });

  it('falha ao montar quando um meio aponta para um provedor desconhecido', () => {
    expect(() =>
      buildPaymentGatewayRegistry(env({ PAYMENT_PROVIDER_CARD: 'infinitepay' })),
    ).toThrow('Gateway "infinitepay" não está configurado');
  });
});
