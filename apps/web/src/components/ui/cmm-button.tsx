"use client";

import Link from"next/link";
import type { KeyboardEventHandler, MouseEvent, ReactElement, ReactNode, Ref } from"react";
import { isValidElement, cloneElement } from"react";
import { cn } from"@/lib/utils";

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

const CONSULTABLE_DOCUMENT = /\.(?:pdf|png|jpe?g|gif|webp|svg|avif|txt|md|docx?|xlsx?|pptx?)(?:$|[?#])/i;

function shouldOpenInNewTab(href: string, explicit?: boolean) {
 if (/^(?:mailto|tel):/i.test(href)) return false;
 if (explicit === true) return true;
 if (CONSULTABLE_DOCUMENT.test(href)) return true;

 try {
  const url = new URL(href, "https://cleanmymap.invalid");
  if (url.protocol !== "http:" && url.protocol !== "https:") return false;
  if (url.origin !== "https://cleanmymap.invalid") return true;
  return url.pathname.startsWith("/docs/") || url.pathname.startsWith("/documentation/");
 } catch {
  return false;
 }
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
 const childHref = asChild && isValidElement(children)
  ? (children.props as CmmButtonChildProps & { href?: string }).href
  : undefined;
 const childDownload = asChild && isValidElement(children)
  ? (children.props as CmmButtonChildProps).download
  : undefined;
 const policyHref = href ?? childHref;
 const effectiveDownload = download ?? childDownload;
 const opensInNewTab = Boolean(policyHref && effectiveDownload === undefined && shouldOpenInNewTab(policyHref, openInNewTab));
 const linkTarget = opensInNewTab ? "_blank" : undefined;
 const linkRel = linkTarget === "_blank"
  ? Array.from(new Set([...(rel ?? "").split(/\s+/).filter(Boolean), "noopener", "noreferrer"])).join(" ")
  : rel;
 const accessibleLabel = ariaLabel && opensInNewTab ? `${ariaLabel} (ouvre dans un nouvel onglet)` : ariaLabel;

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
 {opensInNewTab && !ariaLabel ? <span className="sr-only"> (ouvre dans un nouvel onglet)</span> : null}
 </Link>
 );
 }

 if (asChild && isValidElement(children)) {
   const child = children as ReactElement<CmmButtonChildProps>;
   const childOnClick = child.props.onClick;
   const childProps: Partial<CmmButtonChildProps> & Record<string, unknown> = {
    ...stateProps,
    className: cn(classes, child.props.className),
    onClick: (event: MouseEvent<HTMLElement>) => {
     if (blocked) {
      event.preventDefault();
      event.stopPropagation();
      return;
     }

     childOnClick?.(event);
     onClick?.();
    },
    "aria-label": accessibleLabel ?? (opensInNewTab && child.props["aria-label"]
      ? `${child.props["aria-label"]} (ouvre dans un nouvel onglet)`
      : child.props["aria-label"]),
    target: linkTarget ?? child.props.target,
    rel: linkRel ?? child.props.rel,
    download: download ?? child.props.download,
    title: title ?? child.props.title,
    "aria-busy": loading || child.props["aria-busy"] || undefined,
    "aria-disabled": blocked || child.props["aria-disabled"] || undefined,
    tabIndex: blocked ? -1 : child.props.tabIndex,
   };

   if (child.type === "button") {
    childProps.disabled = blocked;
   }

   return cloneElement(child, childProps, child.props.children, opensInNewTab && !ariaLabel && !child.props["aria-label"]
    ? <span className="sr-only"> (ouvre dans un nouvel onglet)</span>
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
