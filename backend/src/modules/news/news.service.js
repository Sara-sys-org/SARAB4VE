/**
 * Servicio de noticias. Devuelve { data, status } o { errors, status }.
 */
const storage = require("../../services/storage");
const images = require("./news.images");

const IMAGE_ERRORS = {
  INVALID_IMAGE: "El archivo no es una imagen JPG, PNG o WebP válida.",
  IMAGE_TOO_LARGE: "La imagen es demasiado grande. Usa una de menos de 40 megapíxeles.",
};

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
 * La ruta DELETE /api/news/:id llega con NOT-02.
 * @param {string} id
 * @param {typeof import("./news.repository")} repository
 */
async function removeNews(id, repository) {
  const deleted = await repository.deleteNews(id);
  if (!deleted) return { errors: ["Noticia no encontrada."], status: 404 };

  await images.deleteNewsImages(images.collectNewsStorageKeys(deleted));
  return { status: 204 };
}

module.exports = { storeNewsImage, removeNews };
