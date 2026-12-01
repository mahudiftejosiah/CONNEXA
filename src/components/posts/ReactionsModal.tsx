"use client";

import Link from "next/link";
import { Heart, Users } from "lucide-react";
import { Modal } from "@/components/ui/Modal";
import { Avatar } from "@/components/ui/Avatar";
import type { MiniProfile } from "@/lib/supabase/types";

interface ReactionsModalProps {
  open: boolean;
  onClose: () => void;
  faces: MiniProfile[];
  total: number;
  /** The name of the person who wrote the post, for the heading. */
  postAuthor?: string;
}

/**
 * Who liked this.
 *
 * Clicking the number under a post opens this list: every person who liked
 * it, with their picture and their name. Each name is a link to their
 * profile, so a reader can go straight there.
 */
export function ReactionsModal({ open, onClose, faces, total, postAuthor }: ReactionsModalProps) {
  return (
    <Modal open={open} onClose={onClose} title="People who liked this" size="sm">
      <div className="space-y-3">
        <p className="text-sm text-[var(--text-secondary)]">
          {total} {total === 1 ? "person" : "people"}
          {postAuthor ? ` liked ${postAuthor}'s post.` : " liked this post."}
        </p>

        {faces.length === 0 ? (
          <div className="py-6 text-center">
            <Users className="w-7 h-7 mx-auto text-[var(--text-secondary)]" />
            <p className="text-sm text-[var(--text-secondary)] mt-2">
              The names are not available right now.
            </p>
          </div>
        ) : (
          <div className="max-h-[55vh] overflow-y-auto -mx-1">
            {faces.map((f) => (
              <Link
                key={f.id}
                href={`/profile/${f.username}`}
                onClick={onClose}
                className="flex items-center gap-3 px-1 py-2 rounded-xl hover:bg-[var(--border)] transition-colors"
              >
                <Avatar
                  src={f.avatar_url}
                  name={f.display_name}
                  size={40}
                  username={f.username}
                  userId={f.id}
                  gender={f.gender ?? null}
                />
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[var(--text-primary)] truncate">
                    {f.display_name}
                  </p>
                  <p className="text-xs text-[var(--text-secondary)] truncate">@{f.username}</p>
                </div>
                <Heart className="w-4 h-4 ml-auto text-red-500 fill-red-500 flex-shrink-0" />
              </Link>
            ))}
          </div>
        )}
      </div>
    </Modal>
  );
}
