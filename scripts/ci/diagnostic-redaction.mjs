const SENSITIVE_KEYS = "authorization|cookie|set-cookie|password|passwd|pwd|secret|client[_-]?secret|api[_-]?key|access[_-]?token|refresh[_-]?token|token|session(?:[_-]?(?:id|token))?|clerk(?:[_-]?session)?|supabase(?:[_-]?service)?[_-]?role";
const SENSITIVE_PAIR = new RegExp(`([\"']?\\b(?:${SENSITIVE_KEYS})\\b[\"']?\\s*[:=]\\s*)(\"(?:\\\\.|[^\"\\\\])*\"|'(?:\\\\.|[^'\\\\])*'|[^,;}&\\]\\r\\n]+)`, "gi");
const BEARER = /\bBearer\s+[^\s,;}&\]]+/gi;
const JWT = /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g;

export function redactDiagnosticSecrets(value) {
  return String(value ?? "")
    .replace(SENSITIVE_PAIR, (_match, prefix, sensitiveValue) => {
      const quote = sensitiveValue[0] === "\"" || sensitiveValue[0] === "'" ? sensitiveValue[0] : "";
      return `${prefix}${quote}[REDACTED]${quote}`;
    })
    .replace(BEARER, "Bearer [REDACTED]")
    .replace(JWT, "[REDACTED_JWT]");
}
