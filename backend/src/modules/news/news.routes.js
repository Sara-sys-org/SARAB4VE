/**
 * Rutas de noticias — montadas en /api/news.
 */
const express = require("express");
const multer = require("multer");
const controller = require("./news.controller");
const service = require("./news.service");
const repository = require("./news.repository");
const { authenticate } = require("../../middleware/authenticate");
const { authorize } = require("../../middleware/authorize");

const router = express.Router();
const adminOnly = [authenticate, authorize("admin")];

// El orden importa: categories y admin van antes de /:slug.
router.get("/categories", controller.listCategories(service, repository));
router.get("/admin", ...adminOnly, controller.listAdminNews(service, repository));
router.get("/admin/slug-check", ...adminOnly, controller.checkSlug(service, repository));
router.get("/admin/:id", ...adminOnly, controller.getAdminNews(service, repository));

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

router.get("/", controller.listNews(service, repository));
router.get("/:slug", controller.getNews(service, repository));
router.post("/", ...adminOnly, controller.createNews(service, repository));
router.patch("/:id", ...adminOnly, controller.updateNews(service, repository));
router.delete("/:id", ...adminOnly, controller.deleteNews(service, repository));

module.exports = router;
