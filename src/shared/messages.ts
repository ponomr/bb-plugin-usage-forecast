// Error texts that reach storage, logs and the UI: one line, e-mail addresses
// masked, length bounded.

const MAX_MESSAGE_LENGTH = 500;

export function cleanMessage(value: unknown): string {
  const text = value instanceof Error ? value.message : typeof value === "string" ? value : "";
  const masked = text.replace(/\s+/g, " ").trim().replace(/[^\s@<>()"']+@[^\s@<>()"']+\.[^\s@<>()"']+/g, "<email>");
  return masked.length > MAX_MESSAGE_LENGTH ? `${masked.slice(0, MAX_MESSAGE_LENGTH - 1)}…` : masked || "Unknown error";
}

/** The error's class name, never its message: messages can quote thread text. */
export function errorClass(cause: unknown): string {
  if (cause instanceof Error) return cause.name || "Error";
  return typeof cause;
}

export const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
