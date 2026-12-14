"use client";

import Link from"next/link";
import type { KeyboardEventHandler, MouseEvent, ReactElement, ReactNode, Ref } from"react";
import { isValidElement, cloneElement } from"react";
import { cn } from"@/lib/utils";
import { isDownloadRequested, shouldOpenLinkInNewTab } from"@/lib/link-opening-policy.mjs";
import { useOptionalSiteLocale } from"@/components/ui/site-preferences-provider";

export type ButtonTone =
  | "primary"
  | "secondary"
  | "tertiary"
  | "important"
  | "critical"
  | "destructive";
export type ButtonSize ="sm" |"md" |"lg";
export type ButtonVariant ="default" |"pill" |"ghost";
export type ButtonWidth ="auto" |"wide";
export type CmmButtonGroupLayout ="inline" |"two-column";

export interface CmmButtonProps {
 children: ReactNode;
 href?: string;
 rel?: string;
 download?: boolean | string;
 openInNewTab?: boolean;
 prefetch?: boolean;
 onClick?: () => void;
 tone?: ButtonTone;
 size?: ButtonSize;
 variant?: ButtonVariant;
 width?: ButtonWidth;
 className?: string;
 id?: string;
 disabled?: boolean;
 loading?: boolean;
 ariaLabel?: string;
 title?: string;
 type?:"button" |"submit" |"reset";
 asChild?: boolean;
 role?: string;
 tabIndex?: number;
 ariaControls?: string;
 ariaExpanded?: boolean;
 ariaPressed?: boolean;
 ariaSelected?: boolean;
 onKeyDown?: KeyboardEventHandler<HTMLButtonElement>;
 ref?: Ref<HTMLButtonElement>;
}

type CmmButtonChildProps = {
 children?: ReactNode;
 href?: string;
 className?: string;
 onClick?: (event: MouseEvent<HTMLElement>) => void;
 disabled?: boolean;
 tabIndex?: number;
 title?: string;
 "aria-label"?: string;
 "aria-busy"?: boolean;
 "aria-disabled"?: boolean;
 target?: string;
 rel?: string;
 download?: boolean | string;
};

function mergeRel(relValues: Array<string | undefined>, secure: boolean) {
 const tokens: string[] = [];
 const seen = new Set<string>();
 for (const value of relValues) {
  for (const token of value?.split(/\s+/).filter(Boolean) ?? []) {
   const normalized = token.toLowerCase();
   if (!seen.has(normalized)) {
    seen.add(normalized);
    tokens.push(token);
   }
  }
 }
 if (secure) {
  for (const token of ["noopener", "noreferrer"]) {
   if (!seen.has(token)) tokens.push(token);
  }
 }
 return tokens.length ? tokens.join(" ") : undefined;
}

function describeNewTab(label: string | undefined, locale: "fr" | "en") {
 if (!label) return undefined;
 const notice = locale === "en" ? "opens in a new tab" : "ouvre dans un nouvel onglet";
 return label.toLocaleLowerCase().includes(notice) ? label : `${label} (${notice})`;
}

export function CmmButton({
 children,
 href,
 rel,
 download,
 openInNewTab,
 prefetch = false,
 onClick,
 tone ="secondary",
 size ="md",
 variant ="default",
 width ="auto",
 className,
 id,
 disabled,
 ariaLabel,
 title,
 type ="button",
 asChild = false,
 role,
 tabIndex,
 ariaControls,
 ariaExpanded,
 ariaPressed,
 ariaSelected,
 onKeyDown,
 loading = false,
 ref,
}: CmmButtonProps) {
 const locale = useOptionalSiteLocale();
 const blocked = Boolean(disabled || loading);
 const classes = cn("cmm-button", className);
 const handleClick = (event: MouseEvent<HTMLElement>) => {
  if (blocked) {
   event.preventDefault();
   event.stopPropagation();
   return;
  }

  onClick?.();
 };
 const stateProps = {
  "data-cmm-button-tone": tone,
  "data-cmm-button-size": size,
  "data-cmm-button-variant": variant,
  "data-cmm-button-width": width,
  "data-cmm-button-disabled": disabled ? "true" : undefined,
  "data-cmm-button-loading": loading ? "true" : undefined,
  "aria-busy": loading || undefined,
  "aria-disabled": blocked || undefined,
 };
 const child = asChild && isValidElement(children)
  ? children as ReactElement<CmmButtonChildProps>
  : undefined;
 const childHref = child?.props.href;
 const childDownload = child?.props.download;
 const childTarget = child?.props.target;
 const policyHref = href ?? childHref;
 const effectiveDownload = download ?? childDownload;
 const hasDownload = isDownloadRequested(effectiveDownload);
 const opensInNewTab = Boolean(
  (policyHref && !hasDownload && shouldOpenLinkInNewTab(policyHref, openInNewTab))
  || (childTarget === "_blank" && !hasDownload),
 );
 const linkTarget = opensInNewTab ? "_blank" : undefined;
 const resultingTarget = linkTarget ?? childTarget;
 const linkRel = mergeRel([rel, child?.props.rel], resultingTarget === "_blank");
 const accessibleLabel = opensInNewTab ? describeNewTab(ariaLabel, locale) : ariaLabel;
 const childAccessibleLabel = opensInNewTab
  ? describeNewTab(child?.props["aria-label"], locale)
  : child?.props["aria-label"];

 if (href) {
 return (
 <Link
  href={href}
  id={id}
  prefetch={prefetch}
  target={linkTarget}
  rel={linkRel}
  download={download}
  className={classes}
  onClick={handleClick}
  aria-label={accessibleLabel}
  title={title}
  tabIndex={blocked ? -1 : undefined}
  {...stateProps}
 >
 {children}
 {opensInNewTab && !ariaLabel ? <span className="sr-only"> ({locale === "en" ? "opens in a new tab" : "ouvre dans un nouvel onglet"})</span> : null}
 </Link>
 );
 }

 if (asChild && isValidElement(children)) {
   const childElement = child ?? children as ReactElement<CmmButtonChildProps>;
   const childOnClick = childElement.props.onClick;
   const childProps: Partial<CmmButtonChildProps> & Record<string, unknown> = {
    ...stateProps,
    className: cn(classes, childElement.props.className),
    onClick: (event: MouseEvent<HTMLElement>) => {
     if (blocked) {
      event.preventDefault();
      event.stopPropagation();
      return;
     }

     childOnClick?.(event);
     onClick?.();
    },
    "aria-label": accessibleLabel ?? childAccessibleLabel,
    target: linkTarget ?? childElement.props.target,
    rel: linkRel,
    download: download ?? childElement.props.download,
    title: title ?? childElement.props.title,
    "aria-busy": loading || childElement.props["aria-busy"] || undefined,
    "aria-disabled": blocked || childElement.props["aria-disabled"] || undefined,
    tabIndex: blocked ? -1 : childElement.props.tabIndex,
   };

   if (childElement.type === "button") {
    childProps.disabled = blocked;
   }

   return cloneElement(childElement, childProps, childElement.props.children, opensInNewTab && !ariaLabel && !childElement.props["aria-label"]
    ? <span className="sr-only"> ({locale === "en" ? "opens in a new tab" : "ouvre dans un nouvel onglet"})</span>
    : null);
 }

 return (
 <button
  ref={ref}
  id={id}
  type={type}
  onClick={handleClick}
  onKeyDown={onKeyDown}
  disabled={blocked}
  className={classes}
  aria-label={ariaLabel}
  aria-controls={ariaControls}
  aria-expanded={ariaExpanded}
  aria-pressed={ariaPressed}
  aria-selected={ariaSelected}
  role={role}
  tabIndex={blocked ? -1 : tabIndex}
  title={title}
  {...stateProps}
 >
 {children}
 </button>
 );
}

// Groupe de boutons
export interface CmmButtonGroupProps {
 children: ReactNode;
 className?: string;
 layout?: CmmButtonGroupLayout;
}

export function CmmButtonGroup({ children, className, layout = "inline" }: CmmButtonGroupProps) {
 return (
 <div
  className={cn("cmm-button-group flex flex-wrap items-center gap-2", className)}
  data-cmm-button-group-layout={layout}
 >
 {children}
 </div>
 );
}
