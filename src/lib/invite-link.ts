export function normalizeInviteEmail(email: string) {
  return email.trim().toLowerCase();
}

export function normalizeInviteToken(token: string) {
  return /^[a-f0-9]{32}$/i.test(token) ? token.toLowerCase() : null;
}

export function localAuthPath(value: unknown) {
  return typeof value === "string" && /^\/(?![\/\\])/.test(value) && !/[\\\r\n\t]/.test(value) ? value : "/";
}
