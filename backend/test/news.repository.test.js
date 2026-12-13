const test = require("node:test");
const assert = require("node:assert/strict");
const db = require("../src/db");
const repository = require("../src/modules/news/news.repository");

const LIVE_PARTS = [
  "n.status = 'published'",
  "n.published_at <= now()",
  "n.expires_at IS NULL OR n.expires_at > now()",
];

/**
 * Reemplaza db.query durante el callback y guarda cada consulta.
 * @param {(text: string, params: Array) => Object} respond
 * @param {(queries: Array<{ text: string, params: Array }>) => Promise<void>} callback
 */
async function withMockedQuery(respond, callback) {
  const originalQuery = db.query;
  const queries = [];
  db.query = async (text, params) => {
    queries.push({ text, params });
    return respond(text, params);
  };
  try {
    await callback(queries);
  } finally {
    db.query = originalQuery;
  }
}

/** Respuesta de un listado: filas para datos, total para el conteo. */
function listResponse(text) {
  return text.includes("COUNT(*)::int AS total")
    ? { rows: [{ total: 7 }] }
    : { rows: [] };
}

/** Cliente de transacción falso que guarda cada consulta. */
function createClient(respond = () => ({ rows: [], rowCount: 0 })) {
  const queries = [];
  return {
    queries,
    query: async (text, params) => {
      queries.push({ text, params });
      return respond(text, params);
    },
  };
}

test("listPublished filtra solo vigentes, sin body, y pasa filtros y paginación como parámetros", async () => {
  await withMockedQuery(listResponse, async (queries) => {
    const result = await repository.listPublished({
      category: "jornadas",
      featured: true,
      alert: false,
      limit: 5,
      offset: 10,
    });

    assert.equal(queries.length, 2);
    const [data, count] = queries;

    for (const part of LIVE_PARTS) {
      assert.ok(data.text.includes(part), `Falta en datos: ${part}`);
      assert.ok(count.text.includes(part), `Falta en conteo: ${part}`);
    }
    assert.ok(!/n\.body\b/.test(data.text), "El listado no debe traer body");
    assert.ok(data.text.includes("ORDER BY n.published_at DESC, n.id DESC"));

    assert.deepEqual(data.params, ["jornadas", true, false, 5, 10]);
    assert.deepEqual(count.params, ["jornadas", true, false]);
    assert.deepEqual(result, { news: [], total: 7, limit: 5, offset: 10 });
  });
});

test("listPublished usa limit 20 y offset 0 por defecto", async () => {
  await withMockedQuery(listResponse, async (queries) => {
    const result = await repository.listPublished();

    assert.deepEqual(queries[0].params, [20, 0]);
    assert.deepEqual(queries[1].params, []);
    assert.equal(result.limit, 20);
    assert.equal(result.offset, 0);
  });
});

test("listAdmin aplica la condición de cada estado y calcula effectiveStatus", async () => {
  const expected = {
    draft: "n.status = 'draft'",
    published: "n.expires_at IS NULL OR n.expires_at > now()",
    scheduled: "n.published_at > now())",
    expired: "n.expires_at <= now())",
  };

  for (const [status, condition] of Object.entries(expected)) {
    await withMockedQuery(listResponse, async (queries) => {
      await repository.listAdmin({ status });

      const [data, count] = queries;
      const where = data.text.slice(data.text.indexOf("WHERE"));
      assert.ok(where.includes(condition), `Falta la condición de ${status}`);
      assert.ok(count.text.includes(condition));
      assert.ok(data.text.includes('AS "effectiveStatus"'));
      assert.ok(data.text.includes("ORDER BY n.created_at DESC, n.id DESC"));
    });
  }
});

test("listAdmin sin estado no filtra por vigencia", async () => {
  await withMockedQuery(listResponse, async (queries) => {
    await repository.listAdmin({});
    assert.ok(!queries[0].text.includes("WHERE"));
    assert.ok(!queries[1].text.includes("WHERE"));
  });
});

test("listAdmin rechaza un estado desconocido", async () => {
  await withMockedQuery(listResponse, async (queries) => {
    await assert.rejects(() => repository.listAdmin({ status: "archived" }));
    assert.equal(queries.length, 0);
  });
});

test("listAdmin escapa %, _ y \\ en la búsqueda", async () => {
  await withMockedQuery(listResponse, async (queries) => {
    await repository.listAdmin({ search: "50%_off\\", limit: 10, offset: 0 });

    const [data, count] = queries;
    assert.ok(data.text.includes("n.title ILIKE $1 ESCAPE '\\'"));
    assert.deepEqual(data.params, ["%50\\%\\_off\\\\%", 10, 0]);
    assert.deepEqual(count.params, ["%50\\%\\_off\\\\%"]);
  });
});

test("updateNews solo incluye las columnas enviadas", async () => {
  const client = createClient(() => ({ rows: [], rowCount: 1 }));

  const updated = await repository.updateNews(client, "news-id", {
    title: "Nuevo título",
    isAlert: true,
    expiresAt: null,
    body: undefined,
  });

  assert.equal(updated, 1);
  assert.equal(client.queries.length, 1);
  const { text, params } = client.queries[0];
  assert.ok(text.includes("title = $1"));
  assert.ok(text.includes("is_alert = $2"));
  assert.ok(text.includes("expires_at = $3"));
  assert.ok(text.includes("WHERE id = $4"));
  assert.ok(!text.includes("body"));
  assert.deepEqual(params, ["Nuevo título", true, null, "news-id"]);
});

test("updateNews sin cambios no ejecuta nada", async () => {
  const client = createClient();

  const updated = await repository.updateNews(client, "news-id", { unknown: "x" });

  assert.equal(updated, 0);
  assert.equal(client.queries.length, 0);
});

test("replaceImages inserta la galería en un solo INSERT y devuelve las claves quitadas", async () => {
  const client = createClient((text) =>
    text.includes("DELETE")
      ? {
          rows: [
            { storageKey: "news/a.webp" },
            { storageKey: "news/b.webp" },
            { storageKey: null },
          ],
        }
      : { rows: [] },
  );

  const removed = await repository.replaceImages(client, "news-id", [
    { storageKey: "news/a.webp", url: "https://cdn/a.webp", altText: "A", position: 0 },
    { storageKey: "news/c.webp", url: "https://cdn/c.webp", altText: "C", caption: "Pie", position: 1 },
  ]);

  assert.deepEqual(removed, ["news/b.webp"]);

  const inserts = client.queries.filter((q) => q.text.includes("INSERT"));
  assert.equal(inserts.length, 1);
  assert.ok(inserts[0].text.includes("unnest"));
  assert.deepEqual(inserts[0].params, [
    "news-id",
    ["news/a.webp", "news/c.webp"],
    ["https://cdn/a.webp", "https://cdn/c.webp"],
    ["A", "C"],
    [null, "Pie"],
    [0, 1],
  ]);
});

test("replaceImages con galería vacía solo borra", async () => {
  const client = createClient((text) =>
    text.includes("DELETE") ? { rows: [{ storageKey: "news/a.webp" }] } : { rows: [] },
  );

  const removed = await repository.replaceImages(client, "news-id", []);

  assert.deepEqual(removed, ["news/a.webp"]);
  assert.equal(client.queries.length, 1);
});

test("deleteNews devuelve galería, portada y contenido, o null si no existía", async () => {
  const deleted = {
    storageKeys: ["news/a.webp"],
    coverImageUrl: "https://cdn/news/portada.webp",
    body: "<p>Cuerpo</p>",
  };

  await withMockedQuery(
    () => ({ rows: [deleted] }),
    async (queries) => {
      assert.deepEqual(await repository.deleteNews("news-id"), deleted);
      assert.ok(queries[0].text.includes("RETURNING cover_image_url, body"));
      assert.deepEqual(queries[0].params, ["news-id"]);
    },
  );

  await withMockedQuery(
    () => ({ rows: [] }),
    async () => {
      assert.equal(await repository.deleteNews("missing-id"), null);
    },
  );
});

test("findTakenSlugs puede excluir la noticia que se edita y usar la transacción", async () => {
  const client = createClient(() => ({ rows: [{ slug: "jornada" }] }));

  const taken = await repository.findTakenSlugs("jornada", { excludeId: "news-id", client });

  assert.deepEqual(taken, ["jornada"]);
  assert.ok(client.queries[0].text.includes("AND id <> $2"));
  assert.deepEqual(client.queries[0].params, ["jornada", "news-id"]);
});

test("lockSlug toma un bloqueo de transacción sobre la raíz", async () => {
  const client = createClient();

  await repository.lockSlug(client, "jornada");

  assert.ok(client.queries[0].text.includes("pg_advisory_xact_lock"));
  assert.deepEqual(client.queries[0].params, ["jornada"]);
});

test("findStorageKeysInUse busca en galería, portada y contenido; sin claves no consulta", async () => {
  await withMockedQuery(
    () => ({ rows: [{ key: "news/a.webp" }] }),
    async (queries) => {
      assert.deepEqual(await repository.findStorageKeysInUse([]), []);
      assert.equal(queries.length, 0);

      assert.deepEqual(await repository.findStorageKeysInUse(["news/a.webp", "news/b.webp"]), ["news/a.webp"]);
      const { text, params } = queries[0];
      assert.ok(text.includes("news_images"));
      assert.ok(text.includes("cover_image_url"));
      assert.ok(text.includes("n.body"));
      assert.deepEqual(params, [["news/a.webp", "news/b.webp"]]);
    },
  );
});

test("currentTime da la hora de la base, al milisegundo, dentro de la transacción o fuera", async () => {
  const now = new Date("2026-12-13T12:00:00.123Z");
  const client = createClient(() => ({ rows: [{ now }] }));

  assert.equal(await repository.currentTime(client), now);
  assert.ok(client.queries[0].text.includes("date_trunc('milliseconds', now())"));

  await withMockedQuery(
    () => ({ rows: [{ now }] }),
    async (queries) => {
      assert.equal(await repository.currentTime(), now);
      assert.equal(queries.length, 1);
    },
  );
});
