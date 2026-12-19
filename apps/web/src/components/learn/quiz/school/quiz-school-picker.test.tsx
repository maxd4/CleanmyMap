import * as React from "react";
import type { ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { describe, expect, it, vi } from "vitest";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
vi.mock("next/link", () => ({
  default: ({ href, children, ...props }: ComponentProps<"a">) => <a href={href} {...props}>{children}</a>,
}));

import { QuizSchoolPicker } from "./quiz-school-picker";

describe("school/QuizSchoolPicker", () => {
  it("shows a link to the school workshop kit", () => {
    const markup = renderToStaticMarkup(
      React.createElement(QuizSchoolPicker, {
        locale: "fr",
        collectiveMode: true,
        onToggleCollectiveMode: () => undefined,
        onLaunchSchoolSession: () => undefined,
        onBackToAccessType: () => undefined,
      }),
    );

    expect(markup).toContain("Mode École");
    expect(markup).toContain("Voir le kit enseignant");
    expect(markup).toContain("Mode collectif activé");
    expect(markup).toContain("6e");
    expect(markup).toContain("5e");
    expect(markup).toContain("4e");
    expect(markup).toContain("3e");
    expect(markup).not.toContain("onSelectSchoolLevel");
  });

  it("selects a class and session format before launching the requested session", async () => {
    const launch = vi.fn();
    const back = vi.fn();
    const toggle = vi.fn();
    const element = <QuizSchoolPicker locale="en" collectiveMode={false} onToggleCollectiveMode={toggle} onLaunchSchoolSession={launch} onBackToAccessType={back} />;
    const markup = renderToStaticMarkup(element);
    expect(markup).toContain("Choose a grade");
    expect(markup).toContain("30-minute quiz");

    let renderer!: ReactTestRenderer;
    act(() => { renderer = create(element); });
    const buttons = renderer.root.findAllByType("button");
    await act(() => buttons.find((button) => rendererText(button).includes("Back"))!.props.onClick());
    const level = renderer.root.findAllByType("button").find((button) => rendererText(button).includes("Grade 8"));
    await act(() => level!.props.onClick());
    const workshop = renderer.root.findAllByType("button").find((button) => rendererText(button).includes("60-minute workshop"));
    await act(() => workshop!.props.onClick());
    const cta = renderer.root.findAllByType("button").find((button) => rendererText(button).includes("Launch the session"));
    await act(() => cta!.props.onClick());
    expect(back).toHaveBeenCalledOnce();
    expect(launch).toHaveBeenCalledWith("4e", "atelier-60");
    act(() => renderer.unmount());
  });
});

function rendererText(node: import("react-test-renderer").ReactTestInstance): string {
  return node.children.map((child) => typeof child === "string" ? child : rendererText(child)).join("");
}
