"use client";

import { useEffect, useState } from "react";

type HandleSaveState = "idle" | "saving" | "saved" | "error";
export type HandleError = "validation" | "conflict" | "cooldown" | "erasure" | "unavailable" | "network" | null;
export type HandleLifecycleState = {
  handle: string;
  previousHandle: string | null;
  previousHandleExpiresAt: string | null;
  handleChangedAt: string | null;
  nextChangeAt: string | null;
};

type HandleLifecycleLoadState = "loading" | "ready" | "unavailable";

function isCanonicalHandleLifecycle(value: unknown): value is HandleLifecycleState {
  if (typeof value !== "object" || value === null) return false;
  const state = value as Partial<HandleLifecycleState>;
  const previousIsAbsent = state.previousHandle === null && state.previousHandleExpiresAt === null;
  const previousIsDated = typeof state.previousHandle === "string"
    && typeof state.previousHandleExpiresAt === "string"
    && Number.isFinite(Date.parse(state.previousHandleExpiresAt));
  if (typeof state.handle !== "string" || (!previousIsAbsent && !previousIsDated)) return false;
  if (typeof state.previousHandle === "string" && typeof state.handleChangedAt !== "string") return false;
  if (state.handleChangedAt === null && state.nextChangeAt !== null) return false;
  if (typeof state.handleChangedAt !== "string" || typeof state.nextChangeAt !== "string") {
    return state.handleChangedAt === null && state.nextChangeAt === null;
  }
  const changedAt = Date.parse(state.handleChangedAt);
  const nextChangeAt = Date.parse(state.nextChangeAt);
  return Number.isFinite(changedAt) && nextChangeAt === changedAt + 168 * 60 * 60 * 1000;
}

async function readJson(response: Response): Promise<unknown> {
  return await response.json();
}

export function useAccountHandleEditor(initialHandle: string, onRefresh: () => void) {
  const [handle, setHandle] = useState(initialHandle);
  const [lifecycle, setLifecycle] = useState<HandleLifecycleState | null>(null);
  const [lifecycleState, setLifecycleState] = useState<HandleLifecycleLoadState>("loading");
  const [saveState, setSaveState] = useState<HandleSaveState>("idle");
  const [error, setError] = useState<HandleError>(null);
  const [showConfirmation, setShowConfirmation] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const controller = new AbortController();
    void fetch("/api/users/profile/handle", { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const payload: unknown = await readJson(response);
        if (!response.ok || !isCanonicalHandleLifecycle(payload)) throw new Error("Handle state unavailable");
        setLifecycle(payload);
        setHandle(payload.handle);
        setLifecycleState("ready");
      })
      .catch(() => {
        if (!controller.signal.aborted) setLifecycleState("unavailable");
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const deadlines = [lifecycle?.nextChangeAt, lifecycle?.previousHandleExpiresAt]
      .filter((value): value is string => typeof value === "string")
      .map((value) => Date.parse(value))
      .filter((value) => Number.isFinite(value) && value > now);
    const deadline = deadlines.length > 0 ? Math.min(...deadlines) : null;
    if (deadline === null) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.min(deadline - Date.now() + 1, 2_147_000_000));
    return () => clearTimeout(timer);
  }, [lifecycle, now]);

  function applyLifecycle(value: unknown): boolean {
    if (!isCanonicalHandleLifecycle(value)) {
      setLifecycleState("unavailable");
      return false;
    }
    setLifecycle(value);
    setHandle(value.handle);
    setLifecycleState("ready");
    return true;
  }

  async function refreshLifecycle() {
    try {
      const response = await fetch("/api/users/profile/handle", { cache: "no-store" });
      const payload: unknown = await readJson(response);
      if (!response.ok || !applyLifecycle(payload)) setLifecycleState("unavailable");
    } catch {
      setLifecycleState("unavailable");
    }
  }

  async function saveHandle() {
    const normalized = handle.trim().toLowerCase();
    if (!/^[a-z0-9]+(?:_[a-z0-9]+)*$/.test(normalized) || saveState === "saving") {
      setError("validation");
      setSaveState("error");
      return;
    }
    setError(null);
    setSaveState("saving");
    try {
      const response = await fetch("/api/users/profile/handle", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ handle: normalized }),
      });
      const payload: unknown = await readJson(response);
      if (!response.ok) {
        await handleMutationFailure(response.status, payload);
        return;
      }
      if (!applyLifecycle(payload)) throw new Error("Invalid handle response");
      setError(null);
      setSaveState("saved");
      onRefresh();
    } catch {
      setError("network");
      setSaveState("error");
    }
  }

  async function handleMutationFailure(status: number, value: unknown) {
    const code = typeof value === "object" && value !== null && "code" in value
      && typeof value.code === "string" ? value.code : null;
    const failure: Exclude<HandleError, null> = code === "HANDLE_CHANGE_TOO_SOON" ? "cooldown"
      : code === "ACCOUNT_ERASURE_FROZEN" ? "erasure"
        : status === 409 ? "conflict"
          : status === 400 || status === 422 ? "validation" : "unavailable";
    setError(failure);
    if (failure === "cooldown") await refreshLifecycle();
    setSaveState("error");
  }

  function beginConfirmation() {
    setShowConfirmation(true);
  }

  function cancelConfirmation() {
    setShowConfirmation(false);
  }

  function confirmHandleChange() {
    setShowConfirmation(false);
    void saveHandle();
  }

  return {
    handle,
    setHandle,
    lifecycle,
    lifecycleState,
    saveState,
    error,
    now,
    showConfirmation,
    beginConfirmation,
    cancelConfirmation,
    confirmHandleChange,
  };
}
