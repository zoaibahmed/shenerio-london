export const apiBase =
  import.meta.env.VITE_API_URL || "http://localhost:4000/api/v1";
export const browserCookieSessions=import.meta.env.VITE_COOKIE_SESSIONS==='true';
export const cookieSessionMarker='browser-session';
export function sessionHeaders():Record<string,string> {
  const token=sessionStorage.getItem('shenerio-session');
  return !browserCookieSessions&&token?{Authorization:'Bearer '+token}:{};
}
export type ApiProduct = {
  _id: string;
  legacyId?: string;
  slug: string;
  name: string;
  description?: string;
  image: string;
  pricePence: number | null;
  currency?: "GBP" | "BDT";
  stock: number;
  reserved: number;
  status: string;
};
const activeRequests = new Map<string, Set<AbortController>>();
export function abortSessionRequests(token: string | null) {
  if (!token) return;
  for (const controller of activeRequests.get(token) || []) controller.abort();
  activeRequests.delete(token);
}
export async function api<T>(
  path: string,
  method = "GET",
  body?: unknown,
  extra: Record<string, string> = {},
  signal?: AbortSignal,
): Promise<T> {
  const stored = sessionStorage.getItem("shenerio-session"),
    headers = {
      "Content-Type": "application/json",
      ...sessionHeaders(),
      ...extra,
    };
  const effective = browserCookieSessions?stored:(headers as Record<string, string>).Authorization?.match(
      /^Bearer (.+)$/,
    )?.[1],
    controller = new AbortController(),
    cancel = () => controller.abort();
  if (signal?.aborted) controller.abort();
  else signal?.addEventListener("abort", cancel, { once: true });
  if (effective && path !== "/auth/logout") {
    let pending = activeRequests.get(effective);
    if (!pending) {
      pending = new Set();
      activeRequests.set(effective, pending);
    }
    pending.add(controller);
  }
  try {
    const response = await fetch(apiBase + path, {
      method,
      signal: controller.signal,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });
    let result;
    try {
      result = await response.json();
    } catch (error) {
      if (controller.signal.aborted) throw error;
      throw Error("The service response could not be read. Please retry.");
    }
    if (
      response.status === 401 &&
      effective &&
      effective === sessionStorage.getItem("shenerio-session") &&
      !path.startsWith("/auth/") &&
      !path.startsWith("/cart")
    )
      window.dispatchEvent(new Event("shenerio:auth-expired"));
    if (!response.ok)
      throw Object.assign(
        Error(
          Array.isArray(result.message)
            ? result.message.join(", ")
            : result.message || "Service unavailable",
        ),
        { status: response.status, code: result.code },
      );
    return result;
  } finally {
    signal?.removeEventListener("abort", cancel);
    if (effective) {
      const pending = activeRequests.get(effective);
      pending?.delete(controller);
      if (!pending?.size) activeRequests.delete(effective);
    }
  }
}
