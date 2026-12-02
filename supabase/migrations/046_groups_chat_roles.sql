-- ===========================================================================
-- 046 — Groups: one chat, real roles, announcements, polls, events, discovery
--
-- A group on CONNEXA is a forum today: posts that belong to a group. The
-- brief asks for a real group: a chat, a list of members, administrators,
-- moderators, join requests, pinned announcements, polls, events and files.
--
-- The rules here:
--
-- 1. ONE GROUP CHAT. A group gets one conversation in the SAME `conversations`
--    table the private chats use (044 added `is_group` and `group_id`). Every
--    feature of section 32 — replies, reactions, editing, deleting, pinning,
--    forwarding, searching — then comes from the chat machinery that already
--    works, instead of a second messaging system being built.
--
-- 2. THE MEMBERSHIP IS THE LIST. A group's members are its
--    `group_memberships` rows, and they are kept in step with the
--    conversation by a trigger. Join a group, you are in its chat; leave it,
--    you are out. The history stays.
--
-- 3. WHO MAY DO WHAT IS A RULE OF THE DATABASE. Built-in roles (owner,
--    admin, moderator, member) and the custom roles an administrator creates
--    are read by `group_has_permission()`. A screen cannot grant itself a
--    permission the database does not give it.
--
-- 4. THE THREE PRIVACY TYPES. Public (anyone may join), Private (a join
--    request waits for an administrator), Hidden (only an invitation finds
--    it). 044 widened the column; this migration makes the behaviour follow.
--
-- 5. POLLS AND EVENTS ARE THE ONES ALREADY IN THE SITE. `polls` (030) and
--    `events` (031) gain a `group_id` and are reused. Nothing is rebuilt.
--
-- Safe to paste more than once: every statement is written to be run again.
-- Nothing here deletes a user, a post, a message, a story or a friendship.
-- ===========================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Custom roles
-- ---------------------------------------------------------------------------

-- A group may make its own roles. The permissions are a fixed vocabulary so
-- the code and the database agree on what a name means.
CREATE TABLE IF NOT EXISTS public.group_roles (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id    UUID NOT NULL REFERENCES public.groups(id) ON DELETE CASCADE,
  name        TEXT NOT NULL CHECK (char_length(trim(name)) BETWEEN 1 AND 40),
  -- post, announce, pin, moderate, remove_members, approve_members,
  -- manage_group, manage_roles, create_poll, create_event, invite
  permissions TEXT[] NOT NULL DEFAULT '{}',
  created_by  UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT group_roles_unique UNIQUE (group_id, name)
);

CREATE INDEX IF NOT EXISTS group_roles_group_idx ON public.group_roles (group_id);

-- The extra columns of a membership. `custom_role_id` points at a role the
-- administrators made; `invited_by` remembers who sent the invitation.
ALTER TABLE public.group_memberships
  ADD COLUMN IF NOT EXISTS invited_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL;

ALTER TABLE public.group_memberships
  ADD COLUMN IF NOT EXISTS custom_role_id UUID REFERENCES public.group_roles(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS group_memberships_custom_role_idx
  ON public.group_memberships (custom_role_id) WHERE custom_role_id IS NOT NULL;

-- A join request may be turned down. 044 allowed only pending and member.
ALTER TABLE public.group_memberships
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'member';

ALTER TABLE public.group_memberships DROP CONSTRAINT IF EXISTS group_memberships_status_check;
ALTER TABLE public.group_memberships
  ADD CONSTRAINT group_memberships_status_check
  CHECK (status IN ('pending','member','rejected'));

-- ---------------------------------------------------------------------------
-- 2. What a group is and how it behaves
-- ---------------------------------------------------------------------------

ALTER TABLE public.groups
  ADD COLUMN IF NOT EXISTS cover_url TEXT;

ALTER TABLE public.groups
  ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT 'community';

-- Public, Private and Hidden. The check is written so it works whether or
-- not 044 has been pasted yet.
ALTER TABLE public.groups DROP CONSTRAINT IF EXISTS groups_visibility_check;
ALTER TABLE public.groups
  ADD CONSTRAINT groups_visibility_check
  CHECK (visibility IN ('public','private','hidden'));

-- Who may write in the group chat: everybody who is a member, or only the
-- administrators.
ALTER TABLE public.groups
  ADD COLUMN IF NOT EXISTS members_can_post TEXT NOT NULL DEFAULT 'members';

ALTER TABLE public.groups DROP CONSTRAINT IF EXISTS groups_members_can_post_check;
ALTER TABLE public.groups
  ADD CONSTRAINT groups_members_can_post_check
  CHECK (members_can_post IN ('members','admins'));

-- The rules the administrators wrote for the members.
ALTER TABLE public.groups ADD COLUMN IF NOT EXISTS rules TEXT;

-- Moderators join the administrators.
ALTER TABLE public.group_memberships DROP CONSTRAINT IF EXISTS group_memberships_role_check;
ALTER TABLE public.group_memberships
  ADD CONSTRAINT group_memberships_role_check
  CHECK (role IN ('owner','admin','moderator','member'));

-- ---------------------------------------------------------------------------
-- 3. The permissions
-- ---------------------------------------------------------------------------

-- What each built-in role may do. A custom role carries its own list.
CREATE OR REPLACE FUNCTION public.group_role_permissions(p_role TEXT)
RETURNS TEXT[]
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE p_role
    WHEN 'owner' THEN ARRAY[
      'post','announce','pin','moderate','remove_members','approve_members',
      'manage_group','manage_roles','create_poll','create_event','invite'
    ]::TEXT[]
    WHEN 'admin' THEN ARRAY[
      'post','announce','pin','moderate','remove_members','approve_members',
      'manage_group','manage_roles','create_poll','create_event','invite'
    ]::TEXT[]
    WHEN 'moderator' THEN ARRAY[
      'post','announce','pin','moderate','remove_members','approve_members',
      'create_poll','create_event','invite'
    ]::TEXT[]
    ELSE ARRAY['post']::TEXT[]
  END;
$$;

-- The permissions of one person in one group. A person who is not a member
-- has none at all.
CREATE OR REPLACE FUNCTION public.group_member_permissions(p_group UUID, p_user UUID)
RETURNS TEXT[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH m AS (
    SELECT gm.role, gm.custom_role_id
    FROM public.group_memberships gm
    WHERE gm.group_id = p_group
      AND gm.user_id = p_user
      AND gm.status = 'member'
  ),
  b AS (
    SELECT
      COALESCE(
        (SELECT gr.permissions
         FROM public.group_roles gr
         JOIN m ON gr.id = m.custom_role_id),
        public.group_role_permissions((SELECT role FROM m))
      ) AS perms,
      (SELECT role FROM m) AS role,
      (SELECT custom_role_id FROM m) AS custom_role_id,
      (SELECT g.members_can_post FROM public.groups g WHERE g.id = p_group) AS can_post
  )
  SELECT CASE
    -- Not a member: nothing.
    WHEN NOT EXISTS (SELECT 1 FROM m) THEN ARRAY[]::TEXT[]
    -- A group that only lets its administrators speak withholds the right to
    -- post from the plain members, and from nobody else.
    WHEN b.can_post = 'admins'
         AND b.role = 'member'
         AND b.custom_role_id IS NULL
      THEN array_remove(b.perms, 'post')
    ELSE b.perms
  END
  FROM b;
$$;

-- The one question everybody asks: may this person do this?
CREATE OR REPLACE FUNCTION public.group_has_permission(p_group UUID, p_user UUID, p_permission TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p_permission = ANY (public.group_member_permissions(p_group, p_user));
$$;

-- Is this person one of the administrators?
CREATE OR REPLACE FUNCTION public.group_is_admin(p_group UUID, p_user UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.group_memberships gm
    WHERE gm.group_id = p_group
      AND gm.user_id = p_user
      AND gm.status = 'member'
      AND gm.role IN ('owner','admin')
  );
$$;

-- ---------------------------------------------------------------------------
-- 4. The group chat
-- ---------------------------------------------------------------------------

-- Who joins and in what capacity is decided here, not by the screen.
--
-- Somebody joining a public group becomes a member at once. Somebody asking
-- to join a private or a hidden group becomes a request that waits for an
-- administrator. Somebody who was invited joins at once. An administrator
-- adding somebody may choose.
CREATE OR REPLACE FUNCTION public.guard_group_join()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  vis TEXT;
  group_owner UUID;
BEGIN
  SELECT g.visibility, g.owner_id INTO vis, group_owner
  FROM public.groups g WHERE g.id = NEW.group_id;

  -- The owner of the group is its first member, always.
  IF NEW.user_id = group_owner THEN
    NEW.status := 'member';
    NEW.role := 'owner';
    RETURN NEW;
  END IF;

  -- An administrator adding somebody may decide.
  IF public.group_has_permission(NEW.group_id, auth.uid(), 'approve_members') THEN
    RETURN NEW;
  END IF;

  -- Somebody who was invited joins at once.
  IF EXISTS (
    SELECT 1 FROM public.group_invites gi
    WHERE gi.group_id = NEW.group_id
      AND gi.invitee_id = NEW.user_id
      AND gi.status = 'accepted'
  ) THEN
    NEW.status := 'member';
    NEW.role := 'member';
    RETURN NEW;
  END IF;

  -- Everybody else joins a public group as a member, and asks for the rest.
  NEW.role := 'member';
  IF vis = 'public' THEN
    NEW.status := 'member';
  ELSE
    NEW.status := 'pending';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS group_memberships_guard_join ON public.group_memberships;
CREATE TRIGGER group_memberships_guard_join
  BEFORE INSERT ON public.group_memberships
  FOR EACH ROW EXECUTE FUNCTION public.guard_group_join();

ALTER TABLE public.conversations
  ADD COLUMN IF NOT EXISTS is_group BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE public.conversations
  ADD COLUMN IF NOT EXISTS group_id UUID REFERENCES public.groups(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS conversations_group_id_idx
  ON public.conversations (group_id) WHERE group_id IS NOT NULL;

-- The conversation of a group, made if it is not there yet. One group, one
-- conversation: the lock keeps two people opening the same group chat at the
-- same moment from making two.
CREATE OR REPLACE FUNCTION public.get_or_create_group_conversation(p_group UUID)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  cid UUID;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.group_memberships gm
    WHERE gm.group_id = p_group AND gm.user_id = auth.uid() AND gm.status = 'member'
  ) THEN
    RAISE EXCEPTION 'you are not a member of that group';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('connexa_group_conversation:' || p_group::text)::bigint);

  SELECT id INTO cid
  FROM public.conversations
  WHERE group_id = p_group AND is_group
  LIMIT 1;

  IF cid IS NULL THEN
    INSERT INTO public.conversations (id, is_group, group_id)
    VALUES (gen_random_uuid(), TRUE, p_group)
    RETURNING id INTO cid;

    -- Everybody who is already a member joins the conversation.
    INSERT INTO public.conversation_participants (conversation_id, user_id)
    SELECT cid, gm.user_id
    FROM public.group_memberships gm
    WHERE gm.group_id = p_group AND gm.status = 'member'
    ON CONFLICT (conversation_id, user_id) DO NOTHING;
  END IF;

  RETURN cid;
END;
$$;

REVOKE ALL ON FUNCTION public.get_or_create_group_conversation(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_or_create_group_conversation(UUID) TO authenticated;

-- Keeps one person's place in the group chat in step with the membership.
CREATE OR REPLACE FUNCTION public.sync_group_participant(p_group UUID, p_user UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  cid UUID;
BEGIN
  SELECT id INTO cid
  FROM public.conversations
  WHERE group_id = p_group AND is_group
  LIMIT 1;

  IF cid IS NULL THEN RETURN; END IF;

  IF EXISTS (
    SELECT 1 FROM public.group_memberships gm
    WHERE gm.group_id = p_group AND gm.user_id = p_user AND gm.status = 'member'
  ) THEN
    INSERT INTO public.conversation_participants (conversation_id, user_id)
    VALUES (cid, p_user)
    ON CONFLICT (conversation_id, user_id) DO NOTHING;
  ELSE
    DELETE FROM public.conversation_participants
    WHERE conversation_id = cid AND user_id = p_user;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.sync_group_conversation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM public.sync_group_participant(OLD.group_id, OLD.user_id);
    RETURN OLD;
  END IF;

  PERFORM public.sync_group_participant(NEW.group_id, NEW.user_id);

  IF TG_OP = 'UPDATE' AND OLD.group_id IS DISTINCT FROM NEW.group_id THEN
    PERFORM public.sync_group_participant(OLD.group_id, OLD.user_id);
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS group_conversation_sync_trigger ON public.group_memberships;
CREATE TRIGGER group_conversation_sync_trigger
  AFTER INSERT OR UPDATE OR DELETE ON public.group_memberships
  FOR EACH ROW EXECUTE FUNCTION public.sync_group_conversation();

-- The member count counts members, not the requests that are waiting.
CREATE OR REPLACE FUNCTION public.handle_group_member_count()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  gid UUID;
  was_member BOOLEAN;
  is_member BOOLEAN;
BEGIN
  IF TG_OP = 'INSERT' THEN
    gid := NEW.group_id;
    was_member := FALSE;
    is_member := NEW.status = 'member';
  ELSIF TG_OP = 'DELETE' THEN
    gid := OLD.group_id;
    was_member := OLD.status = 'member';
    is_member := FALSE;
  ELSE
    gid := NEW.group_id;
    was_member := OLD.status = 'member';
    is_member := NEW.status = 'member';
  END IF;

  IF was_member AND NOT is_member THEN
    UPDATE public.groups SET member_count = GREATEST(member_count - 1, 0) WHERE id = gid;
  ELSIF NOT was_member AND is_member THEN
    UPDATE public.groups SET member_count = member_count + 1 WHERE id = gid;
  END IF;

  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS group_member_count_trigger ON public.group_memberships;
CREATE TRIGGER group_member_count_trigger
  AFTER INSERT OR UPDATE OR DELETE ON public.group_memberships
  FOR EACH ROW EXECUTE FUNCTION public.handle_group_member_count();

-- ---------------------------------------------------------------------------
-- 5. Announcements
-- ---------------------------------------------------------------------------

-- An announcement is an ordinary message that the administrators pin to the
-- top of the group chat. It is not a second kind of message: it can be
-- replied to, reacted to and edited like any other.
ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS is_announcement BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS announcement_title TEXT;

-- Only somebody who may announce may announce, and only somebody who may
-- write may write at all. The database says so, whatever the screen says.
CREATE OR REPLACE FUNCTION public.guard_group_message()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  gid UUID;
  can_post TEXT;
BEGIN
  SELECT c.group_id, g.members_can_post
  INTO gid, can_post
  FROM public.conversations c
  JOIN public.groups g ON g.id = c.group_id
  WHERE c.id = NEW.conversation_id;

  -- An ordinary chat: nothing to check.
  IF gid IS NULL THEN RETURN NEW; END IF;

  IF NOT public.group_has_permission(gid, NEW.sender_id, 'post') THEN
    RAISE EXCEPTION 'you cannot post in that group';
  END IF;

  IF can_post = 'admins'
     AND NOT public.group_has_permission(gid, NEW.sender_id, 'announce') THEN
    RAISE EXCEPTION 'only a group administrator can post in that group';
  END IF;

  IF NEW.is_announcement
     AND NOT public.group_has_permission(gid, NEW.sender_id, 'announce') THEN
    RAISE EXCEPTION 'only a group administrator can post an announcement';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS messages_guard_group_message ON public.messages;
CREATE TRIGGER messages_guard_group_message
  BEFORE INSERT ON public.messages
  FOR EACH ROW EXECUTE FUNCTION public.guard_group_message();

-- ---------------------------------------------------------------------------
-- 6. Invitations
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.group_invites (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id    UUID NOT NULL REFERENCES public.groups(id) ON DELETE CASCADE,
  inviter_id  UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  invitee_id  UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  status      TEXT NOT NULL DEFAULT 'pending'
              CHECK (status IN ('pending','accepted','declined')),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  responded_at TIMESTAMPTZ,
  CONSTRAINT group_invites_unique UNIQUE (group_id, invitee_id),
  CONSTRAINT group_invites_no_self CHECK (inviter_id <> invitee_id)
);

CREATE INDEX IF NOT EXISTS group_invites_invitee_idx
  ON public.group_invites (invitee_id, status);

ALTER TABLE public.group_invites ENABLE ROW LEVEL SECURITY;

-- The person who was invited sees it, and so does the administration of the
-- group.
DROP POLICY IF EXISTS "group_invites_select" ON public.group_invites;
CREATE POLICY "group_invites_select" ON public.group_invites FOR SELECT
  USING (
    invitee_id = auth.uid()
    OR inviter_id = auth.uid()
    OR public.group_has_permission(group_id, auth.uid(), 'approve_members')
  );

DROP POLICY IF EXISTS "group_invites_insert" ON public.group_invites;
CREATE POLICY "group_invites_insert" ON public.group_invites FOR INSERT
  WITH CHECK (
    inviter_id = auth.uid()
    AND public.group_has_permission(group_id, auth.uid(), 'invite')
    AND NOT public.is_blocked(auth.uid(), invitee_id)
  );

DROP POLICY IF EXISTS "group_invites_update" ON public.group_invites;
CREATE POLICY "group_invites_update" ON public.group_invites FOR UPDATE
  USING (invitee_id = auth.uid() OR public.group_has_permission(group_id, auth.uid(), 'approve_members'))
  WITH CHECK (invitee_id = auth.uid() OR public.group_has_permission(group_id, auth.uid(), 'approve_members'));

DROP POLICY IF EXISTS "group_invites_delete" ON public.group_invites;
CREATE POLICY "group_invites_delete" ON public.group_invites FOR DELETE
  USING (inviter_id = auth.uid() OR public.group_has_permission(group_id, auth.uid(), 'approve_members'));

-- ---------------------------------------------------------------------------
-- 7. Roles: read and write
-- ---------------------------------------------------------------------------

ALTER TABLE public.group_roles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "group_roles_select" ON public.group_roles;
CREATE POLICY "group_roles_select" ON public.group_roles FOR SELECT
  USING (
    public.group_has_permission(group_id, auth.uid(), 'manage_roles')
    OR EXISTS (
      SELECT 1 FROM public.group_memberships gm
      WHERE gm.group_id = group_roles.group_id
        AND gm.user_id = auth.uid()
        AND gm.status = 'member'
    )
  );

DROP POLICY IF EXISTS "group_roles_insert" ON public.group_roles;
CREATE POLICY "group_roles_insert" ON public.group_roles FOR INSERT
  WITH CHECK (public.group_has_permission(group_id, auth.uid(), 'manage_roles'));

DROP POLICY IF EXISTS "group_roles_update" ON public.group_roles;
CREATE POLICY "group_roles_update" ON public.group_roles FOR UPDATE
  USING (public.group_has_permission(group_id, auth.uid(), 'manage_roles'))
  WITH CHECK (public.group_has_permission(group_id, auth.uid(), 'manage_roles'));

DROP POLICY IF EXISTS "group_roles_delete" ON public.group_roles;
CREATE POLICY "group_roles_delete" ON public.group_roles FOR DELETE
  USING (public.group_has_permission(group_id, auth.uid(), 'manage_roles'));

-- ---------------------------------------------------------------------------
-- 8. Membership rules
-- ---------------------------------------------------------------------------

-- A member may be written by the administration of the group, or by the
-- person themselves when they are joining or leaving.
DROP POLICY IF EXISTS "group_memberships_update" ON public.group_memberships;
CREATE POLICY "group_memberships_update" ON public.group_memberships FOR UPDATE
  USING (
    auth.uid() = user_id
    OR public.group_has_permission(group_id, auth.uid(), 'approve_members')
    OR public.group_has_permission(group_id, auth.uid(), 'manage_roles')
  )
  WITH CHECK (
    auth.uid() = user_id
    OR public.group_has_permission(group_id, auth.uid(), 'approve_members')
    OR public.group_has_permission(group_id, auth.uid(), 'manage_roles')
  );

DROP POLICY IF EXISTS "group_memberships_delete" ON public.group_memberships;
CREATE POLICY "group_memberships_delete" ON public.group_memberships FOR DELETE
  USING (
    auth.uid() = user_id
    OR public.group_has_permission(group_id, auth.uid(), 'remove_members')
  );

-- A hidden group is found by its members, an invitation or its owner only.
DROP POLICY IF EXISTS "group_memberships_select" ON public.group_memberships;
CREATE POLICY "group_memberships_select" ON public.group_memberships FOR SELECT
  USING (
    user_id = auth.uid()
    OR public.group_is_admin(group_id, auth.uid())
    OR public.group_has_permission(group_id, auth.uid(), 'remove_members')
    OR EXISTS (
      SELECT 1 FROM public.groups g
      WHERE g.id = group_memberships.group_id
        AND g.visibility <> 'hidden'
    )
  );

-- ---------------------------------------------------------------------------
-- 9. Group polls and group events: the ones already in the site
-- ---------------------------------------------------------------------------

DO $$
BEGIN
  IF to_regclass('public.polls') IS NOT NULL THEN
    EXECUTE 'ALTER TABLE public.polls ADD COLUMN IF NOT EXISTS group_id UUID REFERENCES public.groups(id) ON DELETE CASCADE';

    EXECUTE 'DROP POLICY IF EXISTS "polls_select" ON public.polls';
    EXECUTE 'CREATE POLICY "polls_select" ON public.polls FOR SELECT USING (
      published OR owner_id = auth.uid() OR public.is_admin()
      OR EXISTS (
        SELECT 1 FROM public.group_memberships gm
        WHERE gm.group_id = polls.group_id
          AND gm.user_id = auth.uid()
          AND gm.status = ''member''
      )
    )';

    EXECUTE 'DROP POLICY IF EXISTS "polls_owner" ON public.polls';
    EXECUTE 'CREATE POLICY "polls_owner" ON public.polls FOR ALL USING (
      owner_id = auth.uid() OR public.is_admin()
      OR public.group_has_permission(polls.group_id, auth.uid(), ''create_poll'')
    ) WITH CHECK (
      owner_id = auth.uid() OR public.is_admin()
      OR public.group_has_permission(polls.group_id, auth.uid(), ''create_poll'')
    )';
  END IF;

  IF to_regclass('public.events') IS NOT NULL THEN
    EXECUTE 'ALTER TABLE public.events ADD COLUMN IF NOT EXISTS group_id UUID REFERENCES public.groups(id) ON DELETE CASCADE';

    EXECUTE 'DROP POLICY IF EXISTS "events_select" ON public.events';
    EXECUTE 'CREATE POLICY "events_select" ON public.events FOR SELECT USING (
      published OR owner_id = auth.uid() OR public.is_admin()
      OR EXISTS (
        SELECT 1 FROM public.group_memberships gm
        WHERE gm.group_id = events.group_id
          AND gm.user_id = auth.uid()
          AND gm.status = ''member''
      )
    )';

    EXECUTE 'DROP POLICY IF EXISTS "events_owner" ON public.events';
    EXECUTE 'CREATE POLICY "events_owner" ON public.events FOR ALL USING (
      owner_id = auth.uid() OR public.is_admin()
      OR public.group_has_permission(events.group_id, auth.uid(), ''create_event'')
    ) WITH CHECK (
      owner_id = auth.uid() OR public.is_admin()
      OR public.group_has_permission(events.group_id, auth.uid(), ''create_event'')
    )';
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 10. Discovery
-- ---------------------------------------------------------------------------

-- The groups anybody may look at. A hidden group is not here, and a group
-- whose owner has blocked the reader is not here either.
CREATE OR REPLACE FUNCTION public.discover_groups(
  p_search TEXT DEFAULT NULL,
  p_category TEXT DEFAULT NULL,
  p_limit INTEGER DEFAULT 24
)
RETURNS TABLE (
  id uuid,
  name text,
  description text,
  image_url text,
  cover_url text,
  category text,
  visibility text,
  member_count integer,
  owner_id uuid,
  owner_name text,
  owner_username text,
  is_member boolean
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    g.id,
    g.name,
    g.description,
    g.image_url,
    g.cover_url,
    g.category,
    g.visibility,
    g.member_count,
    g.owner_id,
    p.display_name,
    p.username,
    EXISTS (
      SELECT 1 FROM public.group_memberships gm
      WHERE gm.group_id = g.id AND gm.user_id = auth.uid() AND gm.status = 'member'
    )
  FROM public.groups g
  JOIN public.profiles p ON p.id = g.owner_id
  WHERE g.visibility = 'public'
    AND NOT public.is_blocked(auth.uid(), g.owner_id)
    AND (p_category IS NULL OR p_category = '' OR g.category = p_category)
    AND (
      p_search IS NULL
      OR p_search = ''
      OR g.name ILIKE '%' || p_search || '%'
      OR g.description ILIKE '%' || p_search || '%'
    )
  ORDER BY g.member_count DESC, g.created_at DESC
  LIMIT GREATEST(LEAST(COALESCE(p_limit, 24), 60), 1);
$$;

REVOKE ALL ON FUNCTION public.discover_groups(TEXT, TEXT, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.discover_groups(TEXT, TEXT, INTEGER) TO authenticated;

-- The groups that suit the reader: their own interests, matched against the
-- category of the group.
CREATE OR REPLACE FUNCTION public.recommended_groups(p_limit INTEGER DEFAULT 12)
RETURNS TABLE (
  id uuid,
  name text,
  description text,
  image_url text,
  cover_url text,
  category text,
  member_count integer
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH mine AS (
    SELECT p.interests FROM public.profiles p WHERE p.id = auth.uid()
  )
  SELECT
    g.id, g.name, g.description, g.image_url, g.cover_url, g.category, g.member_count
  FROM public.groups g
  WHERE g.visibility = 'public'
    AND NOT public.is_blocked(auth.uid(), g.owner_id)
    AND NOT EXISTS (
      SELECT 1 FROM public.group_memberships gm
      WHERE gm.group_id = g.id AND gm.user_id = auth.uid()
    )
  ORDER BY
    (SELECT count(*) FROM mine m, unnest(COALESCE(m.interests, '{}'::TEXT[])) AS i
     WHERE lower(i) = lower(g.category)) DESC,
    g.member_count DESC,
    g.created_at DESC
  LIMIT GREATEST(LEAST(COALESCE(p_limit, 12), 40), 1);
$$;

REVOKE ALL ON FUNCTION public.recommended_groups(INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.recommended_groups(INTEGER) TO authenticated;

-- ---------------------------------------------------------------------------
-- 11. What the administration can do
-- ---------------------------------------------------------------------------

-- Answer a join request.
CREATE OR REPLACE FUNCTION public.respond_to_group_request(
  p_group UUID,
  p_person UUID,
  p_accept BOOLEAN
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  changed INTEGER;
BEGIN
  IF NOT public.group_has_permission(p_group, auth.uid(), 'approve_members') THEN
    RAISE EXCEPTION 'only a group administrator can approve members';
  END IF;

  UPDATE public.group_memberships
  SET status = CASE WHEN p_accept THEN 'member' ELSE 'rejected' END
  WHERE group_id = p_group
    AND user_id = p_person
    AND status = 'pending';

  GET DIAGNOSTICS changed = ROW_COUNT;

  IF changed = 0 THEN RETURN FALSE; END IF;

  IF NOT p_accept THEN
    -- The request is over, so the conversation is not waiting for it.
    PERFORM public.sync_group_participant(p_group, p_person);
  END IF;

  RETURN TRUE;
END;
$$;

REVOKE ALL ON FUNCTION public.respond_to_group_request(UUID, UUID, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.respond_to_group_request(UUID, UUID, BOOLEAN) TO authenticated;

-- Give a member a different role.
CREATE OR REPLACE FUNCTION public.set_group_member_role(
  p_group UUID,
  p_person UUID,
  p_role TEXT,
  p_custom_role UUID DEFAULT NULL
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.group_has_permission(p_group, auth.uid(), 'manage_roles') THEN
    RAISE EXCEPTION 'only a group administrator can change roles';
  END IF;

  IF p_role IS NULL OR p_role NOT IN ('owner','admin','moderator','member') THEN
    RAISE EXCEPTION 'that is not a role';
  END IF;

  -- The owner of the group cannot be demoted by anybody else.
  IF (SELECT role FROM public.group_memberships
      WHERE group_id = p_group AND user_id = p_person) = 'owner'
     AND p_role <> 'owner' THEN
    RAISE EXCEPTION 'the owner of the group cannot be demoted';
  END IF;

  UPDATE public.group_memberships
  SET role = p_role, custom_role_id = p_custom_role
  WHERE group_id = p_group AND user_id = p_person AND status = 'member';

  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.set_group_member_role(UUID, UUID, TEXT, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_group_member_role(UUID, UUID, TEXT, UUID) TO authenticated;

-- Take a member out of the group.
CREATE OR REPLACE FUNCTION public.remove_group_member(p_group UUID, p_person UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.group_has_permission(p_group, auth.uid(), 'remove_members') THEN
    RAISE EXCEPTION 'only a group administrator can remove members';
  END IF;

  IF (SELECT role FROM public.group_memberships
      WHERE group_id = p_group AND user_id = p_person) = 'owner' THEN
    RAISE EXCEPTION 'the owner of the group cannot be removed';
  END IF;

  DELETE FROM public.group_memberships
  WHERE group_id = p_group AND user_id = p_person;

  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.remove_group_member(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.remove_group_member(UUID, UUID) TO authenticated;

-- Change what the group is.
CREATE OR REPLACE FUNCTION public.update_group_settings(
  p_group UUID,
  p_name TEXT DEFAULT NULL,
  p_description TEXT DEFAULT NULL,
  p_category TEXT DEFAULT NULL,
  p_visibility TEXT DEFAULT NULL,
  p_members_can_post TEXT DEFAULT NULL,
  p_rules TEXT DEFAULT NULL,
  p_image_url TEXT DEFAULT NULL,
  p_cover_url TEXT DEFAULT NULL
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.group_has_permission(p_group, auth.uid(), 'manage_group') THEN
    RAISE EXCEPTION 'only a group administrator can change the group';
  END IF;

  IF p_visibility IS NOT NULL AND p_visibility NOT IN ('public','private','hidden') THEN
    RAISE EXCEPTION 'that is not a privacy CONNEXA knows';
  END IF;

  IF p_members_can_post IS NOT NULL AND p_members_can_post NOT IN ('members','admins') THEN
    RAISE EXCEPTION 'that is not a setting CONNEXA knows';
  END IF;

  UPDATE public.groups
  SET
    name         = COALESCE(p_name, name),
    description  = COALESCE(p_description, description),
    category     = COALESCE(p_category, category),
    visibility   = COALESCE(p_visibility, visibility),
    members_can_post = COALESCE(p_members_can_post, members_can_post),
    rules        = COALESCE(p_rules, rules),
    image_url    = COALESCE(p_image_url, image_url),
    cover_url    = COALESCE(p_cover_url, cover_url),
    updated_at   = NOW()
  WHERE id = p_group;

  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.update_group_settings(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_group_settings(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT)
  TO authenticated;

-- ---------------------------------------------------------------------------
-- 12. The group chat in the realtime publication
-- ---------------------------------------------------------------------------

-- A group chat that does not arrive live is a group chat that feels broken.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN
      EXECUTE 'ALTER PUBLICATION supabase_realtime ADD TABLE public.group_memberships';
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
  END IF;
END $$;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- Verify. Everything below should read as the value in the comment.
SELECT
  (SELECT CASE WHEN to_regclass('public.group_roles') is not null
         then 'yes' else 'NO' end) AS group_roles_table,
  (SELECT CASE WHEN to_regclass('public.group_invites') is not null
         then 'yes' else 'NO' end) AS group_invites_table,
  (SELECT CASE WHEN to_regprocedure('public.get_or_create_group_conversation(uuid)') is not null
         then 'yes' else 'NO' end) AS group_conversation_function,
  (SELECT CASE WHEN to_regprocedure('public.group_has_permission(uuid,uuid,text)') is not null
         then 'yes' else 'NO' end) AS group_permission_function,
  (SELECT CASE WHEN to_regprocedure('public.discover_groups(text,text,integer)') is not null
         then 'yes' else 'NO' end) AS discover_groups_function,
  (SELECT CASE WHEN to_regprocedure('public.recommended_groups(integer)') is not null
         then 'yes' else 'NO' end) AS recommended_groups_function,
  (SELECT CASE WHEN to_regprocedure('public.respond_to_group_request(uuid,uuid,boolean)') is not null
         then 'yes' else 'NO' end) AS group_request_function,
  (SELECT CASE WHEN exists (select 1 from pg_attribute
                      where attrelid = to_regclass('public.messages')
                        and attname = 'is_announcement') then 'yes' else 'NO' end) AS announcement_column,
  (SELECT CASE WHEN exists (select 1 from pg_attribute
                      where attrelid = to_regclass('public.groups')
                        and attname = 'members_can_post') then 'yes' else 'NO' end) AS members_can_post_column,
  -- nothing was lost
  (SELECT count(*) FROM public.profiles) AS profiles_kept,
  (SELECT count(*) FROM public.posts) AS posts_kept,
  (SELECT count(*) FROM public.messages) AS messages_kept;
