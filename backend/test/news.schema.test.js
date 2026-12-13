process.env.R2_PUBLIC_URL = "https://pub-test.r2.dev";

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  parseInput,
  CreateNewsBody,
  UpdateNewsBody,
  ListNewsQuery,
  AdminListNewsQuery,
  SlugCheckQuery,
} = require("../src/modules/news/news.schema");

const KEY_A = "news/11111111-1111-4111-8111-111111111111.webp";
const KEY_B = "news/22222222-2222-4222-8222-222222222222.webp";

const valid = {
  title: "Jornada de vacunación",
  summary: "Resumen",
  body: "<p>Contenido</p>",
  categoryId: 2,
};

/**
 * @param {string} key
 * @param {number} position
 * @returns {Object}
 */
function galleryImage(key, position) {
  return { storageKey: key, url: `https://pub-test.r2.dev/${key}`, altText: "Foto", position };
}

test("pide los obligatorios con mensajes que nombran el campo", () => {
  assert.deepEqual(parseInput(CreateNewsBody, {}).errors, [
    "Título: es obligatorio.",
    "Resumen: es obligatorio.",
    "Contenido: es obligatorio.",
    "Categoría: es obligatoria.",
  ]);
});

test("aplica los límites de largo", () => {
  const { errors } = parseInput(CreateNewsBody, {
    ...valid,
    title: "a".repeat(91),
    summary: "a".repeat(701),
    authorName: "a".repeat(121),
    coverImageAlt: "a".repeat(126),
    coverCaption: "a".repeat(201),
    slug: "a".repeat(101),
  });
  assert.deepEqual(errors, [
    "Título: máximo 90 caracteres.",
    "Resumen: máximo 700 caracteres.",
    "Slug: máximo 100 caracteres.",
    "Autor: máximo 120 caracteres.",
    "Texto alternativo de la imagen principal: máximo 125 caracteres.",
    "Pie de la imagen principal: máximo 200 caracteres.",
  ]);
});

test("sanea el contenido y lo rechaza si queda vacío", () => {
  const ok = parseInput(CreateNewsBody, { ...valid, body: '<p onclick="x()">Hola</p><script>alert(1)</script>' });
  assert.equal(ok.data.body, "<p>Hola</p>");

  for (const body of ["<p></p>", "<script>alert(1)</script>", "<p>&nbsp;​</p>"]) {
    assert.deepEqual(parseInput(CreateNewsBody, { ...valid, body }).errors, [
      "Contenido: escribe el contenido de la noticia.",
    ]);
  }

  const image = parseInput(CreateNewsBody, { ...valid, body: '<img src="https://x.y/a.webp" alt="A">' });
  assert.ok(image.data);
});

test("convierte '' en null y recorta espacios", () => {
  const { data } = parseInput(CreateNewsBody, {
    ...valid,
    title: "  Título  ",
    authorName: "",
    coverImageUrl: "",
    coverCaption: "   ",
  });
  assert.equal(data.title, "Título");
  assert.equal(data.authorName, null);
  assert.equal(data.coverImageUrl, null);
  assert.equal(data.coverCaption, null);
});

test("acepta categoryId como texto y rechaza valores raros", () => {
  assert.equal(parseInput(CreateNewsBody, { ...valid, categoryId: "3" }).data.categoryId, 3);

  for (const categoryId of [true, "0x3", "0", -1, 1.5, 99999999999]) {
    assert.deepEqual(parseInput(CreateNewsBody, { ...valid, categoryId }).errors, [
      "Categoría: elige una categoría válida.",
    ]);
  }
});

test("solo acepta https en la imagen principal", () => {
  for (const coverImageUrl of ["http://x.y/a.webp", "javascript:alert(1)", "no es url"]) {
    assert.deepEqual(parseInput(CreateNewsBody, { ...valid, coverImageUrl }).errors, [
      "Imagen principal: debe ser una dirección https.",
    ]);
  }
});

test("valida el formato del slug y las palabras reservadas", () => {
  assert.deepEqual(parseInput(CreateNewsBody, { ...valid, slug: "Jornada Nueva" }).errors, [
    "Slug: usa solo minúsculas, números y guiones, por ejemplo jornada-de-vacunacion.",
  ]);
  assert.deepEqual(parseInput(CreateNewsBody, { ...valid, slug: "admin" }).errors, [
    "Slug: esa palabra está reservada; elige otra.",
  ]);
  assert.equal(parseInput(CreateNewsBody, { ...valid, slug: "" }).data.slug, undefined);
});

test("exige fechas con zona", () => {
  assert.deepEqual(parseInput(CreateNewsBody, { ...valid, publishedAt: "2026-12-12" }).errors, [
    "Fecha de publicación: usa fecha y hora con zona, por ejemplo 2026-12-12T10:00:00-04:00.",
  ]);
  const { data } = parseInput(CreateNewsBody, {
    ...valid,
    publishedAt: "2026-12-12T10:00:00-04:00",
    expiresAt: null,
  });
  assert.equal(data.publishedAt, "2026-12-12T10:00:00-04:00");
  assert.equal(data.expiresAt, null);
});

test("valida cada imagen de la galería", () => {
  const { errors } = parseInput(CreateNewsBody, {
    ...valid,
    images: [
      { storageKey: "otra/clave.png", url: "https://x.y/a.png", altText: "", position: 0 },
      { ...galleryImage(KEY_A, 1), url: `https://pub-test.r2.dev/${KEY_B}` },
      galleryImage(KEY_B, 2),
      galleryImage(KEY_B, 3),
    ],
  });
  assert.deepEqual(errors, [
    "Imagen 1, clave: no es una imagen subida a SARA.",
    "Imagen 1, texto alternativo: es obligatorio.",
    "Imagen 1, URL: no corresponde a la imagen subida.",
    "Imagen 2, URL: no corresponde a la imagen subida.",
    "Imagen 4: está repetida en la galería.",
  ]);
});

test("ordena la galería por position y la guarda como 0, 1, 2", () => {
  const { data } = parseInput(CreateNewsBody, {
    ...valid,
    images: [galleryImage(KEY_B, 7), galleryImage(KEY_A, 3)],
  });
  assert.deepEqual(
    data.images.map((image) => [image.storageKey, image.position]),
    [[KEY_A, 0], [KEY_B, 1]],
  );
});

test("limita la galería a 10 imágenes", () => {
  const images = Array.from({ length: 11 }, (_, i) =>
    galleryImage(`news/${String(i).padStart(8, "0")}-1111-4111-8111-111111111111.webp`, i),
  );
  assert.deepEqual(parseInput(CreateNewsBody, { ...valid, images }).errors, [
    "Galería: máximo 10 imágenes.",
  ]);
});

test("un PATCH con solo el título produce solo el título", () => {
  assert.deepEqual(parseInput(UpdateNewsBody, { title: "Nuevo" }).data, { title: "Nuevo" });
  assert.deepEqual(parseInput(UpdateNewsBody, {}).errors, ["Envía al menos un campo para actualizar."]);
  assert.deepEqual(parseInput(UpdateNewsBody, { notifyVolunteers: true }).errors, [
    "Envía al menos un campo para actualizar.",
  ]);
});

test("filtros de listado: convierte tipos y limita a 50", () => {
  assert.deepEqual(
    parseInput(ListNewsQuery, { featured: "true", alert: "false", limit: "50", page: "2" }).data,
    { featured: true, alert: false, limit: 50, page: 2 },
  );
  assert.deepEqual(parseInput(ListNewsQuery, { limit: "51" }).errors, ["Límite: máximo 50."]);
  assert.deepEqual(parseInput(ListNewsQuery, { featured: "si" }).errors, ["Destacada: usa true o false."]);
  assert.deepEqual(parseInput(AdminListNewsQuery, { status: "archived" }).errors, [
    "Estado: debe ser draft, published, scheduled o expired.",
  ]);
});

test("slug-check pide el texto y un id válido", () => {
  assert.deepEqual(parseInput(SlugCheckQuery, {}).errors, ["Texto: es obligatorio."]);
  assert.deepEqual(parseInput(SlugCheckQuery, { text: "Hola", excludeId: "x" }).errors, [
    "Noticia a excluir: debe ser el id de una noticia.",
  ]);
});
