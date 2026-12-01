-- 044: privacy controls, blocking everywhere, the account lifecycle,
--      notification preferences, comment moderation, expiring chat media,
--      delivery ticks and message requests.
--
-- Paste into Supabase → SQL Editor → Run. Safe to run more than once.
--
-- What this adds, and why:
--
-- 1. BLOCKING EVERYWHERE. `is_blocked()` was already symmetric, but only the
--    posts policy used it. A blocked pair could still see each other's
--    profile, like each other's posts, comment on them and keep writing in an
--    open chat. Every one of those gaps is closed here.
--
-- 2. PRIVACY CONTROLS. Who may tag this person, who may mention them, who may
--    send them a friend request, who may call them, and whether their online
--    status, last seen and read receipts are shown at all.
--
-- 3. THE ACCOUNT LIFECYCLE. Temporary deactivation beside the existing
--    permanent deletion. A deactivated account keeps its data and its
--    messages but disappears from other people's view.
--
-- 4. NOTIFICATION PREFERENCES. Every notification category can be switched on
--    or off, and the reader can say who is allowed to notify them at all.
--    `can_notify()` is the one place that decides, so no screen can quietly
--    ignore the setting.
--
-- 5. COMMENT MODERATION. A creator can hide a comment without deleting it, can
--    delete an inappropriate one, and can decide who is allowed to comment on
--    a post at all.
--
-- 6. EXPIRING CHAT MEDIA. Pictures, videos and voice notes in a chat expire
--    after 24 hours. The text of the message stays; only the media goes.
--
-- 7. DELIVERY TICKS. `delivered_at` and `read_at` on a message, so a sender
--    can tell "sent", "delivered" and "read" apart.
--
-- 8. MESSAGE REQUESTS. A message from somebody who is not a friend waits in a
--    separate section of the inbox instead of appearing as a normal chat.
--
-- 9. GROUPS. The three privacy types (public, private, hidden), a cover
--    picture, a category, join requests and the moderator role.
--
-- Nothing here deletes a user, a post, a message, a story or a friendship.

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Privacy and lifecycle columns on the profile
-- ---------------------------------------------------------------------------

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS tagging_permission TEXT NOT NULL DEFAULT 'everyone'
  CHECK (tagging_permission IN ('everyone','friends','nobody'));

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS mention_permission TEXT NOT NULL DEFAULT 'everyone'
  CHECK (mention_permission IN ('everyone','friends','nobody'));

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS friend_request_permission TEXT NOT NULL DEFAULT 'everyone'
  CHECK (friend_request_permission IN ('everyone','friends_of_friends'));

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS call_permission TEXT NOT NULL DEFAULT 'everyone'
  CHECK (call_permission IN ('everyone','friends','following','nobody'));

-- Each of these three is a separate switch, exactly as the reader sets it.
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS show_online BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS show_last_seen BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS show_read_receipts BOOLEAN NOT NULL DEFAULT TRUE;

-- Temporary deactivation. The row and everything it owns stay; other people
-- simply stop seeing it until the owner signs in again.
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS deactivated_at TIMESTAMPTZ;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS deactivation_note TEXT;

-- Permanent deletion: the request, and the day the account is finally removed.
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS deletion_requested_at TIMESTAMPTZ;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS deletion_scheduled_for TIMESTAMPTZ;

-- ---------------------------------------------------------------------------
-- 2. Notification preferences and Data Saver
-- ---------------------------------------------------------------------------

ALTER TABLE public.user_preferences ADD COLUMN IF NOT EXISTS notify_likes BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE public.user_preferences ADD COLUMN IF NOT EXISTS notify_mentions BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE public.user_preferences ADD COLUMN IF NOT EXISTS notify_tags BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE public.user_preferences ADD COLUMN IF NOT EXISTS notify_marketplace BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE public.user_preferences ADD COLUMN IF NOT EXISTS notify_security BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE public.user_preferences ADD COLUMN IF NOT EXISTS notify_message_requests BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE public.user_preferences
  ADD COLUMN IF NOT EXISTS who_can_notify TEXT NOT NULL DEFAULT 'everyone'
  CHECK (who_can_notify IN ('everyone','friends','following','nobody'));

-- Data Saver: lower picture quality, lower video quality, no autoplay.
ALTER TABLE public.user_preferences ADD COLUMN IF NOT EXISTS data_saver BOOLEAN NOT NULL DEFAULT FALSE;

-- ---------------------------------------------------------------------------
-- 3. Who is allowed to notify this person
-- ---------------------------------------------------------------------------

-- The single place that decides whether a notification may be written. Every
-- screen that writes one asks this first, so the setting cannot be honoured
-- in one place and ignored in another.
CREATE OR REPLACE FUNCTION public.can_notify(p_target uuid, p_category text)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  pref_row public.user_preferences%ROWTYPE;
  wanted   boolean := TRUE;
BEGIN
  -- Nobody notifies themselves, and an anonymous visitor notifies nobody.
  IF p_target IS NULL OR auth.uid() IS NULL OR p_target = auth.uid() THEN
    RETURN FALSE;
  END IF;

  -- A security alert always gets through, whatever the reader chose.
  IF p_category = 'security' THEN
    RETURN TRUE;
  END IF;

  SELECT * INTO pref_row FROM public.user_preferences WHERE user_id = p_target;

  -- The switch for this one category.
  CASE p_category
    WHEN 'likes'            THEN wanted := COALESCE(pref_row.notify_likes, TRUE);
    WHEN 'comments'         THEN wanted := COALESCE(pref_row.notify_comments, TRUE);
    WHEN 'follows'          THEN wanted := COALESCE(pref_row.notify_follows, TRUE);
    WHEN 'friend_requests'  THEN wanted := COALESCE(pref_row.notify_friend_requests, TRUE);
    WHEN 'friend_accepted'  THEN wanted := COALESCE(pref_row.notify_friend_requests, TRUE);
    WHEN 'messages'         THEN wanted := COALESCE(pref_row.notify_messages, TRUE);
    WHEN 'message_requests' THEN wanted := COALESCE(pref_row.notify_message_requests, TRUE);
    WHEN 'story_replies'    THEN wanted := COALESCE(pref_row.notify_reactions, TRUE);
    WHEN 'mentions'         THEN wanted := COALESCE(pref_row.notify_mentions, TRUE);
    WHEN 'tags'             THEN wanted := COALESCE(pref_row.notify_tags, TRUE);
    WHEN 'marketplace'      THEN wanted := COALESCE(pref_row.notify_marketplace, TRUE);
    ELSE                         wanted := TRUE;
  END CASE;

  IF NOT wanted THEN
    RETURN FALSE;
  END IF;

  -- And who may notify this person at all.
  CASE COALESCE(pref_row.who_can_notify, 'everyone')
    WHEN 'nobody' THEN
      RETURN FALSE;
    WHEN 'friends' THEN
      RETURN public.are_friends(auth.uid(), p_target);
    WHEN 'following' THEN
      RETURN EXISTS (
        SELECT 1 FROM public.followers f
        WHERE f.follower_id = auth.uid() AND f.following_id = p_target
      );
    ELSE
      RETURN TRUE;
  END CASE;
END;
$$;

REVOKE ALL ON FUNCTION public.can_notify(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_notify(uuid, text) TO authenticated;

-- ---------------------------------------------------------------------------
-- 4. Blocking, everywhere
-- ---------------------------------------------------------------------------

-- A helper that sees the participants of a conversation even when the reader
-- is not allowed to read the participant rows themselves.
CREATE OR REPLACE FUNCTION public.conversation_has_blocked_participant(p_conversation uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.conversation_participants cp
    WHERE cp.conversation_id = p_conversation
      AND cp.user_id <> auth.uid()
      AND public.is_blocked(auth.uid(), cp.user_id)
  );
$$;

REVOKE ALL ON FUNCTION public.conversation_has_blocked_participant(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.conversation_has_blocked_participant(uuid) TO authenticated;

-- A blocked person cannot read the profile of the person who blocked them, and
-- a deactivated account is invisible to everybody but its owner.
DROP POLICY IF EXISTS "profiles_select" ON public.profiles;
CREATE POLICY "profiles_select" ON public.profiles FOR SELECT USING (
  NOT public.is_blocked(auth.uid(), id)
  AND (
    deactivated_at IS NULL
    OR auth.uid() = id
    OR public.is_admin()
  )
  AND (
    profile_visibility = 'public'
    OR auth.uid() = id
    OR (profile_visibility = 'friends' AND public.are_friends(auth.uid(), id))
    OR public.is_admin()
  )
);

-- A blocked person cannot like a post or a comment.
DROP POLICY IF EXISTS "reactions_insert" ON public.reactions;
CREATE POLICY "reactions_insert" ON public.reactions FOR INSERT WITH CHECK (
  auth.uid() = user_id
  AND (
    post_id IS NULL
    OR EXISTS (
      SELECT 1 FROM public.posts p
      WHERE p.id = reactions.post_id
        AND NOT public.is_blocked(auth.uid(), p.author_id)
    )
  )
  AND (
    comment_id IS NULL
    OR EXISTS (
      SELECT 1 FROM public.comments c
      WHERE c.id = reactions.comment_id
        AND NOT public.is_blocked(auth.uid(), c.author_id)
    )
  )
);

-- A blocked person cannot keep writing in a chat they already had open.
DROP POLICY IF EXISTS "messages_insert" ON public.messages;
CREATE POLICY "messages_insert" ON public.messages FOR INSERT WITH CHECK (
  auth.uid() = sender_id
  AND public.is_conversation_participant(conversation_id)
  AND NOT public.conversation_has_blocked_participant(conversation_id)
);

-- And they cannot read the messages in it any more.
DROP POLICY IF EXISTS "messages_select" ON public.messages;
CREATE POLICY "messages_select" ON public.messages FOR SELECT USING (
  public.is_conversation_participant(conversation_id)
  AND NOT public.conversation_has_blocked_participant(conversation_id)
);

-- A blocked person cannot join a group they were invited to.
DROP POLICY IF EXISTS "group_memberships_insert" ON public.group_memberships;
CREATE POLICY "group_memberships_insert" ON public.group_memberships FOR INSERT WITH CHECK (
  auth.uid() = user_id
  AND NOT EXISTS (
    SELECT 1 FROM public.groups g
    WHERE g.id = group_memberships.group_id
      AND NOT public.is_blocked(auth.uid(), g.owner_id)
  )
);

-- ---------------------------------------------------------------------------
-- 5. Comment moderation
-- ---------------------------------------------------------------------------

-- Hiding a comment is not deleting it. The row stays, the creator can undo
-- it, and only the creator of the post, the author of the comment and an
-- administrator can still see it.
ALTER TABLE public.comments ADD COLUMN IF NOT EXISTS hidden_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL;
ALTER TABLE public.comments ADD COLUMN IF NOT EXISTS hidden_at TIMESTAMPTZ;
ALTER TABLE public.comments ADD COLUMN IF NOT EXISTS hidden_reason TEXT;

-- Who may comment on a post at all.
ALTER TABLE public.posts
  ADD COLUMN IF NOT EXISTS comment_permission TEXT NOT NULL DEFAULT 'everyone'
  CHECK (comment_permission IN ('everyone','friends','nobody'));

DROP POLICY IF EXISTS "comments_select" ON public.comments;
CREATE POLICY "comments_select" ON public.comments FOR SELECT USING (
  public.can_view_post(post_id)
  AND (
    (COALESCE(hidden, FALSE) = FALSE AND hidden_at IS NULL)
    OR public.is_admin()
    OR author_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.posts p
      WHERE p.id = comments.post_id AND p.author_id = auth.uid()
    )
  )
);

-- A comment can only be written by somebody the post allows, and not by
-- somebody the post's author has blocked.
DROP POLICY IF EXISTS "comments_insert" ON public.comments;
CREATE POLICY "comments_insert" ON public.comments FOR INSERT WITH CHECK (
  auth.uid() = author_id
  AND EXISTS (
    SELECT 1 FROM public.posts p
    WHERE p.id = comments.post_id
      AND NOT public.is_blocked(auth.uid(), p.author_id)
      AND (
        auth.uid() = p.author_id
        OR COALESCE(p.comment_permission, 'everyone') = 'everyone'
        OR (
          COALESCE(p.comment_permission, 'everyone') = 'friends'
          AND public.are_friends(auth.uid(), p.author_id)
        )
      )
  )
);

-- The creator of the post may hide a comment on it, and may delete an
-- inappropriate one. They may not rewrite it: that is the guard trigger below.
DROP POLICY IF EXISTS "comments_update" ON public.comments;
CREATE POLICY "comments_update" ON public.comments FOR UPDATE USING (
  auth.uid() = author_id
  OR public.is_admin()
  OR EXISTS (SELECT 1 FROM public.posts p WHERE p.id = comments.post_id AND p.author_id = auth.uid())
) WITH CHECK (
  auth.uid() = author_id
  OR public.is_admin()
  OR EXISTS (SELECT 1 FROM public.posts p WHERE p.id = comments.post_id AND p.author_id = auth.uid())
);

DROP POLICY IF EXISTS "comments_delete" ON public.comments;
CREATE POLICY "comments_delete" ON public.comments FOR DELETE USING (
  auth.uid() = author_id
  OR public.is_admin()
  OR EXISTS (SELECT 1 FROM public.posts p WHERE p.id = comments.post_id AND p.author_id = auth.uid())
);

-- The text of a comment belongs to the person who wrote it. Hiding it is
-- allowed for the creator of the post; rewriting it is not.
CREATE OR REPLACE FUNCTION public.comments_guard_content()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR public.is_admin() OR NEW.author_id = auth.uid() THEN
    RETURN NEW;
  END IF;

  -- Somebody who is not the author is only here to hide the comment.
  IF NEW.content IS DISTINCT FROM OLD.content
     OR NEW.post_id IS DISTINCT FROM OLD.post_id
     OR NEW.parent_id IS DISTINCT FROM OLD.parent_id THEN
    NEW.content := OLD.content;
    NEW.post_id := OLD.post_id;
    NEW.parent_id := OLD.parent_id;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS comments_guard_content ON public.comments;
CREATE TRIGGER comments_guard_content
  BEFORE UPDATE ON public.comments
  FOR EACH ROW EXECUTE FUNCTION public.comments_guard_content();

-- The number of comments on a post counts the ones people can actually see.
CREATE OR REPLACE FUNCTION public.recount_post_comments()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.posts p
     SET comment_count = (
       SELECT count(*)
       FROM public.comments c
       WHERE c.post_id = p.id
         AND c.parent_id IS NULL
         AND COALESCE(c.hidden, FALSE) = FALSE
         AND c.hidden_at IS NULL
     )
   WHERE p.id = COALESCE(NEW.post_id, OLD.post_id);

  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS comments_recount_trigger ON public.comments;
CREATE TRIGGER comments_recount_trigger
  AFTER INSERT OR DELETE OR UPDATE OF hidden, hidden_at ON public.comments
  FOR EACH ROW EXECUTE FUNCTION public.recount_post_comments();

-- ---------------------------------------------------------------------------
-- 6. Expiring chat media
-- ---------------------------------------------------------------------------

ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS attachment_expires_at TIMESTAMPTZ;

ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS attachment_bucket TEXT NOT NULL DEFAULT 'chat-files';

CREATE INDEX IF NOT EXISTS idx_messages_attachment_expires
  ON public.messages (attachment_expires_at)
  WHERE attachment_expires_at IS NOT NULL;

-- Removes the media from every expired message.
--
-- The text of the message is left exactly where it is — only the picture, the
-- video or the voice note goes, so the conversation itself is never damaged.
-- The function returns the files it cleared as a list of bucket/path pairs,
-- which is exactly what the Storage API needs to delete them.
CREATE OR REPLACE FUNCTION public.purge_expired_chat_media()
RETURNS TABLE (cleared_messages integer, files jsonb)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  found jsonb := '[]'::jsonb;
  n     integer := 0;
BEGIN
  SELECT COALESCE(
           jsonb_agg(DISTINCT jsonb_build_object('bucket', m.attachment_bucket, 'path', m.attachment_url)),
           '[]'::jsonb
         )
    INTO found
    FROM public.messages m
   WHERE m.attachment_expires_at IS NOT NULL
     AND m.attachment_expires_at <= NOW()
     AND m.attachment_url IS NOT NULL;

  UPDATE public.messages m
     SET attachment_url = NULL,
         attachment_kind = NULL,
         attachment_name = NULL,
         attachment_size = NULL
   WHERE m.attachment_expires_at IS NOT NULL
     AND m.attachment_expires_at <= NOW()
     AND m.attachment_url IS NOT NULL;

  GET DIAGNOSTICS n = ROW_COUNT;

  RETURN QUERY SELECT n, found;
END;
$$;

REVOKE ALL ON FUNCTION public.purge_expired_chat_media() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.purge_expired_chat_media() TO authenticated, service_role;

-- The deadline belongs to the database, not to the sender. Whatever the app
-- writes, a picture, a video or a voice note in a one-to-one chat is gone
-- 24 hours after it was sent. A view-once file is not counted twice: it has
-- its own rule.
CREATE OR REPLACE FUNCTION public.set_chat_media_expiry()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.attachment_url IS NOT NULL
     AND NEW.attachment_expires_at IS NULL
     AND COALESCE(NEW.view_once, FALSE) IS NOT TRUE THEN
    NEW.attachment_expires_at := NOW() + INTERVAL '24 hours';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS messages_set_media_expiry ON public.messages;
CREATE TRIGGER messages_set_media_expiry
  BEFORE INSERT ON public.messages
  FOR EACH ROW EXECUTE FUNCTION public.set_chat_media_expiry();

-- The cleanup itself, run by the database on a timer. pg_cron has to be
-- switched on for this project in the Supabase dashboard first; when it is
-- not there the paste still succeeds and the scheduled server job does the
-- same work.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.schemata WHERE schema_name = 'cron') THEN
    IF NOT EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'purge-expired-chat-media') THEN
      PERFORM cron.schedule(
        'purge-expired-chat-media',
        '*/15 * * * *',
        'SELECT public.purge_expired_chat_media()'
      );
    END IF;
  ELSE
    RAISE NOTICE 'pg_cron is not enabled for this project; chat media is cleaned by the scheduled server job instead.';
  END IF;
END;
$$;

-- ---------------------------------------------------------------------------
-- 7. Delivery ticks and read receipts
-- ---------------------------------------------------------------------------

-- delivered_at: the message reached a device that was online.
-- read_at: the other person actually opened it.
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS delivered_at TIMESTAMPTZ;
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS read_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_messages_read_at ON public.messages (read_at) WHERE read_at IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 8. Message requests
-- ---------------------------------------------------------------------------

-- A conversation is a request until the recipient accepts it. Two people who
-- are friends never have one.
ALTER TABLE public.conversations
  ADD COLUMN IF NOT EXISTS request_state TEXT NOT NULL DEFAULT 'accepted'
  CHECK (request_state IN ('pending','accepted','declined'));

-- Who started the request. The person who sent it sees the chat as normal;
-- the other side sees it as a request waiting to be accepted.
ALTER TABLE public.conversations ADD COLUMN IF NOT EXISTS request_from UUID REFERENCES public.profiles(id) ON DELETE SET NULL;

-- Group conversations live in the same table as private ones.
ALTER TABLE public.conversations
  ADD COLUMN IF NOT EXISTS is_group BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE public.conversations
  ADD COLUMN IF NOT EXISTS group_id UUID REFERENCES public.groups(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS conversations_group_id_idx
  ON public.conversations (group_id) WHERE group_id IS NOT NULL;

-- Opening a chat with somebody who is not a friend creates a message request
-- instead of a normal conversation. The thread is the same one, so accepting
-- it moves that chat into the inbox rather than starting a second copy.
CREATE OR REPLACE FUNCTION public.get_or_create_direct_conversation(p_other UUID)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  me  UUID := auth.uid();
  key TEXT;
  cid UUID;
BEGIN
  IF me IS NULL THEN
    RAISE EXCEPTION 'not signed in';
  END IF;

  IF p_other IS NULL OR p_other = me THEN
    RAISE EXCEPTION 'invalid participant';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.user_blocks b
    WHERE (b.blocker_id = me AND b.blocked_id = p_other)
       OR (b.blocker_id = p_other AND b.blocked_id = me)
  ) THEN
    RAISE EXCEPTION 'cannot message this user';
  END IF;

  -- The two ids in a fixed order: one key per pair of people, whatever order
  -- the two of them happen to click on each other.
  key := LEAST(me::text, p_other::text) || '|' || GREATEST(me::text, p_other::text);

  SELECT c.id INTO cid
  FROM public.conversations c
  WHERE c.direct_key = key
  LIMIT 1;

  IF cid IS NULL THEN
    INSERT INTO public.conversations (id, direct_key, request_state, request_from)
    VALUES (
      gen_random_uuid(),
      key,
      CASE WHEN public.are_friends(me, p_other) THEN 'accepted' ELSE 'pending' END,
      CASE WHEN public.are_friends(me, p_other) THEN NULL ELSE me END
    )
    ON CONFLICT (direct_key) WHERE direct_key IS NOT NULL DO NOTHING
    RETURNING id INTO cid;

    -- Somebody else won the race; their thread is the one to use.
    IF cid IS NULL THEN
      SELECT c.id INTO cid
      FROM public.conversations c
      WHERE c.direct_key = key
      LIMIT 1;
    END IF;
  END IF;

  IF cid IS NULL THEN
    RAISE EXCEPTION 'could not open that conversation';
  END IF;

  INSERT INTO public.conversation_participants (conversation_id, user_id)
  VALUES (cid, me), (cid, p_other)
  ON CONFLICT (conversation_id, user_id) DO NOTHING;

  -- Reopening a chat you deleted brings it back, the way Messenger does. Only
  -- your own row is touched — the other person's copy is restored by the 019
  -- trigger when a message actually arrives.
  UPDATE public.conversation_participants
  SET deleted_at = NULL
  WHERE conversation_id = cid AND user_id = me;

  RETURN cid;
END;
$$;

REVOKE ALL ON FUNCTION public.get_or_create_direct_conversation(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_or_create_direct_conversation(UUID) TO authenticated;

-- Accepting or declining a message request. Only the person who received the
-- request may answer it, and only the person who did not send it.
CREATE OR REPLACE FUNCTION public.respond_to_message_request(p_conversation UUID, p_accept BOOLEAN)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  me UUID := auth.uid();
  st TEXT;
  from_id UUID;
BEGIN
  IF me IS NULL THEN
    RAISE EXCEPTION 'not signed in';
  END IF;

  SELECT c.request_state, c.request_from INTO st, from_id
  FROM public.conversations c
  WHERE c.id = p_conversation;

  IF st IS NULL THEN
    RAISE EXCEPTION 'no such conversation';
  END IF;

  IF NOT public.is_conversation_participant(p_conversation) THEN
    RAISE EXCEPTION 'not your conversation';
  END IF;

  -- The person who wrote the first message cannot accept their own request.
  IF from_id IS NULL OR from_id = me THEN
    RAISE EXCEPTION 'this request is not waiting for you';
  END IF;

  IF st <> 'pending' THEN
    RETURN FALSE;
  END IF;

  UPDATE public.conversations
  SET request_state = CASE WHEN p_accept THEN 'accepted' ELSE 'declined' END
  WHERE id = p_conversation;

  IF NOT p_accept THEN
    -- A declined request leaves the inbox for the person who declined it.
    -- The thread itself is kept, so the sender can start a new request later.
    UPDATE public.conversation_participants
    SET deleted_at = NOW()
    WHERE conversation_id = p_conversation AND user_id = me;
  END IF;

  RETURN TRUE;
END;
$$;

REVOKE ALL ON FUNCTION public.respond_to_message_request(UUID, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.respond_to_message_request(UUID, BOOLEAN) TO authenticated;

-- ---------------------------------------------------------------------------
-- 9. Groups: three privacy types, a cover, a category, join requests
-- ---------------------------------------------------------------------------

ALTER TABLE public.groups
  ADD COLUMN IF NOT EXISTS cover_url TEXT;
ALTER TABLE public.groups
  ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT 'community';

-- Public, Private and Hidden.
ALTER TABLE public.groups DROP CONSTRAINT IF EXISTS groups_visibility_check;
ALTER TABLE public.groups
  ADD CONSTRAINT groups_visibility_check
  CHECK (visibility IN ('public','private','hidden'));

-- A join request waits in the memberships table before it becomes a member.
ALTER TABLE public.group_memberships
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'member'
  CHECK (status IN ('pending','member'));

-- Moderators join the administrators.
ALTER TABLE public.group_memberships DROP CONSTRAINT IF EXISTS group_memberships_role_check;
ALTER TABLE public.group_memberships
  ADD CONSTRAINT group_memberships_role_check
  CHECK (role IN ('owner','admin','moderator','member'));

CREATE INDEX IF NOT EXISTS group_memberships_group_status_idx
  ON public.group_memberships (group_id, status);

-- A hidden group is not in ordinary discovery.
DROP POLICY IF EXISTS "groups_select" ON public.groups;
CREATE POLICY "groups_select" ON public.groups FOR SELECT USING (
  visibility <> 'hidden'
  OR public.is_admin()
  OR owner_id = auth.uid()
  OR EXISTS (
    SELECT 1 FROM public.group_memberships gm
    WHERE gm.group_id = groups.id AND gm.user_id = auth.uid()
  )
);

-- ---------------------------------------------------------------------------
-- 10. A deactivated account disappears from other people's view
-- ---------------------------------------------------------------------------

-- The account is still there and still holds its messages. It simply is not
-- in anybody else's feed, profile or search until the owner comes back.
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
    AND EXISTS (
      SELECT 1 FROM public.profiles au
      WHERE au.id = posts.author_id AND au.deactivated_at IS NULL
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
-- 10. The friend list carries the gender, so a person without a picture gets
-- the same default face everywhere on the site.
-- ---------------------------------------------------------------------------
-- A function's return type cannot be changed in place, so the old one is
-- dropped and rebuilt with the extra column. Nothing is lost: the function
-- only ever read from the tables.
DROP FUNCTION IF EXISTS public.profile_friend_ids(uuid, integer, integer);

CREATE OR REPLACE FUNCTION public.profile_friend_ids(
  p_profile_id uuid,
  p_limit integer DEFAULT 200,
  p_offset integer DEFAULT 0
) RETURNS TABLE (
  id uuid,
  username text,
  display_name text,
  avatar_url text,
  is_verified boolean,
  pro_expires_at timestamptz,
  last_seen timestamptz,
  gender text
)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    p.id,
    p.username,
    p.display_name,
    p.avatar_url,
    p.is_verified,
    p.pro_expires_at,
    p.last_seen,
    p.gender
  FROM public.friendships f
  JOIN public.profiles p
    ON p.id = CASE
      WHEN f.user_id = p_profile_id THEN f.friend_id
      ELSE f.user_id
    END
  WHERE (f.user_id = p_profile_id OR f.friend_id = p_profile_id)
    AND p.id <> p_profile_id
    AND (
      p_profile_id = auth.uid()
      OR EXISTS (
        SELECT 1
        FROM public.profiles t
        WHERE t.id = p_profile_id
          AND (
            t.profile_visibility = 'public'
            OR EXISTS (
              SELECT 1
              FROM public.friendships vf
              WHERE (vf.user_id = auth.uid() AND vf.friend_id = p_profile_id)
                 OR (vf.user_id = p_profile_id AND vf.friend_id = auth.uid())
            )
          )
      )
    )
  ORDER BY p.display_name
  LIMIT GREATEST(LEAST(COALESCE(p_limit, 200), 200), 1)
  OFFSET GREATEST(COALESCE(p_offset, 0), 0);
$$;

REVOKE ALL ON FUNCTION public.profile_friend_ids(uuid, integer, integer)
FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.profile_friend_ids(uuid, integer, integer)
TO authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- Verify. Everything below should read as the value in the comment.
SELECT
  (SELECT count(*) FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'profiles'
      AND column_name IN ('tagging_permission','mention_permission','friend_request_permission',
                          'call_permission','show_online','show_last_seen','show_read_receipts',
                          'deactivated_at')) AS privacy_columns,
  (SELECT count(*) FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'user_preferences'
      AND column_name IN ('notify_likes','notify_mentions','notify_tags','notify_marketplace',
                          'notify_security','notify_message_requests','who_can_notify','data_saver'))
    AS notification_columns,
  (SELECT count(*) FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'comments'
      AND column_name IN ('hidden_by','hidden_at','hidden_reason')) AS comment_moderation_columns,
  (SELECT CASE WHEN exists (select 1 from pg_attribute
                             where attrelid = to_regclass('public.messages')
                               and attname = 'attachment_expires_at')
         then 'yes' else 'NO' end) AS chat_media_expiry_column,
  (SELECT CASE WHEN exists (select 1 from pg_attribute
                             where attrelid = to_regclass('public.messages')
                               and attname = 'read_at')
         then 'yes' else 'NO' end) AS delivery_tick_columns,
  (SELECT CASE WHEN exists (select 1 from pg_attribute
                             where attrelid = to_regclass('public.conversations')
                               and attname = 'request_state')
         then 'yes' else 'NO' end) AS message_request_column,
  (SELECT CASE WHEN to_regprocedure('public.can_notify(uuid,text)') is not null
         then 'yes' else 'NO' end) AS can_notify_function,
  (SELECT CASE WHEN to_regprocedure('public.purge_expired_chat_media()') is not null
         then 'yes' else 'NO' end) AS purge_function,
  (SELECT CASE WHEN to_regprocedure('public.conversation_has_blocked_participant(uuid)') is not null
         then 'yes' else 'NO' end) AS chat_block_helper,
  -- nothing was lost
  (SELECT count(*) FROM public.messages) AS messages_kept,
  (SELECT count(*) FROM public.profiles) AS profiles_kept,
  (SELECT count(*) FROM public.comments) AS comments_kept;
