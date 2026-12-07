export type PersonalAiProductIdentity =
  | "openai:assistant-allocation"
  | "openai:api"
  | "anthropic:api"
  | "google:api"
  | "mistral:api"
  | "other:provider"
  | "unidentified:manual";

const ALIASES: Readonly<Record<string, PersonalAiProductIdentity>> = {
  chatgpt: "openai:assistant-allocation",
  "chat gpt": "openai:assistant-allocation",
  codex: "openai:assistant-allocation",
  "openai chatgpt": "openai:assistant-allocation",
  "openai codex": "openai:assistant-allocation",
  "openai api": "openai:api",
  "openai platform api": "openai:api",
  anthropic: "anthropic:api",
  claude: "anthropic:api",
  "anthropic api": "anthropic:api",
  google: "google:api",
  gemini: "google:api",
  "google api": "google:api",
  mistral: "mistral:api",
  "mistral ai": "mistral:api",
  "mistral api": "mistral:api",
  "other provider": "other:provider",
};

function normalizedLabel(value: string): string {
  return value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().replace(/\s+/g, " ");
}

export function normalizePersonalAiProductIdentity(value: string): PersonalAiProductIdentity | null {
  return ALIASES[normalizedLabel(value)] ?? null;
}

export function importedPersonalAiProductIdentity(
  provider: string,
  sourceVersion: string | null,
  quickScenario?: { chatbot?: string | null } | null,
): PersonalAiProductIdentity | null {
  const providerKey = normalizedLabel(provider);
  const versionKey = normalizedLabel(sourceVersion ?? "");
  if (quickScenario?.chatbot === "CHATGPT") return "openai:assistant-allocation";
  if (versionKey.includes("codex")) return "openai:assistant-allocation";
  if (sourceVersion === null || sourceVersion.trim() === "") {
    if (providerKey === "manual") return "unidentified:manual";
    if (providerKey === "other") return "other:provider";
    return null;
  }
  if (providerKey === "openai") return "openai:api";
  if (providerKey === "anthropic") return "anthropic:api";
  if (providerKey === "google") return "google:api";
  if (providerKey === "mistral") return "mistral:api";
  if (providerKey === "manual") return "unidentified:manual";
  return "other:provider";
}

export function personalAiProductLabel(identity: PersonalAiProductIdentity): string {
  switch (identity) {
    case "openai:assistant-allocation": return "ChatGPT / Codex (allocation partagée)";
    case "openai:api": return "OpenAI API";
    case "anthropic:api": return "Anthropic API";
    case "google:api": return "Google API";
    case "mistral:api": return "Mistral API";
    case "other:provider": return "Autre fournisseur";
    case "unidentified:manual": return "Fournisseur non identifié (saisie manuelle)";
  }
}
