/** Keep notification data payloads comfortably below mobile push size limits. */
export function notificationBodyExcerpt(value, maxChars = 480) {
  const body = String(value ?? '').replace(/\s+/gu, ' ').trim();
  if (body.length <= maxChars) return body;
  const excerpt = body.slice(0, Math.max(1, maxChars - 1)).replace(/\s+\S*$/u, '').trim();
  return `${excerpt || body.slice(0, maxChars - 1)}…`;
}
