const test = require("node:test");
const assert = require("node:assert/strict");
const jwt = require("jsonwebtoken");

process.env.DATABASE_URL = process.env.DATABASE_URL || "postgresql://test:test@localhost:5432/test";
process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";

const app = require("../src/app");
const service = require("../src/modules/news/news.service");

const USER_ID = "550e8400-e29b-41d4-a716-446655440000";
const NEWS_ID = "33333333-3333-4333-8333-333333333333";

/**
 * @param {string} role
 * @returns {string}
 */
function tokenFor(role) {
  return jwt.sign({ userId: USER_ID, role, status: "approved" }, process.env.JWT_SECRET);
}

/**
 * Levanta la app en un puerto libre y la cierra al terminar.
 * @param {(request: (path: string, options?: Object) => Promise<Response>) => Promise<void>} fn
 * @returns {Promise<void>}
 */
async function withServer(fn) {
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}/api/news`;
  const request = (path, { role, method = "GET", body } = {}) => {
    const headers = { "Content-Type": "application/json" };
    if (role) headers.Authorization = `Bearer ${tokenFor(role)}`;
    return fetch(`${base}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  };
  try {
    await fn(request);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

const ADMIN_ROUTES = [
  ["GET", "/admin"],
  ["GET", "/admin/slug-check?text=hola"],
  ["GET", `/admin/${NEWS_ID}`],
  ["POST", ""],
  ["PATCH", `/${NEWS_ID}`],
  ["DELETE", `/${NEWS_ID}`],
];

test("las rutas de admin exigen token y rol de administrador", async (t) => {
  t.mock.method(console, "log", () => {});
  await withServer(async (request) => {
    for (const [method, path] of ADMIN_ROUTES) {
      assert.equal((await request(path, { method })).status, 401, `${method} ${path} sin token`);
      assert.equal((await request(path, { method, role: "volunteer" })).status, 403, `${method} ${path} con otro rol`);
    }
  });
});

test("GET /admin y /categories no los captura /:slug", async (t) => {
  const getPublished = t.mock.method(service, "getPublishedNews", async () => ({ data: {}, status: 200 }));
  t.mock.method(service, "listCategories", async () => ({ data: [{ id: 1, slug: "alertas", name: "Alertas" }], status: 200 }));

  await withServer(async (request) => {
    assert.equal((await request("/admin")).status, 401);
    assert.deepEqual(await (await request("/categories")).json(), {
      data: [{ id: 1, slug: "alertas", name: "Alertas" }],
    });
  });
  assert.equal(getPublished.mock.callCount(), 0);
});

test("/admin/slug-check no lo captura /admin/:id", async (t) => {
  t.mock.method(console, "log", () => {});
  const checkSlug = t.mock.method(service, "checkSlug", async () => ({
    data: { slug: "hola", available: true, suggestion: "hola" },
    status: 200,
  }));
  const getAdmin = t.mock.method(service, "getAdminNews", async () => ({ data: {}, status: 200 }));

  await withServer(async (request) => {
    const res = await request("/admin/slug-check?text=Hola&excludeId=" + NEWS_ID, { role: "admin" });
    assert.equal(res.status, 200);
    assert.deepEqual((await res.json()).data, { slug: "hola", available: true, suggestion: "hola" });
  });
  assert.deepEqual(checkSlug.mock.calls[0].arguments[0], { text: "Hola", excludeId: NEWS_ID });
  assert.equal(getAdmin.mock.callCount(), 0);
});

test("un id o un slug inválido responde 404 sin llamar al servicio", async (t) => {
  t.mock.method(console, "log", () => {});
  const calls = ["getAdminNews", "getPublishedNews", "editNews", "removeNews"].map((name) =>
    t.mock.method(service, name, async () => ({ data: {}, status: 200 })),
  );

  await withServer(async (request) => {
    const cases = [
      ["GET", "/admin/123", "admin"],
      ["GET", "/Slug_Invalido", null],
      ["PATCH", "/no-es-uuid", "admin"],
      ["DELETE", "/no-es-uuid", "admin"],
    ];
    for (const [method, path, role] of cases) {
      const res = await request(path, { method, role, body: method === "PATCH" ? { title: "X" } : undefined });
      assert.equal(res.status, 404, `${method} ${path}`);
      assert.deepEqual(await res.json(), { errors: ["Noticia no encontrada."] });
    }
  });
  for (const mock of calls) assert.equal(mock.mock.callCount(), 0);
});

test("page se convierte en offset y un limit mayor que 30 queda en 30", async (t) => {
  const listNews = t.mock.method(service, "listNews", async (filters) => ({
    data: { news: [], total: 0, limit: filters.limit, offset: filters.offset },
    status: 200,
  }));

  await withServer(async (request) => {
    await request("/?page=3&limit=10&featured=true");
    await request("/?limit=50&offset=5");
    await request("/");
    const tooBig = await request("/?limit=51");
    assert.equal(tooBig.status, 400);
    assert.deepEqual(await tooBig.json(), { errors: ["Límite: máximo 50."] });
  });

  const filters = listNews.mock.calls.map((call) => call.arguments[0]);
  assert.deepEqual(filters, [
    { featured: true, limit: 10, offset: 20 },
    { limit: 30, offset: 5 },
    { limit: 20, offset: 0 },
  ]);
});

test("POST /api/news valida, pasa req.user.userId y devuelve el aviso", async (t) => {
  t.mock.method(console, "log", () => {});
  const createNews = t.mock.method(service, "createNews", async () => ({
    data: { id: NEWS_ID, slug: "jornada-2" },
    notice: "El slug «jornada» estaba ocupado; se guardó como «jornada-2».",
    status: 201,
  }));

  await withServer(async (request) => {
    const invalid = await request("", { method: "POST", role: "admin", body: { title: "" } });
    assert.equal(invalid.status, 400);
    assert.ok((await invalid.json()).errors.includes("Título: es obligatorio."));

    const res = await request("", {
      method: "POST",
      role: "admin",
      body: { title: "Jornada", summary: "Resumen", body: "<p>Hola</p>", categoryId: "2", slug: "jornada" },
    });
    assert.equal(res.status, 201);
    assert.deepEqual(await res.json(), {
      data: { id: NEWS_ID, slug: "jornada-2" },
      notice: "El slug «jornada» estaba ocupado; se guardó como «jornada-2».",
    });
  });

  assert.equal(createNews.mock.callCount(), 1);
  const [input, userId] = createNews.mock.calls[0].arguments;
  assert.equal(userId, USER_ID);
  assert.equal(input.categoryId, 2);
});

test("PATCH pasa el id y el usuario; DELETE responde 204 sin cuerpo", async (t) => {
  t.mock.method(console, "log", () => {});
  const editNews = t.mock.method(service, "editNews", async () => ({ data: { id: NEWS_ID }, status: 200 }));
  t.mock.method(service, "removeNews", async () => ({ status: 204 }));

  await withServer(async (request) => {
    const patched = await request(`/${NEWS_ID}`, { method: "PATCH", role: "admin", body: { title: "Nuevo" } });
    assert.equal(patched.status, 200);
    assert.deepEqual(await patched.json(), { data: { id: NEWS_ID } });

    const deleted = await request(`/${NEWS_ID}`, { method: "DELETE", role: "admin" });
    assert.equal(deleted.status, 204);
    assert.equal(await deleted.text(), "");
  });

  assert.deepEqual(editNews.mock.calls[0].arguments.slice(0, 3), [NEWS_ID, { title: "Nuevo" }, USER_ID]);
});

test("la documentación incluye las rutas de noticias", async () => {
  const server = app.listen(0);
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/docs.json`);
    const { paths } = await res.json();
    assert.ok(paths["/api/news"].get && paths["/api/news"].post);
    assert.ok(paths["/api/news/{slug}"].get);
    assert.ok(paths["/api/news/{id}"].patch && paths["/api/news/{id}"].delete);
    assert.ok(paths["/api/news/admin"].get);
    assert.ok(paths["/api/news/admin/{id}"].get);
    assert.ok(paths["/api/news/admin/slug-check"].get);
    assert.ok(paths["/api/news/categories"].get);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
