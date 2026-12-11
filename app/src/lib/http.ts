// Requêtes JSON vers le serveur : délai maximal, messages d'erreur clairs en français.

export class HttpError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

/** GET JSON ; lève HttpError (status 0 = réseau ou délai dépassé). */
export async function getJson<T>(url: string, timeoutMs = 15000): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { Accept: 'application/json' } });
    if (!res.ok) throw new HttpError(`Serveur : erreur HTTP ${res.status}`, res.status);
    return (await res.json()) as T;
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw new HttpError(ctrl.signal.aborted ? 'Serveur injoignable (délai dépassé)' : 'Serveur injoignable', 0);
  } finally {
    clearTimeout(timer);
  }
}

export const errorMessage = (e: unknown) => (e instanceof Error ? e.message : String(e));
