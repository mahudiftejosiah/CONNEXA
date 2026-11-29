-- 043: verified public pages, a ranked cursor-paged feed, and the settings
--     columns the redesigned settings page needs.
--
-- Paste into Supabase → SQL Editor → Run. Safe to run more than once.
--
-- What this adds, and why:
--
-- 1. SETTINGS COLUMNS. The redesigned settings page needs somewhere to keep the
--    audience and accessibility choices. Every column is added with a default,
--    so no existing row changes meaning and no existing value is touched.
--
-- 2. PUBLIC PAGES. A page is a voice that is not a person: a newsroom, a club,
--    a public figure. Page posts live in the EXISTING `posts` table through a
--    new nullable `page_id`, so comments, reactions, shares, the feed and the
--    notification system all keep working exactly as they do for people.
--    Nothing existing is copied, moved or deleted.
--
-- 3. THE RANKED FEED. feed_posts() ranks and pages the feed inside the
--    database with a stable cursor, so scrolling never repeats a post and
--    never skips one, even while new posts arrive.
--
-- 4. REALTIME. `posts` was never added to the supabase_realtime publication,
--    which is exactly why a new post could only appear after a full refresh.
--    It is added now, together with the new page tables.
--
-- 5. THE SOURCE LINK FOR EMBEDDED VIDEOS. reel_embeds gains a `source_url`
--    so the reels player can point at the real original video instead of
--    guessing one.
--
-- Nothing here deletes a user, a post, a message, a story or a friendship.

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Settings columns
-- ---------------------------------------------------------------------------

-- Who is allowed to reach this person and find them.
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS phone TEXT;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS who_can_message TEXT NOT NULL DEFAULT 'everyone'
  CHECK (who_can_message IN ('everyone','friends','only_me'));

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS who_can_follow TEXT NOT NULL DEFAULT 'everyone'
  CHECK (who_can_follow IN ('everyone','friends','nobody'));

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS story_audience TEXT NOT NULL DEFAULT 'public'
  CHECK (story_audience IN ('public','friends'));

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS followers_visibility TEXT NOT NULL DEFAULT 'public'
  CHECK (followers_visibility IN ('public','friends','only_me'));

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS search_visibility TEXT NOT NULL DEFAULT 'public'
  CHECK (search_visibility IN ('public','friends','nobody'));

-- What this person wants to hear about, and how the site should look for them.
ALTER TABLE public.user_preferences
  ADD COLUMN IF NOT EXISTS notify_push BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE public.user_preferences
  ADD COLUMN IF NOT EXISTS notify_follows BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE public.user_preferences
  ADD COLUMN IF NOT EXISTS notify_pages BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE public.user_preferences
  ADD COLUMN IF NOT EXISTS reduce_motion BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE public.user_preferences
  ADD COLUMN IF NOT EXISTS high_contrast BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE public.user_preferences
  ADD COLUMN IF NOT EXISTS density TEXT NOT NULL DEFAULT 'comfortable'
  CHECK (density IN ('comfortable','compact'));

ALTER TABLE public.user_preferences
  ADD COLUMN IF NOT EXISTS language TEXT NOT NULL DEFAULT 'en';

ALTER TABLE public.user_preferences
  ADD COLUMN IF NOT EXISTS region TEXT NOT NULL DEFAULT 'NG';

-- ---------------------------------------------------------------------------
-- 2. Public pages
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.pages (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name           text NOT NULL,
  username       text NOT NULL,
  description    text,
  bio            text,
  avatar_url     text,
  cover_url      text,
  category       text NOT NULL DEFAULT 'community',
  website        text,
  location       text,
  contact_email  text,
  -- is_official is reserved for pages CONNEXA genuinely runs with a partner.
  -- A verified page that is not official says so on the page itself.
  is_verified    boolean NOT NULL DEFAULT false,
  is_official    boolean NOT NULL DEFAULT false,
  is_suspended   boolean NOT NULL DEFAULT false,
  is_featured    boolean NOT NULL DEFAULT false,
  follower_count integer NOT NULL DEFAULT 0,
  post_count     integer NOT NULL DEFAULT 0,
  created_by     uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at     timestamptz NOT NULL DEFAULT NOW(),
  updated_at     timestamptz NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS pages_username_uniq ON public.pages (username);
CREATE INDEX IF NOT EXISTS pages_featured_idx ON public.pages (is_featured) WHERE is_featured;
CREATE INDEX IF NOT EXISTS pages_category_idx ON public.pages (category);

CREATE TABLE IF NOT EXISTS public.page_followers (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  page_id    uuid NOT NULL REFERENCES public.pages(id) ON DELETE CASCADE,
  user_id    uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS page_followers_uniq ON public.page_followers (page_id, user_id);
CREATE INDEX IF NOT EXISTS page_followers_user_idx ON public.page_followers (user_id);

ALTER TABLE public.pages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.page_followers ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "pages_select" ON public.pages;
CREATE POLICY "pages_select" ON public.pages FOR SELECT USING (
  is_suspended = FALSE OR public.is_admin()
);

DROP POLICY IF EXISTS "pages_insert" ON public.pages;
CREATE POLICY "pages_insert" ON public.pages FOR INSERT WITH CHECK (
  public.is_admin() OR auth.uid() = created_by
);

DROP POLICY IF EXISTS "pages_update" ON public.pages;
CREATE POLICY "pages_update" ON public.pages FOR UPDATE USING (
  public.is_admin() OR auth.uid() = created_by
) WITH CHECK (
  public.is_admin() OR auth.uid() = created_by
);

DROP POLICY IF EXISTS "pages_delete" ON public.pages;
CREATE POLICY "pages_delete" ON public.pages FOR DELETE USING (public.is_admin());

DROP POLICY IF EXISTS "page_followers_select" ON public.page_followers;
CREATE POLICY "page_followers_select" ON public.page_followers FOR SELECT USING (true);

DROP POLICY IF EXISTS "page_followers_insert" ON public.page_followers;
CREATE POLICY "page_followers_insert" ON public.page_followers FOR INSERT WITH CHECK (
  auth.uid() = user_id
  AND EXISTS (SELECT 1 FROM public.pages p WHERE p.id = page_id AND p.is_suspended = FALSE)
);

DROP POLICY IF EXISTS "page_followers_delete" ON public.page_followers;
CREATE POLICY "page_followers_delete" ON public.page_followers FOR DELETE USING (
  auth.uid() = user_id
);

-- The four switches that decide how a page is presented are the site
-- administrator's alone. A page's own creator may edit everything else.
-- The trigger puts the old values back rather than raising, so a page
-- creator's ordinary edit never fails because of a field they cannot touch.
CREATE OR REPLACE FUNCTION public.pages_guard_privileges()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR public.is_admin() THEN
    RETURN NEW;
  END IF;

  NEW.is_verified  := OLD.is_verified;
  NEW.is_official  := OLD.is_official;
  NEW.is_suspended := OLD.is_suspended;
  NEW.is_featured  := OLD.is_featured;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS pages_guard_privileges ON public.pages;
CREATE TRIGGER pages_guard_privileges
  BEFORE UPDATE ON public.pages
  FOR EACH ROW EXECUTE FUNCTION public.pages_guard_privileges();

-- The follower number on the page is a count, kept correct by the database
-- rather than by whatever the browser happened to send.
CREATE OR REPLACE FUNCTION public.page_followers_count()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    UPDATE public.pages SET follower_count = follower_count + 1 WHERE id = NEW.page_id;
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    UPDATE public.pages SET follower_count = GREATEST(0, follower_count - 1) WHERE id = OLD.page_id;
    RETURN OLD;
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS page_followers_count ON public.page_followers;
CREATE TRIGGER page_followers_count
  AFTER INSERT OR DELETE ON public.page_followers
  FOR EACH ROW EXECUTE FUNCTION public.page_followers_count();

-- ---------------------------------------------------------------------------
-- 3. Page posts live in the existing posts table
-- ---------------------------------------------------------------------------

-- A page post is still a post: same comments, same reactions, same sharing.
-- The page it belongs to is named by page_id; a post without a page is
-- exactly what it was before.
ALTER TABLE public.posts
  ADD COLUMN IF NOT EXISTS page_id uuid REFERENCES public.pages(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS posts_page_id_idx ON public.posts (page_id) WHERE page_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.page_posts_count()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.page_id IS NOT NULL THEN
      UPDATE public.pages SET post_count = post_count + 1 WHERE id = NEW.page_id;
    END IF;
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    IF OLD.page_id IS NOT NULL THEN
      UPDATE public.pages SET post_count = GREATEST(0, post_count - 1) WHERE id = OLD.page_id;
    END IF;
    RETURN OLD;
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS page_posts_count ON public.posts;
CREATE TRIGGER page_posts_count
  AFTER INSERT OR DELETE ON public.posts
  FOR EACH ROW EXECUTE FUNCTION public.page_posts_count();

-- The same visibility rules as before, plus one: a post that belongs to a
-- suspended page is not shown to ordinary readers. The rules themselves are
-- unchanged - this is the previous policy with that one condition added.
DROP POLICY IF EXISTS "posts_select" ON public.posts;
CREATE POLICY "posts_select" ON public.posts FOR SELECT USING (
  public.is_admin()
  OR author_id = auth.uid()
  OR (
    (
      visibility = 'public'
      OR (visibility = 'friends' AND public.are_friends(auth.uid(), author_id))
    )
    AND NOT public.is_blocked(auth.uid(), author_id)
    AND (
      page_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.pages pg
        WHERE pg.id = posts.page_id
          AND (pg.is_suspended = FALSE OR public.is_admin())
      )
    )
  )
  OR (
    group_id IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM public.group_memberships gm
      WHERE gm.group_id = posts.group_id AND gm.user_id = auth.uid()
    )
  )
);

-- ---------------------------------------------------------------------------
-- 4. The ranked feed
-- ---------------------------------------------------------------------------

-- One page of the home feed.
--
-- The cursor is (rank_score, created_at, id). The score is computed against
-- p_now, the moment the reader started scrolling, so the score of a given
-- post is the same on every page of the same scroll. Without that fixed
-- clock the ranking would shift underneath the reader between two requests
-- and a post could be shown twice or not at all.
--
-- The ranking keeps recent posts visible: the recency term alone is worth up
-- to 8 points and decays slowly, so a fresh post from a stranger still
-- reaches the reader, while a popular post from a close friend or a
-- followed page outranks it.
CREATE OR REPLACE FUNCTION public.feed_posts(
  p_user         uuid DEFAULT NULL,
  p_limit        integer DEFAULT 20,
  p_cursor_score double precision DEFAULT NULL,
  p_cursor_at    timestamptz DEFAULT NULL,
  p_cursor_id    uuid DEFAULT NULL,
  p_now          timestamptz DEFAULT NULL
)
RETURNS TABLE (
  id             uuid,
  author_id      uuid,
  content        text,
  visibility     text,
  group_id       uuid,
  page_id        uuid,
  is_shared      boolean,
  shared_post_id uuid,
  reaction_count integer,
  comment_count  integer,
  share_count    integer,
  created_at     timestamptz,
  updated_at     timestamptz,
  rank_score     double precision
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH viewer AS (
    SELECT COALESCE(p_user, auth.uid()) AS uid,
           COALESCE(p_now, NOW()) AS ts
  ),
  scored AS (
    SELECT po.id, po.author_id, po.content, po.visibility, po.group_id, po.page_id,
           po.is_shared, po.shared_post_id, po.reaction_count, po.comment_count,
           po.share_count, po.created_at, po.updated_at,
           (
               CASE WHEN po.author_id = v.uid THEN 6.0 ELSE 0.0 END
             + CASE WHEN public.are_friends(v.uid, po.author_id) THEN 4.0 ELSE 0.0 END
             + CASE WHEN EXISTS (
                     SELECT 1 FROM public.followers f
                     WHERE f.follower_id = v.uid AND f.following_id = po.author_id
                   ) THEN 3.0 ELSE 0.0 END
             + CASE WHEN po.page_id IS NOT NULL AND EXISTS (
                     SELECT 1 FROM public.page_followers pf
                     WHERE pf.page_id = po.page_id AND pf.user_id = v.uid
                   ) THEN 5.0 ELSE 0.0 END
             + LEAST(6.0::double precision,
                     ln(1.0::double precision
                        + (po.reaction_count + po.comment_count + po.share_count)::double precision)
                       * 1.6::double precision)
             + GREATEST(0.0::double precision,
                     (8.0::double precision
                      - EXTRACT(EPOCH FROM (v.ts - po.created_at)) / 7200.0::numeric)::double precision)
           )::double precision AS rank_score
    FROM public.posts po, viewer v
    WHERE (
            po.author_id = v.uid
         OR (po.visibility = 'public' AND NOT public.is_blocked(v.uid, po.author_id))
         OR (po.visibility = 'friends'
              AND public.are_friends(v.uid, po.author_id)
              AND NOT public.is_blocked(v.uid, po.author_id))
         OR (po.group_id IS NOT NULL AND EXISTS (
               SELECT 1 FROM public.group_memberships gm
               WHERE gm.group_id = po.group_id AND gm.user_id = v.uid))
          )
      AND (
            po.page_id IS NULL
         OR EXISTS (
               SELECT 1 FROM public.pages pg
               WHERE pg.id = po.page_id
                 AND (pg.is_suspended = FALSE OR public.is_admin()))
          )
  )
  SELECT s.id, s.author_id, s.content, s.visibility, s.group_id, s.page_id,
         s.is_shared, s.shared_post_id, s.reaction_count, s.comment_count,
         s.share_count, s.created_at, s.updated_at, s.rank_score
  FROM scored s
  WHERE p_cursor_at IS NULL
     OR p_cursor_id IS NULL
     OR p_cursor_score IS NULL
     OR (s.rank_score, s.created_at, s.id) < (p_cursor_score, p_cursor_at, p_cursor_id)
  ORDER BY s.rank_score DESC, s.created_at DESC, s.id DESC
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 20), 1), 50);
$$;

REVOKE ALL ON FUNCTION public.feed_posts(uuid, integer, double precision, timestamptz, uuid, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.feed_posts(uuid, integer, double precision, timestamptz, uuid, timestamptz) TO authenticated;

-- ---------------------------------------------------------------------------
-- 5. Notifications when a followed page posts
-- ---------------------------------------------------------------------------

-- The page's own handle travels with the notification so the notice can take
-- the reader straight to the page.
ALTER TABLE public.notifications
  ADD COLUMN IF NOT EXISTS page_username TEXT;

CREATE OR REPLACE FUNCTION public.notify_page_followers()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  page_name text;
  page_username text;
BEGIN
  IF NEW.page_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT p.name, p.username INTO page_name, page_username
  FROM public.pages p WHERE p.id = NEW.page_id;
  IF page_name IS NULL THEN
    RETURN NEW;
  END IF;

  INSERT INTO public.notifications (user_id, actor_id, type, entity_id, entity_type, message, page_username)
  SELECT pf.user_id,
         NEW.author_id,
         'page_post',
         NEW.id,
         'post',
         page_name || ' posted: ' || LEFT(COALESCE(NEW.content, 'A new post'), 80),
         page_username
  FROM public.page_followers pf
  WHERE pf.user_id <> NEW.author_id;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS notify_page_followers ON public.posts;
CREATE TRIGGER notify_page_followers
  AFTER INSERT ON public.posts
  FOR EACH ROW EXECUTE FUNCTION public.notify_page_followers();

-- ---------------------------------------------------------------------------
-- 6. The original source of an embedded video
-- ---------------------------------------------------------------------------

-- The reels player shows where a video came from. YouTube links can be built
-- from the video id; TikTok needs the creator's handle, which the app does
-- not store, so an administrator can record the real link here.
ALTER TABLE public.reel_embeds
  ADD COLUMN IF NOT EXISTS source_url TEXT;

-- ---------------------------------------------------------------------------
-- 7. Realtime
-- ---------------------------------------------------------------------------

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'posts'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.posts;
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'pages'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.pages;
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'page_followers'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.page_followers;
    END IF;
  END IF;
END $$;

-- UPDATE and DELETE events need the old row in the payload.
ALTER TABLE public.posts REPLICA IDENTITY FULL;
ALTER TABLE public.pages REPLICA IDENTITY FULL;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- Verify. Everything below should read as the value in the comment.
SELECT
  -- the new settings columns
  (SELECT count(*) FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'profiles'
      AND column_name IN ('phone','who_can_message','who_can_follow','story_audience',
                          'followers_visibility','search_visibility')) AS profiles_settings_columns,
  (SELECT count(*) FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'user_preferences'
      AND column_name IN ('notify_push','notify_follows','notify_pages','reduce_motion',
                          'high_contrast','density','language','region')) AS preference_columns,
  -- the page tables
  (SELECT CASE WHEN to_regclass('public.pages') IS NOT NULL THEN 'yes' ELSE 'NO' END) AS pages_table,
  (SELECT CASE WHEN to_regclass('public.page_followers') IS NOT NULL THEN 'yes' ELSE 'NO' END) AS page_followers_table,
  (SELECT count(*) FROM public.pages) AS pages_now,
  -- page posts live in the existing posts table
  (SELECT CASE WHEN EXISTS (
     SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'posts' AND column_name = 'page_id'
   ) THEN 'yes' ELSE 'NO' END) AS posts_page_id_column,
  -- the ranked feed
  (SELECT CASE WHEN to_regprocedure(
     'public.feed_posts(uuid,integer,double precision,timestamptz,uuid,timestamptz)'
   ) IS NOT NULL THEN 'yes' ELSE 'NO' END) AS feed_posts_rpc,
  -- realtime
  (SELECT CASE WHEN EXISTS (
     SELECT 1 FROM pg_publication_tables
     WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'posts'
   ) THEN 'yes' ELSE 'NO' END) AS posts_in_realtime,
  -- the video source link
  (SELECT CASE WHEN EXISTS (
     SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'reel_embeds' AND column_name = 'source_url'
   ) THEN 'yes' ELSE 'NO' END) AS reel_source_url_column,
  -- nothing was lost
  (SELECT count(*) FROM public.posts) AS posts_kept,
  (SELECT count(*) FROM public.profiles) AS profiles_kept;
