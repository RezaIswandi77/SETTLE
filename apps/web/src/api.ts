type ApiErrorPayload = { error?: { message?: string; code?: string } };
export type ApiPayload = {
  data?: unknown;
  error?: { message?: string; code?: string };
  pagination?: unknown;
};

export const apiBaseUrl = import.meta.env.VITE_API_BASE_URL ?? "";

export async function api(path: string, init: RequestInit = {}): Promise<ApiPayload> {
  const response = await fetch(`${apiBaseUrl}${path}`, {
    credentials: "include",
    ...init,
  });
  const payload = await response.json().catch(() => ({})) as ApiErrorPayload & ApiPayload;

  if (!response.ok) {
    throw new Error(payload.error?.message ?? "Permintaan gagal.");
  }

  return payload;
}
