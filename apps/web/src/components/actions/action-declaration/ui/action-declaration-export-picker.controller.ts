import { useEffect, useMemo, useState } from "react";
import { exportFormAsPdf } from "@/lib/actions/exports/export-form-pdf";
import {
  buildActionDeclarationExportFilename,
  buildActionDeclarationExportPreviewDataUrl,
  buildActionDeclarationShareText,
  downloadActionDeclarationExportImage,
  getActionDeclarationExportBundle,
  getActionDeclarationExportBundles,
  getActionDeclarationExportTargets,
  type ActionDeclarationExportBundleId,
  type ActionDeclarationExportTarget,
} from "@/lib/actions/exports/export-form-media";
import {
  downloadActionDeclarationExportBundle,
  getActionDeclarationExportBundleImageTargets,
} from "@/lib/actions/exports/export-form-bundle";
import {
  createActionDeclarationExportHistoryEntry,
  mergeActionDeclarationExportHistory,
  readActionDeclarationExportHistory,
  writeActionDeclarationExportHistory,
  type ActionDeclarationExportHistoryEntry,
} from "@/lib/actions/exports/export-form-history";
import type { ExportForm } from "@/lib/actions/exports/export-form-contract";
import {
  getDefaultBundleId,
  getDefaultTargetId,
  getOrderedActionDeclarationExportBundles,
  getOrderedActionDeclarationExportTargets,
  resolveActionDeclarationExportTarget,
} from "./action-declaration-export-picker.model";
import { useQaPreviewMode } from "../qa-preview-context";

export type ActionDeclarationExportPickerControllerProps = {
  isOpen: boolean;
  onClose: () => void;
  form: ExportForm;
  actorName: string;
};

type ExportStatus = "idle" | "exporting-single" | "exporting-bundle";

function useCompactViewport(): boolean {
  const [isCompactViewport, setIsCompactViewport] = useState(() => {
    if (typeof window === "undefined") {
      return false;
    }

    return window.matchMedia("(max-width: 767px)").matches;
  });

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }

    const media = window.matchMedia("(max-width: 767px)");
    const update = () => {
      setIsCompactViewport(media.matches);
    };

    update();
    media.addEventListener("change", update);

    return () => {
      media.removeEventListener("change", update);
    };
  }, []);

  return isCompactViewport;
}

export type ActionDeclarationExportPickerController = {
  qaPreview: boolean;
  targets: ReturnType<typeof getActionDeclarationExportTargets>;
  isCompactViewport: boolean;
  onClose: () => void;
  status: ExportStatus;
  errorMessage: string | null;
  shareMessage: string | null;
  history: ActionDeclarationExportHistoryEntry[];
  activeBundle: ReturnType<typeof getActionDeclarationExportBundle>;
  activeBundleImageTargets: ReturnType<typeof getActionDeclarationExportBundleImageTargets>;
  orderedBundles: ReturnType<typeof getOrderedActionDeclarationExportBundles>;
  orderedTargets: ReturnType<typeof getOrderedActionDeclarationExportTargets>;
  selectedTarget: ActionDeclarationExportTarget | undefined;
  previewSrc: string;
  shareText: string;
  shareUrl: string;
  onSelectBundle: (bundleId: ActionDeclarationExportBundleId) => void;
  onSelectTarget: (targetId: ActionDeclarationExportTarget["id"]) => void;
  handleExport: (target: ActionDeclarationExportTarget) => Promise<void>;
  handleDownloadBundle: () => Promise<void>;
  handleShareText: () => Promise<void>;
  handleCopyLink: () => Promise<void>;
  handleNativeShare: () => Promise<void>;
  handleReplayHistoryEntry: (entry: ActionDeclarationExportHistoryEntry) => Promise<void>;
};

type ExportHistorySetter = React.Dispatch<React.SetStateAction<ActionDeclarationExportHistoryEntry[]>>;

function useExportPickerSelection(form: ExportForm, actorName: string, isCompactViewport: boolean, targets: ReturnType<typeof getActionDeclarationExportTargets>, bundles: ReturnType<typeof getActionDeclarationExportBundles>) {
  const [activeBundleId, setActiveBundleId] = useState<ActionDeclarationExportBundleId>(getDefaultBundleId(isCompactViewport));
  const [selectedTargetId, setSelectedTargetId] = useState<ActionDeclarationExportTarget['id']>(getDefaultTargetId(isCompactViewport));
  const activeBundle = useMemo(() => getActionDeclarationExportBundle(activeBundleId), [activeBundleId]);
  const activeBundleImageTargets = useMemo(() => getActionDeclarationExportBundleImageTargets(activeBundleId), [activeBundleId]);
  const orderedBundles = useMemo(() => getOrderedActionDeclarationExportBundles(bundles, isCompactViewport), [bundles, isCompactViewport]);
  const orderedTargets = useMemo(() => getOrderedActionDeclarationExportTargets(targets, activeBundle), [activeBundle, targets]);
  const selectedTarget = resolveActionDeclarationExportTarget(orderedTargets, selectedTargetId, targets);
  const previewSrc = useMemo(() => !selectedTarget || selectedTarget.id === 'pdf' ? '' : buildActionDeclarationExportPreviewDataUrl(form, actorName, selectedTarget.id), [actorName, form, selectedTarget]);
  const shareText = useMemo(() => buildActionDeclarationShareText({ form, actorName, exportLabel: selectedTarget?.label }), [actorName, form, selectedTarget?.label]);
  function selectBundle(bundleId: ActionDeclarationExportBundleId) {
    const bundle = bundles.find((item) => item.id === bundleId);
    if (!bundle) return;
    setActiveBundleId(bundle.id);
    setSelectedTargetId(bundle.previewTargetId);
  }
  function reset() {
    setActiveBundleId(getDefaultBundleId(isCompactViewport));
    setSelectedTargetId(getDefaultTargetId(isCompactViewport));
  }
  return { activeBundle, activeBundleId, activeBundleImageTargets, orderedBundles, orderedTargets, selectedTarget, previewSrc, shareText, selectBundle, selectTarget: setSelectedTargetId, reset };
}

function closeExportPicker({ setStatus, setErrorMessage, setShareMessage, resetSelection, onClose }: {
  setStatus: React.Dispatch<React.SetStateAction<ExportStatus>>; setErrorMessage: React.Dispatch<React.SetStateAction<string | null>>;
  setShareMessage: React.Dispatch<React.SetStateAction<string | null>>; resetSelection: () => void; onClose: () => void;
}) {
  setStatus('idle'); setErrorMessage(null); setShareMessage(null); resetSelection(); onClose();
}

function errorText(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback;
}

async function runSingleExport({ qaPreview, target, form, actorName, setStatus, setErrorMessage, setHistory, close }: {
  qaPreview: boolean; target: ActionDeclarationExportTarget; form: ExportForm; actorName: string;
  setStatus: React.Dispatch<React.SetStateAction<ExportStatus>>; setErrorMessage: React.Dispatch<React.SetStateAction<string | null>>;
  setHistory: ExportHistorySetter; close: () => void;
}) {
  if (qaPreview) return;
  setStatus('exporting-single'); setErrorMessage(null);
  try {
    if (target.id === 'pdf') {
      if (!exportFormAsPdf(form, actorName)) throw new Error("Le navigateur a bloqué l'ouverture du PDF.");
    } else await downloadActionDeclarationExportImage({ form, actorName, presetId: target.id });
    const entry = createActionDeclarationExportHistoryEntry({ filename: buildActionDeclarationExportFilename(form, target.id), label: target.label, sourceLabel: target.label, targetId: target.id, actorName, form });
    entry.generatedAt = new Date().toISOString();
    setHistory((previous) => mergeActionDeclarationExportHistory(previous, [entry])); close();
  } catch (error: unknown) {
    setErrorMessage(errorText(error, "L'export n'a pas pu être généré pour le moment."));
  } finally { setStatus('idle'); }
}

async function runBundleExport({ qaPreview, form, actorName, activeBundle, activeBundleId, targets, setStatus, setErrorMessage, setHistory, close }: {
  qaPreview: boolean; form: ExportForm; actorName: string; activeBundle: ReturnType<typeof getActionDeclarationExportBundle>;
  activeBundleId: ActionDeclarationExportBundleId; targets: ReturnType<typeof getActionDeclarationExportTargets>;
  setStatus: React.Dispatch<React.SetStateAction<ExportStatus>>; setErrorMessage: React.Dispatch<React.SetStateAction<string | null>>;
  setHistory: ExportHistorySetter; close: () => void;
}) {
  if (qaPreview) return;
  setStatus('exporting-bundle'); setErrorMessage(null);
  try {
    const presetIds = await downloadActionDeclarationExportBundle({ form, actorName, bundleId: activeBundleId });
    const generatedAt = new Date().toISOString();
    const entries = presetIds.flatMap((presetId) => {
      const target = targets.find((item) => item.id === presetId);
      if (!target) return [];
      const entry = createActionDeclarationExportHistoryEntry({ filename: buildActionDeclarationExportFilename(form, presetId), label: target.label, sourceLabel: activeBundle.label, targetId: presetId, actorName, form, bundleId: activeBundleId });
      entry.generatedAt = generatedAt;
      return [entry];
    });
    setHistory((previous) => mergeActionDeclarationExportHistory(previous, entries)); close();
  } catch (error: unknown) {
    setErrorMessage(errorText(error, "Le lot d'exports n'a pas pu être généré pour le moment."));
  } finally { setStatus('idle'); }
}

async function runReplayExport({ qaPreview, entry, setStatus, setErrorMessage }: {
  qaPreview: boolean; entry: ActionDeclarationExportHistoryEntry; setStatus: React.Dispatch<React.SetStateAction<ExportStatus>>;
  setErrorMessage: React.Dispatch<React.SetStateAction<string | null>>;
}) {
  if (qaPreview) return;
  setStatus('exporting-single'); setErrorMessage(null);
  try {
    if (entry.targetId === 'pdf') {
      if (!exportFormAsPdf(entry.form, entry.actorName)) throw new Error("Le navigateur a bloqué l'ouverture du PDF.");
    } else await downloadActionDeclarationExportImage({ form: entry.form, actorName: entry.actorName, presetId: entry.targetId });
  } catch (error: unknown) {
    setErrorMessage(errorText(error, "Le fichier de l'historique n'a pas pu être généré."));
  } finally { setStatus('idle'); }
}

async function runShareText(qaPreview: boolean, text: string, setMessage: (value: string | null) => void, setError: (value: string | null) => void) {
  if (qaPreview) return;
  setError(null); setMessage(null);
  try {
    if (navigator.share) { await navigator.share({ text }); setMessage('Texte prêt à publier partagé.'); return; }
    await navigator.clipboard.writeText(text); setMessage('Texte prêt à publier copié.');
  } catch (error: unknown) {
    if (error instanceof DOMException && error.name === 'AbortError') return;
    setError(errorText(error, "Le partage n'a pas pu être effectué."));
  }
}

async function runCopyLink(qaPreview: boolean, url: string, setMessage: (value: string | null) => void, setError: (value: string | null) => void) {
  if (qaPreview) return;
  setError(null); setMessage(null);
  try {
    if (!url) throw new Error("Le lien n'est pas disponible pour le moment.");
    await navigator.clipboard.writeText(url); setMessage('Lien copié.');
  } catch (error: unknown) { setError(errorText(error, "Le lien n'a pas pu être copié.")); }
}

async function runNativeShare(qaPreview: boolean, text: string, url: string, setMessage: (value: string | null) => void, setError: (value: string | null) => void) {
  if (qaPreview) return;
  setError(null); setMessage(null);
  try {
    if (navigator.share) { await navigator.share({ title: 'CleanMyMap', text, url: url || undefined }); setMessage('Partage natif ouvert.'); return; }
    await navigator.clipboard.writeText((text + '\n' + url).trim()); setMessage('Texte et lien copiés.');
  } catch (error: unknown) {
    if (error instanceof DOMException && error.name === 'AbortError') return;
    setError(errorText(error, "Le partage n'a pas pu être effectué."));
  }
}

export function useActionDeclarationExportPickerController({ onClose, form, actorName }: ActionDeclarationExportPickerControllerProps): ActionDeclarationExportPickerController {
  const qaPreview = useQaPreviewMode();
  const targets = useMemo(() => getActionDeclarationExportTargets(), []);
  const bundles = useMemo(() => getActionDeclarationExportBundles(), []);
  const isCompactViewport = useCompactViewport();
  const [status, setStatus] = useState<ExportStatus>('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [shareMessage, setShareMessage] = useState<string | null>(null);
  const [history, setHistory] = useState<ActionDeclarationExportHistoryEntry[]>(() => qaPreview ? [] : readActionDeclarationExportHistory());
  const selection = useExportPickerSelection(form, actorName, isCompactViewport, targets, bundles);
  const shareUrl = typeof window !== 'undefined' ? window.location.href : '';
  useEffect(() => {
    if (qaPreview) return;
    try { writeActionDeclarationExportHistory(history); }
    catch { /* localStorage may be unavailable in private or restricted contexts. */ }
  }, [history, qaPreview]);
  function close() {
    closeExportPicker({ setStatus, setErrorMessage, setShareMessage, resetSelection: selection.reset, onClose });
  }
  const handleExport = (target: ActionDeclarationExportTarget) => runSingleExport({ qaPreview, target, form, actorName, setStatus, setErrorMessage, setHistory, close });
  const handleDownloadBundle = () => runBundleExport({ qaPreview, form, actorName, activeBundle: selection.activeBundle, activeBundleId: selection.activeBundleId, targets, setStatus, setErrorMessage, setHistory, close });
  const handleReplayHistoryEntry = (entry: ActionDeclarationExportHistoryEntry) => runReplayExport({ qaPreview, entry, setStatus, setErrorMessage });
  const handleShareText = () => runShareText(qaPreview, selection.shareText, setShareMessage, setErrorMessage);
  const handleCopyLink = () => runCopyLink(qaPreview, shareUrl, setShareMessage, setErrorMessage);
  const handleNativeShare = () => runNativeShare(qaPreview, selection.shareText, shareUrl, setShareMessage, setErrorMessage);
  return {
    qaPreview, targets, isCompactViewport, onClose: close, status, errorMessage, shareMessage, history,
    activeBundle: selection.activeBundle, activeBundleImageTargets: selection.activeBundleImageTargets,
    orderedBundles: selection.orderedBundles, orderedTargets: selection.orderedTargets, selectedTarget: selection.selectedTarget,
    previewSrc: selection.previewSrc, shareText: selection.shareText, shareUrl,
    onSelectBundle: selection.selectBundle, onSelectTarget: selection.selectTarget,
    handleExport, handleDownloadBundle, handleShareText, handleCopyLink, handleNativeShare, handleReplayHistoryEntry,
  };
}
