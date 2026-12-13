const test = require("node:test");
const assert = require("node:assert/strict");
const { sanitizeNewsBody } = require("../src/modules/news/news.sanitize");

test("conserva el formato que ofrece el editor", () => {
  const html =
    "<h2>Jornada</h2><p><strong>Fuerte</strong> y <em>suave</em></p>" +
    "<ul><li>uno</li></ul><ol><li>dos</li></ol><blockquote>cita</blockquote>" +
    '<figure><img src="https://cdn.example/news/a.webp" alt="Voluntarios" /><figcaption>Pie</figcaption></figure>';

  assert.equal(sanitizeNewsBody(html), html);
});

test("quita scripts, estilos y atributos peligrosos", () => {
  const html =
    '<p onclick="robar()" style="color:red" class="x" id="y">Hola</p>' +
    "<script>alert(1)</script><style>p{}</style>" +
    '<img src="https://cdn.example/a.webp" onerror="robar()" alt="a" />';

  assert.equal(
    sanitizeNewsBody(html),
    '<p>Hola</p><img src="https://cdn.example/a.webp" alt="a" />',
  );
});

test("elimina enlaces javascript:, data: y sin protocolo", () => {
  const html =
    '<a href="javascript:alert(1)">a</a>' +
    '<a href="data:text/html,hola">b</a>' +
    '<a href="//evil.example">c</a>';

  const clean = sanitizeNewsBody(html);
  assert.ok(!clean.includes("href"), clean);
  assert.ok(clean.includes(">a<") && clean.includes(">b<") && clean.includes(">c<"));
});

test("los enlaces llevan rel fijo y target solo _blank", () => {
  assert.equal(
    sanitizeNewsBody('<a href="https://ok.example" target="_self" rel="opener">x</a>'),
    '<a href="https://ok.example" rel="noopener noreferrer">x</a>',
  );
  assert.equal(
    sanitizeNewsBody('<a href="tel:+584121234567" target="_blank">Llamar</a>'),
    '<a href="tel:+584121234567" rel="noopener noreferrer" target="_blank">Llamar</a>',
  );
  assert.ok(sanitizeNewsBody('<a href="mailto:ayuda@example.org">x</a>').includes("mailto:"));
});

test("las imágenes solo aceptan https", () => {
  assert.equal(sanitizeNewsBody('<img src="http://cdn.example/a.webp" alt="a" />'), '<img alt="a" />');
  assert.equal(sanitizeNewsBody('<img src="data:image/png;base64,AAAA" alt="a" />'), '<img alt="a" />');
});

test("solo permite iframes de reproductores de YouTube y Vimeo", () => {
  const youtube = sanitizeNewsBody(
    '<iframe src="https://www.youtube.com/embed/abc" allow="camera; microphone" allowfullscreen title="Video"></iframe>',
  );
  assert.ok(youtube.includes('src="https://www.youtube.com/embed/abc"'));
  assert.ok(youtube.includes('referrerpolicy="strict-origin-when-cross-origin"'));
  assert.ok(!youtube.includes("allow="), "No debe conservar el atributo allow");

  assert.ok(sanitizeNewsBody('<iframe src="https://player.vimeo.com/video/123"></iframe>').includes("vimeo"));

  for (const src of [
    "https://www.youtube.com/watch?v=abc",
    "https://evil.example/embed/abc",
    "http://www.youtube.com/embed/abc",
    "//www.youtube.com/embed/abc",
  ]) {
    assert.equal(sanitizeNewsBody(`<iframe src="${src}"></iframe>`), "", src);
  }
});

test("el texto se mantiene escapado y sanear dos veces da lo mismo", () => {
  const samples = [
    "<p>Tom &amp; Jerry &lt;3</p>",
    '<a href="tel:+58123" target="_blank">t</a><a href="javascript:x">y</a>',
    '<iframe src="https://www.youtube.com/embed/abc" allowfullscreen></iframe>',
    '<div><p onclick="x">a</p><img src="https://cdn.example/a.webp" alt="b" class="c" /></div>',
  ];

  for (const html of samples) {
    const once = sanitizeNewsBody(html);
    assert.equal(sanitizeNewsBody(once), once, html);
  }
  assert.equal(sanitizeNewsBody("<p>Tom &amp; Jerry &lt;3</p>"), "<p>Tom &amp; Jerry &lt;3</p>");
});
