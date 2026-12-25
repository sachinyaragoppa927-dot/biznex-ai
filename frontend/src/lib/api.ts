import {
  AssistantResponse,
  AuthSession,
  AuthUser,
  BusinessSummary,
  Category,
  Customer,
  ForecastItem,
  Product,
  Purchase,
  Sale,
  StockMovement,
  Supplier,
} from "@/types";

const SESSION_KEY = "biznex_session_v1";

export function getApiBase(): string {
  return (
    process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000/api/v1"
  ).replace(/\/+$/, "");
}

export function getStoredSession(): AuthSession | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(SESSION_KEY);
    return raw ? (JSON.parse(raw) as AuthSession) : null;
  } catch {
    return null;
  }
}

export function saveSession(session: AuthSession | null): void {
  if (typeof window === "undefined") return;
  if (!session) {
    window.localStorage.removeItem(SESSION_KEY);
  } else {
    window.localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  }
  window.dispatchEvent(new Event("biznex-auth-change"));
}

async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const session = getStoredSession();
  const headers = new Headers(init.headers);
  if (!headers.has("Content-Type") && init.body) {
    headers.set("Content-Type", "application/json");
  }
  if (session?.access) {
    headers.set("Authorization", `Bearer ${session.access}`);
  }

  const res = await fetch(`${getApiBase()}${path}`, {
    ...init,
    headers,
    cache: "no-store",
  });

  if (res.status === 401 && session) {
    saveSession(null);
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg =
      (data as { error?: string; detail?: string }).error ||
      (data as { detail?: string }).detail ||
      (Array.isArray(data) ? data.join(", ") : "") ||
      `Request failed (${res.status})`;
    throw new Error(msg);
  }
  return data as T;
}

export async function login(username: string, password: string): Promise<AuthSession> {
  const session = await apiFetch<AuthSession>("/auth/login", {
    method: "POST",
    body: JSON.stringify({ username, password }),
  });
  saveSession(session);
  return session;
}

export async function registerBusiness(payload: {
  business_name: string;
  gstin?: string;
  username: string;
  email?: string;
  password: string;
}): Promise<AuthSession> {
  const session = await apiFetch<AuthSession>("/auth/register-business", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  saveSession(session);
  return session;
}

export const getCategories = () => apiFetch<{ categories: Category[] }>("/categories");
export const createCategory = (payload: { name: string; description?: string }) =>
  apiFetch<Category>("/categories", { method: "POST", body: JSON.stringify(payload) });

export const getProducts = () => apiFetch<{ products: Product[] }>("/products");
export const createProduct = (payload: Record<string, unknown>) =>
  apiFetch<Product>("/products", { method: "POST", body: JSON.stringify(payload) });

export const getMovements = (productId?: number) =>
  apiFetch<{ movements: StockMovement[] }>(
    productId ? `/inventory/movements?product_id=${productId}` : "/inventory/movements"
  );
export const adjustInventory = (payload: Record<string, unknown>) =>
  apiFetch("/inventory/adjust", { method: "POST", body: JSON.stringify(payload) });

export const getCustomers = () => apiFetch<{ customers: Customer[] }>("/customers");
export const createCustomer = (payload: Record<string, unknown>) =>
  apiFetch<Customer>("/customers", { method: "POST", body: JSON.stringify(payload) });

export const getSuppliers = () => apiFetch<{ suppliers: Supplier[] }>("/suppliers");
export const createSupplier = (payload: Record<string, unknown>) =>
  apiFetch<Supplier>("/suppliers", { method: "POST", body: JSON.stringify(payload) });

export const getSales = () => apiFetch<{ sales: Sale[] }>("/sales");
export const createSale = (payload: Record<string, unknown>) =>
  apiFetch<Sale>("/sales", { method: "POST", body: JSON.stringify(payload) });

export const getPurchases = () => apiFetch<{ purchases: Purchase[] }>("/purchases");
export const createPurchase = (payload: Record<string, unknown>) =>
  apiFetch<Purchase>("/purchases", { method: "POST", body: JSON.stringify(payload) });
export const confirmPurchase = (id: number) =>
  apiFetch<Purchase>(`/purchases/${id}/confirm`, { method: "POST" });

export const getReportSummary = (range: "daily" | "weekly" | "monthly" = "monthly") =>
  apiFetch<BusinessSummary>(`/reports/summary?range=${range}`);

export const getForecasts = (horizonDays = 7) =>
  apiFetch<{ horizon_days: number; forecasts: ForecastItem[]; category_forecasts?: import("@/types").CategoryForecastItem[]; top_predicted_category?: import("@/types").CategoryForecastItem | null }>(
    `/ai/forecast?horizon_days=${horizonDays}`
  );

export const askAssistant = (question: string) =>
  apiFetch<AssistantResponse>("/ai/assistant", {
    method: "POST",
    body: JSON.stringify({ question }),
  });

export const getStaff = () => apiFetch<{ users: AuthUser[] }>("/staff");
export const createStaff = (payload: {
  username: string;
  email?: string;
  password: string;
  role: "MANAGER" | "STAFF";
}) => apiFetch<AuthUser>("/staff", { method: "POST", body: JSON.stringify(payload) });

export async function downloadProtectedFile(path: string, filename: string): Promise<void> {
  const session = getStoredSession();
  const res = await fetch(`${getApiBase()}${path}`, {
    headers: session?.access ? { Authorization: `Bearer ${session.access}` } : {},
  });
  if (!res.ok) {
    throw new Error(`Download failed (${res.status})`);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}


export const getSystemStatus = () =>
  apiFetch<{ ai_provider: string; storage: string; database: string; region: string }>("/system/status");

export const parseVoiceBill = (transcript: string) =>
  apiFetch<{
    transcript: string;
    matched_items: Array<{ product_id: number; product_name: string; sku: string; quantity: number; selling_price: string }>;
  }>("/ai/parse-voice-bill", { method: "POST", body: JSON.stringify({ transcript }) });

export async function scanSupplierBill(file: File): Promise<{ provider: string; stored_bill: string; purchase: Purchase }> {
  const session = getStoredSession();
  const form = new FormData();
  form.append("file", file);
  const res = await fetch(`${getApiBase()}/purchases/scan-bill`, {
    method: "POST",
    headers: session?.access ? { Authorization: `Bearer ${session.access}` } : {},
    body: form,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error || "Bill scan failed");
  return data;
}

export const deletePurchase = (id: number) => apiFetch<{ deleted: boolean }>(`/purchases/${id}`, { method: "DELETE" });
