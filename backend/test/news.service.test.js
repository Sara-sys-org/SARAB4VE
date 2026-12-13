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
