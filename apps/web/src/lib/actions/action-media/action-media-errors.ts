export class ActionMediaError extends Error {
  constructor(
    message: string,
    public readonly code:
      | "validation"
      | "unauthorized"
      | "forbidden"
      | "not_found"
      | "not_admissible"
      | "limit_reached"
      | "conflict"
      | "storage_missing"
      | "storage_invalid"
      | "storage_error",
  ) {
    super(message);
    this.name = "ActionMediaError";
  }
}

export function storageError(message: string): ActionMediaError {
  return new ActionMediaError(message, "storage_error");
}
