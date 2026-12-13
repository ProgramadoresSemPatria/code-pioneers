import type { CertificatePayload } from '@cp/shared/payload';
import { PDFDocument, type PDFFont, StandardFonts, degrees, rgb } from 'pdf-lib';
import QRCode from 'qrcode';

export interface RenderCertificatePdfInput {
  payload: CertificatePayload;
  trailName: string;
  verifyUrl: string;
  revoked?: boolean;
}

export const CONTENT_MAX_WIDTH = 714; // 842pt (A4 paisagem) - 2 × 64pt de margem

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

function wrapToWidth(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [''];
  const lines: string[] = [];
  let current = '';

  const pushWordByChars = (word: string) => {
    let chunk = '';
    for (const ch of word) {
      const next = chunk + ch;
      if (chunk.length > 0 && font.widthOfTextAtSize(next, size) > maxWidth) {
        lines.push(chunk);
        chunk = ch;
      } else {
        chunk = next;
      }
    }
    current = chunk;
  };

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
      current = candidate;
      continue;
    }
    if (current) {
      lines.push(current);
      current = '';
    }
    if (font.widthOfTextAtSize(word, size) <= maxWidth) {
      current = word;
    } else {
      pushWordByChars(word);
    }
  }
  if (current) lines.push(current);
  return lines;
}

/**
 * Ajusta o texto à largura útil: reduz a fonte até `minSize` para caber em 1 linha; se ainda
 * não couber, quebra em até `maxLines` linhas garantindo que todas respeitem `maxWidth`.
 */
export function fitTextLines(
  rawText: string,
  font: PDFFont,
  maxWidth: number,
  initialSize: number,
  minSize: number,
  maxLines = 2,
): { size: number; lines: string[] } {
  const safe = toWinAnsiSafe(rawText).trim();
  for (let size = initialSize; size >= minSize; size--) {
    if (font.widthOfTextAtSize(safe, size) <= maxWidth) {
      return { size, lines: [safe] };
    }
  }

  const wrapped = wrapToWidth(safe, font, minSize, maxWidth);
  if (wrapped.length <= maxLines) {
    return { size: minSize, lines: wrapped };
  }

  const kept = wrapped.slice(0, maxLines);
  let last = kept[maxLines - 1]!;
  while (last.length > 1 && font.widthOfTextAtSize(`${last}...`, minSize) > maxWidth) {
    last = last.slice(0, -1);
  }
  kept[maxLines - 1] = `${last}...`;
  return { size: minSize, lines: kept };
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

  // Titular e trilha (com ajuste automático de fonte e quebra de linha)
  page.drawText('Certificamos que', {
    x: 64,
    y: 428,
    size: 13,
    font: fontRegular,
    color: muted,
  });

  const holderFit = fitTextLines(payload.holder, fontBold, CONTENT_MAX_WIDTH, 26, 14, 2);
  let y = 394;
  for (const line of holderFit.lines) {
    page.drawText(line, {
      x: 64,
      y,
      size: holderFit.size,
      font: fontBold,
      color: ink,
    });
    y -= holderFit.size + 6;
  }

  y -= 8;
  page.drawText('concluiu com êxito a trilha técnica', {
    x: 64,
    y,
    size: 13,
    font: fontRegular,
    color: muted,
  });

  const trailFit = fitTextLines(trailName, fontBold, CONTENT_MAX_WIDTH, 20, 13, 2);
  y -= 26;
  for (const line of trailFit.lines) {
    page.drawText(line, {
      x: 64,
      y,
      size: trailFit.size,
      font: fontBold,
      color: accent,
    });
    y -= trailFit.size + 5;
  }

  // Resultado e notas
  y -= 14;
  const levelText = LEVEL_LABEL[payload.level];
  page.drawText(
    toWinAnsiSafe(
      `Nível: ${levelText}   |   Nota final: ${payload.score.total} / 100   |   Integridade: ${INTEGRITY_LABEL[payload.integrity]}`,
    ),
    {
      x: 64,
      y,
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
      y: y - 22,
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
