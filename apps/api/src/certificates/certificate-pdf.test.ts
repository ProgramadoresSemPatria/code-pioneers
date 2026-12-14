import { inflateSync } from 'node:zlib';
import { PDFArray, PDFDocument, PDFRawStream, StandardFonts } from 'pdf-lib';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildCertificatePayload } from './build-payload';
import { CONTENT_MAX_WIDTH, fitTextLines, renderCertificatePdf } from './certificate-pdf';

const samplePayload = buildCertificatePayload({
  code: 'TLFS26-4K9M-2P7Q-8R3T',
  holder: 'Ana Maria Conceição',
  trail: 'full-stack-engineer',
  level: 'distinction',
  breakdown: { exam: 18, practical: 26, interview: 31, tracking: 13.5 },
  total: 88.5,
  integrity: 'high',
  issuedAt: new Date('2026-12-11T15:30:45.000Z'),
  evidenceHash: 'a'.repeat(64),
  keyId: 'key-2026-01',
});

const verifyUrl = 'https://codepioneers.example/verify/TLFS26-4K9M-2P7Q-8R3T?m=qr';

/** Extrai o texto desenhado nos streams de conteúdo da primeira página (decodificando hex Tj). */
async function extractPageContent(bytes: Uint8Array): Promise<string> {
  const doc = await PDFDocument.load(bytes);
  const page = doc.getPage(0);
  const resolved = doc.context.lookup(page.node.Contents());
  const streams: PDFRawStream[] = [];
  if (resolved instanceof PDFRawStream) {
    streams.push(resolved);
  } else if (resolved instanceof PDFArray) {
    for (let i = 0; i < resolved.size(); i++) {
      const item = doc.context.lookup(resolved.get(i));
      if (item instanceof PDFRawStream) streams.push(item);
    }
  }
  const combined = streams
    .map((s) => inflateSync(Buffer.from(s.contents)).toString('latin1'))
    .join('\n');
  // pdf-lib desenha texto WinAnsi como `<hex> Tj`
  return combined.replace(/<([0-9A-Fa-f]+)>\s*Tj/g, (_, hex: string) =>
    Buffer.from(hex, 'hex').toString('latin1'),
  );
}

describe('renderCertificatePdf', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('retorna Uint8Array começando com %PDF, contendo o código público e QR Code embutido', async () => {
    const bytes = await renderCertificatePdf({
      payload: samplePayload,
      trailName: 'Full-Stack Engineer',
      verifyUrl,
    });

    expect(bytes).toBeInstanceOf(Uint8Array);
    expect(Buffer.from(bytes.subarray(0, 5)).toString('ascii')).toBe('%PDF-');

    const rawLatin1 = Buffer.from(bytes).toString('latin1');
    // QR Code PNG embutido como XObject Image no PDF
    expect(rawLatin1).toContain('/Subtype /Image');

    const loaded = await PDFDocument.load(bytes);
    expect(loaded.getPageCount()).toBe(1);
    expect(loaded.getTitle()).toContain(samplePayload.code);
    expect(loaded.getSubject()).toContain(samplePayload.code);

    const pageText = await extractPageContent(bytes);
    expect(pageText).toContain(samplePayload.code);
    expect(pageText).toContain('Full-Stack Engineer');
    expect(pageText).toContain(verifyUrl);
    expect(pageText).not.toContain('REVOGADO');
  });

  it('suporta revoked: true incluindo a marca REVOGADO no documento', async () => {
    const bytes = await renderCertificatePdf({
      payload: samplePayload,
      trailName: 'Full-Stack Engineer',
      verifyUrl,
      revoked: true,
    });

    const loaded = await PDFDocument.load(bytes);
    expect(loaded.getSubject()).toContain('REVOGADO');

    const pageText = await extractPageContent(bytes);
    expect(pageText).toContain('REVOGADO');
    expect(pageText).toContain(samplePayload.code);
  });

  it('gera bytes idênticos em duas execuções separadas no tempo (determinístico)', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-11T16:00:00.000Z'));
    const first = await renderCertificatePdf({
      payload: samplePayload,
      trailName: 'Full-Stack Engineer',
      verifyUrl,
    });

    vi.setSystemTime(new Date('2026-12-12T22:45:12.000Z'));
    const second = await renderCertificatePdf({
      payload: samplePayload,
      trailName: 'Full-Stack Engineer',
      verifyUrl,
    });

    expect(Buffer.compare(first, second)).toBe(0);
  });

  it('ajusta nomes e trilhas com 80+ caracteres dentro de maxWidth mantendo determinismo', async () => {
    const longHolder = 'A'.repeat(40) + ' ' + 'B'.repeat(39); // 80 chars (limite do schema)
    const longTrail = 'Engenharia de Software Full-Stack e Sistemas Distribuídos em Larga Escala (Edição 2026)';
    expect(longHolder.length).toBeGreaterThanOrEqual(80);
    expect(longTrail.length).toBeGreaterThanOrEqual(80);

    const doc = await PDFDocument.create();
    const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);
    const maxWidth = CONTENT_MAX_WIDTH;

    const holderFit = fitTextLines(longHolder, fontBold, maxWidth, 26, 14, 2);
    expect(holderFit.lines.length).toBeGreaterThanOrEqual(1);
    for (const line of holderFit.lines) {
      expect(fontBold.widthOfTextAtSize(line, holderFit.size)).toBeLessThanOrEqual(maxWidth);
    }

    const trailFit = fitTextLines(longTrail, fontBold, maxWidth, 20, 13, 2);
    expect(trailFit.lines.length).toBeGreaterThanOrEqual(1);
    for (const line of trailFit.lines) {
      expect(fontBold.widthOfTextAtSize(line, trailFit.size)).toBeLessThanOrEqual(maxWidth);
    }

    const longPayload = buildCertificatePayload({
      code: 'TLFS26-4K9M-2P7Q-8R3T',
      holder: longHolder,
      trail: 'full-stack-engineer',
      level: 'approved',
      breakdown: { exam: 15, practical: 22, interview: 25, tracking: 12 },
      total: 74,
      integrity: 'medium',
      issuedAt: new Date('2026-12-11T15:30:45.000Z'),
      evidenceHash: 'a'.repeat(64),
      keyId: 'key-2026-01',
    });

    const first = await renderCertificatePdf({ payload: longPayload, trailName: longTrail, verifyUrl });
    const second = await renderCertificatePdf({ payload: longPayload, trailName: longTrail, verifyUrl });
    expect(Buffer.compare(first, second)).toBe(0);
    const text = await extractPageContent(first);
    expect(text).toContain(longPayload.code);
  });
});
