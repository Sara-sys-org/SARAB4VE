const test = require("node:test");
const assert = require("node:assert/strict");
const jwt = require("jsonwebtoken");
const sharp = require("sharp");

process.env.DATABASE_URL = process.env.DATABASE_URL || "postgresql://test:test@localhost:5432/test";
process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";

const app = require("../src/app");
const storage = require("../src/services/storage");

function tokenFor(role) {
  return jwt.sign(
    { userId: "550e8400-e29b-41d4-a716-446655440000", role, status: "approved" },
    process.env.JWT_SECRET,
  );
}

/** Levanta la app en un puerto libre y la cierra al terminar. */
async function withServer(fn) {
  const server = app.listen(0);
  try {
    await fn(`http://127.0.0.1:${server.address().port}/api/news/images`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

/** Envía un multipart con un archivo en el campo indicado. */
function upload(url, { role = "admin", buffer, type = "image/png", field = "image", name = "foto.png" } = {}) {
  const form = new FormData();
  if (buffer) form.append(field, new Blob([buffer], { type }), name);
  const headers = role ? { Authorization: `Bearer ${tokenFor(role)}` } : {};
  return fetch(url, { method: "POST", headers, body: form });
}

function makeImage(width, height) {
  return sharp({ create: { width, height, channels: 3, background: "#36c" } }).png().toBuffer();
}

test("exige token y rol de administrador", async () => {
  await withServer(async (url) => {
    const buffer = await makeImage(10, 10);
    assert.equal((await upload(url, { role: null, buffer })).status, 401);
    assert.equal((await upload(url, { role: "volunteer", buffer })).status, 403);
  });
});

test("responde 400 sin archivo, con otro campo o con un tipo no permitido", async () => {
  await withServer(async (url) => {
    const noFile = await upload(url);
    assert.equal(noFile.status, 400);
    assert.deepEqual(await noFile.json(), { errors: ["Envía una sola imagen en el campo image."] });

    const otherField = await upload(url, { buffer: await makeImage(10, 10), field: "file" });
    assert.equal(otherField.status, 400);
    assert.deepEqual(await otherField.json(), { errors: ["Envía una sola imagen en el campo image."] });

    const pdf = await upload(url, { buffer: Buffer.from("%PDF-1.4"), type: "application/pdf", name: "doc.pdf" });
    assert.equal(pdf.status, 400);
    assert.deepEqual(await pdf.json(), { errors: ["Solo se aceptan imágenes JPG, PNG o WebP."] });
  });
});

test("responde 400 si el archivo dice ser imagen pero no lo es", async () => {
  await withServer(async (url) => {
    const res = await upload(url, { buffer: Buffer.from("texto con extensión png") });
    assert.equal(res.status, 400);
    assert.deepEqual(await res.json(), { errors: ["El archivo no es una imagen JPG, PNG o WebP válida."] });
  });
});

test("responde 413 si pasa de 5 MB", async () => {
  await withServer(async (url) => {
    const res = await upload(url, { buffer: Buffer.alloc(5 * 1024 * 1024 + 1) });
    assert.equal(res.status, 413);
    assert.deepEqual(await res.json(), { errors: ["La imagen no puede superar 5 MB."] });
  });
});

test("sube un WebP de máx. 1600 px y devuelve storageKey y url", async (t) => {
  const result = {
    storageKey: "news/11111111-1111-4111-8111-111111111111.webp",
    url: "https://pub-test.r2.dev/news/11111111-1111-4111-8111-111111111111.webp",
  };
  let received;
  t.mock.method(storage, "uploadNewsImage", async (buffer) => {
    received = buffer;
    return result;
  });

  await withServer(async (url) => {
    const res = await upload(url, { buffer: await makeImage(2400, 1200) });
    assert.equal(res.status, 201);
    assert.deepEqual(await res.json(), { data: result });
  });

  const meta = await sharp(received).metadata();
  assert.equal(meta.format, "webp");
  assert.equal(meta.width, 1600);
});

test("responde 503 si el almacenamiento no está configurado", async (t) => {
  t.mock.method(storage, "uploadNewsImage", async () => {
    const error = new Error("R2 no está configurado.");
    error.code = "STORAGE_NOT_CONFIGURED";
    throw error;
  });

  await withServer(async (url) => {
    const res = await upload(url, { buffer: await makeImage(10, 10) });
    assert.equal(res.status, 503);
    assert.deepEqual(await res.json(), { errors: ["El almacenamiento de imágenes no está configurado."] });
  });
});
