// A sessão vive em um cookie HttpOnly definido pelo servidor: o JavaScript nunca
// vê o token. O cabeçalho X-Requested-With é a verificação anti-CSRF.
const CSRF_HEADERS = { 'X-Requested-With': 'mapaleads' } as const;
let inMemoryToken: string | null = null;
let onUnauthorizedCallback: (() => void) | null = null;

export function setAuthToken(token: string | null): void {
  inMemoryToken = token;
}

export function getAuthToken(): string | null {
  return inMemoryToken;
}

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  onUnauthorizedCallback = handler;
}

export async function apiFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set('X-Requested-With', CSRF_HEADERS['X-Requested-With']);

  const response = await fetch(input, {
    ...init,
    headers,
    credentials: 'same-origin',
  });

  if (response.status === 401 && !input.startsWith('/api/auth/login') && !input.startsWith('/api/auth/setup')) {
    inMemoryToken = null;
    onUnauthorizedCallback?.();
  }

  return response;
}

export interface SseSubscription {
  close: () => void;
}

export function streamSse(
  url: string,
  onMessage: (rawData: string) => void,
  onError?: () => void
): SseSubscription {
  const controller = new AbortController();

  void (async () => {
    try {
      const headers = new Headers({ Accept: 'text/event-stream', ...CSRF_HEADERS });

      const response = await fetch(url, {
        method: 'GET',
        headers,
        credentials: 'same-origin',
        signal: controller.signal,
      });

      if (response.status === 401) {
        inMemoryToken = null;
        onUnauthorizedCallback?.();
        onError?.();
        return;
      }

      if (!response.ok || !response.body) {
        onError?.();
        return;
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        let separatorIndex = buffer.indexOf('\n\n');
        while (separatorIndex !== -1) {
          const rawEvent = buffer.slice(0, separatorIndex);
          buffer = buffer.slice(separatorIndex + 2);

          const dataLines = rawEvent
            .split(/\r?\n/)
            .filter((line) => line.startsWith('data:'))
            .map((line) => line.slice(5).trimStart());

          if (dataLines.length > 0) {
            onMessage(dataLines.join('\n'));
          }

          separatorIndex = buffer.indexOf('\n\n');
        }
      }
    } catch (err) {
      if ((err as { name?: string })?.name !== 'AbortError') {
        onError?.();
      }
    }
  })();

  return {
    close: () => controller.abort(),
  };
}

export async function downloadAuthenticatedFile(url: string, fallbackFilename: string): Promise<void> {
  const response = await apiFetch(url, { method: 'GET' });
  if (!response.ok) {
    let message = 'Falha ao exportar arquivo.';
    try {
      const errData = (await response.json()) as { error?: string };
      if (errData.error) message = errData.error;
    } catch {
      // Ignore parse failure
    }
    throw new Error(message);
  }

  const blob = await response.blob();
  const disposition = response.headers.get('Content-Disposition') || '';
  const match = /filename="?([^";\n]+)"?/i.exec(disposition);
  const filename = match?.[1] || fallbackFilename;

  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(objectUrl);
}
