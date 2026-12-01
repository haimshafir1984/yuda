export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: any,
  ) {
    super(message);
  }
  /** שגיאות לפי שדה, כפי שהשרת מחזיר בולידציה */
  get fields(): Record<string, string> {
    return this.details?.fields ?? {};
  }
}

type Params = Record<string, string | number | boolean | undefined | null>;

async function request<T>(method: string, path: string, body?: unknown, params?: Params): Promise<T> {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params ?? {})) if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
  const url = `/api${path}${qs.size ? `?${qs}` : ''}`;
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'NETWORK', 'לא ניתן להתחבר לשרת. ודאו שהשרת פועל ונסו שוב');
  }
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    // גם כשצריך לבחור תפקיד (למשל אחרי כניסה מחדש בלשונית אחרת): טוענים מחדש את המשתמש ומוצג מסך הבחירה
    if (res.status === 401 || data?.error?.code === 'ROLE_REQUIRED') window.dispatchEvent(new Event('crm-auth-expired'));
    const e = data?.error;
    throw new ApiError(res.status, e?.code ?? 'ERROR', e?.message ?? 'אירעה שגיאה. נסו שוב', e?.details);
  }
  return data as T;
}

export const api = {
  get: <T>(path: string, params?: Params) => request<T>('GET', path, undefined, params),
  post: <T>(path: string, body?: unknown) => request<T>('POST', path, body ?? {}),
  put: <T>(path: string, body?: unknown) => request<T>('PUT', path, body ?? {}),
  patch: <T>(path: string, body?: unknown) => request<T>('PATCH', path, body ?? {}),
  del: <T>(path: string) => request<T>('DELETE', path),
};
