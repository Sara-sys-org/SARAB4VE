/**
 * Imágenes de noticias: procesado antes de subir y borrado en R2.
 */
const sharp = require("sharp");
const storage = require("../../services/storage");

const MAX_WIDTH = 1600;
const MAX_PIXELS = 40_000_000;
const ALLOWED_FORMATS = new Set(["jpeg", "png", "webp"]);

/**
 * @param {"INVALID_IMAGE"|"IMAGE_TOO_LARGE"} code
 * @returns {Error}
 */
function imageError(code) {
  const error = new Error(code);
  error.code = code;
  return error;
}

/**
 * Valida el formato real, reduce a máx. 1600 px de ancho y convierte a WebP.
 * Al re-codificar se eliminan los metadatos (EXIF, GPS).
 * @param {Buffer} buffer
 * @returns {Promise<Buffer>}
 * @throws {Error} code INVALID_IMAGE o IMAGE_TOO_LARGE
 */
async function processNewsImage(buffer) {
  let metadata;
  try {
    metadata = await sharp(buffer).metadata();
  } catch {
    throw imageError("INVALID_IMAGE");
  }

  // No se confía en el tipo que declara el navegador.
  if (!ALLOWED_FORMATS.has(metadata.format)) throw imageError("INVALID_IMAGE");
  if (metadata.width * metadata.height > MAX_PIXELS) throw imageError("IMAGE_TOO_LARGE");

  try {
    return await sharp(buffer, { limitInputPixels: MAX_PIXELS })
      .autoOrient()
      .resize({ width: MAX_WIDTH, withoutEnlargement: true })
      .webp({ quality: 82 })
      .toBuffer();
  } catch {
    throw imageError("INVALID_IMAGE");
  }
}

/**
 * URLs de las <img> del contenido (ya saneado).
 * @param {string|null|undefined} html
 * @returns {string[]}
 */
function imageSources(html) {
  if (!html) return [];
  return [...html.matchAll(/<img\b[^>]*?\ssrc="([^"]*)"/gi)].map((match) =>
    match[1].replace(/&amp;/g, "&"),
  );
}

/**
 * Junta las claves de R2 de una noticia: galería, portada e imágenes del contenido.
 * Solo devuelve claves con la forma news/<uuid>.webp.
 * @param {{ storageKeys?: string[], coverImageUrl?: string|null, body?: string|null }} news
 * @returns {string[]}
 */
function collectNewsStorageKeys({ storageKeys = [], coverImageUrl = null, body = null }) {
  const keys = new Set(storageKeys.filter((key) => storage.isNewsStorageKey(key)));

  for (const url of [coverImageUrl, ...imageSources(body)]) {
    const key = storage.newsStorageKeyFromUrl(url);
    if (key) keys.add(key);
  }

  return [...keys];
}

/**
 * Claves de R2 de una noticia leída con findById.
 * @param {Object|null} news
 * @returns {string[]}
 */
function newsStorageKeys(news) {
  if (!news) return [];
  return collectNewsStorageKeys({
    storageKeys: (news.images || []).map((image) => image.storageKey),
    coverImageUrl: news.coverImageUrl,
    body: news.body,
  });
}

/**
 * Borra imágenes de R2. Si una falla, sigue con las demás y la registra.
 * Nunca lanza: se llama después de borrar en la base.
 * @param {string[]} keys
 * @returns {Promise<{ deleted: number, failed: string[] }>}
 */
async function deleteNewsImages(keys) {
  const validKeys = keys.filter((key) => storage.isNewsStorageKey(key));
  const results = await Promise.allSettled(
    validKeys.map((key) => storage.deleteDocument(key)),
  );

  const failed = [];
  results.forEach((result, index) => {
    if (result.status === "rejected") {
      failed.push(validKeys[index]);
      console.error(
        `[news] ARCHIVO HUÉRFANO en R2: ${validKeys[index]}`,
        result.reason?.message,
      );
    }
  });

  return { deleted: validKeys.length - failed.length, failed };
}

module.exports = {
  MAX_WIDTH,
  MAX_PIXELS,
  processNewsImage,
  collectNewsStorageKeys,
  newsStorageKeys,
  deleteNewsImages,
};
