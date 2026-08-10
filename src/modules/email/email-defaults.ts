import { highlightBox, primaryButton } from './email-layout';

export type DefaultEmailTemplate = {
  key: string;
  name: string;
  description: string;
  subject: string;
  bodyHtml: string;
  variables: string[];
};

export const DEFAULT_EMAIL_TEMPLATES: DefaultEmailTemplate[] = [
  {
    key: 'welcome',
    name: 'Boas-vindas',
    description: 'Enviado após criar conta (atleta ou produtor).',
    subject: 'Bem-vindo(a) ao Bora ou Vamo, {{nome}}!',
    variables: ['nome', 'link'],
    bodyHtml: [
      `<p style="margin:0 0 12px;font-size:20px;font-weight:700;">Olá, {{nome}} 👋</p>`,
      `<p style="margin:0 0 12px;color:#c7c7c7;">Sua conta está pronta. Explore eventos, treine com propósito e viva a largada com a gente.</p>`,
      `<p style="margin:0 0 16px;color:#c7c7c7;">Se você for produtor, publique seu evento e gerencie inscritos pelo painel.</p>`,
      primaryButton('Explorar eventos', '{{link}}'),
    ].join('\n'),
  },
  {
    key: 'otp',
    name: 'Código de verificação (OTP)',
    description: 'Código de acesso / verificação de e-mail.',
    subject: 'Seu código Bora ou Vamo: {{codigo}}',
    variables: ['nome', 'codigo'],
    bodyHtml: [
      `<p style="margin:0 0 12px;font-size:20px;font-weight:700;">Olá, {{nome}}</p>`,
      `<p style="margin:0 0 12px;color:#c7c7c7;">Use o código abaixo para continuar. Ele expira em poucos minutos.</p>`,
      highlightBox(
        `<p style="margin:0;text-align:center;font-size:32px;font-weight:800;letter-spacing:8px;color:#ccff00;">{{codigo}}</p>`,
      ),
      `<p style="margin:0;font-size:12px;color:#6b6b6b;">Se você não solicitou este código, ignore este e-mail.</p>`,
    ].join('\n'),
  },
  {
    key: 'forgot-password',
    name: 'Redefinir senha',
    description: 'Link para redefinição de senha.',
    subject: 'Redefina sua senha — Bora ou Vamo',
    variables: ['nome', 'link'],
    bodyHtml: [
      `<p style="margin:0 0 12px;font-size:20px;font-weight:700;">Olá, {{nome}}</p>`,
      `<p style="margin:0 0 12px;color:#c7c7c7;">Recebemos um pedido para redefinir a senha da sua conta.</p>`,
      `<p style="margin:0 0 16px;color:#c7c7c7;">Clique no botão abaixo. O link é válido por tempo limitado.</p>`,
      primaryButton('Redefinir senha', '{{link}}'),
      `<p style="margin:16px 0 0;font-size:12px;color:#6b6b6b;">Se você não pediu isso, pode ignorar este e-mail com segurança.</p>`,
    ].join('\n'),
  },
  {
    key: 'kyc-submitted',
    name: 'KYC recebido',
    description: 'Confirmação de envio da verificação do produtor.',
    subject: 'Recebemos sua verificação — {{organizacao}}',
    variables: ['nome', 'organizacao'],
    bodyHtml: [
      `<p style="margin:0 0 12px;font-size:20px;font-weight:700;">Olá, {{nome}}</p>`,
      `<p style="margin:0 0 12px;color:#c7c7c7;">Os documentos de <strong style="color:#fff;">{{organizacao}}</strong> chegaram e estão em análise.</p>`,
      `<p style="margin:0;color:#c7c7c7;">O prazo estimado é de até 2 dias úteis. Avisaremos por e-mail assim que houver uma decisão.</p>`,
    ].join('\n'),
  },
  {
    key: 'kyc-approved',
    name: 'KYC aprovado',
    description: 'Produtor liberado para publicar eventos.',
    subject: 'Sua conta foi aprovada — {{organizacao}}',
    variables: ['nome', 'organizacao', 'link'],
    bodyHtml: [
      `<p style="margin:0 0 12px;font-size:20px;font-weight:700;">Boa notícia, {{nome}}!</p>`,
      `<p style="margin:0 0 12px;color:#c7c7c7;">A verificação de <strong style="color:#fff;">{{organizacao}}</strong> foi <span style="color:#ccff00;font-weight:700;">aprovada</span>.</p>`,
      `<p style="margin:0 0 16px;color:#c7c7c7;">Você já pode publicar eventos e acompanhar inscritos no painel.</p>`,
      primaryButton('Ir para o painel', '{{link}}'),
    ].join('\n'),
  },
  {
    key: 'kyc-rejected',
    name: 'KYC reprovado',
    description: 'Reprovação com motivo para o produtor corrigir.',
    subject: 'Precisamos revisar seus documentos — {{organizacao}}',
    variables: ['nome', 'organizacao', 'motivo', 'link'],
    bodyHtml: [
      `<p style="margin:0 0 12px;font-size:20px;font-weight:700;">Olá, {{nome}}</p>`,
      `<p style="margin:0 0 12px;color:#c7c7c7;">A análise de <strong style="color:#fff;">{{organizacao}}</strong> não foi aprovada desta vez.</p>`,
      highlightBox(
        `<p style="margin:0 0 6px;font-size:11px;letter-spacing:1px;color:#a8a8a8;text-transform:uppercase;">Motivo</p><p style="margin:0;color:#fff;">{{motivo}}</p>`,
      ),
      `<p style="margin:0 0 16px;color:#c7c7c7;">Ajuste os documentos e envie novamente pela verificação.</p>`,
      primaryButton('Reenviar documentos', '{{link}}'),
    ].join('\n'),
  },
  {
    key: 'registration-confirmed',
    name: 'Inscrição confirmada',
    description: 'Confirmação de inscrição em evento.',
    subject: 'Inscrição confirmada — {{evento}}',
    variables: ['nome', 'evento', 'data', 'local', 'percurso', 'numeroPeito', 'link'],
    bodyHtml: [
      `<p style="margin:0 0 12px;font-size:20px;font-weight:700;">Você está dentro, {{nome}}!</p>`,
      `<p style="margin:0 0 12px;color:#c7c7c7;">Sua inscrição em <strong style="color:#fff;">{{evento}}</strong> foi confirmada.</p>`,
      highlightBox(
        [
          `<p style="margin:0 0 8px;"><span style="color:#a8a8a8;">Data:</span> {{data}}</p>`,
          `<p style="margin:0 0 8px;"><span style="color:#a8a8a8;">Local:</span> {{local}}</p>`,
          `<p style="margin:0 0 8px;"><span style="color:#a8a8a8;">Percurso:</span> {{percurso}}</p>`,
          `<p style="margin:0;"><span style="color:#a8a8a8;">Nº de peito:</span> <strong style="color:#ccff00;">{{numeroPeito}}</strong></p>`,
        ].join(''),
      ),
      primaryButton('Ver minha inscrição', '{{link}}'),
    ].join('\n'),
  },
  {
    key: 'event-reminder',
    name: 'Lembrete de evento',
    description: 'Lembrete antes da largada, com data, horário, local de largada e chegada.',
    subject: 'Falta pouco — {{evento}} é {{quando}}',
    variables: [
      'nome',
      'evento',
      'quando',
      'data',
      'horarioLargada',
      'largada',
      'chegada',
      'percurso',
      'numeroPeito',
      'link',
    ],
    bodyHtml: [
      `<p style="margin:0 0 12px;font-size:20px;font-weight:700;">Ei, {{nome}} — prepare o tênis</p>`,
      `<p style="margin:0 0 12px;color:#c7c7c7;"><strong style="color:#fff;">{{evento}}</strong> acontece {{quando}}.</p>`,
      highlightBox(
        [
          `<p style="margin:0 0 8px;"><span style="color:#a8a8a8;">Data:</span> {{data}}</p>`,
          `<p style="margin:0 0 8px;"><span style="color:#a8a8a8;">Horário da largada:</span> <strong style="color:#ccff00;">{{horarioLargada}}</strong></p>`,
          `<p style="margin:0 0 8px;"><span style="color:#a8a8a8;">Largada:</span> {{largada}}</p>`,
          `<p style="margin:0 0 8px;"><span style="color:#a8a8a8;">Chegada:</span> {{chegada}}</p>`,
          `<p style="margin:0 0 8px;"><span style="color:#a8a8a8;">Percurso:</span> {{percurso}}</p>`,
          `<p style="margin:0;"><span style="color:#a8a8a8;">Nº de peito:</span> <strong style="color:#ccff00;">{{numeroPeito}}</strong></p>`,
        ].join(''),
      ),
      `<p style="margin:0 0 16px;color:#c7c7c7;">Chegue com antecedência no local da largada e tenha o QR do check-in em mãos.</p>`,
      primaryButton('Abrir detalhes', '{{link}}'),
    ].join('\n'),
  },
  {
    key: 'payment-received',
    name: 'Pagamento confirmado',
    description: 'Recibo simples de pagamento de inscrição.',
    subject: 'Pagamento confirmado — {{evento}}',
    variables: ['nome', 'evento', 'valor', 'metodo', 'link'],
    bodyHtml: [
      `<p style="margin:0 0 12px;font-size:20px;font-weight:700;">Pagamento recebido</p>`,
      `<p style="margin:0 0 12px;color:#c7c7c7;">Olá, {{nome}}. Confirmamos o pagamento da sua inscrição em <strong style="color:#fff;">{{evento}}</strong>.</p>`,
      highlightBox(
        [
          `<p style="margin:0 0 8px;"><span style="color:#a8a8a8;">Valor:</span> <strong style="color:#ccff00;">{{valor}}</strong></p>`,
          `<p style="margin:0;"><span style="color:#a8a8a8;">Método:</span> {{metodo}}</p>`,
        ].join(''),
      ),
      primaryButton('Ver comprovante', '{{link}}'),
    ].join('\n'),
  },
  {
    key: 'campaign',
    name: 'Campanha do organizador',
    description: 'Corpo base para e-mails de comunicação do produtor.',
    subject: '{{assunto}}',
    variables: ['nome', 'assunto', 'mensagem'],
    bodyHtml: [
      `<p style="margin:0 0 12px;font-size:20px;font-weight:700;">Olá, {{nome}}</p>`,
      `<div style="margin:0;color:#c7c7c7;">{{mensagem}}</div>`,
    ].join('\n'),
  },
];

/** Variáveis de exemplo para preview no admin. */
export const PREVIEW_SAMPLE_VARS: Record<string, string> = {
  nome: 'Marina Silva',
  codigo: '482915',
  link: 'https://boraouvamo.com.br',
  organizacao: 'Bora Eventos',
  motivo: 'Documento do CNPJ ilegível. Envie uma foto nítida do cartão CNPJ.',
  evento: 'Salvador Run 10K',
  data: '23 jun 2024',
  local: 'Av. Oceânica — Farol da Barra, Salvador - BA',
  largada: 'Av. Oceânica, s/n — Farol da Barra, Salvador - BA',
  chegada: 'Praça Municipal, s/n — Farol da Barra, Salvador - BA',
  percurso: '10 km · Orla + Farol',
  numeroPeito: '0842',
  quando: 'amanhã',
  horario: '07:00',
  horarioLargada: '07:00',
  valor: 'R$ 120,00',
  metodo: 'Pix',
  assunto: 'Aviso importante sobre o kit',
  mensagem:
    'A retirada do kit será no sábado, das 9h às 18h, no Farol da Barra. Traga documento com foto.',
};
