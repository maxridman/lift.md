"use client";
import { ChevronRight, ChevronsLeft } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "../primitives/button";

/** Keyset pagination: forward via `nextCursor`, back to the first page; browser back for previous. */
export interface PaginationProps {
  nextCursor: string | null;
  isFirstPage: boolean;
  onNext: (cursor: string) => void;
  onFirst: () => void;
  summary?: React.ReactNode;
}

export function Pagination({ nextCursor, isFirstPage, onNext, onFirst, summary }: PaginationProps) {
  const t = useTranslations("ui.pagination");
  return (
    <nav aria-label={t("label")} className="flex items-center justify-between gap-3">
      <span className="text-secondary text-text-muted">{summary}</span>
      <div className="flex items-center gap-2">
        <Button
          variant="secondary"
          size="sm"
          disabled={isFirstPage}
          onClick={onFirst}
          iconLeft={<ChevronsLeft />}
        >
          {t("first")}
        </Button>
        <Button
          variant="secondary"
          size="sm"
          disabled={!nextCursor}
          onClick={() => nextCursor && onNext(nextCursor)}
          iconRight={<ChevronRight />}
        >
          {t("next")}
        </Button>
      </div>
    </nav>
  );
}
