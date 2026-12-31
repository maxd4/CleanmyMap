"use client";

import type { ReactNode } from "react";
import { CmmCard } from "@/components/ui/cmm-card";
import type { LocalizedText, QuestLocale } from "@/lib/gamification/quest/quest-types";

export function QuestSectionFrame(props: {
  title: string;
  subtitle: string;
  headingLevel?: "h1" | "h2";
  headerActions?: ReactNode;
  children: ReactNode;
}) {
  const Heading = props.headingLevel === "h1" ? "h1" : "h2";
  return (
    <CmmCard as="section" tone="slate" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <Heading
            className={
              props.headingLevel === "h1" ? "text-xl font-semibold" : "text-base font-semibold"
            }
          >
            {props.title}
          </Heading>
          <p className="text-sm text-muted-foreground">{props.subtitle}</p>
        </div>
        {props.headerActions ? (
          <div className="flex flex-wrap items-center gap-2">{props.headerActions}</div>
        ) : null}
      </div>
      {props.children}
    </CmmCard>
  );
}

export function QuestQuoteBlock(props: {
  text: LocalizedText | null | undefined;
  attribution?: string | null;
  locale: QuestLocale;
}) {
  if (!props.text) return null;
  return (
    <blockquote className="border-l-2 border-muted pl-3 text-sm italic text-muted-foreground">
      <p>{props.text[props.locale]}</p>
      {props.attribution ? (
        <footer className="mt-1 not-italic text-xs">{props.attribution}</footer>
      ) : null}
    </blockquote>
  );
}
