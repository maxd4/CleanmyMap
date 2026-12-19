import { createRef } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { act, create } from "react-test-renderer";
import { describe, expect, it, vi } from "vitest";
import { ChatComposerAttachmentPreview, ChatComposerInputBar, ChatComposerMentions, getChatComposerAvailability, handleChatComposerFileSelection } from "./chat-composer-input";

const notifyNetworkToast = vi.hoisted(() => vi.fn());
vi.mock("@/lib/errors/network-toast", () => ({ notifyNetworkToast }));
vi.mock("./ui/chat-share-link-action", () => ({ ChatShareLinkAction: ({ onClose, onInsertLink }: { onClose: () => void; onInsertLink?: (url: string) => void }) => <button type="button" onClick={() => { onInsertLink?.("https://example.org"); onClose(); }}>Partager un lien</button> }));
vi.mock("next/navigation", () => ({ usePathname: () => "/sections/messagerie", useSearchParams: () => new URLSearchParams("tab=dm") }));
vi.mock("@/lib/auth/use-location-hash", () => ({ useLocationHash: () => "#conversation" }));
import { ChatComposerGuestHint, ChatComposerGuestHintFallback } from "./chat-composer-input";

describe("ChatComposerInputBar", () => {
  it("renders a four-line resizable message field capped at 2000 characters", () => {
    const markup = renderToStaticMarkup(<ChatComposerInputBar
      activeChannelType="community"
      canAttach
      canChooseAnnouncement={false}
      canChoosePoll={false}
      composerMode="message"
      fileInputRef={createRef<HTMLInputElement>()}
      isLight
      isSending={false}
      isToolsOpen={false}
      isUploading={false}
      message=""
      onFileSelection={vi.fn()}
      onKeyDown={vi.fn()}
      onMessageChange={vi.fn()}
      onOpenFileInput={vi.fn()}
      onSelectMode={vi.fn()}
      onToggleTools={vi.fn()}
      placeholder="Écrire un message"
      selectedRecipient={null}
      userId="member-1"
      canSubmit={false}
    />);

    expect(markup).toContain('aria-label="Message"');
    expect(markup).toContain('rows="4"');
    expect(markup).toContain('maxLength="2000"');
    expect(markup).toContain("resize-y");
  });

  it("keeps message entry unavailable to guests and while busy", () => {
    expect(getChatComposerAvailability({
      activeChannelType: "community",
      canSubmit: true,
      placeholder: "Écrire",
      selectedRecipient: null,
      isSending: false,
      isUploading: false,
    })).toMatchObject({ isInputDisabled: true, isSubmitDisabled: true });

    expect(getChatComposerAvailability({
      activeChannelType: "community",
      canSubmit: true,
      placeholder: "Écrire",
      selectedRecipient: null,
      userId: "member-1",
      isSending: false,
      isUploading: true,
    })).toMatchObject({ isInputDisabled: true, isSubmitDisabled: true });
  });

  it("routes real composer input, mode, attachment, and share-link interactions to their owners", async () => {
    const callbacks = { file: vi.fn(), key: vi.fn(), change: vi.fn(), open: vi.fn(), mode: vi.fn(), tools: vi.fn(), link: vi.fn() };
    const ref = createRef<HTMLInputElement>();
    const markup = <ChatComposerInputBar activeChannelType="community" canAttach canChooseAnnouncement canChoosePoll composerMode="poll" fileInputRef={ref} isLight isSending={false} isToolsOpen isUploading={false} message="Bilan" onFileSelection={callbacks.file} onInsertLink={callbacks.link} onKeyDown={callbacks.key} onMessageChange={callbacks.change} onOpenFileInput={callbacks.open} onSelectMode={callbacks.mode} onToggleTools={callbacks.tools} placeholder="Écrire" selectedRecipient={null} userId="member-1" canSubmit />;
    let tree!: ReturnType<typeof create>; act(() => { tree = create(markup); });
    await act(() => tree.root.findByType("textarea").props.onChange({ target: { value: "Bonjour" } }));
    await act(() => tree.root.findByType("textarea").props.onKeyDown({ key: "Enter" }));
    await act(() => tree.root.findAllByType("button").find(button => button.children.join("").includes("Options d’écriture"))?.props.onClick());
    await act(() => tree.root.findAllByType("button").find(button => button.children.join("").includes("Écrire un message"))?.props.onClick());
    await act(() => tree.root.findAllByType("button").find(button => button.children.join("").includes("Pièce jointe"))?.props.onClick());
    await act(() => tree.root.findAllByType("button").find(button => button.children.join("").includes("Annonce / Relai"))?.props.onClick());
    await act(() => tree.root.findAllByType("button").find(button => button.children.join("").includes("Sondage"))?.props.onClick());
    await act(() => tree.root.findAllByType("button").find(button => button.children.join("").includes("Partager un lien"))?.props.onClick());
    expect(callbacks.change).toHaveBeenCalled(); expect(callbacks.key).toHaveBeenCalled(); expect(callbacks.tools).toHaveBeenCalled();
    expect(callbacks.open).toHaveBeenCalled(); expect(callbacks.mode).toHaveBeenCalledWith("poll"); expect(callbacks.link).toHaveBeenCalledWith("https://example.org");
    act(() => tree.unmount());
  });

  it("rejects unsupported and oversized documents, accepts supported files, and clears an attachment preview", async () => {
    const onFileChange = vi.fn(); const current = vi.fn(); const ref = { current: { click: vi.fn() } } as never;
    const choose = (file: { name: string; type: string; size: number } | undefined) => {
      const event = { target: { files: file ? [file] : [], value: "selected" } } as never;
      handleChatComposerFileSelection({ event, onFileChange, fileInputRef: ref });
      return event as { target: { value: string } };
    };
    expect(choose({ name: "virus.exe", type: "application/octet-stream", size: 100 }).target.value).toBe("");
    expect(notifyNetworkToast).toHaveBeenCalledWith(expect.objectContaining({ title: "Format de fichier non pris en charge" }));
    expect(choose({ name: "large.pdf", type: "application/pdf", size: 9 * 1024 * 1024 }).target.value).toBe("");
    expect(notifyNetworkToast).toHaveBeenLastCalledWith(expect.objectContaining({ title: "Pièce jointe trop volumineuse" }));
    const valid = { name: "notes.txt", type: "text/plain", size: 100 };
    choose(valid);
    expect(onFileChange).toHaveBeenLastCalledWith(valid);
    let tree!: ReturnType<typeof create>; act(() => { tree = create(<><ChatComposerAttachmentPreview file={valid as File} isLight onRemove={current} /><ChatComposerMentions isLight mentionSuggestions={[{ id: "member", display_name: "Membre", handle: "membre", avatar_url: null }]} onInsertMention={current} /></>); });
    await act(() => tree.root.findAllByType("button")[0].props.onClick());
    await act(() => tree.root.findAllByType("button")[1].props.onClick());
    expect(current).toHaveBeenCalledTimes(2);
    act(() => tree.unmount());
    expect(renderToStaticMarkup(<ChatComposerGuestHint isLight activeChannelType="dm" />)).toContain("pour envoyer un message");
    expect(renderToStaticMarkup(<ChatComposerGuestHintFallback isLight={false} activeChannelType="community" pathname="/sections/messagerie" />)).toContain("pour participer à la discussion");
  });
});
