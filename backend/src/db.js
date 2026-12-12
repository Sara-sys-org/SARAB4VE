const { Pool } = require("pg");
const { databaseUrl } = require("./config");

const pool = databaseUrl
  ? new Pool({
      connectionString: databaseUrl,
    })
  : null;

/**
 * Ejecuta una consulta usando el pool compartido.
 * @param {string} text
 * @param {Array} [params]
 * @returns {Promise<import("pg").QueryResult>}
 */
function query(text, params) {
  if (!pool) {
    throw new Error("DATABASE_URL is required");
  }

  return pool.query(text, params);
}

/**
 * Obtiene un cliente del pool para ejecutar transacciones.
 * El llamador es responsable de liberarlo con client.release().
 * @returns {Promise<import("pg").PoolClient>}
 */
async function getClient() {
  if (!pool) {
    throw new Error("DATABASE_URL is required");
  }
  return pool.connect();
}

/**
 * Ejecuta el callback en una transacción: COMMIT si termina bien,
 * ROLLBACK si lanza error. Siempre libera el cliente.
 * @template T
 * @param {(client: import("pg").PoolClient) => Promise<T>} callback
 * @returns {Promise<T>}
 */
async function withTransaction(callback) {
  const client = await getClient();
  try {
    await client.query("BEGIN");
    const result = await callback(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

module.exports = {
  query,
  getClient,
  withTransaction,
  close: () => pool.end(),
};
