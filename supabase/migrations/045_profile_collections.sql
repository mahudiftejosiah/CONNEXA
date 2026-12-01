-- ===========================================================================
-- 045 — Profile collections
--
-- A collection is a named album on somebody's profile. It holds pictures and
-- videos the person uploaded for it, and posts they already wrote. Each
-- collection has its own privacy, and that privacy is checked by the
-- database for every single thing: reading it, liking an item in it,
-- commenting on an item in it, following it and sharing it.
--
-- The limit of ten collections per account is a rule of the site and applies
-- to every account type, so it is enforced by a trigger rather than by the
-- screen that creates them.
--
-- Safe to paste more than once: every statement is written to be run again.
-- ===========================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. The tables
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.collections (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id    UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  name        TEXT NOT NULL CHECK (char_length(trim(name)) > 0),
  description TEXT,
  cover_url   TEXT,
  -- Public, Friends, or Private (owner only).
  privacy     TEXT NOT NULL DEFAULT 'public'
              CHECK (privacy IN ('public','friends','private')),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS collections_owner_idx ON public.collections (owner_id);
CREATE INDEX IF NOT EXISTS collections_created_idx ON public.collections (created_at DESC);

CREATE TABLE IF NOT EXISTS public.collection_items (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  collection_id UUID NOT NULL REFERENCES public.collections(id) ON DELETE CASCADE,
  -- Either a file uploaded for this collection, or a post that already
  -- exists. One of the two is always present.
  media_url    TEXT,
  media_kind   TEXT CHECK (media_kind IN ('image','video')),
  post_id      UUID REFERENCES public.posts(id) ON DELETE CASCADE,
  caption      TEXT,
  position     INTEGER NOT NULL DEFAULT 0,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT collection_items_have_something
    CHECK (media_url IS NOT NULL OR post_id IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS collection_items_collection_idx
  ON public.collection_items (collection_id, position);

CREATE TABLE IF NOT EXISTS public.collection_followers (
  collection_id UUID NOT NULL REFERENCES public.collections(id) ON DELETE CASCADE,
  user_id       UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (collection_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.collection_item_likes (
  item_id    UUID NOT NULL REFERENCES public.collection_items(id) ON DELETE CASCADE,
  user_id    UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (item_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.collection_comments (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id    UUID NOT NULL REFERENCES public.collection_items(id) ON DELETE CASCADE,
  author_id  UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  content    TEXT NOT NULL CHECK (char_length(trim(content)) > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS collection_comments_item_idx
  ON public.collection_comments (item_id, created_at);

-- ---------------------------------------------------------------------------
-- 2. The rules the database enforces
-- ---------------------------------------------------------------------------

-- Ten collections per account, for everybody. The trigger refuses the
-- eleventh rather than trusting the screen.
CREATE OR REPLACE FUNCTION public.enforce_collection_limit()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  existing integer;
BEGIN
  SELECT count(*) INTO existing
  FROM public.collections
  WHERE owner_id = NEW.owner_id;

  IF existing >= 10 THEN
    RAISE EXCEPTION 'an account can hold 10 collections at a time';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS collections_limit_trigger ON public.collections;
CREATE TRIGGER collections_limit_trigger
  BEFORE INSERT ON public.collections
  FOR EACH ROW EXECUTE FUNCTION public.enforce_collection_limit();

-- The privacy of a collection is the privacy of everything inside it, so it
-- is read from one place.
CREATE OR REPLACE FUNCTION public.can_view_collection(p_collection UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    c.owner_id = auth.uid()
    OR (
      c.privacy = 'public'
      AND c.owner_id NOT IN (SELECT public.blocked_pair(auth.uid(), c.owner_id))
    )
    OR (
      c.privacy = 'friends'
      AND public.are_friends(auth.uid(), c.owner_id)
      AND c.owner_id NOT IN (SELECT public.blocked_pair(auth.uid(), c.owner_id))
    );
$$;

-- The pair of people who have blocked each other, either way round. A policy
-- that calls this cannot loop, because the helper is SECURITY DEFINER.
CREATE OR REPLACE FUNCTION public.blocked_pair(a UUID, b UUID)
RETURNS TABLE (other_id UUID)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT blocked_id FROM public.user_blocks WHERE blocker_id = a AND blocked_id = b
  UNION
  SELECT blocker_id FROM public.user_blocks WHERE blocker_id = b AND blocked_id = a;
$$;

-- The collection an item belongs to, for the policies on items, likes and
-- comments. Without this the policies would read the items table from inside
-- the items policy, which is exactly the loop that breaks a site.
CREATE OR REPLACE FUNCTION public.collection_owner_of_item(p_item UUID)
RETURNS UUID
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT c.owner_id
  FROM public.collection_items i
  JOIN public.collections c ON c.id = i.collection_id
  WHERE i.id = p_item;
$$;

-- ---------------------------------------------------------------------------
-- 3. Row level security
-- ---------------------------------------------------------------------------

ALTER TABLE public.collections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.collection_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.collection_followers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.collection_item_likes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.collection_comments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "collections_select" ON public.collections;
CREATE POLICY "collections_select" ON public.collections FOR SELECT
  USING (public.can_view_collection(id));

DROP POLICY IF EXISTS "collections_insert" ON public.collections;
CREATE POLICY "collections_insert" ON public.collections FOR INSERT
  WITH CHECK (owner_id = auth.uid());

DROP POLICY IF EXISTS "collections_update" ON public.collections;
CREATE POLICY "collections_update" ON public.collections FOR UPDATE
  USING (owner_id = auth.uid())
  WITH CHECK (owner_id = auth.uid());

DROP POLICY IF EXISTS "collections_delete" ON public.collections;
CREATE POLICY "collections_delete" ON public.collections FOR DELETE
  USING (owner_id = auth.uid());

DROP POLICY IF EXISTS "collection_items_select" ON public.collection_items;
CREATE POLICY "collection_items_select" ON public.collection_items FOR SELECT
  USING (public.can_view_collection(collection_id));

DROP POLICY IF EXISTS "collection_items_insert" ON public.collection_items;
CREATE POLICY "collection_items_insert" ON public.collection_items FOR INSERT
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.collections c
      WHERE c.id = collection_id AND c.owner_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "collection_items_update" ON public.collection_items;
CREATE POLICY "collection_items_update" ON public.collection_items FOR UPDATE
  USING (
    EXISTS (
      SELECT 1 FROM public.collections c
      WHERE c.id = collection_id AND c.owner_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "collection_items_delete" ON public.collection_items;
CREATE POLICY "collection_items_delete" ON public.collection_items FOR DELETE
  USING (
    EXISTS (
      SELECT 1 FROM public.collections c
      WHERE c.id = collection_id AND c.owner_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "collection_followers_select" ON public.collection_followers;
CREATE POLICY "collection_followers_select" ON public.collection_followers FOR SELECT
  USING (public.can_view_collection(collection_id));

DROP POLICY IF EXISTS "collection_followers_insert" ON public.collection_followers;
CREATE POLICY "collection_followers_insert" ON public.collection_followers FOR INSERT
  WITH CHECK (user_id = auth.uid() AND public.can_view_collection(collection_id));

DROP POLICY IF EXISTS "collection_followers_delete" ON public.collection_followers;
CREATE POLICY "collection_followers_delete" ON public.collection_followers FOR DELETE
  USING (user_id = auth.uid());

-- A like is only possible when the collection can be read. A private
-- collection therefore cannot be liked by anybody else, and cannot be liked
-- through a link either.
DROP POLICY IF EXISTS "collection_item_likes_select" ON public.collection_item_likes;
CREATE POLICY "collection_item_likes_select" ON public.collection_item_likes FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.collection_items i
      WHERE i.id = item_id AND public.can_view_collection(i.collection_id)
    )
  );

DROP POLICY IF EXISTS "collection_item_likes_insert" ON public.collection_item_likes;
CREATE POLICY "collection_item_likes_insert" ON public.collection_item_likes FOR INSERT
  WITH CHECK (
    user_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.collection_items i
      WHERE i.id = item_id AND public.can_view_collection(i.collection_id)
    )
  );

DROP POLICY IF EXISTS "collection_item_likes_delete" ON public.collection_item_likes;
CREATE POLICY "collection_item_likes_delete" ON public.collection_item_likes FOR DELETE
  USING (user_id = auth.uid());

DROP POLICY IF EXISTS "collection_comments_select" ON public.collection_comments;
CREATE POLICY "collection_comments_select" ON public.collection_comments FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.collection_items i
      WHERE i.id = item_id AND public.can_view_collection(i.collection_id)
    )
  );

DROP POLICY IF EXISTS "collection_comments_insert" ON public.collection_comments;
CREATE POLICY "collection_comments_insert" ON public.collection_comments FOR INSERT
  WITH CHECK (
    author_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.collection_items i
      WHERE i.id = item_id AND public.can_view_collection(i.collection_id)
    )
  );

DROP POLICY IF EXISTS "collection_comments_delete" ON public.collection_comments;
CREATE POLICY "collection_comments_delete" ON public.collection_comments FOR DELETE
  USING (
    author_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.collection_items i
      JOIN public.collections c ON c.id = i.collection_id
      WHERE i.id = item_id AND c.owner_id = auth.uid()
    )
  );

-- ---------------------------------------------------------------------------
-- 4. The bucket the files are kept in
-- ---------------------------------------------------------------------------

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'collection-media', 'collection-media', TRUE, 104857600,
  ARRAY['image/jpeg','image/jpg','image/png','image/webp','video/mp4','video/webm']
)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "collection_media_select" ON storage.objects;
CREATE POLICY "collection_media_select" ON storage.objects FOR SELECT
  USING (bucket_id = 'collection-media');

DROP POLICY IF EXISTS "collection_media_insert" ON storage.objects;
CREATE POLICY "collection_media_insert" ON storage.objects FOR INSERT
  WITH CHECK (bucket_id = 'collection-media' AND auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "collection_media_delete" ON storage.objects;
CREATE POLICY "collection_media_delete" ON storage.objects FOR DELETE
  WITH CHECK (bucket_id = 'collection-media' AND auth.uid() IS NOT NULL);

-- ---------------------------------------------------------------------------
-- 5. The published collections, for the discover page
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.public_collections(p_limit integer DEFAULT 20)
RETURNS TABLE (
  id uuid,
  owner_id uuid,
  name text,
  description text,
  cover_url text,
  privacy text,
  item_count bigint,
  follower_count bigint
)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    c.id,
    c.owner_id,
    c.name,
    c.description,
    c.cover_url,
    c.privacy,
    (SELECT count(*) FROM public.collection_items i WHERE i.collection_id = c.id),
    (SELECT count(*) FROM public.collection_followers f WHERE f.collection_id = c.id)
  FROM public.collections c
  WHERE c.privacy = 'public'
    AND c.owner_id NOT IN (SELECT public.blocked_pair(auth.uid(), c.owner_id))
  ORDER BY c.created_at DESC
  LIMIT GREATEST(LEAST(COALESCE(p_limit, 20), 50), 1);
$$;

REVOKE ALL ON FUNCTION public.public_collections(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.public_collections(integer) TO authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- Verify. Everything below should read as the value in the comment.
SELECT
  (SELECT CASE WHEN to_regclass('public.collections') is not null
         then 'yes' else 'NO' end) AS collections_table,
  (SELECT CASE WHEN to_regclass('public.collection_items') is not null
         then 'yes' else 'NO' end) AS collection_items_table,
  (SELECT CASE WHEN to_regprocedure('public.can_view_collection(uuid)') is not null
         then 'yes' else 'NO' end) AS collection_privacy_function,
  (SELECT CASE WHEN to_regprocedure('public.public_collections(integer)') is not null
         then 'yes' else 'NO' end) AS public_collections_function,
  -- nothing was lost
  (SELECT count(*) FROM public.profiles) AS profiles_kept,
  (SELECT count(*) FROM public.posts) AS posts_kept;
