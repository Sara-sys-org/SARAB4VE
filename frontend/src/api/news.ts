import { cache } from "react";
import { z } from "zod";
import {
  NEWS_LIMITS,
  type AdminListNewsParams,
  type AdminNews,
  type AdminNewsSummary,
  type HomeNews,
  type ListNewsParams,
  type News,
  type NewsCategory,
  type NewsListResponse,
  type NewsPayload,
  type NewsSummary,
  type UploadedNewsImage,
} from "@/types";
import { API, getAuthHeaders } from "./client";

const REVALIDATE_SECONDS = 60;
// La API tarda 1-3.5 s. Con ISR esta espera ocurre en segundo plano, no la sufre el visitante.
const TIMEOUT_MS = 8000;
const DEFAULT_LIMIT = 10;
// Margen por si el backend devuelve primero programadas o vencidas.
const HOME_PICK_LIMIT = 5;
// Reserva para los chips de la portada.
const HOME_LATEST_LIMIT = 12;
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
// Tope del archivo original; lo que se sube es la versión optimizada.
const IMAGE_SOURCE_MAX_BYTES = 25 * 1024 * 1024;
const IMAGE_FIELD = "image";

// ── Validación de respuestas ────────────────────────────────────────────────

/** Solo rutas locales o https (http solo en desarrollo). */
function safeUrl(value?: string | null): string | null {
  if (!value) return null;
  if (value.startsWith("/") && !value.startsWith("//")) return value;
  try {
    const { protocol } = new URL(value);
    if (protocol === "https:") return value;
    if (protocol === "http:" && process.env.NODE_ENV === "development") return value;
  } catch {
    // URL inválida
  }
  return null;
}

const idSchema = z.union([z.string(), z.number()]).transform(String);
const textOrNull = z.string().nullish().transform((v) => v ?? null);
const urlOrNull = z.string().nullish().transform((v) => safeUrl(v));
const slugSchema = z.string().regex(SLUG_RE);

const categorySchema = z.object({
  id: idSchema,
  slug: slugSchema,
  name: z.string().min(1),
});

const summarySchema = z.object({
  id: idSchema,
  slug: slugSchema,
  title: z.string().min(1),
  summary: z.string(),
  category: categorySchema,
  authorName: textOrNull,
  coverImageUrl: urlOrNull,
  coverImageAlt: textOrNull,
  coverCaption: textOrNull,
  isFeatured: z.boolean().default(false),
  isAlert: z.boolean().default(false),
  status: z.enum(["draft", "published"]).default("published"),
  publishedAt: textOrNull,
  expiresAt: textOrNull,
  createdAt: textOrNull,
  updatedAt: textOrNull,
});

const imageSchema = z.object({
  id: idSchema,
  newsId: idSchema,
  storageKey: textOrNull,
  url: z.string().transform((v) => safeUrl(v)).pipe(z.string()),
  altText: z.string(),
  caption: textOrNull,
  position: z.number().int().default(0),
});

const detailSchema = summarySchema.extend({
  body: z.string(),
  images: z
    .array(z.unknown())
    .default([])
    .transform((items) => parseEach(imageSchema, items, "imágenes")),
});

const effectiveStatusSchema = z.enum(["draft", "published", "scheduled", "expired"]);
const adminSummarySchema = summarySchema.extend({ effectiveStatus: effectiveStatusSchema });
const adminDetailSchema = detailSchema.extend({ effectiveStatus: effectiveStatusSchema });

const uploadSchema = z.object({
  storageKey: z.string().min(1),
  url: z.string().min(1),
});

/** Valida cada ítem y descarta los inválidos sin romper la lista. */
function parseEach<T>(schema: z.ZodType<T>, items: unknown[], label: string): T[] {
  const valid: T[] = [];
  for (const item of items) {
    const result = schema.safeParse(item);
    if (result.success) valid.push(result.data);
  }
  const invalid = items.length - valid.length;
  if (invalid > 0) console.warn(`[news] ${invalid} ${label} con formato inválido descartados.`);
  return valid;
}

/** Acepta `{ <key>: [...] }` o directamente un array. */
function extractList(data: unknown, key: string): unknown[] {
  if (Array.isArray(data)) return data;
  if (data && typeof data === "object") {
    const list = (data as Record<string, unknown>)[key];
    if (Array.isArray(list)) return list;
  }
  return [];
}

/** Publicada, ya iniciada y no vencida. */
function isLive(news: NewsSummary, now = Date.now()): boolean {
  if (news.status !== "published" || !news.publishedAt) return false;
  const published = Date.parse(news.publishedAt);
  if (Number.isNaN(published) || published > now) return false;
  return !news.expiresAt || Date.parse(news.expiresAt) > now;
}

// ── Lecturas públicas ───────────────────────────────────────────────────────

/** En desarrollo, `NEWS_API_URL` apunta al servidor mock local. */
function publicBaseUrl(): string {
  const override = process.env.NEWS_API_URL;
  if (override && process.env.NODE_ENV === "development") return override.replace(/\/+$/, "");
  return API;
}

/** Corta la espera aunque Next ignore el `signal` (lo hace al regenerar). */
function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("Tiempo de espera agotado")), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/** Devuelve `data`, o null si es 404. */
function publicGet(path: string): Promise<unknown> {
  const request = async () => {
    const res = await fetch(`${publicBaseUrl()}${path}`, {
      headers: { Accept: "application/json" },
      next: { revalidate: REVALIDATE_SECONDS },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = await res.json();
    return body?.data ?? null;
  };
  return withTimeout(request(), TIMEOUT_MS);
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function listQuery(params: ListNewsParams): { query: string; limit: number; offset: number } {
  const limit = Math.min(Math.max(Math.trunc(params.limit ?? DEFAULT_LIMIT), 1), NEWS_LIMITS.listMax);
  const offset = Math.max(Math.trunc(params.offset ?? 0), 0);
  const search = new URLSearchParams();
  if (params.category) search.set("category", params.category);
  if (params.featured) search.set("featured", "true");
  if (params.alert) search.set("alert", "true");
  search.set("limit", String(limit));
  search.set("offset", String(offset));
  return { query: search.toString(), limit, offset };
}

/** Lanza error si falla la red o el servidor. */
async function loadNewsList(query: string, limit: number, offset: number): Promise<NewsListResponse> {
  const data = await publicGet(`/api/news?${query}`);
  const news = parseEach(summarySchema, extractList(data, "news"), "noticias").filter((n) =>
    isLive(n),
  );
  const total = (data as { total?: unknown } | null)?.total;
  return { news, total: typeof total === "number" ? total : news.length, limit, offset };
}

const fetchNewsList = cache(
  async (query: string, limit: number, offset: number): Promise<NewsListResponse> => {
    try {
      return await loadNewsList(query, limit, offset);
    } catch (error) {
      console.error("[news] No se pudo cargar el listado:", errorText(error));
      return { news: [], total: 0, limit, offset };
    }
  },
);

/** Listado público. Nunca lanza error: si falla, devuelve una lista vacía. */
export function getNews(params: ListNewsParams = {}): Promise<NewsListResponse> {
  const { query, limit, offset } = listQuery(params);
  return fetchNewsList(query, limit, offset);
}

/** Detalle público. Null si no existe o no está vigente. */
export const getNewsBySlug = cache(async (slug: string): Promise<News | null> => {
  if (!SLUG_RE.test(slug)) return null;

  let data: unknown;
  try {
    data = await publicGet(`/api/news/${encodeURIComponent(slug)}`);
  } catch (error) {
    console.error("[news] No se pudo cargar la noticia:", errorText(error));
    throw new Error("No se pudo cargar la noticia. Intenta de nuevo más tarde.");
  }
  if (!data) return null;

  const result = detailSchema.safeParse(data);
  if (!result.success) {
    console.warn("[news] Noticia con formato inválido:", slug);
    return null;
  }
  return isLive(result.data) ? result.data : null;
});

/** Categorías activas. Nunca lanza error. */
export const getNewsCategories = cache(async (): Promise<NewsCategory[]> => {
  try {
    const data = await publicGet("/api/news/categories");
    return parseEach(categorySchema, extractList(data, "categories"), "categorías");
  } catch (error) {
    console.error("[news] No se pudieron cargar las categorías:", errorText(error));
    return [];
  }
});

const EMPTY_HOME: HomeNews = { alert: null, featured: null, latest: [] };

/** Como `getNews`, pero lanza el error. */
function getNewsStrict(params: ListNewsParams): Promise<NewsListResponse> {
  const { query, limit, offset } = listQuery(params);
  return loadNewsList(query, limit, offset);
}

/**
 * Datos de la portada. Si la API falla, lanza el error para que Next siga
 * sirviendo la última portada buena. En el build y en desarrollo devuelve vacío.
 */
export const getHomeNews = cache(async (): Promise<HomeNews> => {
  try {
    const [alerts, featured, latest] = await Promise.all([
      getNewsStrict({ alert: true, limit: HOME_PICK_LIMIT }),
      getNewsStrict({ featured: true, limit: HOME_PICK_LIMIT }),
      getNewsStrict({ limit: HOME_LATEST_LIMIT }),
    ]);
    return {
      alert: alerts.news[0] ?? null,
      featured: featured.news[0] ?? null,
      latest: latest.news,
    };
  } catch (error) {
    console.error("[news] No se pudo cargar la portada:", errorText(error));
    const isBuild = process.env.NEXT_PHASE === "phase-production-build";
    if (isBuild || process.env.NODE_ENV === "development") return EMPTY_HOME;
    throw error;
  }
});

// ── Administración (navegador, con token) ───────────────────────────────────

async function errorMessage(res: Response): Promise<string> {
  switch (res.status) {
    case 401:
      return "Sesión expirada. Inicia sesión nuevamente.";
    case 403:
      return "No tienes permisos para gestionar noticias.";
    case 404:
      return "Noticia no encontrada.";
    case 413:
      return "El archivo es demasiado grande.";
  }
  const body = await res.json().catch(() => null);
  const errors: unknown = body?.errors;
  if (Array.isArray(errors) && errors.length > 0) return errors.join(", ");
  return `Error del servidor (HTTP ${res.status}).`;
}

async function adminRequest(path: string, method = "GET", body?: unknown): Promise<unknown> {
  const headers = getAuthHeaders();
  let payload: BodyInit | undefined;
  if (body instanceof FormData) {
    // El navegador pone el Content-Type con el boundary del multipart.
    delete headers["Content-Type"];
    payload = body;
  } else if (body !== undefined) {
    payload = JSON.stringify(body);
  }

  let res: Response;
  try {
    res = await fetch(`${API}${path}`, { method, headers, body: payload, cache: "no-store" });
  } catch {
    throw new Error("No se pudo conectar con el servidor. Revisa tu conexión.");
  }
  if (!res.ok) throw new Error(await errorMessage(res));
  if (res.status === 204) return null;
  const json = await res.json().catch(() => null);
  return json?.data ?? null;
}

function parseDetail(data: unknown): AdminNews {
  const result = adminDetailSchema.safeParse(data);
  if (!result.success) throw new Error("Respuesta inesperada del servidor.");
  return result.data;
}

/** Listado admin: incluye borradores, programadas y vencidas. */
export async function getAdminNews(
  params: AdminListNewsParams = {},
): Promise<NewsListResponse<AdminNewsSummary>> {
  const { query, limit, offset } = listQuery(params);
  const search = new URLSearchParams(query);
  if (params.status) search.set("status", params.status);
  const text = params.search?.trim().slice(0, NEWS_LIMITS.search);
  if (text) search.set("search", text);

  const data = await adminRequest(`/api/news/admin?${search.toString()}`);
  const news = parseEach(adminSummarySchema, extractList(data, "news"), "noticias");
  const total = (data as { total?: unknown } | null)?.total;
  return { news, total: typeof total === "number" ? total : news.length, limit, offset };
}

/** Detalle admin: devuelve la noticia en cualquier estado (borrador, programada, vencida). */
export async function getAdminNewsById(id: string): Promise<AdminNews> {
  return parseDetail(await adminRequest(`/api/news/admin/${encodeURIComponent(id)}`));
}

export async function createNews(payload: NewsPayload): Promise<AdminNews> {
  return parseDetail(await adminRequest("/api/news", "POST", payload));
}

export async function updateNews(id: string, payload: Partial<NewsPayload>): Promise<AdminNews> {
  return parseDetail(await adminRequest(`/api/news/${encodeURIComponent(id)}`, "PATCH", payload));
}

export async function deleteNews(id: string): Promise<void> {
  await adminRequest(`/api/news/${encodeURIComponent(id)}`, "DELETE");
}

/** Optimiza la imagen en el navegador y la sube. */
export async function uploadNewsImage(file: File): Promise<UploadedNewsImage> {
  if (!IMAGE_TYPES.includes(file.type)) {
    throw new Error("Formato no permitido. Usa JPG, PNG o WebP.");
  }
  if (file.size > IMAGE_SOURCE_MAX_BYTES) {
    throw new Error("La imagen es demasiado pesada (máximo 25 MB).");
  }

  const optimized = await optimizeImage(file);
  if (optimized.size > NEWS_LIMITS.imageMaxBytes) {
    throw new Error("La imagen supera 5 MB incluso optimizada.");
  }

  const form = new FormData();
  form.append(IMAGE_FIELD, optimized, optimized.name);

  const result = uploadSchema.safeParse(await adminRequest("/api/news/images", "POST", form));
  if (!result.success) throw new Error("Respuesta inesperada del servidor.");
  return result.data;
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

/** Reduce a máx. 1600 px de ancho y convierte a WebP. Al re-codificar se eliminan los datos EXIF/GPS. */
async function optimizeImage(file: File): Promise<File> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new Error("No se pudo leer la imagen.");
  }

  const scale = Math.min(1, NEWS_LIMITS.imageMaxWidth / bitmap.width);
  const width = Math.round(bitmap.width * scale);
  const height = Math.round(bitmap.height * scale);

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    bitmap.close();
    throw new Error("No se pudo procesar la imagen.");
  }
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  let blob = await canvasToBlob(canvas, "image/webp", 0.82);
  if (blob?.type !== "image/webp") {
    // Sin soporte WebP: JPEG con fondo blanco (JPEG no admite transparencia).
    ctx.globalCompositeOperation = "destination-over";
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
    blob = await canvasToBlob(canvas, "image/jpeg", 0.85);
  }
  if (!blob) throw new Error("No se pudo procesar la imagen.");

  const extension = blob.type === "image/webp" ? "webp" : "jpg";
  const baseName = file.name.replace(/\.[^.]+$/, "") || "imagen";
  return new File([blob], `${baseName}.${extension}`, { type: blob.type });
}
