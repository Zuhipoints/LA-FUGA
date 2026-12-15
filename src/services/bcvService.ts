export interface BcvRateInfo {
  rate: number;
  updatedAtLabel: string;
  source: 'live' | 'cached';
  sourceLabel: string;
}

const BCV_CACHE_KEY = 'lafuga-bcv-rate-v1';

interface CachedBcv {
  rate: number;
  updatedAtLabel: string;
  savedAt: number;
}

function formatDateLabel(raw?: string | null): string {
  if (!raw) {
    return new Date().toLocaleDateString('es-VE', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });
  }
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return String(raw);
  return d.toLocaleString('es-VE', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function readCachedBcv(): CachedBcv | null {
  try {
    const raw = localStorage.getItem(BCV_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedBcv>;
    if (
      typeof parsed.rate === 'number' &&
      Number.isFinite(parsed.rate) &&
      parsed.rate >= 10 &&
      parsed.rate <= 100000
    ) {
      return {
        rate: parsed.rate,
        updatedAtLabel: parsed.updatedAtLabel || 'Caché local',
        savedAt: typeof parsed.savedAt === 'number' ? parsed.savedAt : Date.now(),
      };
    }
    return null;
  } catch {
    return null;
  }
}

function writeCachedBcv(rate: number, updatedAtLabel: string): void {
  try {
    const payload: CachedBcv = { rate, updatedAtLabel, savedAt: Date.now() };
    localStorage.setItem(BCV_CACHE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota errors
  }
}

async function fetchJsonWithTimeout(url: string, timeoutMs = 7000): Promise<unknown> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return await res.json();
  } finally {
    window.clearTimeout(timer);
  }
}

export async function fetchOfficialBcvRate(): Promise<BcvRateInfo> {
  try {
    const raw = (await fetchJsonWithTimeout('https://ve.dolarapi.com/v1/dolares/oficial')) as {
      promedio?: unknown;
      venta?: unknown;
      fechaActualizacion?: string;
    };
    const candidate = Number(raw?.promedio ?? raw?.venta);
    if (Number.isFinite(candidate) && candidate >= 10 && candidate <= 100000) {
      const rate = Number(candidate.toFixed(4));
      const updatedAtLabel = formatDateLabel(raw?.fechaActualizacion);
      writeCachedBcv(rate, updatedAtLabel);
      return {
        rate,
        updatedAtLabel,
        source: 'live',
        sourceLabel: 'Banco Central de Venezuela (BCV Oficial)',
      };
    }
  } catch {
    // Fall through to secondary endpoint / cache
  }

  try {
    const rawList = (await fetchJsonWithTimeout('https://ve.dolarapi.com/v1/dolares')) as Array<{
      fuente?: string;
      nombre?: string;
      promedio?: unknown;
      venta?: unknown;
      fechaActualizacion?: string;
    }>;
    if (Array.isArray(rawList)) {
      const oficial = rawList.find(
        (item) =>
          item?.fuente?.toLowerCase() === 'oficial' ||
          item?.fuente?.toLowerCase() === 'bcv' ||
          item?.nombre?.toLowerCase() === 'oficial'
      );
      const candidate = Number(oficial?.promedio ?? oficial?.venta);
      if (Number.isFinite(candidate) && candidate >= 10 && candidate <= 100000) {
        const rate = Number(candidate.toFixed(4));
        const updatedAtLabel = formatDateLabel(oficial?.fechaActualizacion);
        writeCachedBcv(rate, updatedAtLabel);
        return {
          rate,
          updatedAtLabel,
          source: 'live',
          sourceLabel: 'Banco Central de Venezuela (BCV Oficial)',
        };
      }
    }
  } catch {
    // Fall back to cache
  }

  const cached = readCachedBcv();
  if (cached) {
    return {
      rate: cached.rate,
      updatedAtLabel: cached.updatedAtLabel,
      source: 'cached',
      sourceLabel: 'Última tasa BCV guardada',
    };
  }

  throw new Error('No se pudo consultar la tasa oficial del BCV en este momento. Intenta actualizar.');
}

export function computeBsAmount(usdAmount: number, bcvRate: number): number {
  return Number((usdAmount * bcvRate).toFixed(2));
}

export function formatBs(amount: number): string {
  return amount.toLocaleString('es-VE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}
