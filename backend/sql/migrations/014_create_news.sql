-- Migración: crear news_categories, news y news_images
-- Fecha: 2026-12-12
--
-- Motivo: guardar las noticias y sus imágenes para mostrarlas en la portada
-- (NOT-01). La categoría va en su propia tabla porque el cliente espera
-- { id, slug, name }.
--
-- Los estados "programada" y "vencida" no se guardan: se calculan comparando
-- published_at y expires_at con now().
--
-- Aditiva: no toca filas ni tablas existentes. Se aplica completa o nada:
--   psql -v ON_ERROR_STOP=1 "$DATABASE_URL" -f backend/sql/migrations/014_create_news.sql

BEGIN;

-- ---------------------------------------------------------------------------
-- Categorías
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS news_categories (
  id SERIAL PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  position INT NOT NULL DEFAULT 0,       -- orden de los chips
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO news_categories (slug, name, position) VALUES
  ('alertas', 'Alertas', 1),
  ('jornadas', 'Jornadas', 2),
  ('aliados', 'Aliados', 3),
  ('historias', 'Historias', 4)
ON CONFLICT (slug) DO NOTHING;

-- ---------------------------------------------------------------------------
-- Noticias
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS news (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  body TEXT NOT NULL,                    -- HTML saneado por el backend
  category_id INT NOT NULL REFERENCES news_categories(id),
  author_name TEXT,
  cover_image_url TEXT,
  cover_image_alt TEXT,
  cover_caption TEXT,
  is_featured BOOLEAN NOT NULL DEFAULT false,
  is_alert BOOLEAN NOT NULL DEFAULT false, -- franja superior de la portada
  status TEXT NOT NULL DEFAULT 'draft',  -- draft | published
  published_at TIMESTAMPTZ,              -- futura = programada
  expires_at TIMESTAMPTZ,                -- pasada = vencida
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- Galería
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS news_images (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  news_id UUID NOT NULL REFERENCES news(id) ON DELETE CASCADE,
  storage_key TEXT,                      -- clave en R2
  url TEXT NOT NULL,
  alt_text TEXT NOT NULL,
  caption TEXT,
  position INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- Restricciones
-- ---------------------------------------------------------------------------

DO $$
BEGIN
  -- Slug válido para una URL: minúsculas, números y guiones simples.
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'news_categories_slug_check'
  ) THEN
    ALTER TABLE news_categories
      ADD CONSTRAINT news_categories_slug_check
      CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'news_slug_check'
  ) THEN
    ALTER TABLE news
      ADD CONSTRAINT news_slug_check
      CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'news_status_check'
  ) THEN
    ALTER TABLE news
      ADD CONSTRAINT news_status_check
      CHECK (status IN ('draft', 'published'));
  END IF;

  -- Una noticia publicada necesita fecha de publicación.
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'news_published_at_check'
  ) THEN
    ALTER TABLE news
      ADD CONSTRAINT news_published_at_check
      CHECK (status <> 'published' OR published_at IS NOT NULL);
  END IF;

  -- El vencimiento va después de la publicación.
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'news_dates_check'
  ) THEN
    ALTER TABLE news
      ADD CONSTRAINT news_dates_check
      CHECK (expires_at IS NULL OR published_at IS NULL OR expires_at > published_at);
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- Índices
-- ---------------------------------------------------------------------------

CREATE INDEX IF NOT EXISTS news_status_published_at_idx
  ON news (status, published_at DESC);

CREATE INDEX IF NOT EXISTS news_category_id_published_at_idx
  ON news (category_id, published_at DESC);

CREATE INDEX IF NOT EXISTS news_images_news_id_position_idx
  ON news_images (news_id, position);

-- ---------------------------------------------------------------------------
-- updated_at
-- ---------------------------------------------------------------------------

DROP TRIGGER IF EXISTS trg_news_categories_updated_at ON news_categories;
CREATE TRIGGER trg_news_categories_updated_at
  BEFORE UPDATE ON news_categories
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_news_updated_at ON news;
CREATE TRIGGER trg_news_updated_at
  BEFORE UPDATE ON news
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------------------------------------------------------------------------
-- RLS sin políticas: la clave anónima de Supabase no ve estas tablas.
-- El backend se conecta como postgres y no se ve afectado.
-- ---------------------------------------------------------------------------

ALTER TABLE news_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE news ENABLE ROW LEVEL SECURITY;
ALTER TABLE news_images ENABLE ROW LEVEL SECURITY;

COMMIT;
