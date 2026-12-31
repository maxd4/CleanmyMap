"use client";

import type { FormState } from "./model";

export function CleanMyMapCollaborationDeclaration({
  form,
  updateField,
  locale = "fr",
}: {
  form: FormState;
  updateField: <K extends keyof FormState>(key: K, value: FormState[K]) => void;
  locale?: "fr" | "en";
}) {
  if (form.recordType !== "action" || !form.organizerType || form.organizerType === "spontaneous") return null;
  const en = locale === "en";
  return (
    <fieldset className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3">
      <legend className="px-1 text-sm font-semibold text-emerald-950">
        {en ? "Direct collaboration with CleanMyMap" : "Collaboration directe avec CleanMyMap"}
      </legend>
      <label className="flex items-start gap-2 text-sm text-slate-800">
        <input
          type="checkbox"
          checked={form.cleanmymapCollaborationDeclared}
          onChange={(event) => updateField("cleanmymapCollaborationDeclared", event.target.checked)}
          className="mt-1 size-4 accent-emerald-700"
        />
        <span>{en
          ? "I declare that this action is being organized in direct collaboration with CleanMyMap. This declaration alone does not publish a relationship or grant any role, membership or access; moderation confirmation is required."
          : "Je déclare que cette action est organisée en collaboration directe avec CleanMyMap. Cette déclaration seule ne rend aucun lien public et n’accorde aucun rôle, aucune adhésion ni aucun accès ; une confirmation de modération est nécessaire."}</span>
      </label>
    </fieldset>
  );
}
