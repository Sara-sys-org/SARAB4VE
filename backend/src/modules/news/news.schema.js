/**
 * Esquemas zod de noticias. Las reglas entre campos van en el servicio:
 * con zod 4, .partial() falla si el objeto tiene refines.
 */
const { z } = require("zod");
const { extendZodWithOpenApi } = require("@asteasolutions/zod-to-openapi");
const storage = require("../../services/storage");
const { sanitizeNewsBody } = require("./news.sanitize");
const { SLUG_RE, SLUG_MAX_LENGTH, RESERVED_SLUGS } = require("./news.slug");

extendZodWithOpenApi(z);

const NEWS_LIMITS = {
  title: 90,
  summary: 700,
  author: 120,
  alt: 125,
  caption: 200,
  url: 2048,
  gallery: 10,
  search: 100,
  slugCheckText: 200,
};

// Se aceptan hasta 50 (lo que pide el cliente hoy) y se ajustan a 30.
const LIST_LIMITS = { default: 20, max: 30, accepted: 50 };

const NEWS_STATUSES = ["draft", "published"];
const ADMIN_STATUSES = ["draft", "published", "scheduled", "expired"];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_INT = 2147483647;
const ES_ERRORS = z.locales.es().localeError;

// ── Mensajes: "Campo: qué pasa" ─────────────────────────────────────────────

const FIELD_LABELS = {
  title: "Título",
  summary: "Resumen",
  body: "Contenido",
  categoryId: "Categoría",
  slug: "Slug",
  authorName: "Autor",
  coverImageUrl: "Imagen principal",
  coverImageAlt: "Texto alternativo de la imagen principal",
  coverCaption: "Pie de la imagen principal",
  isFeatured: "Destacada",
  isAlert: "Alerta",
  status: "Estado",
  publishedAt: "Fecha de publicación",
  expiresAt: "Fecha de vencimiento",
  images: "Galería",
  category: "Categoría",
  featured: "Destacada",
  alert: "Alerta",
  limit: "Límite",
  offset: "Desplazamiento",
  page: "Página",
  search: "Búsqueda",
  text: "Texto",
  excludeId: "Noticia a excluir",
};

const IMAGE_FIELD_LABELS = {
  storageKey: "clave",
  url: "URL",
  altText: "texto alternativo",
  caption: "pie de foto",
  position: "posición",
};

/**
 * "Título", "Imagen 2" o "Imagen 2, texto alternativo".
 * @param {PropertyKey[]} path — ruta del error de zod
 * @returns {string|null} — null si el error es del cuerpo completo
 */
function issueLabel([field, index, imageField]) {
  if (field === undefined) return null;
  if (field === "images" && typeof index === "number") {
    const image = `Imagen ${index + 1}`;
    return imageField ? `${image}, ${IMAGE_FIELD_LABELS[imageField] ?? imageField}` : image;
  }
  return FIELD_LABELS[field] ?? String(field);
}

/**
 * @param {string} message
 * @returns {string} — con minúscula inicial, sin tocar siglas
 */
function lowerFirst(message) {
  return /^\p{Lu}\p{Ll}/u.test(message)
    ? message.charAt(0).toLowerCase() + message.slice(1)
    : message;
}

/**
 * @param {Array<{ path: PropertyKey[], message: string }>} issues
 * @returns {string[]}
 */
function formatIssues(issues) {
  const messages = issues.map((issue) => {
    const label = issueLabel(issue.path);
    return label ? `${label}: ${lowerFirst(issue.message)}` : issue.message;
  });
  return [...new Set(messages)];
}

/**
 * @param {import("zod").ZodType} schema
 * @param {unknown} input
 * @returns {{ data: any } | { errors: string[] }}
 */
function parseInput(schema, input) {
  const result = schema.safeParse(input, { error: ES_ERRORS });
  return result.success
    ? { data: result.data }
    : { errors: formatIssues(result.error.issues) };
}

// ── Piezas ──────────────────────────────────────────────────────────────────

const typeError = (expected, required = "es obligatorio.") => (issue) =>
  issue.input === undefined ? required : `debe ser ${expected}.`;

const requiredText = (max, required = "es obligatorio.") =>
  z.string({ error: typeError("texto", required) })
    .trim()
    .min(1, required)
    .max(max, `máximo ${max} caracteres.`);

// "" se guarda como null.
const optionalText = (max) =>
  z.string({ error: typeError("texto") })
    .trim()
    .max(max, `máximo ${max} caracteres.`)
    .transform((value) => value || null)
    .nullable()
    .optional();

/**
 * @param {string} value
 * @returns {boolean}
 */
function isHttpsUrl(value) {
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

/**
 * Tras sanear: <p></p>, espacios invisibles o un <script> solo no cuentan.
 * @param {string} html
 * @returns {boolean}
 */
function hasVisibleContent(html) {
  if (/<(img|iframe)\b/i.test(html)) return true;
  const text = html
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;|&#160;/gi, "")
    .replace(/[\s​﻿]/g, "");
  return text.length > 0;
}

const dateTime = z.iso
  .datetime({
    offset: true,
    error: "usa fecha y hora con zona, por ejemplo 2026-12-12T10:00:00-04:00.",
  })
  .nullable()
  .optional();

const booleanField = z.boolean({ error: "debe ser true o false." }).optional();

const booleanQuery = z
  .enum(["true", "false"], { error: "usa true o false." })
  .transform((value) => value === "true")
  .optional();

const INVALID_CATEGORY = "elige una categoría válida.";
const categoryError = (issue) =>
  issue.input === undefined ? "es obligatoria." : INVALID_CATEGORY;

// 3 o "3": el cliente la envía como texto.
const categoryId = z
  .union(
    [
      z.number().int(INVALID_CATEGORY).positive(INVALID_CATEGORY),
      z.string().regex(/^[1-9]\d{0,9}$/, INVALID_CATEGORY).transform(Number),
    ],
    { error: categoryError },
  )
  .pipe(z.number().max(MAX_INT, INVALID_CATEGORY))
  .openapi({ type: "integer", example: 2, description: "Id de una categoría activa" });

// "" equivale a no enviarlo: se genera del título.
const slugField = z
  .string({ error: typeError("texto") })
  .trim()
  .max(SLUG_MAX_LENGTH, `máximo ${SLUG_MAX_LENGTH} caracteres.`)
  .refine(
    (value) => value === "" || SLUG_RE.test(value),
    "usa solo minúsculas, números y guiones, por ejemplo jornada-de-vacunacion.",
  )
  .refine((value) => !RESERVED_SLUGS.has(value), "esa palabra está reservada; elige otra.")
  .transform((value) => value || undefined)
  .optional()
  .openapi({
    example: "jornada-de-vacunacion",
    description: "Si falta, se genera del título. Si está ocupado, se guarda con sufijo (-2, -3…)",
  });

const coverImageUrl = z
  .string({ error: typeError("texto") })
  .trim()
  .max(NEWS_LIMITS.url, `máximo ${NEWS_LIMITS.url} caracteres.`)
  .refine((value) => value === "" || isHttpsUrl(value), "debe ser una dirección https.")
  .transform((value) => value || null)
  .nullable()
  .optional();

// ── Galería ─────────────────────────────────────────────────────────────────

const GalleryImageInput = z
  .object({
    storageKey: z
      .string({ error: typeError("texto", "es obligatoria.") })
      .refine((key) => storage.isNewsStorageKey(key), "no es una imagen subida a SARA."),
    url: z.string({ error: typeError("texto", "es obligatoria.") }),
    altText: requiredText(NEWS_LIMITS.alt),
    caption: optionalText(NEWS_LIMITS.caption),
    position: z
      .number({ error: typeError("un número", "es obligatoria.") })
      .int("debe ser un número entero.")
      .min(0, "no puede ser negativa."),
  })
  // Si no coincidieran, al borrar se eliminaría otro archivo.
  .refine((image) => storage.newsStorageKeyFromUrl(image.url) === image.storageKey, {
    message: "no corresponde a la imagen subida.",
    path: ["url"],
  });

/**
 * @param {Array<{ storageKey: string }>} list
 * @param {import("zod").RefinementCtx} ctx
 * @returns {void}
 */
function rejectRepeatedImages(list, ctx) {
  const seen = new Set();
  list.forEach((image, index) => {
    if (seen.has(image.storageKey)) {
      ctx.addIssue({ code: "custom", message: "está repetida en la galería.", path: [index] });
    }
    seen.add(image.storageKey);
  });
}

/**
 * Ordena por position y la guarda como 0, 1, 2…
 * @param {Array<{ position: number }>} list
 * @returns {Array<{ position: number }>}
 */
function normalizePositions(list) {
  return [...list]
    .sort((a, b) => a.position - b.position)
    .map((image, index) => ({ ...image, position: index }));
}

const galleryField = z
  .array(GalleryImageInput, { error: typeError("una lista") })
  .max(NEWS_LIMITS.gallery, `máximo ${NEWS_LIMITS.gallery} imágenes.`)
  .superRefine(rejectRepeatedImages)
  .transform(normalizePositions)
  .optional()
  .openapi({ description: "La galería completa como debe quedar; las que no vienen se quitan" });

// ── Cuerpo de POST y PATCH: mismos campos, sin valores por defecto ─────────

const newsFields = {
  title: requiredText(NEWS_LIMITS.title).openapi({ example: "Jornada de vacunación en Petare" }),
  summary: requiredText(NEWS_LIMITS.summary).openapi({
    example: "El sábado habrá vacunación gratuita y accesible en Petare.",
  }),
  body: z
    .string({ error: typeError("texto") })
    .transform(sanitizeNewsBody)
    .refine(hasVisibleContent, "escribe el contenido de la noticia.")
    .openapi({ example: "<p>La jornada será de 8:00 a 14:00.</p>", description: "HTML; se sanea al guardar" }),
  categoryId,
  slug: slugField,
  authorName: optionalText(NEWS_LIMITS.author),
  coverImageUrl,
  coverImageAlt: optionalText(NEWS_LIMITS.alt).openapi({
    description: "Obligatorio si hay imagen principal",
  }),
  coverCaption: optionalText(NEWS_LIMITS.caption),
  isFeatured: booleanField,
  isAlert: booleanField,
  status: z.enum(NEWS_STATUSES, { error: "debe ser draft o published." }).optional(),
  publishedAt: dateTime.openapi({
    example: "2026-12-12T10:00:00-04:00",
    description: "Con zona. Si se publica sin fecha, se usa la hora actual",
  }),
  expiresAt: dateTime,
  images: galleryField,
};

const BODY_TYPE_ERROR = { error: "Envía los datos de la noticia en formato JSON." };

const CreateNewsBody = z.object(newsFields, BODY_TYPE_ERROR);

const UpdateNewsBody = z
  .object(newsFields, BODY_TYPE_ERROR)
  .partial()
  .refine((data) => Object.keys(data).length > 0, "Envía al menos un campo para actualizar.");

// ── Filtros ─────────────────────────────────────────────────────────────────

const integerQuery = (min) =>
  z.coerce
    .number({ error: "debe ser un número." })
    .int("debe ser un número entero.")
    .min(min, `mínimo ${min}.`);

const listFields = {
  category: z
    .string({ error: typeError("texto") })
    .regex(SLUG_RE, "usa el slug de la categoría, por ejemplo jornadas.")
    .optional()
    .openapi({ example: "jornadas" }),
  featured: booleanQuery,
  alert: booleanQuery,
  limit: integerQuery(1)
    .max(LIST_LIMITS.accepted, `máximo ${LIST_LIMITS.accepted}.`)
    .optional()
    .openapi({ example: 20, description: "Por defecto 20, máximo 30 (un valor mayor se ajusta a 30)" }),
  offset: integerQuery(0).optional().openapi({ example: 0 }),
  page: integerQuery(1)
    .optional()
    .openapi({ example: 1, description: "Si llega sin offset: offset = (page - 1) × limit" }),
};

const ListNewsQuery = z.object(listFields);

const AdminListNewsQuery = z.object({
  ...listFields,
  status: z
    .enum(ADMIN_STATUSES, { error: "debe ser draft, published, scheduled o expired." })
    .optional(),
  search: z
    .string({ error: typeError("texto") })
    .trim()
    .max(NEWS_LIMITS.search, `máximo ${NEWS_LIMITS.search} caracteres.`)
    .transform((value) => value || undefined)
    .optional()
    .openapi({ description: "Busca en el título" }),
});

const SlugCheckQuery = z.object({
  text: requiredText(NEWS_LIMITS.slugCheckText).openapi({
    example: "Jornada de vacunación",
    description: "El título o lo escrito en el campo slug",
  }),
  excludeId: z
    .string({ error: typeError("texto") })
    .regex(UUID_RE, "debe ser el id de una noticia.")
    .optional()
    .openapi({ description: "La noticia que se edita: su propio slug no cuenta como ocupado" }),
});

/**
 * @param {string} id
 * @returns {boolean}
 */
function isNewsId(id) {
  return UUID_RE.test(id);
}

/**
 * @param {string} slug
 * @returns {boolean}
 */
function isNewsSlug(slug) {
  return SLUG_RE.test(slug);
}

// ── Respuestas (solo para la documentación) ─────────────────────────────────

const uuidExample = "3f2a1c9e-8b7d-4e6f-9a1b-2c3d4e5f6a7b";
const dateExample = "2026-12-12T14:00:00.000Z";

const NewsCategoryResponse = z.object({
  id: z.number().int().openapi({ example: 2 }),
  slug: z.string().openapi({ example: "jornadas" }),
  name: z.string().openapi({ example: "Jornadas" }),
});

const NewsImageResponse = z.object({
  id: z.string().openapi({ example: uuidExample }),
  newsId: z.string().openapi({ example: uuidExample }),
  storageKey: z.string().nullable().openapi({ example: `news/${uuidExample}.webp` }),
  url: z.string().openapi({ example: `https://pub-xxxx.r2.dev/news/${uuidExample}.webp` }),
  altText: z.string().openapi({ example: "Personas haciendo fila para vacunarse" }),
  caption: z.string().nullable(),
  position: z.number().int().openapi({ example: 0 }),
});

const NewsSummaryResponse = z.object({
  id: z.string().openapi({ example: uuidExample }),
  slug: z.string().openapi({ example: "jornada-de-vacunacion-en-petare" }),
  title: z.string().openapi({ example: "Jornada de vacunación en Petare" }),
  summary: z.string(),
  category: NewsCategoryResponse,
  authorName: z.string().nullable(),
  coverImageUrl: z.string().nullable(),
  coverImageAlt: z.string().nullable(),
  coverCaption: z.string().nullable(),
  isFeatured: z.boolean(),
  isAlert: z.boolean(),
  status: z.enum(NEWS_STATUSES),
  publishedAt: z.string().nullable().openapi({ example: dateExample }),
  expiresAt: z.string().nullable(),
  createdAt: z.string().openapi({ example: dateExample }),
  updatedAt: z.string().openapi({ example: dateExample }),
});

const effectiveStatus = z.enum(ADMIN_STATUSES).openapi({
  description: "Estado calculado con las fechas",
});

const NewsDetailResponse = NewsSummaryResponse.extend({
  body: z.string().openapi({ description: "HTML saneado" }),
  images: z.array(NewsImageResponse),
});

const AdminNewsDetailResponse = NewsDetailResponse.extend({ effectiveStatus });

const newsListResponse = (item) =>
  z.object({
    data: z.object({
      news: z.array(item),
      total: z.number().int().openapi({ example: 42 }),
      limit: z.number().int().openapi({ example: 20 }),
      offset: z.number().int().openapi({ example: 0 }),
    }),
  });

const NewsListResponse = newsListResponse(NewsSummaryResponse);
const AdminNewsListResponse = newsListResponse(NewsSummaryResponse.extend({ effectiveStatus }));

const SavedNewsResponse = z.object({
  data: AdminNewsDetailResponse,
  notice: z.string().optional().openapi({
    example: "El slug «jornada» estaba ocupado; se guardó como «jornada-2».",
    description: "Se guardó bien, pero con un slug distinto del pedido",
  }),
});

const SlugCheckResponse = z.object({
  data: z.object({
    slug: z.string().openapi({ example: "jornada", description: "El texto convertido a slug" }),
    available: z.boolean().openapi({ example: false }),
    suggestion: z.string().openapi({ example: "jornada-2", description: "El que se guardaría" }),
  }),
});

module.exports = {
  NEWS_LIMITS,
  LIST_LIMITS,
  parseInput,
  hasVisibleContent,
  isNewsId,
  isNewsSlug,
  CreateNewsBody,
  UpdateNewsBody,
  ListNewsQuery,
  AdminListNewsQuery,
  SlugCheckQuery,
  NewsCategoryResponse,
  NewsDetailResponse,
  AdminNewsDetailResponse,
  NewsListResponse,
  AdminNewsListResponse,
  SavedNewsResponse,
  SlugCheckResponse,
};
