"use client";

import { createContext, useContext } from "react";

export interface StoryViewerContextValue {
  /** Opens the story viewer on somebody's stories. */
  openStory: (authorId: string) => void;
  /** Closes the viewer. */
  closeStory: () => void;
  /** Whose stories are on screen, or null when the viewer is closed. */
  openAuthorId: string | null;
  /** True while the viewer is open. */
  isOpen: boolean;
}

/**
 * Kept in its own file so that the avatar can read it without pulling the
 * viewer in: the viewer renders avatars, so importing it from the avatar
 * would make a circle.
 */
export const StoryViewerContext = createContext<StoryViewerContextValue>({
  openStory: () => {},
  closeStory: () => {},
  openAuthorId: null,
  isOpen: false,
});

/**
 * The one story viewer for the whole site.
 *
 * Every surface — the feed, a profile, the messages list, a comment — opens
 * stories through this, so a picture of somebody behaves the same everywhere:
 * a story they have not seen yet opens the story, and anything else opens
 * their profile.
 */
export function useStoryViewer() {
  return useContext(StoryViewerContext);
}
