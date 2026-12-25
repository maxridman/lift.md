import { useTranslations } from "next-intl";

import { Link } from "@/i18n/navigation";
import { Alert, Card, cn, FoldCard, ImageMarkers } from "@/ui";

import type { HelpArticleView, HelpScreenshotView } from "../engine/article";
import { GuideButton } from "./guide-button";

/** Wide screens get the desktop picture and phones the phone one, when both were taken. */
function Screenshot({ shot }: { shot: HelpScreenshotView }) {
  const both = shot.pictures.length > 1;
  return (
    <>
      {shot.pictures.map((p) => (
        <div
          key={p.device}
          data-device={p.device}
          className={cn(
            both && (p.device === "phone" ? "sm:hidden" : "max-sm:hidden"),
            p.device === "phone" && "max-w-sm",
          )}
        >
          <ImageMarkers
            src={p.src}
            alt={shot.caption}
            caption={shot.caption}
            width={p.width}
            height={p.height}
            markers={p.markers}
          />
        </div>
      ))}
    </>
  );
}

/**
 * One help article (ADR-100), in the fixed order every window is explained:
 * what it is for, who sees it, the screen part by part, how to, statuses,
 * common mistakes, related windows. Used by the Help tab and /help/<id>.
 */
export function HelpArticle({
  article,
  headingLevel = 2,
}: {
  article: HelpArticleView;
  headingLevel?: 1 | 2;
}) {
  const t = useTranslations("help");
  const { text } = article;
  const Title = headingLevel === 1 ? "h1" : "h2";
  return (
    <article
      className="flex max-w-4xl flex-col gap-section"
      data-testid="help-article"
      data-article={article.id}
    >
      <header className="flex flex-col gap-2">
        <Title className="text-page-title text-text">{text.title}</Title>
        <p className="max-w-3xl text-body text-text-muted">{text.purpose}</p>
      </header>

      <Card title={t("access")}>
        <ul className="flex list-disc flex-col gap-1 ps-5 text-body text-text">
          {text.access.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </Card>

      <Card title={t("screen")}>
        {article.screenshots.length ? (
          <div className="mb-5 flex flex-col gap-5">
            {article.screenshots.map((shot) => (
              <Screenshot key={shot.id} shot={shot} />
            ))}
          </div>
        ) : null}
        <ol className="flex flex-col gap-3">
          {text.screen.map((part, i) => (
            <li key={part.label} className="flex gap-3">
              <span
                aria-hidden="true"
                className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary text-secondary font-semibold text-on-primary numeric"
              >
                {i + 1}
              </span>
              <p className="text-body text-text">
                <span className="font-medium">{part.label}.</span>{" "}
                <span className="text-text-muted">{part.text}</span>
              </p>
            </li>
          ))}
        </ol>
      </Card>

      <section className="flex flex-col gap-3" aria-labelledby={`${article.id}-howto`}>
        <h2 id={`${article.id}-howto`} className="text-section-title text-text">
          {t("howTo")}
        </h2>
        {text.howTo.map((how, i) => (
          <FoldCard key={how.title} title={how.title} defaultOpen={i === 0}>
            <div className="flex flex-col gap-3">
              <ol className="flex list-decimal flex-col gap-1.5 ps-5 text-body text-text">
                {how.steps.map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
              {article.guides
                .filter((g) => g.howTo === i)
                .map((g) => (
                  <GuideButton key={g.id} guide={g} />
                ))}
              {how.note ? <Alert tone="info">{how.note}</Alert> : null}
            </div>
          </FoldCard>
        ))}
      </section>

      {text.statuses?.length ? (
        <Card title={t("statuses")}>
          <dl className="grid gap-x-6 gap-y-2 text-body sm:grid-cols-3">
            {text.statuses.map((s) => (
              <div key={s.label} className="contents">
                <dt className="font-medium text-text">{s.label}</dt>
                <dd className="text-text-muted sm:col-span-2">{s.text}</dd>
              </div>
            ))}
          </dl>
        </Card>
      ) : null}

      {text.mistakes?.length ? (
        <Card title={t("mistakes")}>
          <dl className="flex flex-col gap-3 text-body">
            {text.mistakes.map((m) => (
              <div key={m.problem} className="flex flex-col gap-0.5">
                <dt className="font-medium text-text">{m.problem}</dt>
                <dd className="text-text-muted">{m.fix}</dd>
              </div>
            ))}
          </dl>
        </Card>
      ) : null}

      {article.related.length ? (
        <Card title={t("related")}>
          <ul className="flex flex-col gap-1 text-body">
            {article.related.map((r) => (
              <li key={r.id}>
                <Link
                  href={`/help/${r.id}`}
                  className="text-primary underline-offset-2 hover:underline"
                >
                  {r.title}
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
    </article>
  );
}
