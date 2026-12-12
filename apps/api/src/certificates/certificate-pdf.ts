import type { CertificatePayload } from '@cp/shared/payload';
import { PDFDocument, StandardFonts, degrees, rgb } from 'pdf-lib';
import QRCode from 'qrcode';

export interface RenderCertificatePdfInput {
  payload: CertificatePayload;
  trailName: string;
  verifyUrl: string;
  revoked?: boolean;
}

const LEVEL_LABEL: Record<CertificatePayload['level'], string> = {
  approved: 'Aprovado',
  distinction: 'Aprovado com Distinção',
};

const INTEGRITY_LABEL: Record<CertificatePayload['integrity'], string> = {
  high: 'Alta',
  medium: 'Média',
  low: 'Baixa',
};

function formatDatePtBrUtc(iso: string): string {
  const d = new Date(iso);
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const yyyy = d.getUTCFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

/** Garante compatibilidade com WinAnsi das fontes padrão do PDF sem perder acentos pt-BR. */
function toWinAnsiSafe(text: string): string {
  let out = '';
  for (const ch of text) {
    const code = ch.charCodeAt(0);
    out += code >= 0x20 && code <= 0xff ? ch : '?';
  }
  return out;
}

/**
 * Renderiza o certificado em PDF (A4 paisagem) sob demanda, com QR Code e saída 100% determinística.
 * Metadados de data são fixados em `payload.issuedAt` para gerar bytes idênticos entre chamadas.
 */
export async function renderCertificatePdf(
  input: RenderCertificatePdfInput,
): Promise<Uint8Array> {
  const { payload, trailName, verifyUrl, revoked = false } = input;
  const issuedAt = new Date(payload.issuedAt);

  const doc = await PDFDocument.create({ updateMetadata: false });
  doc.setTitle(`Certificado Code Pioneers - ${payload.code}`);
  doc.setSubject(revoked ? `REVOGADO - ${payload.code}` : payload.code);
  doc.setAuthor('Code Pioneers');
  doc.setCreator('Code Pioneers');
  doc.setProducer('Code Pioneers');
  doc.setCreationDate(issuedAt);
  doc.setModificationDate(issuedAt);

  const page = doc.addPage([842, 595]);
  const fontRegular = await doc.embedFont(StandardFonts.Helvetica);
  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);

  const ink = rgb(0.11, 0.13, 0.17);
  const muted = rgb(0.36, 0.4, 0.48);
  const accent = rgb(0.13, 0.35, 0.72);
  const border = rgb(0.82, 0.85, 0.9);
  const danger = rgb(0.78, 0.12, 0.16);

  // Moldura
  page.drawRectangle({
    x: 28,
    y: 28,
    width: 786,
    height: 539,
    borderColor: accent,
    borderWidth: 2,
  });
  page.drawRectangle({
    x: 38,
    y: 38,
    width: 766,
    height: 519,
    borderColor: border,
    borderWidth: 1,
  });

  // Cabeçalho
  page.drawText('CODE PIONEERS', {
    x: 64,
    y: 510,
    size: 14,
    font: fontBold,
    color: accent,
  });
  page.drawText('CERTIFICADO DE CONCLUSÃO', {
    x: 64,
    y: 472,
    size: 28,
    font: fontBold,
    color: ink,
  });

  // Titular e trilha
  page.drawText('Certificamos que', {
    x: 64,
    y: 424,
    size: 13,
    font: fontRegular,
    color: muted,
  });
  page.drawText(toWinAnsiSafe(payload.holder), {
    x: 64,
    y: 388,
    size: 26,
    font: fontBold,
    color: ink,
  });
  page.drawText('concluiu com êxito a trilha técnica', {
    x: 64,
    y: 354,
    size: 13,
    font: fontRegular,
    color: muted,
  });
  page.drawText(toWinAnsiSafe(trailName), {
    x: 64,
    y: 324,
    size: 20,
    font: fontBold,
    color: accent,
  });

  // Resultado e notas
  const levelText = LEVEL_LABEL[payload.level];
  page.drawText(
    toWinAnsiSafe(`Nível: ${levelText}   |   Nota final: ${payload.score.total} / 100   |   Integridade: ${INTEGRITY_LABEL[payload.integrity]}`),
    {
      x: 64,
      y: 282,
      size: 12,
      font: fontBold,
      color: ink,
    },
  );
  page.drawText(
    toWinAnsiSafe(
      `Detalhamento: Prova ${payload.score.exam}/20  |  Desafio Prático ${payload.score.practical}/30  |  Entrevista ${payload.score.interview}/35  |  Acompanhamento ${payload.score.tracking}/15`,
    ),
    {
      x: 64,
      y: 258,
      size: 10.5,
      font: fontRegular,
      color: muted,
    },
  );

  // Rodapé de verificação
  page.drawText(`Emitido em: ${formatDatePtBrUtc(payload.issuedAt)} (UTC)`, {
    x: 64,
    y: 162,
    size: 11,
    font: fontRegular,
    color: ink,
  });
  page.drawText(`Código público: ${payload.code}`, {
    x: 64,
    y: 138,
    size: 12,
    font: fontBold,
    color: ink,
  });
  page.drawText(`Chave Ed25519: ${toWinAnsiSafe(payload.keyId)}`, {
    x: 64,
    y: 116,
    size: 10,
    font: fontRegular,
    color: muted,
  });
  page.drawText(toWinAnsiSafe(`Verifique em: ${verifyUrl}`), {
    x: 64,
    y: 94,
    size: 9.5,
    font: fontRegular,
    color: muted,
  });

  // QR Code PNG determinístico
  const qrPng = await QRCode.toBuffer(verifyUrl, {
    type: 'png',
    width: 240,
    margin: 1,
    errorCorrectionLevel: 'M',
  });
  const qrImage = await doc.embedPng(qrPng);
  page.drawImage(qrImage, {
    x: 644,
    y: 72,
    width: 128,
    height: 128,
  });
  page.drawText('Escaneie para verificar', {
    x: 650,
    y: 56,
    size: 9,
    font: fontRegular,
    color: muted,
  });

  if (revoked) {
    page.drawText('REVOGADO', {
      x: 210,
      y: 205,
      size: 72,
      font: fontBold,
      color: danger,
      opacity: 0.28,
      rotate: degrees(24),
    });
  }

  return doc.save({ useObjectStreams: false });
}
