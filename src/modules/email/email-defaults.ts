import {
  altText,
  amountBox,
  checkLine,
  checklistItem,
  codeBox,
  emailLead,
  emailTitle,
  eventCard,
  halfButton,
  highlightBox,
  noticeBox,
  primaryButton,
  secondaryButton,
  sectionLabel,
  summaryBox,
  verifiedBadge,
  weatherBox,
} from './email-layout';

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
      emailTitle('BEM-VINDO AO BORA'),
      emailLead(
        'Oi, {{nome}}! Sua conta está pronta. Explore eventos, treine com propósito e viva a largada com a gente.',
      ),
      primaryButton('EXPLORAR EVENTOS', '{{link}}'),
    ].join('\n'),
  },
  {
    key: 'otp',
    name: 'Código de verificação (OTP)',
    description: 'Código de acesso / verificação de e-mail.',
    subject: 'Confirme seu e-mail — seu código é {{codigo}}',
    variables: ['nome', 'codigo', 'link'],
    bodyHtml: [
      emailTitle('CONFIRME SEU E-MAIL'),
      emailLead(
        'Oi, {{nome}}! Falta um passo para sua conta ficar pronta. Digite o código abaixo na tela de confirmação do app.',
      ),
      codeBox({ code: '{{codigo}}', hint: 'Vale por 15 minutos' }),
      primaryButton('CONFIRMAR NO APP', '{{link}}'),
      altText(
        'Se o botão não abrir o app, digite o código manualmente na tela de confirmação.',
      ),
      noticeBox({
        title: 'Não foi você que criou essa conta?',
        text: 'Pode ignorar este e-mail. Sem a confirmação, a conta some sozinha em 7 dias.',
      }),
    ].join('\n'),
  },
  {
    key: 'forgot-password',
    name: 'Redefinir senha',
    description: 'Link para redefinição de senha.',
    subject: 'Crie uma senha nova na sua conta',
    variables: ['nome', 'link'],
    bodyHtml: [
      emailTitle('CRIAR UMA SENHA NOVA'),
      emailLead(
        'Oi, <strong style="color:#fff;">{{nome}}</strong>. Recebemos um pedido para trocar a senha da sua conta.',
      ),
      noticeBox({
        title: 'Este link vale por 10 minutos',
        text: 'Depois disso é só pedir de novo — leva um instante.',
        tone: 'warning',
      }),
      primaryButton('TROCAR MINHA SENHA', '{{link}}'),
      altText(
        'Se o botão não funcionar, copie e cole este endereço no navegador:',
      ),
      `<p style="margin:8px 0 0;font-family:Inter,Arial,Helvetica,sans-serif;font-size:12px;line-height:1.5;color:#707070;word-break:break-all;">{{link}}</p>`,
      noticeBox({
        title: 'Não foi você que pediu?',
        text: 'Ignore este e-mail — sua senha continua a mesma. Se isso se repetir, fale com a gente.',
        tone: 'warning',
      }),
    ].join('\n'),
  },
  {
    key: 'set-password',
    name: 'Criar senha após compra',
    description: 'Enviado ao comprador sem conta: cria login com o e-mail da inscrição.',
    subject: 'Defina uma senha para acessar seu ingresso',
    variables: ['nome', 'link'],
    bodyHtml: [
      emailTitle('DEFINA SUA SENHA'),
      emailLead(
        'Oi, <strong style="color:#fff;">{{nome}}</strong>. Você comprou um ingresso no Bora ou Vamo — defina uma senha pra acessar seus ingressos quando quiser, sem precisar comprar de novo.',
      ),
      noticeBox({
        title: 'Este link vale por 10 minutos',
        text: 'Depois disso é só pedir de novo — leva um instante.',
        tone: 'warning',
      }),
      primaryButton('CRIAR SENHA', '{{link}}'),
      altText(
        'Se o botão não funcionar, copie e cole este endereço no navegador:',
      ),
      `<p style="margin:8px 0 0;font-family:Inter,Arial,Helvetica,sans-serif;font-size:12px;line-height:1.5;color:#707070;word-break:break-all;">{{link}}</p>`,
    ].join('\n'),
  },
  {
    key: 'kyc-submitted',
    name: 'KYC recebido',
    description: 'Confirmação de envio da verificação do produtor.',
    subject: 'Recebemos sua verificação — {{organizacao}}',
    variables: ['nome', 'organizacao'],
    bodyHtml: [
      emailTitle('DOCUMENTOS RECEBIDOS'),
      emailLead(
        'Oi, {{nome}}! Os documentos de <strong style="color:#fff;">{{organizacao}}</strong> chegaram e estão em análise. O prazo estimado é de até 2 dias úteis.',
      ),
      noticeBox({
        title: 'O que acontece agora?',
        text: 'Avisaremos por e-mail assim que houver uma decisão sobre a verificação.',
      }),
    ].join('\n'),
  },
  {
    key: 'kyc-approved',
    name: 'Organizador · Cadastro aprovado',
    description: 'Produtor liberado para publicar eventos.',
    subject: 'Cadastro aprovado — já pode publicar seu primeiro evento',
    variables: ['nome', 'organizacao', 'taxa', 'link'],
    bodyHtml: [
      verifiedBadge(),
      emailTitle('CADASTRO APROVADO'),
      emailLead(
        'Tudo certo com os documentos da <strong style="color:#fff;">{{organizacao}}</strong>. Sua conta de organizador está liberada.',
      ),
      sectionLabel('O QUE VOCÊ JÁ PODE FAZER'),
      checkLine('Publicar evento e vender inscrição na hora'),
      checkLine('Receber por Pix, cartão, Apple Pay e Google Pay'),
      checkLine('Fazer check-in por QR Code no dia da prova'),
      checkLine('Acompanhar venda, repasse e nota fiscal no painel'),
      highlightBox(
        [
          `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>`,
          `<td valign="top" style="padding-right:16px;"><p style="margin:0;font-family:'Bebas Neue',Impact,Arial,sans-serif;font-size:46px;line-height:1;color:#ccff00;">{{taxa}}</p></td>`,
          `<td valign="middle">`,
          `<p style="margin:0 0 4px;font-size:14px;font-weight:600;color:#fff;">é a sua taxa contratada</p>`,
          `<p style="margin:0;font-size:11.5px;color:#707070;">sobre o valor de cada inscrição · Pix e cartão a plataforma absorve</p>`,
          `</td></tr></table>`,
          `<p style="margin:12px 0 0;font-size:11.5px;color:#a8a8a8;">O pagamento cai D+2 do dia em que o atleta paga.</p>`,
        ].join(''),
      ),
      primaryButton('CRIAR MEU PRIMEIRO EVENTO', '{{link}}'),
      altText(
        'Dica: evento com capa boa e descrição completa vende 2,3× mais.',
      ),
    ].join('\n'),
  },
  {
    key: 'kyc-rejected',
    name: 'KYC reprovado',
    description: 'Reprovação com motivo para o produtor corrigir.',
    subject: 'Precisamos revisar seus documentos — {{organizacao}}',
    variables: ['nome', 'organizacao', 'motivo', 'link'],
    bodyHtml: [
      emailTitle('PRECISA REVISAR'),
      emailLead(
        'Oi, {{nome}}. A análise de <strong style="color:#fff;">{{organizacao}}</strong> não foi aprovada desta vez.',
      ),
      sectionLabel('Motivo'),
      highlightBox(
        `<p style="margin:0;color:#fff;font-size:14px;line-height:1.5;">{{motivo}}</p>`,
      ),
      primaryButton('REENVIAR DOCUMENTOS', '{{link}}'),
    ].join('\n'),
  },
  {
    key: 'registration-confirmed',
    name: 'Inscrição confirmada',
    description: 'Confirmação de inscrição em evento com ingresso e resumo.',
    subject: 'Inscrição confirmada — {{evento}}, {{dataCurta}}',
    variables: [
      'nome',
      'evento',
      'data',
      'dataCurta',
      'horarioLargada',
      'local',
      'percurso',
      'numeroPeito',
      'pedido',
      'valorInscricao',
      'taxaPagamento',
      'valor',
      'pagamento',
      'emailCompra',
      'dataCompra',
      'qrCode',
      'kitLocal',
      'kitEndereco',
      'kitHorario',
      'kitAviso',
      'link',
      'linkCarteiraApple',
      'linkCarteiraGoogle',
      'coverUrl',
    ],
    bodyHtml: [
      emailTitle('INSCRIÇÃO CONFIRMADA'),
      emailLead('Sua vaga está garantida, {{nome}}. Bora?'),
      eventCard({
        name: '{{evento}}',
        line1: '{{data}} · largada às {{horarioLargada}}',
        line2: '{{local}} · {{percurso}} · peito {{numeroPeito}}',
        thumbSrc: '{{coverUrl}}',
      }),
      `<div style="margin:16px 0;padding:22px 16px;border:1.4px solid #ccff00;border-radius:14px;background:#1e1e1e;text-align:center;">
  <p style="margin:0 0 12px;font-size:9.5px;font-weight:700;letter-spacing:1.6px;color:#ccff00;text-transform:uppercase;">SEU INGRESSO</p>
  <div style="display:inline-block;padding:8px;background:#ffffff;border-radius:10px;">
    <img src="https://api.qrserver.com/v1/create-qr-code/?size=144x144&margin=0&data={{qrCode}}" alt="QR do ingresso" width="144" height="144" style="display:block;width:144px;height:144px;border:0;" />
  </div>
  <p style="margin:12px 0 0;font-size:12.5px;color:#a8a8a8;">Apresente este código na retirada do kit</p>
</div>`,
      `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:8px 0 16px;">
  <tr>
    <td width="48%" valign="top">${halfButton('Adicionar à Carteira Apple', '{{linkCarteiraApple}}')}</td>
    <td width="4%"></td>
    <td width="48%" valign="top">${halfButton('Adicionar à Carteira do Google', '{{linkCarteiraGoogle}}')}</td>
  </tr>
</table>`,
      sectionLabel('RECIBO DO PAGAMENTO'),
      summaryBox([
        { label: 'Pedido', value: '{{pedido}}' },
        { label: 'Inscrição · {{percurso}}', value: '{{valorInscricao}}' },
        { label: 'Taxa de pagamento', value: '{{taxaPagamento}}' },
        { label: 'Total pago', value: '{{valor}}', emphasize: true },
        { label: 'Forma de pagamento', value: '{{pagamento}}' },
        { label: 'E-mail da compra', value: '{{emailCompra}}' },
        { label: 'Data', value: '{{dataCompra}}' },
      ]),
      sectionLabel('RETIRADA DO KIT'),
      highlightBox(
        [
          `<p style="margin:0 0 4px;font-size:13.5px;font-weight:600;color:#fff;">{{kitLocal}}</p>`,
          `<p style="margin:0 0 4px;font-size:12px;color:#707070;">{{kitEndereco}}</p>`,
          `<p style="margin:0 0 8px;font-size:12.5px;color:#a8a8a8;">{{kitHorario}}</p>`,
          `<p style="margin:0;font-size:11.5px;color:#e8a33d;">{{kitAviso}}</p>`,
        ].join(''),
      ),
      primaryButton('VER MEU INGRESSO', '{{link}}'),
    ].join('\n'),
  },
  {
    key: 'event-reminder',
    name: 'Lembrete de prova',
    description: 'Lembrete antes da largada, com checklist e CTAs.',
    subject: 'Faltam {{dias}} dias para a {{evento}}',
    variables: [
      'nome',
      'evento',
      'dias',
      'saudacao',
      'data',
      'horarioLargada',
      'local',
      'percurso',
      'numeroPeito',
      'check1Titulo',
      'check1Texto',
      'check2Titulo',
      'check2Texto',
      'check3Titulo',
      'check3Texto',
      'check4Titulo',
      'check4Texto',
      'climaTitulo',
      'climaTexto',
      'link',
      'linkPercurso',
      'coverUrl',
    ],
    bodyHtml: [
      emailTitle('FALTAM {{dias}} DIAS', { accent: true, size: 44 }),
      emailLead('{{saudacao}}'),
      eventCard({
        name: '{{evento}}',
        line1: '{{data}} · largada às {{horarioLargada}}',
        line2: '{{local}} · {{percurso}} · peito {{numeroPeito}}',
        thumbSrc: '{{coverUrl}}',
      }),
      sectionLabel('CHECKLIST'),
      checklistItem('{{check1Titulo}}', '{{check1Texto}}'),
      checklistItem('{{check2Titulo}}', '{{check2Texto}}'),
      checklistItem('{{check3Titulo}}', '{{check3Texto}}'),
      checklistItem('{{check4Titulo}}', '{{check4Texto}}'),
      weatherBox({
        title: '{{climaTitulo}}',
        text: '{{climaTexto}}',
      }),
      primaryButton('VER MEU INGRESSO', '{{link}}'),
      secondaryButton('VER O PERCURSO', '{{linkPercurso}}'),
    ].join('\n'),
  },
  {
    key: 'event-cancelled',
    name: 'Evento cancelado',
    description: 'Aviso de cancelamento com status de reembolso.',
    subject:
      '{{evento}} foi cancelada — seu reembolso já foi solicitado',
    variables: [
      'nome',
      'evento',
      'dataCurta',
      'dataCancelamento',
      'data',
      'local',
      'mensagemOrganizacao',
      'organizacao',
      'valorReembolso',
      'hintReembolso',
      'obsReembolso',
      'link',
      'linkEventos',
      'coverUrl',
    ],
    bodyHtml: [
      emailTitle('EVENTO CANCELADO', { size: 40 }),
      emailLead(
        'A <strong style="color:#fff;">{{evento}}</strong> não vai acontecer no dia {{dataCurta}}. O organizador cancelou e o seu dinheiro já está voltando.',
      ),
      eventCard({
        name: '{{evento}}',
        line1: 'Cancelado em {{dataCancelamento}}',
        line2: '{{data}} · {{local}}',
        thumbSrc: '{{coverUrl}}',
      }),
      sectionLabel('O QUE O ORGANIZADOR DISSE'),
      highlightBox(
        [
          `<p style="margin:0 0 12px;font-size:13px;line-height:1.6;color:#a8a8a8;">{{mensagemOrganizacao}}</p>`,
          `<p style="margin:0;font-size:11.5px;font-weight:600;color:#fff;">{{organizacao}}</p>`,
        ].join(''),
      ),
      amountBox({
        label: 'VOLTANDO PARA VOCÊ',
        amount: '{{valorReembolso}}',
        hint: '{{hintReembolso}}',
      }),
      altText('{{obsReembolso}}'),
      primaryButton('ACOMPANHAR O REEMBOLSO', '{{link}}'),
      secondaryButton('VER OUTRAS PROVAS', '{{linkEventos}}'),
    ].join('\n'),
  },
  {
    key: 'refund-processed',
    name: 'Reembolso concluído',
    description: 'Aviso ao atleta de que o estorno foi feito no gateway.',
    subject: 'Seu reembolso de {{valorReembolso}} foi feito — {{evento}}',
    variables: [
      'nome',
      'evento',
      'valorReembolso',
      'hintReembolso',
      'obsReembolso',
      'link',
      'linkEventos',
    ],
    bodyHtml: [
      emailTitle('REEMBOLSO FEITO'),
      emailLead(
        'Oi, {{nome}}. Devolvemos o valor da sua inscrição em <strong style="color:#fff;">{{evento}}</strong>.',
      ),
      amountBox({
        label: 'VALOR DEVOLVIDO',
        amount: '{{valorReembolso}}',
        hint: '{{hintReembolso}}',
      }),
      altText('{{obsReembolso}}'),
      primaryButton('VER A POLÍTICA DE REEMBOLSO', '{{link}}'),
      secondaryButton('VER OUTRAS PROVAS', '{{linkEventos}}'),
    ].join('\n'),
  },
  {
    key: 'payment-received',
    name: 'Pagamento confirmado',
    description: 'Recibo simples de pagamento de inscrição (atleta).',
    subject: 'Pagamento confirmado — {{evento}}',
    variables: ['nome', 'evento', 'valor', 'metodo', 'link'],
    bodyHtml: [
      emailTitle('PAGAMENTO CONFIRMADO'),
      emailLead(
        'Oi, {{nome}}. Confirmamos o pagamento da sua inscrição em <strong style="color:#fff;">{{evento}}</strong>.',
      ),
      summaryBox([
        { label: 'Valor', value: '{{valor}}', emphasize: true },
        { label: 'Método', value: '{{metodo}}' },
      ]),
      primaryButton('VER COMPROVANTE', '{{link}}'),
    ].join('\n'),
  },
  {
    key: 'organizer-payout',
    name: 'Organizador · Pagamento liberado',
    description: 'Aviso de repasse liberado para a conta do organizador.',
    subject: '{{valorLiquidoCurto}} a caminho da sua conta',
    variables: [
      'nome',
      'evento',
      'bancoNome',
      'valorLiquido',
      'valorLiquidoCurto',
      'previsao',
      'eventoResumo',
      'inscritos',
      'bruto',
      'taxaValor',
      'taxaPercentual',
      'contaLinha',
      'contaDetalhe',
      'link',
    ],
    bodyHtml: [
      emailTitle('PAGAMENTO LIBERADO'),
      emailLead(
        'O dinheiro da <strong style="color:#fff;">{{evento}}</strong> saiu daqui e está a caminho do {{bancoNome}}.',
      ),
      amountBox({
        label: 'CAI NA SUA CONTA',
        amount: '{{valorLiquido}}',
        hint: '{{previsao}}',
      }),
      sectionLabel('DE ONDE VEIO'),
      summaryBox([
        { label: 'Evento', value: '{{eventoResumo}}' },
        { label: 'Inscrições pagas', value: '{{inscritos}}' },
        { label: 'Bruto', value: '{{bruto}}' },
        { label: 'Taxa da plataforma ({{taxaPercentual}})', value: '{{taxaValor}}' },
        { label: 'Líquido', value: '{{valorLiquido}}', emphasize: true },
      ]),
      noticeBox({
        title: '{{contaLinha}}',
        text: '{{contaDetalhe}}',
      }),
      primaryButton('VER O EXTRATO', '{{link}}'),
    ].join('\n'),
  },
  {
    key: 'campaign',
    name: 'Campanha do organizador',
    description: 'Corpo base para e-mails de comunicação do produtor.',
    subject: '{{assunto}}',
    variables: ['nome', 'assunto', 'mensagem'],
    bodyHtml: [
      emailTitle('{{assunto}}'),
      emailLead('Oi, {{nome}}!'),
      `<div style="margin:0;color:#a8a8a8;font-size:15px;line-height:1.65;">{{mensagem}}</div>`,
    ].join('\n'),
  },
];

/** Variáveis de exemplo para preview no admin. */
export const PREVIEW_SAMPLE_VARS: Record<string, string> = {
  nome: 'João',
  codigo: '418 302',
  link: 'https://boraouvamo.com.br',
  linkPercurso: 'https://boraouvamo.com.br/eventos',
  linkEventos: 'https://boraouvamo.com.br/eventos',
  linkCarteiraApple: 'https://boraouvamo.com.br',
  linkCarteiraGoogle: 'https://boraouvamo.com.br',
  organizacao: 'Bora Eventos Esportivos',
  motivo: 'Documento do CNPJ ilegível. Envie uma foto nítida do cartão CNPJ.',
  taxa: '8%',
  evento: 'Salvador Run 10K',
  data: '23 de junho de 2024',
  dataCurta: '23',
  dataCancelamento: '12 de junho',
  local: 'Orla da Barra, Salvador — BA',
  percurso: '10 km',
  numeroPeito: '1042',
  dias: '3',
  saudacao: 'Bora, João? Deixa tudo pronto para domingo.',
  horarioLargada: '07:00',
  pedido: '#48210',
  valorInscricao: 'R$ 155,60',
  taxaPagamento: 'R$ 2,30',
  valor: 'R$ 157,90',
  pagamento: 'Pix · aprovado na hora',
  emailCompra: 'joao@email.com',
  dataCompra: '12 de junho às 09:41',
  metodo: 'Pix',
  qrCode: 'BV-9F3A2C',
  coverUrl:
    'https://images.unsplash.com/photo-1452626038306-a472e4826d60?w=240&h=168&fit=crop',
  kitLocal: 'Loja Oficial — Shopping da Orla',
  kitEndereco: 'Av. Oceânica, 2400 — Ondina, Salvador',
  kitHorario: 'Quinta e sexta, 10h às 20h · sábado, 9h às 17h',
  kitAviso:
    'Leve um documento com foto. Sem o kit você não corre — o chip vem nele.',
  check1Titulo: 'Retire o kit até sábado',
  check1Texto: 'O chip vem nele. Sem kit, sem corrida.',
  check2Titulo: 'Leve documento com foto',
  check2Texto: 'Na retirada e no dia da prova.',
  check3Titulo: 'Chegue às 06:20',
  check3Texto: '40 minutos antes, para o aquecimento e o guarda-volumes.',
  check4Titulo: 'Confira sua baliza',
  check4Texto: 'Você larga no pelotão B, pela estimativa que declarou.',
  climaTitulo: 'Previsão: 24 °C e sol pela manhã',
  climaTexto: 'Hidrate bem na véspera. Vai ter posto de água no km 3, 6 e 8.',
  mensagemOrganizacao:
    '“A Marinha não liberou o trecho da orla por causa das obras do emissário. Preferimos cancelar a entregar uma prova pela metade. Desculpa, gente.”',
  valorReembolso: 'R$ 157,90',
  hintReembolso:
    'valor integral — quando o organizador cancela, a taxa também volta',
  obsReembolso:
    'Volta pelo mesmo Pix em até 5 dias úteis. Você não precisa fazer nada — a gente avisa quando cair.',
  valorLiquido: 'R$ 100.060,00',
  valorLiquidoCurto: 'R$ 100.060',
  previsao: 'previsto para 25 de junho, até as 18h',
  eventoResumo: 'Salvador Run 10K · 23 jun',
  bruto: 'R$ 108.760,00',
  taxaPercentual: '8%',
  taxaValor: '− R$ 8.700,00',
  inscritos: '842',
  bancoNome: 'Bradesco',
  contaLinha: 'Bradesco · Ag. 3241-8 · CC 45.201-3',
  contaDetalhe:
    'CNPJ 42.318.907/0001-55 — a mesma conta aprovada no cadastro',
  assunto: 'Aviso importante sobre o kit',
  mensagem:
    'A retirada do kit foi antecipada para sexta-feira. Confira o horário no app.',
};
