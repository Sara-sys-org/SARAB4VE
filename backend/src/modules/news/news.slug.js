/**
 * Slugs de noticias: cómo se arman y cómo se elige uno libre.
 */

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SLUG_MAX_LENGTH = 100;
const GENERATED_MAX_LENGTH = 80;
const FALLBACK_SLUG = "noticia";

// Coinciden con rutas de /api/news: no pueden ser slug de una noticia.
const RESERVED_SLUGS = new Set(["admin", "categories", "images"]);

/**
 * "Jornada de Vacunación en Petare" → "jornada-de-vacunacion-en-petare".
 * Sin letras ni números queda como "noticia".
 * @param {string} text
 * @returns {string}
 */
function slugify(text) {
  const slug = String(text ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "") // quita tildes; la ñ queda como n
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, GENERATED_MAX_LENGTH)
    .replace(/^-+|-+$/g, "");
  return slug || FALLBACK_SLUG;
}

/**
 * @param {string} slug
 * @returns {boolean} — si sirve para una URL y no es una palabra reservada
 */
function isValidSlug(slug) {
  return (
    typeof slug === "string" &&
    slug.length <= SLUG_MAX_LENGTH &&
    SLUG_RE.test(slug) &&
    !RESERVED_SLUGS.has(slug)
  );
}

/**
 * Texto del formulario → slug. Si ya es un slug válido se respeta tal cual;
 * si no (por ejemplo, un título), se convierte.
 * @param {string} text
 * @returns {string}
 */
function toSlug(text) {
  return isValidSlug(text) ? text : slugify(text);
}

/**
 * El deseado si está libre; si no, el menor sufijo libre: -2, -3…
 * @param {string} base
 * @param {string[]} taken — slugs ocupados iguales a base o a base-N
 * @returns {string}
 */
function pickFreeSlug(base, taken) {
  const used = new Set(taken);
  if (!used.has(base) && !RESERVED_SLUGS.has(base)) return base;

  for (let n = 2; ; n += 1) {
    const candidate = `${base}-${n}`;
    if (!used.has(candidate)) return candidate;
  }
}

/**
 * Raíz sin sufijos numéricos: "jornada-2" → "jornada".
 * Se usa para poner en fila a quienes guardan slugs de la misma familia.
 * @param {string} slug
 * @returns {string}
 */
function slugRoot(slug) {
  return slug.replace(/(?:-\d+)+$/, "") || slug;
}

module.exports = {
  SLUG_RE,
  SLUG_MAX_LENGTH,
  GENERATED_MAX_LENGTH,
  RESERVED_SLUGS,
  slugify,
  isValidSlug,
  toSlug,
  pickFreeSlug,
  slugRoot,
};
