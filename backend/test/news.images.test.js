// storage.js lee R2_PUBLIC_URL al cargarse: se fija antes del require.
process.env.R2_PUBLIC_URL = "https://pub-test.r2.dev";

const test = require("node:test");
const assert = require("node:assert/strict");
const sharp = require("sharp");
const storage = require("../src/services/storage");
const images = require("../src/modules/news/news.images");

const KEY_A = "news/11111111-1111-4111-8111-111111111111.webp";
const KEY_B = "news/22222222-2222-4222-8222-222222222222.webp";
const KEY_C = "news/33333333-3333-4333-8333-333333333333.webp";

/** Imagen sólida generada en el test. */
function makeImage(width, height, format = "png") {
  return sharp({ create: { width, height, channels: 3, background: "#2a6" } })
    .toFormat(format)
    .toBuffer();
}

test("reduce a 1600 px de ancho y convierte a WebP", async () => {
  const output = await images.processNewsImage(await makeImage(3000, 2000, "png"));
  const meta = await sharp(output).metadata();

  assert.equal(meta.format, "webp");
  assert.equal(meta.width, 1600);
  assert.equal(meta.height, 1067);
});

test("no agranda las imágenes pequeñas", async () => {
  const output = await images.processNewsImage(await makeImage(800, 600, "webp"));
  const meta = await sharp(output).metadata();

  assert.equal(meta.format, "webp");
  assert.equal(meta.width, 800);
});

test("elimina los metadatos EXIF", async () => {
  const withExif = await sharp({ create: { width: 50, height: 50, channels: 3, background: "#000" } })
    .withMetadata({ exif: { IFD0: { Copyright: "Ubicación privada" } } })
    .jpeg()
    .toBuffer();
  assert.ok((await sharp(withExif).metadata()).exif, "La imagen de prueba debe traer EXIF");

  const meta = await sharp(await images.processNewsImage(withExif)).metadata();
  assert.equal(meta.exif, undefined);
});

test("rechaza lo que no es una imagen JPG, PNG o WebP", async () => {
  const gif = await makeImage(10, 10, "gif");

  for (const buffer of [Buffer.from("no soy una imagen"), gif]) {
    await assert.rejects(() => images.processNewsImage(buffer), { code: "INVALID_IMAGE" });
  }
});

test("rechaza imágenes con demasiados píxeles", async () => {
  // 8000 x 6000 = 48 megapíxeles, comprime a pocos KB.
  const huge = await makeImage(8000, 6000, "png");
  await assert.rejects(() => images.processNewsImage(huge), { code: "IMAGE_TOO_LARGE" });
});

test("isNewsStorageKey solo acepta news/<uuid>.webp", () => {
  assert.equal(storage.isNewsStorageKey(KEY_A), true);
  for (const key of [
    "news/../documents_verifications/123/dni.pdf",
    "news/foto.webp",
    "news/11111111-1111-4111-8111-111111111111.png",
    "documents_verifications/11111111-1111-4111-8111-111111111111.webp",
    null,
  ]) {
    assert.equal(storage.isNewsStorageKey(key), false, String(key));
  }
});

test("newsStorageKeyFromUrl reconoce solo URLs de nuestro R2", () => {
  assert.equal(storage.newsStorageKeyFromUrl(`https://pub-test.r2.dev/${KEY_A}`), KEY_A);
  assert.equal(storage.newsStorageKeyFromUrl(`https://pub-test.r2.dev/${KEY_A}?v=2#x`), KEY_A);
  assert.equal(storage.newsStorageKeyFromUrl(`https://otro.example/${KEY_A}`), null);
  assert.equal(storage.newsStorageKeyFromUrl("https://pub-test.r2.dev/voice/audio.webm"), null);
  assert.equal(storage.newsStorageKeyFromUrl("no es una url"), null);
  assert.equal(storage.newsStorageKeyFromUrl(null), null);
});

test("collectNewsStorageKeys junta galería, portada y contenido sin repetir", () => {
  const keys = images.collectNewsStorageKeys({
    storageKeys: [KEY_A, "news/../otro.pdf"],
    coverImageUrl: `https://pub-test.r2.dev/${KEY_B}`,
    body:
      `<p>Texto</p><img src="https://pub-test.r2.dev/${KEY_C}" alt="c" />` +
      `<img src="https://pub-test.r2.dev/${KEY_A}" alt="a" />` +
      '<img src="https://externa.example/foto.webp" alt="x" />',
  });

  assert.deepEqual(keys.sort(), [KEY_A, KEY_B, KEY_C].sort());
});

test("deleteNewsImages sigue si una clave falla y nunca borra claves inválidas", async (t) => {
  const deleted = [];
  t.mock.method(storage, "deleteDocument", async (key) => {
    if (key === KEY_B) throw new Error("R2 no responde");
    deleted.push(key);
  });
  t.mock.method(console, "error", () => {});

  const result = await images.deleteNewsImages([KEY_A, KEY_B, "documents_verifications/x.pdf"]);

  assert.deepEqual(deleted, [KEY_A]);
  assert.deepEqual(result, { deleted: 1, failed: [KEY_B] });
});
