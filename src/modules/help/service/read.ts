import { type ActorContext, authorize, can } from "@/platform/actor";

import { HELP_ARTICLES } from "../articles";
import {
  HELP_DEVICES,
  type HelpArticle,
  type HelpArticleView,
  type HelpLocale,
  type HelpScreenshotView,
  type HelpSection,
  isHelpLocale,
  shotPath,
} from "../engine/article";
import { guideView, type HelpGuideView } from "../engine/guide";
import { findByRoute } from "../engine/match";
import { queryTerms, scoreArticle } from "../engine/search";
import { HELP_SCREENS } from "../screens";

/** One line of the help centre or of a search result. */
export interface HelpListItem {
  id: string;
  section: HelpSection;
  title: string;
  purpose: string;
}

function localeOf(value: string): HelpLocale {
  return isHelpLocale(value) ? value : "ro";
}

/** The reader may see an article when they may open its page (any of its permissions). */
function readable(ctx: ActorContext, article: HelpArticle): boolean {
  return article.permissions.length === 0 || article.permissions.some((p) => can(ctx, p));
}

function visible(ctx: ActorContext): HelpArticle[] {
  return HELP_ARTICLES.filter((a) => readable(ctx, a));
}

/** The article's screenshots taken in `locale` (a shot not yet taken is left out). */
function screenshots(article: HelpArticle, locale: HelpLocale): HelpScreenshotView[] {
  const file = HELP_SCREENS[article.id] ?? {};
  const captions = article.text[locale].captions ?? [];
  return (article.screenshots ?? []).flatMap((id, i) => {
    const taken = file[id]?.[locale] ?? {};
    const pictures = HELP_DEVICES.flatMap((device) => {
      const shot = taken[device];
      return shot ? [{ device, src: shotPath(article.id, id, locale, device), ...shot }] : [];
    });
    return pictures.length
      ? [{ id, caption: captions[i] ?? article.text[locale].title, pictures }]
      : [];
  });
}

function view(ctx: ActorContext, article: HelpArticle, locale: HelpLocale): HelpArticleView {
  const related = (article.related ?? [])
    .map((id) => HELP_ARTICLES.find((a) => a.id === id))
    .filter((a): a is HelpArticle => a !== undefined && readable(ctx, a))
    .map((a) => ({ id: a.id, title: a.text[locale].title }));
  return {
    id: article.id,
    section: article.section,
    text: article.text[locale],
    related,
    screenshots: screenshots(article, locale),
    // Whoever can't finish the job isn't shown how to do it on their screen (ADR-105).
    guides: (article.guides ?? [])
      .filter((g) => g.permissions.every((p) => can(ctx, p)))
      .flatMap((g) => {
        const how = article.text[locale].howTo[g.howTo];
        return how ? [guideView(g, how)] : [];
      }),
  };
}

function listItem(article: HelpArticle, locale: HelpLocale): HelpListItem {
  const text = article.text[locale];
  return { id: article.id, section: article.section, title: text.title, purpose: text.purpose };
}

/** The article for the page at `path` (without the locale), or null when there is none the reader may see. */
export async function getHelpForPage(
  ctx: ActorContext,
  input: { path: string; locale: string },
): Promise<HelpArticleView | null> {
  authorize(ctx, "help.read");
  const article = findByRoute(HELP_ARTICLES, input.path);
  if (!article || !readable(ctx, article)) return null;
  return view(ctx, article, localeOf(input.locale));
}

/** One article by id, or null (the page then answers 404). */
export async function getHelpArticle(
  ctx: ActorContext,
  input: { id: string; locale: string },
): Promise<HelpArticleView | null> {
  authorize(ctx, "help.read");
  const article = HELP_ARTICLES.find((a) => a.id === input.id);
  if (!article || !readable(ctx, article)) return null;
  return view(ctx, article, localeOf(input.locale));
}

/** One on-screen guide by id; null unless the reader sees its article and has every right it needs. */
export async function getHelpGuide(
  ctx: ActorContext,
  input: { id: string; locale: string },
): Promise<HelpGuideView | null> {
  authorize(ctx, "help.read");
  const article = HELP_ARTICLES.find((a) => a.guides?.some((g) => g.id === input.id));
  if (!article || !readable(ctx, article)) return null;
  return view(ctx, article, localeOf(input.locale)).guides.find((g) => g.id === input.id) ?? null;
}

/** Every article the reader may see, for the help centre's table of contents. */
export async function listHelpArticles(
  ctx: ActorContext,
  input: { locale: string },
): Promise<HelpListItem[]> {
  authorize(ctx, "help.read");
  const locale = localeOf(input.locale);
  return visible(ctx)
    .map((a) => listItem(a, locale))
    .sort((a, b) => a.title.localeCompare(b.title, locale));
}

/** Articles containing every word of the query, best first. */
export async function searchHelp(
  ctx: ActorContext,
  input: { query: string; locale: string },
): Promise<HelpListItem[]> {
  authorize(ctx, "help.read");
  const locale = localeOf(input.locale);
  const terms = queryTerms(input.query.slice(0, 200));
  return visible(ctx)
    .map((a) => ({ a, score: scoreArticle(a.text[locale], terms) }))
    .filter((r) => r.score > 0)
    .sort((x, y) => y.score - x.score)
    .map((r) => listItem(r.a, locale));
}
