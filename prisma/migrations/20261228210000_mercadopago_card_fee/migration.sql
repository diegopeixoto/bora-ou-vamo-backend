-- Taxa do cartão cobrado pelo Mercado Pago (Checkout Transparente).
-- 4,98% é a taxa divulgada para crédito com recebimento na hora em dez/2026;
-- não foi conferida na conta da plataforma. Ajuste em /admin/taxas-pagamento
-- com a taxa e o prazo de liberação contratados. O parcelamento com juros do
-- comprador não muda a taxa do vendedor, por isso uma única faixa de 1 a 12.
INSERT INTO "PaymentFeeRule" ("id", "provider", "method", "installmentsFrom", "installmentsTo", "percent", "fixedCents", "payoutDelayDays", "updatedAt") VALUES
    ('fee_mp_card_1_12', 'mercadopago', 'CARD', 1, 12, 4.98, 0, 2, CURRENT_TIMESTAMP)
ON CONFLICT ("provider", "method", "installmentsFrom") DO NOTHING;
