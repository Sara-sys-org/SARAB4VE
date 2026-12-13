/**
 * Controlador de noticias: traduce las respuestas del servicio a HTTP.
 */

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

module.exports = { uploadImage };
