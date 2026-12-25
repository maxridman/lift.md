"use client";

import { BookOpen, Lightbulb, MousePointerClick, Volume2 } from "lucide-react";
import { useTranslations } from "next-intl";

import { Link } from "@/i18n/navigation";
import { Badge, Button, buttonVariants, Spinner } from "@/ui";

import type { QuestionView } from "../service/ask";

export interface AnswerProps {
  question: QuestionView;
  /** The panel stopped waiting for this one. */
  tired: boolean;
  /** Play as soon as it is ready: the person asked for it here, not in an earlier visit. */
  autoPlay: boolean;
  suggestHref?: string;
  onLookAgain: () => void;
  onListen: () => void;
  onShow: (guideId: string) => void;
  /** A link of the answer was followed. */
  onLeave: () => void;
}

/** One question with its answer: the words, where they come from, and what to do next. */
export function AssistantAnswer(props: AnswerProps) {
  const { question } = props;
  const t = useTranslations("assistant");
  return (
    <li className="flex flex-col gap-2">
      <p className="ms-8 self-end rounded-lg bg-primary-subtle px-3 py-2 text-body whitespace-pre-line text-text">
        {question.text ?? t(question.state === "pending" ? "hearing" : "voiceQuestion")}
      </p>
      <div className="me-8 flex flex-col items-start gap-3 rounded-lg border border-border bg-surface px-3 py-2">
        <Body {...props} />
      </div>
    </li>
  );
}

function Body({ question, tired, onLookAgain, suggestHref, ...rest }: AnswerProps) {
  const t = useTranslations("assistant");
  if (question.state === "pending") {
    return tired ? (
      <>
        <p className="text-body text-text">{t("slow")}</p>
        <Button size="sm" variant="secondary" onClick={onLookAgain}>
          {t("lookAgain")}
        </Button>
      </>
    ) : (
      <p className="flex items-center gap-2 text-body text-text-muted">
        <Spinner className="size-4" />
        {t("thinking")}
      </p>
    );
  }
  if (question.state === "failed") {
    return (
      <p className="text-body text-danger">{t(`failures.${question.failure ?? "unavailable"}`)}</p>
    );
  }
  return (
    <>
      {question.companyRule ? <Badge tone="info">{t("companyRule")}</Badge> : null}
      <p className="text-body whitespace-pre-line text-text">
        {question.answer || t("notCovered")}
      </p>
      {question.guide ? (
        <Button
          size="sm"
          iconLeft={<MousePointerClick />}
          onClick={() => rest.onShow(question.guide!.id)}
          title={question.guide.title}
          data-testid="assistant-show"
        >
          {t("show")}
        </Button>
      ) : null}
      {question.articles.length ? (
        <ul className="flex flex-col gap-1" aria-label={t("sources")}>
          {question.articles.map((article) => (
            <li key={article.id}>
              <Link
                href={`/help/${article.id}`}
                onClick={rest.onLeave}
                className="inline-flex items-center gap-1.5 text-secondary text-primary underline underline-offset-2"
              >
                <BookOpen aria-hidden="true" className="size-3.5" />
                {article.title}
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
      {question.state === "not_covered" && suggestHref ? (
        <Link
          href={suggestHref}
          onClick={rest.onLeave}
          className={buttonVariants({ variant: "secondary", size: "sm" })}
          data-testid="assistant-suggest"
        >
          <Lightbulb aria-hidden="true" className="size-4" />
          {t("suggest")}
        </Link>
      ) : null}
      {question.answer ? <Speech question={question} tired={tired} {...rest} /> : null}
    </>
  );
}

function Speech({
  question,
  tired,
  autoPlay,
  onListen,
}: Pick<AnswerProps, "question" | "tired" | "autoPlay" | "onListen">) {
  const t = useTranslations("assistant");
  if (question.speech === "ready") {
    return (
      // The same words stand above it.
      <audio
        controls
        autoPlay={autoPlay}
        src={`/api/v1/assistant/questions/${question.id}/speech`}
        aria-label={t("spokenAnswer")}
        className="h-10 w-full"
      />
    );
  }
  if (question.speech === "pending" && !tired) {
    return (
      <p className="flex items-center gap-2 text-secondary text-text-muted">
        <Spinner className="size-4" />
        {t("preparingSpeech")}
      </p>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button size="sm" variant="ghost" iconLeft={<Volume2 />} onClick={onListen}>
        {t("listen")}
      </Button>
      {question.speech === "failed" ? (
        <p className="text-secondary text-danger">{t("speechFailed")}</p>
      ) : null}
    </div>
  );
}
