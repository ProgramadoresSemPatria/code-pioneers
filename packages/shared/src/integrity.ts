export type Severity = 'LOW' | 'MED' | 'HIGH';

export type IntegrityType = 'paste' | 'tab_blur' | 'fast_typing' | 'similarity' | 'inconsistency';

export type IntegrityLevel = 'high' | 'medium' | 'low';

export type IntegrityEventInput = {
  type: IntegrityType;
  payload: {
    length?: number;
    durationMs?: number;
  };
};

// Regras de integridade (ADR 0005).
const SEVERITY_POINTS = Object.freeze({
  LOW: 1,
  MED: 3,
  HIGH: 5,
} as const satisfies Record<Severity, number>);

function assertNonNegativeFinite(name: string, value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value) || value < 0) {
    throw new RangeError(`${name} deve ser um número finito >= 0: ${String(value)}`);
  }
  return value;
}

/** Classifica a severidade de um sinal de integridade (sempre calculada no servidor, ADR 0005). */
export function classifySeverity(e: IntegrityEventInput): Severity {
  switch (e.type) {
    case 'paste': {
      const length = assertNonNegativeFinite('paste.length', e.payload.length);
      if (length < 50) return 'LOW';
      if (length < 300) return 'MED';
      return 'HIGH';
    }
    case 'tab_blur': {
      const durationMs = assertNonNegativeFinite('tab_blur.durationMs', e.payload.durationMs);
      if (durationMs < 10_000) return 'LOW';
      if (durationMs < 60_000) return 'MED';
      return 'HIGH';
    }
    case 'fast_typing':
    case 'similarity':
    case 'inconsistency':
      return 'MED';
  }
}

/** Calcula o nível de integridade exibido no certificado a partir das severidades (ADR 0005). */
export function computeIntegrityLevel(severities: readonly Severity[]): IntegrityLevel {
  const total = severities.reduce((sum, sev) => sum + SEVERITY_POINTS[sev], 0);
  if (total <= 3) return 'high';
  if (total <= 12) return 'medium';
  return 'low';
}
