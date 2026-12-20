import type { PostKind, PostStatus } from "../engine/news";

/** One line of the feed, ready to show (built on the server in the reader's language). */
export interface NewsItemView {
  key: string;
  type: "release" | PostKind;
  href: string;
  /** A post's title; versions are named by the screen ("Version …"). */
  title: string | null;
  /** The release name, for versions. */
  release: string | null;
  /** First lines of the text, or the number of changes for a version. */
  summary: string;
  changes: number;
  at: string;
  pinned: boolean;
  unread: boolean;
  status: PostStatus | null;
}

export interface ReleaseView {
  name: string;
  date: string;
  key: string;
  read: boolean;
  sections: {
    section: string;
    items: {
      id: string;
      text: string;
      help: { id: string; title: string } | null;
      suggestedBy: { id: string; number: number; title: string; author: string }[];
    }[];
  }[];
}

/** The tabs of the News page (a plain module, so the server page can read the list). */
export const NEWS_SIDES = ["all", "release", "event", "important", "proposed", "mine"] as const;
export type NewsSide = (typeof NEWS_SIDES)[number];
