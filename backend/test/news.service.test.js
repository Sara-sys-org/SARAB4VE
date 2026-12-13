process.env.R2_PUBLIC_URL = "https://pub-test.r2.dev";

const test = require("node:test");
const assert = require("node:assert/strict");
const storage = require("../src/services/storage");
const service = require("../src/modules/news/news.service");

const KEY_A = "news/11111111-1111-4111-8111-111111111111.webp";
const KEY_B = "news/22222222-2222-4222-8222-222222222222.webp";

test("removeNews borra la noticia y después sus imágenes de R2", async (t) => {
  const steps = [];
  const repository = {
    deleteNews: async (id) => {
      steps.push(`db:${id}`);
      return {
        storageKeys: [KEY_A],
        coverImageUrl: `https://pub-test.r2.dev/${KEY_B}`,
        body: "<p>Sin imágenes</p>",
      };
    },
    findStorageKeysInUse: async () => [],
  };
  t.mock.method(storage, "deleteDocument", async (key) => steps.push(`r2:${key}`));

  const result = await service.removeNews("news-id", repository);

  assert.deepEqual(result, { status: 204 });
  assert.equal(steps[0], "db:news-id");
  assert.deepEqual(steps.slice(1).sort(), [`r2:${KEY_A}`, `r2:${KEY_B}`].sort());
});

test("removeNews responde 404 y no toca R2 si la noticia no existe", async (t) => {
  const repository = { deleteNews: async () => null };
  const deleteDocument = t.mock.method(storage, "deleteDocument", async () => {});

  const result = await service.removeNews("missing-id", repository);

  assert.deepEqual(result, { errors: ["Noticia no encontrada."], status: 404 });
  assert.equal(deleteDocument.mock.callCount(), 0);
});

test("removeNews no borra imágenes que otra noticia todavía usa", async (t) => {
  const repository = {
    deleteNews: async () => ({ storageKeys: [KEY_A, KEY_B], coverImageUrl: null, body: "" }),
    findStorageKeysInUse: async () => [KEY_B],
  };
  const deleteDocument = t.mock.method(storage, "deleteDocument", async () => {});

  await service.removeNews("news-id", repository);

  assert.deepEqual(deleteDocument.mock.calls.map((call) => call.arguments[0]), [KEY_A]);
});

test("storeNewsImage traduce los errores de R2", async (t) => {
  const file = { buffer: await require("sharp")({
    create: { width: 20, height: 20, channels: 3, background: "#fff" },
  }).png().toBuffer() };

  t.mock.method(storage, "uploadNewsImage", async () => {
    throw new Error("timeout");
  });
  t.mock.method(console, "error", () => {});

  assert.deepEqual(await service.storeNewsImage(file), {
    errors: ["No se pudo subir la imagen. Intenta de nuevo."],
    status: 502,
  });
});

// ── Crear y editar ──────────────────────────────────────────────────────────

const NEWS_ID = "33333333-3333-4333-8333-333333333333";
const USER_ID = "550e8400-e29b-41d4-a716-446655440000";
const NEW_INPUT = { title: "Jornada de Vacunación", summary: "Resumen", body: "<p>Hola</p>", categoryId: 2 };
// Hora que devuelve la base falsa.
const DB_NOW = new Date("2026-12-13T12:00:00.000Z");

/**
 * @param {string} key
 * @returns {string}
 */
function urlOf(key) {
  return `https://pub-test.r2.dev/${key}`;
}

/**
 * Devuelve un valor distinto en cada llamada; repite el último.
 * @param {...any} values
 * @returns {() => any}
 */
function sequence(...values) {
  let index = 0;
  return () => values[Math.min(index++, values.length - 1)];
}

/**
 * @param {Object} [overrides]
 * @returns {Object}
 */
function storedNews(overrides = {}) {
  return {
    id: NEWS_ID,
    slug: "jornada",
    title: "Jornada",
    summary: "Resumen",
    body: "<p>Hola</p>",
    category: { id: 2, slug: "jornadas", name: "Jornadas" },
    coverImageUrl: null,
    coverImageAlt: null,
    status: "draft",
    publishedAt: null,
    expiresAt: null,
    images: [],
    ...overrides,
  };
}

/**
 * @param {string} key
 * @returns {Object}
 */
function galleryImage(key) {
  return { storageKey: key, url: urlOf(key), altText: "Foto", position: 0 };
}

/**
 * Repositorio falso que guarda las llamadas en orden.
 * Cada resultado puede ser un valor o una función que recibe los argumentos.
 * @param {Object} [results]
 * @returns {Object}
 */
function fakeRepository(results = {}) {
  const calls = [];
  const client = { fake: true };
  const defaults = {
    findCategoryById: { id: 2, isActive: true },
    lockSlug: undefined,
    findTakenSlugs: [],
    insertNews: (_client, data) => storedNews({ ...data, id: NEWS_ID }),
    lockById: { id: NEWS_ID },
    findById: storedNews(),
    updateNews: 1,
    replaceImages: [],
    findStorageKeysInUse: [],
    currentTime: DB_NOW,
  };

  const repository = { calls, client, withTransaction: (callback) => callback(client) };
  for (const name of Object.keys(defaults)) {
    const result = name in results ? results[name] : defaults[name];
    repository[name] = async (...args) => {
      calls.push({ name, args });
      return typeof result === "function" ? result(...args) : result;
    };
  }
  return repository;
}

/**
 * @param {Object} repository
 * @param {string} name
 * @returns {Array[]}
 */
function argsOf(repository, name) {
  return repository.calls.filter((call) => call.name === name).map((call) => call.args);
}

test("createNews genera el slug del título, toma el turno antes de elegirlo y guarda el usuario", async () => {
  const repository = fakeRepository();

  const result = await service.createNews(NEW_INPUT, USER_ID, repository);

  assert.equal(result.status, 201);
  assert.equal(result.notice, undefined);
  assert.deepEqual(
    repository.calls.map((call) => call.name),
    ["findCategoryById", "lockSlug", "findTakenSlugs", "insertNews"],
  );
  assert.equal(argsOf(repository, "lockSlug")[0][1], "jornada-de-vacunacion");

  const inserted = argsOf(repository, "insertNews")[0][1];
  assert.equal(inserted.slug, "jornada-de-vacunacion");
  assert.equal(inserted.createdBy, USER_ID);
  assert.equal(inserted.updatedBy, USER_ID);
});

test("createNews usa el slug enviado y, si está ocupado, agrega sufijo y aviso", async () => {
  const repository = fakeRepository({ findTakenSlugs: ["jornada-2", "jornada-2-2"] });

  const result = await service.createNews({ ...NEW_INPUT, slug: "jornada-2" }, USER_ID, repository);

  assert.equal(result.data.slug, "jornada-2-3");
  assert.equal(result.notice, "El slug «jornada-2» estaba ocupado; se guardó como «jornada-2-3».");
  // El turno es sobre la raíz: no chocan "jornada" y "jornada-2".
  assert.equal(argsOf(repository, "lockSlug")[0][1], "jornada");
});

test("createNews publica ahora si se publica sin fecha, con la hora de la base", async () => {
  const repository = fakeRepository();

  await service.createNews({ ...NEW_INPUT, status: "published" }, USER_ID, repository);

  assert.equal(argsOf(repository, "insertNews")[0][1].publishedAt, DB_NOW);
});

test("createNews revisa las reglas entre campos antes de guardar", async () => {
  const repository = fakeRepository();

  const result = await service.createNews(
    {
      ...NEW_INPUT,
      publishedAt: "2026-12-12T10:00:00Z",
      expiresAt: "2026-12-12T10:00:00Z",
      coverImageUrl: "https://x.y/portada.webp",
    },
    USER_ID,
    repository,
  );

  assert.deepEqual(result, {
    errors: [
      "La fecha de vencimiento debe ser posterior a la de publicación.",
      "Escribe el texto alternativo de la imagen principal.",
    ],
    status: 400,
  });
  assert.equal(repository.calls.length, 0);
});

test("createNews rechaza una categoría inexistente o inactiva", async () => {
  for (const category of [null, { id: 2, isActive: false }]) {
    const repository = fakeRepository({ findCategoryById: category });

    const result = await service.createNews(NEW_INPUT, USER_ID, repository);

    assert.deepEqual(result, { errors: ["La categoría no existe o está inactiva."], status: 400 });
    assert.equal(argsOf(repository, "insertNews").length, 0);
  }
});

test("createNews responde 409 si aun así choca en el slug", async () => {
  const repository = fakeRepository({
    insertNews: () => {
      const error = new Error("duplicate key");
      error.code = "23505";
      error.constraint = "news_slug_key";
      throw error;
    },
  });

  assert.deepEqual(await service.createNews(NEW_INPUT, USER_ID, repository), {
    errors: ["Otro administrador acaba de usar ese slug. Vuelve a guardar."],
    status: 409,
  });
});

test("createNews guarda la galería y devuelve la noticia releída", async () => {
  const withGallery = storedNews({ images: [galleryImage(KEY_A)] });
  const repository = fakeRepository({ findById: withGallery });

  const result = await service.createNews({ ...NEW_INPUT, images: [galleryImage(KEY_A)] }, USER_ID, repository);

  assert.deepEqual(argsOf(repository, "replaceImages")[0].slice(1), [NEWS_ID, [galleryImage(KEY_A)]]);
  assert.equal(result.data, withGallery);
});

test("editNews responde 404 si la noticia no existe", async (t) => {
  const repository = fakeRepository({ lockById: null });
  const deleteDocument = t.mock.method(storage, "deleteDocument", async () => {});

  assert.deepEqual(await service.editNews(NEWS_ID, { title: "X" }, USER_ID, repository), {
    errors: ["Noticia no encontrada."],
    status: 404,
  });
  assert.equal(argsOf(repository, "updateNews").length, 0);
  assert.equal(deleteDocument.mock.callCount(), 0);
});

test("editNews no escribe el slug si no cambió, y cambiar el título no lo cambia", async () => {
  const repository = fakeRepository();

  const result = await service.editNews(NEWS_ID, { title: "Otro título", slug: "jornada" }, USER_ID, repository);

  assert.equal(result.status, 200);
  assert.equal(result.notice, undefined);
  assert.equal(argsOf(repository, "lockSlug").length, 0);

  const changes = argsOf(repository, "updateNews")[0][2];
  assert.equal(changes.title, "Otro título");
  assert.equal(changes.slug, undefined);
  assert.equal(changes.updatedBy, USER_ID);
});

test("editNews con un slug nuevo ocupado no cuenta el propio y avisa el sufijo", async () => {
  const repository = fakeRepository({
    findTakenSlugs: ["campana"],
    findById: sequence(storedNews(), storedNews({ slug: "campana-2" })),
  });

  const result = await service.editNews(NEWS_ID, { slug: "campana" }, USER_ID, repository);

  const [base, options] = argsOf(repository, "findTakenSlugs")[0];
  assert.equal(base, "campana");
  assert.equal(options.excludeId, NEWS_ID);
  assert.equal(argsOf(repository, "updateNews")[0][2].slug, "campana-2");
  assert.equal(result.notice, "El slug «campana» estaba ocupado; se guardó como «campana-2».");
});

test("editNews revisa las reglas sobre el estado final", async () => {
  const published = storedNews({
    status: "published",
    publishedAt: new Date("2026-12-12T10:00:00Z"),
    coverImageUrl: "https://x.y/portada.webp",
    coverImageAlt: "Portada",
  });

  const noAlt = await service.editNews(NEWS_ID, { coverImageAlt: null }, USER_ID, fakeRepository({ findById: published }));
  assert.deepEqual(noAlt, { errors: ["Escribe el texto alternativo de la imagen principal."], status: 400 });

  const badDates = await service.editNews(
    NEWS_ID,
    { expiresAt: "2026-12-11T10:00:00Z" },
    USER_ID,
    fakeRepository({ findById: published }),
  );
  assert.deepEqual(badDates, {
    errors: ["La fecha de vencimiento debe ser posterior a la de publicación."],
    status: 400,
  });
});

test("editNews publica ahora si pasa a publicada sin fecha, con la hora de su transacción", async () => {
  const repository = fakeRepository();

  await service.editNews(NEWS_ID, { status: "published" }, USER_ID, repository);

  assert.equal(argsOf(repository, "updateNews")[0][2].publishedAt, DB_NOW);
  assert.deepEqual(argsOf(repository, "currentTime"), [[repository.client]]);
});

test("editNews conserva la fecha y no pide la hora al editar o al publicar con fecha", async () => {
  const published = storedNews({ status: "published", publishedAt: new Date("2026-12-12T10:00:00Z") });

  for (const [changes, stored] of [
    [{ title: "Otro título" }, storedNews()],
    [{ title: "Otro título" }, published],
    [{ status: "published" }, storedNews({ publishedAt: new Date("2026-12-20T10:00:00Z") })],
  ]) {
    const repository = fakeRepository({ findById: stored });
    await service.editNews(NEWS_ID, changes, USER_ID, repository);
    assert.equal(argsOf(repository, "currentTime").length, 0);
    assert.equal(argsOf(repository, "updateNews")[0][2].publishedAt, undefined);
  }
});

test("editNews solo revisa la categoría si cambia", async () => {
  const same = fakeRepository();
  await service.editNews(NEWS_ID, { categoryId: 2 }, USER_ID, same);
  assert.equal(argsOf(same, "findCategoryById").length, 0);

  const inactive = fakeRepository({ findCategoryById: { id: 4, isActive: false } });
  assert.deepEqual(await service.editNews(NEWS_ID, { categoryId: 4 }, USER_ID, inactive), {
    errors: ["La categoría no existe o está inactiva."],
    status: 400,
  });
  assert.equal(argsOf(inactive, "findCategoryById")[0][1], inactive.client);
});

test("editNews sin tocar la galería no borra imágenes", async (t) => {
  const repository = fakeRepository({ findById: storedNews({ images: [galleryImage(KEY_A)] }) });
  const deleteDocument = t.mock.method(storage, "deleteDocument", async () => {});

  await service.editNews(NEWS_ID, { title: "Nuevo" }, USER_ID, repository);

  assert.equal(deleteDocument.mock.callCount(), 0);
  assert.equal(argsOf(repository, "findStorageKeysInUse").length, 0);
});

test("editNews no borra una imagen que pasa de la galería a la portada", async (t) => {
  const repository = fakeRepository({
    findById: sequence(
      storedNews({ images: [galleryImage(KEY_A)] }),
      storedNews({ coverImageUrl: urlOf(KEY_A), coverImageAlt: "Foto" }),
    ),
  });
  const deleteDocument = t.mock.method(storage, "deleteDocument", async () => {});

  await service.editNews(
    NEWS_ID,
    { coverImageUrl: urlOf(KEY_A), coverImageAlt: "Foto", images: [] },
    USER_ID,
    repository,
  );

  assert.equal(deleteDocument.mock.callCount(), 0);
});

test("editNews borra las imágenes quitadas salvo las que otra noticia usa", async (t) => {
  const repository = fakeRepository({
    findById: sequence(storedNews({ images: [galleryImage(KEY_A), galleryImage(KEY_B)] }), storedNews()),
    findStorageKeysInUse: [KEY_B],
  });
  const deleteDocument = t.mock.method(storage, "deleteDocument", async () => {});

  await service.editNews(NEWS_ID, { images: [] }, USER_ID, repository);

  assert.deepEqual(argsOf(repository, "findStorageKeysInUse")[0][0].sort(), [KEY_A, KEY_B].sort());
  assert.deepEqual(deleteDocument.mock.calls.map((call) => call.arguments[0]), [KEY_A]);
});

test("editNews no borra nada si la transacción falla", async (t) => {
  const repository = fakeRepository({
    findById: storedNews({ images: [galleryImage(KEY_A)] }),
    updateNews: () => {
      throw new Error("conexión perdida");
    },
  });
  const deleteDocument = t.mock.method(storage, "deleteDocument", async () => {});

  await assert.rejects(() => service.editNews(NEWS_ID, { images: [] }, USER_ID, repository));
  assert.equal(deleteDocument.mock.callCount(), 0);
});

test("checkSlug devuelve el slug, si está libre y el que se guardaría", async () => {
  const taken = fakeRepository({ findTakenSlugs: ["jornada"] });
  assert.deepEqual(await service.checkSlug({ text: "Jornada", excludeId: NEWS_ID }, taken), {
    data: { slug: "jornada", available: false, suggestion: "jornada-2" },
    status: 200,
  });
  assert.deepEqual(argsOf(taken, "findTakenSlugs")[0], ["jornada", { excludeId: NEWS_ID }]);

  const free = fakeRepository();
  assert.deepEqual((await service.checkSlug({ text: "Nueva jornada" }, free)).data, {
    slug: "nueva-jornada",
    available: true,
    suggestion: "nueva-jornada",
  });
});

test("getPublishedNews y getAdminNews responden 404 si no existe", async () => {
  const repository = { findPublishedBySlug: async () => null, findById: async () => null };

  assert.deepEqual(await service.getPublishedNews("x", repository), { errors: ["Noticia no encontrada."], status: 404 });
  assert.deepEqual(await service.getAdminNews(NEWS_ID, repository), { errors: ["Noticia no encontrada."], status: 404 });
});
