/**
 * Rutas de noticias — montadas en /api/news.
 * Por ahora solo la subida de imágenes; el CRUD llega con NOT-02.
 */
const express = require("express");
const multer = require("multer");
const controller = require("./news.controller");
const service = require("./news.service");
const { authenticate } = require("../../middleware/authenticate");
const { authorize } = require("../../middleware/authorize");

const router = express.Router();

// ---------------------------------------------------------------------------
// Subida de imágenes
// ---------------------------------------------------------------------------

const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

const UPLOAD_ERRORS = {
  wrongType: "Solo se aceptan imágenes JPG, PNG o WebP.",
  tooLarge: "La imagen no puede superar 5 MB.",
  oneImage: "Envía una sola imagen en el campo image.",
  unreadable: "No se pudo leer el archivo enviado.",
};

const uploadImageMulter = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_IMAGE_BYTES, files: 1 },
  fileFilter: (req, file, cb) => {
    if (!IMAGE_TYPES.has(file.mimetype)) {
      const error = new Error(UPLOAD_ERRORS.wrongType);
      error.code = "WRONG_TYPE";
      return cb(error);
    }
    cb(null, true);
  },
}).single("image");

// Traduce los errores de multer; nunca muestra sus mensajes en inglés.
function handleImageUpload(req, res, next) {
  uploadImageMulter(req, res, (err) => {
    const fail = (status, message) => res.status(status).json({ errors: [message] });

    if (err?.code === "LIMIT_FILE_SIZE") return fail(413, UPLOAD_ERRORS.tooLarge);
    if (err?.code === "WRONG_TYPE") return fail(400, UPLOAD_ERRORS.wrongType);
    if (err?.code === "LIMIT_UNEXPECTED_FILE" || err?.code === "LIMIT_FILE_COUNT") {
      return fail(400, UPLOAD_ERRORS.oneImage);
    }
    if (err) return fail(400, UPLOAD_ERRORS.unreadable);
    if (!req.file) return fail(400, UPLOAD_ERRORS.oneImage);
    next();
  });
}

// Primero los permisos: alguien sin acceso no llega a cargar el archivo.
router.post(
  "/images",
  authenticate,
  authorize("admin"),
  handleImageUpload,
  controller.uploadImage(service),
);

module.exports = router;
