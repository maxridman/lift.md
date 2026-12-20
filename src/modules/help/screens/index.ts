import type { HelpScreenFile } from "../engine/article";
import elevatorBoard from "./elevator-board.json";

/**
 * Screenshot records written by `pnpm help:screens` (ADR-100), one JSON file
 * per article: picture sizes and marker boxes. The pictures are in
 * public/help/<article id>/. A new article with screenshots adds its file here.
 */
export const HELP_SCREENS: Readonly<Record<string, HelpScreenFile>> = {
  "elevator-board": elevatorBoard as HelpScreenFile,
};
