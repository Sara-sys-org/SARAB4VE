/**
 * Servicio de noticias. Devuelve { data, status } o { errors, status }.
 */
const storage = require("../../services/storage");
const images = require("./news.images");
const { slugify, toSlug, pickFreeSlug, slugRoot } = require("./news.slug");

const IMAGE_ERRORS = {
  INVALID_IMAGE: "El archivo no es una imagen JPG, PNG o WebP válida.",
  IMAGE_TOO_LARGE: "La imagen es demasiado grande. Usa una de menos de 40 megapíxeles.",
};

const NOT_FOUND = "Noticia no encontrada.";

const RULE_ERRORS = {
  dates: "La fecha de vencimiento debe ser posterior a la de publicación.",
  coverAlt: "Escribe el texto alternativo de la imagen principal.",
  category: "La categoría no existe o está inactiva.",
  slugConflict: "Otro administrador acaba de usar ese slug. Vuelve a guardar.",
};

// Se lanza dentro de una transacción para deshacerla y responder con este error.
class NewsError extends Error {
  /**
   * @param {number} status
   * @param {string[]} errors
   */
  constructor(status, errors) {
    super(errors.join(" "));
    this.status = status;
    this.errors = errors;
  }
}

// ---------------------------------------------------------------------------
// Lectura
// ---------------------------------------------------------------------------

/**
 * @param {Object} filters
 * @param {typeof import("./news.repository")} repository
 * @returns {Promise<{ data: Object, status: number }>}
 */
async function listNews(filters, repository) {
  return { data: await repository.listPublished(filters), status: 200 };
}

/**
 * @param {Object} filters
 * @param {typeof import("./news.repository")} repository
 * @returns {Promise<{ data: Object, status: number }>}
 */
async function listAdminNews(filters, repository) {
  return { data: await repository.listAdmin(filters), status: 200 };
}

/**
 * @param {typeof import("./news.repository")} repository
 * @returns {Promise<{ data: Object[], status: number }>}
 */
async function listCategories(repository) {
  return { data: await repository.listActiveCategories(), status: 200 };
}

/**
 * @param {string} slug
 * @param {typeof import("./news.repository")} repository
 * @returns {Promise<{ data?: Object, errors?: string[], status: number }>}
 */
async function getPublishedNews(slug, repository) {
  const news = await repository.findPublishedBySlug(slug);
  return news ? { data: news, status: 200 } : { errors: [NOT_FOUND], status: 404 };
}

/**
 * @param {string} id
 * @param {typeof import("./news.repository")} repository
 * @returns {Promise<{ data?: Object, errors?: string[], status: number }>}
 */
async function getAdminNews(id, repository) {
  const news = await repository.findById(id);
  return news ? { data: news, status: 200 } : { errors: [NOT_FOUND], status: 404 };
}

/**
 * Para el aviso del formulario. Solo informa: no reserva el slug.
 * @param {{ text: string, excludeId?: string }} query
 * @param {typeof import("./news.repository")} repository
 * @returns {Promise<{ data: { slug: string, available: boolean, suggestion: string }, status: number }>}
 */
async function checkSlug({ text, excludeId }, repository) {
  const slug = toSlug(text);
  const taken = await repository.findTakenSlugs(slug, { excludeId });
  const suggestion = pickFreeSlug(slug, taken);
  return { data: { slug, available: suggestion === slug, suggestion }, status: 200 };
}

// ---------------------------------------------------------------------------
// Escritura
// ---------------------------------------------------------------------------

/**
 * @param {Date|string} value
 * @returns {number}
 */
function toTime(value) {
  return new Date(value).getTime();
}

/**
 * Publicada sin fecha: se publica con la hora de la base. Modifica `state` y `changes`.
 * @param {Object} state
 * @param {Object} changes
 * @param {typeof import("./news.repository")} repository
 * @param {import("pg").PoolClient} [client]
 * @returns {Promise<void>}
 */
async function applyPublishNow(state, changes, repository, client) {
  if (state.status === "published" && !state.publishedAt) {
    changes.publishedAt = await repository.currentTime(client);
    state.publishedAt = changes.publishedAt;
  }
}

/**
 * Reglas que combinan campos, sobre el estado final.
 * @param {Object} state
 * @returns {string[]}
 */
function ruleErrors(state) {
  const errors = [];
  if (state.publishedAt && state.expiresAt && toTime(state.expiresAt) <= toTime(state.publishedAt)) {
    errors.push(RULE_ERRORS.dates);
  }
  if (state.coverImageUrl && !state.coverImageAlt) errors.push(RULE_ERRORS.coverAlt);
  return errors;
}

/**
 * Toma el turno sobre la raíz del slug y elige el libre.
 * @param {import("pg").PoolClient} client
 * @param {string} desired
 * @param {string|undefined} excludeId
 * @param {typeof import("./news.repository")} repository
 * @returns {Promise<string>}
 */
async function chooseSlug(client, desired, excludeId, repository) {
  await repository.lockSlug(client, slugRoot(desired));
  const taken = await repository.findTakenSlugs(desired, { excludeId, client });
  return pickFreeSlug(desired, taken);
}

/**
 * @param {{ data: Object, status: number }} result
 * @param {string} desired
 * @param {string} saved
 * @returns {{ data: Object, status: number, notice?: string }}
 */
function withSlugNotice(result, desired, saved) {
  if (saved === desired) return result;
  return { ...result, notice: `El slug «${desired}» estaba ocupado; se guardó como «${saved}».` };
}

/**
 * @param {Error & { code?: string, constraint?: string }} error
 * @returns {{ errors: string[], status: number }}
 */
function saveErrorResult(error) {
  if (error instanceof NewsError) return { errors: error.errors, status: error.status };
  // Respaldo de la fila: dos guardados chocaron igual en el slug.
  if (error.code === "23505" && error.constraint === "news_slug_key") {
    return { errors: [RULE_ERRORS.slugConflict], status: 409 };
  }
  throw error;
}

/**
 * Borra de R2 las imágenes que ya ninguna noticia usa. Nunca lanza.
 * @param {string[]} keys
 * @param {typeof import("./news.repository")} repository
 * @returns {Promise<void>}
 */
async function deleteUnusedImages(keys, repository) {
  if (keys.length === 0) return;
  try {
    const inUse = new Set(await repository.findStorageKeysInUse(keys));
    await images.deleteNewsImages(keys.filter((key) => !inUse.has(key)));
  } catch (error) {
    console.error("[news] No se pudo revisar qué imágenes borrar de R2:", error.message);
  }
}

/**
 * @param {Object} input
 * @param {string} userId
 * @param {typeof import("./news.repository")} repository
 * @returns {Promise<{ data?: Object, errors?: string[], notice?: string, status: number }>}
 */
async function createNews(input, userId, repository) {
  const { images: gallery, slug: requestedSlug, ...fields } = input;

  await applyPublishNow(fields, fields, repository);
  const errors = ruleErrors(fields);
  if (errors.length > 0) return { errors, status: 400 };

  const category = await repository.findCategoryById(fields.categoryId);
  if (!category?.isActive) return { errors: [RULE_ERRORS.category], status: 400 };

  const desired = requestedSlug ?? slugify(fields.title);

  let news;
  try {
    news = await repository.withTransaction(async (client) => {
      const slug = await chooseSlug(client, desired, undefined, repository);
      const created = await repository.insertNews(client, {
        ...fields,
        slug,
        createdBy: userId,
        updatedBy: userId,
      });
      if (!gallery?.length) return created;

      await repository.replaceImages(client, created.id, gallery);
      return repository.findById(created.id, client);
    });
  } catch (error) {
    return saveErrorResult(error);
  }

  return withSlugNotice({ data: news, status: 201 }, desired, news.slug);
}

/**
 * Guarda solo lo enviado. `images`, si viene, es la galería completa.
 * @param {string} id
 * @param {Object} changes
 * @param {string} userId
 * @param {typeof import("./news.repository")} repository
 * @returns {Promise<{ data?: Object, errors?: string[], notice?: string, status: number }>}
 */
async function editNews(id, changes, userId, repository) {
  const { images: gallery, slug: requestedSlug, ...fields } = changes;

  let outcome;
  try {
    outcome = await repository.withTransaction(async (client) => {
      // Dos ediciones de la misma noticia no se pisan.
      if (!(await repository.lockById(client, id))) throw new NewsError(404, [NOT_FOUND]);
      const before = await repository.findById(id, client);

      const state = { ...before, ...fields };
      await applyPublishNow(state, fields, repository, client);
      const errors = ruleErrors(state);
      if (errors.length > 0) throw new NewsError(400, errors);

      if (fields.categoryId !== undefined && fields.categoryId !== before.category.id) {
        const category = await repository.findCategoryById(fields.categoryId, client);
        if (!category?.isActive) throw new NewsError(400, [RULE_ERRORS.category]);
      }

      // Cambiar el título no cambia el slug: lo decide el administrador.
      let slug;
      if (requestedSlug !== undefined && requestedSlug !== before.slug) {
        slug = await chooseSlug(client, requestedSlug, id, repository);
      }

      await repository.updateNews(client, id, {
        ...fields,
        slug: slug !== before.slug ? slug : undefined,
        updatedBy: userId,
      });
      if (gallery) await repository.replaceImages(client, id, gallery);

      return { before, after: await repository.findById(id, client) };
    });
  } catch (error) {
    return saveErrorResult(error);
  }

  // Después del commit: si la transacción falla, no se pierde ninguna imagen.
  const kept = new Set(images.newsStorageKeys(outcome.after));
  const unused = images.newsStorageKeys(outcome.before).filter((key) => !kept.has(key));
  await deleteUnusedImages(unused, repository);

  const result = { data: outcome.after, status: 200 };
  return requestedSlug === undefined
    ? result
    : withSlugNotice(result, requestedSlug, outcome.after.slug);
}

/**
 * Procesa la imagen y la sube a R2.
 * @param {{ buffer: Buffer }} file — archivo de multer
 */
async function storeNewsImage(file) {
  let buffer;
  try {
    buffer = await images.processNewsImage(file.buffer);
  } catch (error) {
    const message = IMAGE_ERRORS[error.code];
    if (message) return { errors: [message], status: 400 };
    throw error;
  }

  try {
    const data = await storage.uploadNewsImage(buffer);
    return { data, status: 201 };
  } catch (error) {
    if (error.code === "STORAGE_NOT_CONFIGURED") {
      return { errors: ["El almacenamiento de imágenes no está configurado."], status: 503 };
    }
    console.error("[news] Error subiendo imagen a R2:", error);
    return { errors: ["No se pudo subir la imagen. Intenta de nuevo."], status: 502 };
  }
}

/**
 * Elimina la noticia y después sus imágenes de R2.
 * @param {string} id
 * @param {typeof import("./news.repository")} repository
 */
async function removeNews(id, repository) {
  const deleted = await repository.deleteNews(id);
  if (!deleted) return { errors: [NOT_FOUND], status: 404 };

  await deleteUnusedImages(images.collectNewsStorageKeys(deleted), repository);
  return { status: 204 };
}

module.exports = {
  listNews,
  listAdminNews,
  listCategories,
  getPublishedNews,
  getAdminNews,
  checkSlug,
  createNews,
  editNews,
  storeNewsImage,
  removeNews,
};
