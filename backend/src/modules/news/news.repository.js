/**
 * Repositorio — consultas SQL para noticias, categorías y galería.
 */
const db = require("../../db");

const DEFAULT_LIMIT = 20;

// ---------------------------------------------------------------------------
// Fragmentos SQL
// ---------------------------------------------------------------------------

// Vigente: publicada, con fecha alcanzada y sin vencer.
const LIVE_CONDITION = `(n.status = 'published'
  AND n.published_at <= now()
  AND (n.expires_at IS NULL OR n.expires_at > now()))`;

// Estado que ve el panel, calculado con la hora de la base.
const EFFECTIVE_STATUS = `CASE
    WHEN n.status = 'draft' THEN 'draft'
    WHEN n.published_at > now() THEN 'scheduled'
    WHEN n.expires_at <= now() THEN 'expired'
    ELSE 'published'
  END`;

// Filtro de estado del panel. Las condiciones no se superponen.
const ADMIN_STATUS_CONDITIONS = {
  draft: "n.status = 'draft'",
  published: LIVE_CONDITION,
  scheduled: "(n.status = 'published' AND n.published_at > now())",
  expired: "(n.status = 'published' AND n.expires_at <= now())",
};

// Columnas de listado: sin body ni galería.
const SUMMARY_COLUMNS = `
  n.id,
  n.slug,
  n.title,
  n.summary,
  json_build_object('id', c.id, 'slug', c.slug, 'name', c.name) AS category,
  n.author_name AS "authorName",
  n.cover_image_url AS "coverImageUrl",
  n.cover_image_alt AS "coverImageAlt",
  n.cover_caption AS "coverCaption",
  n.is_featured AS "isFeatured",
  n.is_alert AS "isAlert",
  n.status,
  n.published_at AS "publishedAt",
  n.expires_at AS "expiresAt",
  n.created_at AS "createdAt",
  n.updated_at AS "updatedAt"
`;

const IMAGES_COLUMN = `
  COALESCE(
    (SELECT json_agg(json_build_object(
        'id', i.id,
        'newsId', i.news_id,
        'storageKey', i.storage_key,
        'url', i.url,
        'altText', i.alt_text,
        'caption', i.caption,
        'position', i.position
      ) ORDER BY i.position, i.created_at)
     FROM news_images i
     WHERE i.news_id = n.id),
    '[]'::json
  ) AS images
`;

const NEWS_FROM = `
  FROM news n
  JOIN news_categories c ON c.id = n.category_id
`;

/** Campo del servicio → columna de news. */
const NEWS_COLUMN_MAP = {
  slug: "slug",
  title: "title",
  summary: "summary",
  body: "body",
  categoryId: "category_id",
  authorName: "author_name",
  coverImageUrl: "cover_image_url",
  coverImageAlt: "cover_image_alt",
  coverCaption: "cover_caption",
  isFeatured: "is_featured",
  isAlert: "is_alert",
  status: "status",
  publishedAt: "published_at",
  expiresAt: "expires_at",
  updatedBy: "updated_by",
};

// createdBy solo se escribe al crear.
const INSERT_COLUMN_MAP = { ...NEWS_COLUMN_MAP, createdBy: "created_by" };

/**
 * Escapa los comodines de LIKE para buscar el texto tal cual.
 * @param {string} value
 * @returns {string}
 */
function escapeLike(value) {
  return value.replace(/[\\%_]/g, (char) => `\\${char}`);
}

// ---------------------------------------------------------------------------
// Listados
// ---------------------------------------------------------------------------

/**
 * Filtros comunes del listado público y del panel.
 * @param {Object} filters
 * @param {string[]} conditions — se modifica
 * @param {Array} params — se modifica
 */
function addCommonFilters(filters, conditions, params) {
  if (filters.category) {
    params.push(filters.category);
    conditions.push(`c.slug = $${params.length}`);
  }

  if (filters.featured !== undefined) {
    params.push(filters.featured);
    conditions.push(`n.is_featured = $${params.length}`);
  }

  if (filters.alert !== undefined) {
    params.push(filters.alert);
    conditions.push(`n.is_alert = $${params.length}`);
  }
}

/**
 * Ejecuta datos y conteo en paralelo.
 * @param {Object} options
 * @param {string} options.columns
 * @param {string[]} options.conditions
 * @param {Array} options.params
 * @param {string} options.orderBy
 * @param {Object} filters
 * @returns {Promise<{ news: Object[], total: number, limit: number, offset: number }>}
 */
async function runPaginatedList({ columns, conditions, params, orderBy }, filters) {
  const limit = filters.limit ?? DEFAULT_LIMIT;
  const offset = filters.offset ?? 0;
  const whereClause = conditions.length > 0
    ? `WHERE ${conditions.join(" AND ")}`
    : "";

  const dataQuery = `
    SELECT ${columns}
    ${NEWS_FROM}
    ${whereClause}
    ORDER BY ${orderBy}
    LIMIT $${params.length + 1} OFFSET $${params.length + 2}
  `;

  const countQuery = `
    SELECT COUNT(*)::int AS total
    ${NEWS_FROM}
    ${whereClause}
  `;

  const [dataResult, countResult] = await Promise.all([
    db.query(dataQuery, [...params, limit, offset]),
    db.query(countQuery, params),
  ]);

  return {
    news: dataResult.rows,
    total: countResult.rows[0]?.total || 0,
    limit,
    offset,
  };
}

/**
 * Noticias vigentes para la portada.
 * @param {Object} [filters]
 * @param {string} [filters.category] — slug de la categoría
 * @param {boolean} [filters.featured]
 * @param {boolean} [filters.alert]
 * @param {number} [filters.limit]
 * @param {number} [filters.offset]
 */
async function listPublished(filters = {}) {
  const conditions = [LIVE_CONDITION];
  const params = [];
  addCommonFilters(filters, conditions, params);

  return runPaginatedList(
    {
      columns: SUMMARY_COLUMNS,
      conditions,
      params,
      orderBy: "n.published_at DESC, n.id DESC",
    },
    filters,
  );
}

/**
 * Todas las noticias para el panel, con su estado calculado.
 * @param {Object} [filters]
 * @param {"draft"|"published"|"scheduled"|"expired"} [filters.status]
 * @param {string} [filters.search] — busca en el título
 * @param {string} [filters.category]
 * @param {boolean} [filters.featured]
 * @param {boolean} [filters.alert]
 * @param {number} [filters.limit]
 * @param {number} [filters.offset]
 */
async function listAdmin(filters = {}) {
  const conditions = [];
  const params = [];

  if (filters.status) {
    const condition = ADMIN_STATUS_CONDITIONS[filters.status];
    if (!condition) throw new Error(`Unknown news status: ${filters.status}`);
    conditions.push(condition);
  }

  if (filters.search) {
    params.push(`%${escapeLike(filters.search)}%`);
    conditions.push(`n.title ILIKE $${params.length} ESCAPE '\\'`);
  }

  addCommonFilters(filters, conditions, params);

  // Por fecha de creación: publicar no mueve la fila de página.
  return runPaginatedList(
    {
      columns: `${SUMMARY_COLUMNS}, ${EFFECTIVE_STATUS} AS "effectiveStatus"`,
      conditions,
      params,
      orderBy: "n.created_at DESC, n.id DESC",
    },
    filters,
  );
}

// ---------------------------------------------------------------------------
// Detalle
// ---------------------------------------------------------------------------

/**
 * Noticia vigente con su galería.
 * @param {string} slug
 * @returns {Promise<Object|null>}
 */
async function findPublishedBySlug(slug) {
  const result = await db.query(
    `SELECT ${SUMMARY_COLUMNS}, n.body, ${IMAGES_COLUMN}
     ${NEWS_FROM}
     WHERE n.slug = $1 AND ${LIVE_CONDITION}`,
    [slug],
  );
  return result.rows[0] || null;
}

/**
 * Noticia en cualquier estado, con galería y estado calculado.
 * @param {string} id
 * @param {import("pg").PoolClient} [client] — para leer dentro de una transacción
 * @returns {Promise<Object|null>}
 */
async function findById(id, client) {
  const result = await (client || db).query(
    `SELECT ${SUMMARY_COLUMNS}, n.body, ${IMAGES_COLUMN},
            ${EFFECTIVE_STATUS} AS "effectiveStatus"
     ${NEWS_FROM}
     WHERE n.id = $1`,
    [id],
  );
  return result.rows[0] || null;
}

/**
 * Bloquea la noticia hasta el fin de la transacción, para editar sin choques.
 * No trae la galería.
 * @param {import("pg").PoolClient} client
 * @param {string} id
 * @returns {Promise<Object|null>}
 */
async function lockById(client, id) {
  const result = await client.query(
    `SELECT ${SUMMARY_COLUMNS}, n.body
     ${NEWS_FROM}
     WHERE n.id = $1
     FOR UPDATE OF n`,
    [id],
  );
  return result.rows[0] || null;
}

// ---------------------------------------------------------------------------
// Categorías y slugs
// ---------------------------------------------------------------------------

/**
 * Categorías activas en el orden de los chips.
 * @returns {Promise<Array<{ id: number, slug: string, name: string }>>}
 */
async function listActiveCategories() {
  const result = await db.query(
    `SELECT id, slug, name
     FROM news_categories
     WHERE is_active
     ORDER BY position, id`,
  );
  return result.rows;
}

/**
 * @param {number} id
 * @param {import("pg").PoolClient} [client] — para leer dentro de una transacción
 * @returns {Promise<{ id: number, slug: string, name: string, isActive: boolean }|null>}
 */
async function findCategoryById(id, client) {
  const result = await (client || db).query(
    `SELECT id, slug, name, is_active AS "isActive"
     FROM news_categories
     WHERE id = $1`,
    [id],
  );
  return result.rows[0] || null;
}

/**
 * Slugs ocupados iguales a `base` o a `base-N`.
 * @param {string} base
 * @param {{ excludeId?: string, client?: import("pg").PoolClient }} [options] — excludeId: la noticia que se edita
 * @returns {Promise<string[]>}
 */
async function findTakenSlugs(base, { excludeId, client } = {}) {
  const params = [base];
  let excludeCondition = "";
  if (excludeId) {
    params.push(excludeId);
    excludeCondition = "AND id <> $2";
  }

  const result = await (client || db).query(
    `SELECT slug
     FROM news
     WHERE (slug = $1
        OR (starts_with(slug, $1 || '-')
            AND substr(slug, length($1) + 2) ~ '^[0-9]+$'))
       ${excludeCondition}`,
    params,
  );
  return result.rows.map((row) => row.slug);
}

/**
 * Pone en fila los guardados con la misma raíz de slug hasta el fin de la transacción.
 * @param {import("pg").PoolClient} client
 * @param {string} root — "jornada" para "jornada" y "jornada-2"
 */
async function lockSlug(client, root) {
  await client.query(
    "SELECT pg_advisory_xact_lock(hashtext('news_slug'), hashtext($1))",
    [root],
  );
}

/**
 * Las claves que alguna noticia aún usa (galería, portada o contenido).
 * @param {string[]} keys
 * @returns {Promise<string[]>}
 */
async function findStorageKeysInUse(keys) {
  if (keys.length === 0) return [];

  const result = await db.query(
    `SELECT k.key
     FROM unnest($1::text[]) AS k(key)
     WHERE EXISTS (SELECT 1 FROM news_images i WHERE i.storage_key = k.key)
        OR EXISTS (
          SELECT 1 FROM news n
          WHERE strpos(n.cover_image_url, k.key) > 0
             OR strpos(n.body, k.key) > 0
        )`,
    [keys],
  );
  return result.rows.map((row) => row.key);
}

/**
 * Hora de la base. En una transacción es la de su inicio, la misma de now().
 * @param {import("pg").PoolClient} [client]
 * @returns {Promise<Date>}
 */
async function currentTime(client) {
  // Al milisegundo, como guarda JavaScript: así nunca queda después de now().
  const result = await (client || db).query("SELECT date_trunc('milliseconds', now()) AS now");
  return result.rows[0].now;
}

// ---------------------------------------------------------------------------
// Escritura (dentro de una transacción)
// ---------------------------------------------------------------------------

/**
 * Inserta la noticia y la devuelve con el formato de findById.
 * @param {import("pg").PoolClient} client
 * @param {Object} data — campos de INSERT_COLUMN_MAP
 * @returns {Promise<Object>}
 */
async function insertNews(client, data) {
  const columns = [];
  const params = [];

  for (const [field, column] of Object.entries(INSERT_COLUMN_MAP)) {
    if (data[field] === undefined) continue;
    columns.push(column);
    params.push(data[field]);
  }

  const placeholders = params.map((_, i) => `$${i + 1}`).join(", ");
  const result = await client.query(
    `INSERT INTO news (${columns.join(", ")})
     VALUES (${placeholders})
     RETURNING id`,
    params,
  );

  return findById(result.rows[0].id, client);
}

/**
 * Actualiza solo los campos enviados. Sin cambios no ejecuta nada.
 * @param {import("pg").PoolClient} client
 * @param {string} id
 * @param {Object} changes — subconjunto de NEWS_COLUMN_MAP
 * @returns {Promise<number>} — filas afectadas
 */
async function updateNews(client, id, changes) {
  const setClauses = [];
  const params = [];

  for (const [field, column] of Object.entries(NEWS_COLUMN_MAP)) {
    if (changes[field] === undefined) continue;
    params.push(changes[field]);
    setClauses.push(`${column} = $${params.length}`);
  }

  if (setClauses.length === 0) return 0;

  params.push(id);
  const result = await client.query(
    `UPDATE news
     SET ${setClauses.join(", ")}
     WHERE id = $${params.length}`,
    params,
  );
  return result.rowCount || 0;
}

/**
 * Reemplaza la galería completa con un solo INSERT.
 * @param {import("pg").PoolClient} client
 * @param {string} newsId
 * @param {Array<{ storageKey?: string|null, url: string, altText: string, caption?: string|null, position: number }>} images
 * @returns {Promise<string[]>} — claves de R2 que ya no usa la noticia
 */
async function replaceImages(client, newsId, images) {
  const removed = await client.query(
    `DELETE FROM news_images
     WHERE news_id = $1
     RETURNING storage_key AS "storageKey"`,
    [newsId],
  );

  if (images.length > 0) {
    await client.query(
      `INSERT INTO news_images (news_id, storage_key, url, alt_text, caption, position)
       SELECT $1::uuid, *
       FROM unnest($2::text[], $3::text[], $4::text[], $5::text[], $6::int[])`,
      [
        newsId,
        images.map((image) => image.storageKey ?? null),
        images.map((image) => image.url),
        images.map((image) => image.altText),
        images.map((image) => image.caption ?? null),
        images.map((image) => image.position),
      ],
    );
  }

  const kept = new Set(images.map((image) => image.storageKey));
  return removed.rows
    .map((row) => row.storageKey)
    .filter((key) => key && !kept.has(key));
}

/**
 * Elimina la noticia; la galería se borra en cascada.
 * Devuelve lo necesario para borrar sus imágenes de R2.
 * @param {string} id
 * @returns {Promise<{ storageKeys: string[], coverImageUrl: string|null, body: string }|null>} — null si no existía
 */
async function deleteNews(id) {
  // Los CTE ven la galería antes del borrado en cascada.
  const result = await db.query(
    `WITH keys AS (
       SELECT storage_key FROM news_images
       WHERE news_id = $1 AND storage_key IS NOT NULL
     ), deleted AS (
       DELETE FROM news WHERE id = $1 RETURNING cover_image_url, body
     )
     SELECT
       COALESCE((SELECT array_agg(storage_key) FROM keys), '{}') AS "storageKeys",
       d.cover_image_url AS "coverImageUrl",
       d.body
     FROM deleted d`,
    [id],
  );

  return result.rows[0] || null;
}

/**
 * Se reexporta para poder reemplazar el repositorio completo en los tests del servicio.
 * @template T
 * @param {(client: import("pg").PoolClient) => Promise<T>} callback
 * @returns {Promise<T>}
 */
function withTransaction(callback) {
  return db.withTransaction(callback);
}

module.exports = {
  listPublished,
  listAdmin,
  findPublishedBySlug,
  findById,
  lockById,
  listActiveCategories,
  findCategoryById,
  findTakenSlugs,
  lockSlug,
  findStorageKeysInUse,
  currentTime,
  insertNews,
  updateNews,
  replaceImages,
  deleteNews,
  withTransaction,
};
