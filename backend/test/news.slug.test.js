const test = require("node:test");
const assert = require("node:assert/strict");
const { slugify, toSlug, pickFreeSlug, slugRoot } = require("../src/modules/news/news.slug");

test("slugify quita tildes, ñ y símbolos", () => {
  assert.equal(slugify("Jornada de Vacunación en Petare"), "jornada-de-vacunacion-en-petare");
  assert.equal(slugify("Niños y señales 🚨 ¡Atención!"), "ninos-y-senales-atencion");
  assert.equal(slugify("  --Hola--  "), "hola");
});

test("slugify usa 'noticia' si no quedan letras ni números", () => {
  assert.equal(slugify("🚨 ¿¡!? 🚨"), "noticia");
  assert.equal(slugify(""), "noticia");
});

test("slugify corta a 80 caracteres sin dejar un guion al final", () => {
  const slug = slugify(`${"a".repeat(79)} bcd`);
  assert.equal(slug, "a".repeat(79));
  assert.ok(slugify("palabra ".repeat(30)).length <= 80);
  assert.ok(!slugify("palabra ".repeat(30)).endsWith("-"));
});

test("pickFreeSlug usa el menor sufijo libre", () => {
  assert.equal(pickFreeSlug("jornada", []), "jornada");
  assert.equal(pickFreeSlug("jornada", ["jornada"]), "jornada-2");
  assert.equal(pickFreeSlug("jornada", ["jornada", "jornada-2", "jornada-4"]), "jornada-3");
});

test("pickFreeSlug no confunde un año con un sufijo", () => {
  assert.equal(pickFreeSlug("elecciones", ["elecciones-2024"]), "elecciones");
  assert.equal(pickFreeSlug("elecciones", ["elecciones", "elecciones-2024"]), "elecciones-2");
});

test("pickFreeSlug nunca devuelve una palabra reservada", () => {
  assert.equal(pickFreeSlug("admin", []), "admin-2");
  assert.equal(pickFreeSlug("categories", []), "categories-2");
});

test("toSlug respeta un slug válido y convierte lo demás", () => {
  assert.equal(toSlug("covid-19"), "covid-19");
  assert.equal(toSlug("Jornada de vacunación"), "jornada-de-vacunacion");
  assert.equal(toSlug("admin"), "admin");
});

test("slugRoot quita los sufijos numéricos", () => {
  assert.equal(slugRoot("jornada"), "jornada");
  assert.equal(slugRoot("jornada-2"), "jornada");
  assert.equal(slugRoot("jornada-2-3"), "jornada");
  assert.equal(slugRoot("2024"), "2024");
});
