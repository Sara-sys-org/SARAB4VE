/**
 * Saneado del HTML del contenido de las noticias.
 * Solo permite lo que ofrece el editor (NOT-08); todo lo demás se elimina.
 */
const sanitizeHtml = require("sanitize-html");

// Reproductores permitidos para "+ Video".
const VIDEO_PLAYERS = [
  { hostname: "www.youtube.com", path: "/embed/" },
  { hostname: "www.youtube-nocookie.com", path: "/embed/" },
  { hostname: "player.vimeo.com", path: "/video/" },
];

/**
 * @param {string|undefined} src
 * @returns {boolean}
 */
function isVideoPlayer(src) {
  try {
    const url = new URL(src);
    return (
      url.protocol === "https:" &&
      VIDEO_PLAYERS.some(
        (player) => url.hostname === player.hostname && url.pathname.startsWith(player.path),
      )
    );
  } catch {
    return false;
  }
}

const OPTIONS = {
  allowedTags: [
    "p", "br", "strong", "b", "em", "i", "h2", "h3", "blockquote",
    "ul", "ol", "li", "a", "img", "figure", "figcaption", "iframe",
  ],
  allowedAttributes: {
    a: ["href", "target", "rel"],
    img: ["src", "alt", "width", "height"],
    iframe: ["src", "title", "width", "height", "allowfullscreen", "referrerpolicy"],
  },
  allowedSchemes: ["http", "https", "mailto", "tel"],
  allowedSchemesByTag: { img: ["https"], iframe: ["https"] },
  // "//sitio.com" llevaría a otro sitio sin indicar protocolo.
  allowProtocolRelative: false,
  allowedIframeHostnames: VIDEO_PLAYERS.map((player) => player.hostname),
  allowIframeRelativeUrls: false,
  transformTags: {
    // target solo puede ser _blank; rel siempre fijo.
    a: (tagName, { target, rel, ...attribs }) => ({
      tagName,
      attribs: {
        ...attribs,
        rel: "noopener noreferrer",
        ...(target === "_blank" ? { target } : {}),
      },
    }),
    iframe: (tagName, attribs) => ({
      tagName,
      attribs: { ...attribs, referrerpolicy: "strict-origin-when-cross-origin" },
    }),
  },
  // El host no basta: el iframe debe ser la página del reproductor.
  exclusiveFilter: (frame) => frame.tag === "iframe" && !isVideoPlayer(frame.attribs.src),
};

/**
 * Sanea el HTML del contenido antes de guardarlo.
 * Solo para `body`: el título y el resumen son texto plano.
 * @param {string} html
 * @returns {string}
 */
function sanitizeNewsBody(html) {
  return sanitizeHtml(html, OPTIONS);
}

module.exports = { sanitizeNewsBody };
