/**
 * Controlador de noticias: traduce las respuestas del servicio a HTTP.
 */
const schema = require("./news.schema");

const NOT_FOUND = { errors: ["Noticia no encontrada."], status: 404 };

/**
 * @param {import("express").Response} res
 * @param {{ data?: any, errors?: string[], notice?: string, status: number }} result
 * @returns {import("express").Response}
 */
function send(res, result) {
  if (result.errors) return res.status(result.status).json({ errors: result.errors });
  if (result.status === 204) return res.status(204).end();

  const body = { data: result.data };
  if (result.notice) body.notice = result.notice;
  return res.status(result.status).json(body);
}

/**
 * Los errores inesperados van al manejador global.
 * @param {(req: import("express").Request) => Promise<Object>} handler
 * @returns {import("express").RequestHandler}
 */
function respond(handler) {
  return async (req, res, next) => {
    try {
      return send(res, await handler(req));
    } catch (error) {
      return next(error);
    }
  };
}

/**
 * Ajusta limit a 30 y convierte page en offset.
 * @param {{ page?: number, limit?: number, offset?: number }} query
 * @returns {Object}
 */
function toListFilters({ page, limit, offset, ...filters }) {
  const finalLimit = Math.min(limit ?? schema.LIST_LIMITS.default, schema.LIST_LIMITS.max);
  const finalOffset = offset ?? (page ? (page - 1) * finalLimit : 0);
  return { ...filters, limit: finalLimit, offset: finalOffset };
}

/**
 * GET /api/news/categories
 * @param {typeof import("./news.service")} service
 * @param {typeof import("./news.repository")} repository
 * @returns {import("express").RequestHandler}
 */
function listCategories(service, repository) {
  return respond(() => service.listCategories(repository));
}

/**
 * GET /api/news
 * @param {typeof import("./news.service")} service
 * @param {typeof import("./news.repository")} repository
 * @returns {import("express").RequestHandler}
 */
function listNews(service, repository) {
  return respond(async (req) => {
    const parsed = schema.parseInput(schema.ListNewsQuery, req.query);
    if (parsed.errors) return { errors: parsed.errors, status: 400 };
    return service.listNews(toListFilters(parsed.data), repository);
  });
}

/**
 * GET /api/news/admin
 * @param {typeof import("./news.service")} service
 * @param {typeof import("./news.repository")} repository
 * @returns {import("express").RequestHandler}
 */
function listAdminNews(service, repository) {
  return respond(async (req) => {
    const parsed = schema.parseInput(schema.AdminListNewsQuery, req.query);
    if (parsed.errors) return { errors: parsed.errors, status: 400 };
    return service.listAdminNews(toListFilters(parsed.data), repository);
  });
}

/**
 * GET /api/news/admin/slug-check
 * @param {typeof import("./news.service")} service
 * @param {typeof import("./news.repository")} repository
 * @returns {import("express").RequestHandler}
 */
function checkSlug(service, repository) {
  return respond(async (req) => {
    const parsed = schema.parseInput(schema.SlugCheckQuery, req.query);
    if (parsed.errors) return { errors: parsed.errors, status: 400 };
    return service.checkSlug(parsed.data, repository);
  });
}

/**
 * GET /api/news/admin/:id
 * @param {typeof import("./news.service")} service
 * @param {typeof import("./news.repository")} repository
 * @returns {import("express").RequestHandler}
 */
function getAdminNews(service, repository) {
  return respond(async (req) => {
    if (!schema.isNewsId(req.params.id)) return NOT_FOUND;
    return service.getAdminNews(req.params.id, repository);
  });
}

/**
 * GET /api/news/:slug
 * @param {typeof import("./news.service")} service
 * @param {typeof import("./news.repository")} repository
 * @returns {import("express").RequestHandler}
 */
function getNews(service, repository) {
  return respond(async (req) => {
    if (!schema.isNewsSlug(req.params.slug)) return NOT_FOUND;
    return service.getPublishedNews(req.params.slug, repository);
  });
}

/**
 * POST /api/news
 * @param {typeof import("./news.service")} service
 * @param {typeof import("./news.repository")} repository
 * @returns {import("express").RequestHandler}
 */
function createNews(service, repository) {
  return respond(async (req) => {
    const parsed = schema.parseInput(schema.CreateNewsBody, req.body);
    if (parsed.errors) return { errors: parsed.errors, status: 400 };
    return service.createNews(parsed.data, req.user.userId, repository);
  });
}

/**
 * PATCH /api/news/:id
 * @param {typeof import("./news.service")} service
 * @param {typeof import("./news.repository")} repository
 * @returns {import("express").RequestHandler}
 */
function updateNews(service, repository) {
  return respond(async (req) => {
    if (!schema.isNewsId(req.params.id)) return NOT_FOUND;
    const parsed = schema.parseInput(schema.UpdateNewsBody, req.body);
    if (parsed.errors) return { errors: parsed.errors, status: 400 };
    return service.editNews(req.params.id, parsed.data, req.user.userId, repository);
  });
}

/**
 * DELETE /api/news/:id
 * @param {typeof import("./news.service")} service
 * @param {typeof import("./news.repository")} repository
 * @returns {import("express").RequestHandler}
 */
function deleteNews(service, repository) {
  return respond(async (req) => {
    if (!schema.isNewsId(req.params.id)) return NOT_FOUND;
    return service.removeNews(req.params.id, repository);
  });
}

/**
 * POST /api/news/images — el archivo ya llega validado por multer (req.file).
 * @param {typeof import("./news.service")} service
 */
function uploadImage(service) {
  return async (req, res, next) => {
    try {
      const result = await service.storeNewsImage(req.file);
      if (result.errors) return res.status(result.status).json({ errors: result.errors });
      return res.status(201).json({ data: result.data });
    } catch (error) {
      return next(error);
    }
  };
}

module.exports = {
  listCategories,
  listNews,
  listAdminNews,
  checkSlug,
  getAdminNews,
  getNews,
  createNews,
  updateNews,
  deleteNews,
  uploadImage,
};
