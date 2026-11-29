"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { cn, getAvatarUrl } from "@/lib/utils";
import { useStoryRings } from "@/components/layout/StoryRingProvider";
import { useStoryViewer } from "@/components/stories/StoryViewerContext";
import { GenderSilhouette, hasGender } from "@/components/ui/GenderSilhouette";
import { StoryRing } from "@/components/stories/StoryRing";

interface AvatarProps {
  src?: string | null;
  name: string;
  size?: number;
  className?: string;
  ring?: boolean;
  online?: boolean;
  userId?: string;
  gender?: string | null;
  /**
   * The person's handle. When it is given, the picture becomes the one place
   * on the site that decides where a click goes: a story they have not seen
   * yet opens the story, anything else opens their profile. Leave it out and
   * the picture stays a plain picture.
   */
  username?: string | null;
  /** Runs on top of the usual behaviour — used to close a dialog that opened the picture. */
  onActivate?: () => void;
}

export function Avatar({ src, name, size = 40, className, ring = false, online = false, userId, gender, username, onActivate }: AvatarProps) {
  const fallback = getAvatarUrl(name, size * 2);
  const imgSrc = src || fallback;
  const [broken, setBroken] = useState(false);
  const storyRings = useStoryRings();
  const hasStory = !!userId && storyRings.has(userId);
  const showRing = ring || hasStory;
  // A person who picked a gender gets the silhouette instead of their initials.
  // Until migration 038 lands nobody has a gender, so every avatar stays as it is.
  const showSilhouette = hasGender(gender) && (!src || broken);

  const picture = (
    <>
      {showRing && (
        // The ring is drawn around the picture, never over it: the picture
        // keeps its own colours and shape, and only gains a champagne edge.
        <StoryRing size={size} seen={!hasStory} thickness={hasStory ? 3 : 2} />
      )}
      {showSilhouette ? (
        <span className="relative z-[1] block h-full w-full">
          <GenderSilhouette gender={gender} className="h-full w-full" title={name} />
        </span>
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={imgSrc}
          alt={name}
          width={size}
          height={size}
          className="relative z-[1] rounded-full object-cover bg-gray-100"
          style={{ width: size, height: size }}
          onError={(e) => {
            const target = e.currentTarget;
            if (target.src !== fallback) target.src = fallback;
            if (hasGender(gender)) setBroken(true);
          }}
          loading="lazy"
        />
      )}
      {online && (
        <span
          className="absolute bottom-0 right-0 rounded-full border-2"
          style={{
            width: 10, height: 10,
            backgroundColor: "rgb(var(--a-500))",
            borderColor: "var(--bg-card)",
          }}
        />
      )}
    </>
  );

  // No handle: the picture is just a picture.
  if (!username) {
    return (
      <div
        className={cn("relative flex-shrink-0 inline-block", className)}
        style={{ width: size, height: size }}
      >
        {picture}
      </div>
    );
  }

  // A handle: one rule for the whole site. A story they have not seen yet
  // opens the story viewer; anything else opens their profile.
  return (
    <AvatarButton
      username={username}
      name={name}
      userId={userId}
      hasStory={hasStory}
      size={size}
      className={className}
      picture={picture}
      onActivate={onActivate}
    />
  );
}

function AvatarButton({
  username,
  name,
  userId,
  hasStory,
  size,
  className,
  picture,
  onActivate,
}: {
  username: string;
  name: string;
  userId?: string;
  hasStory: boolean;
  size: number;
  className?: string;
  picture: React.ReactNode;
  onActivate?: () => void;
}) {
  const router = useRouter();
  const { openStory } = useStoryViewer();

  const label = hasStory ? `View ${name}'s story` : `View ${name}'s profile`;

  return (
    <button
      type="button"
      onClick={() => {
        onActivate?.();
        if (hasStory && userId) openStory(userId);
        else router.push(`/profile/${username}`);
      }}
      aria-label={label}
      title={label}
      className={cn(
        "relative flex-shrink-0 inline-block appearance-none border-0 bg-transparent p-0 m-0 cursor-pointer rounded-full",
        "focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[rgb(var(--a-600))]",
        className
      )}
      style={{ width: size, height: size }}
    >
      {picture}
    </button>
  );
}
