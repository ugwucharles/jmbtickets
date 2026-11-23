/**
 * Converts legacy HTML descriptions (e.g. `<p>`, `<strong>`, `<br>`, `&nbsp;`)
 * into clean, readable plain text for `<textarea>` editing without exposing raw HTML tags.
 */
export function htmlToPlainText(input: string | null | undefined): string {
  if (!input) return "";
  if (!/<[a-z][\s\S]*>/i.test(input) && !/&[a-z#0-9]+;/i.test(input)) {
    return input;
  }

  let text = input
    // Convert block/line-break tags to newlines
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|h[1-6]|li|tr|blockquote)>/gi, "\n")
    .replace(/<(li)[^>]*>/gi, "• ")
    // Strip all remaining HTML tags
    .replace(/<[^>]+>/g, "");

  // Decode common HTML entities
  const entities: Record<string, string> = {
    "&nbsp;": " ",
    "&amp;": "&",
    "&lt;": "<",
    "&gt;": ">",
    "&quot;": '"',
    "&#39;": "'",
    "&apos;": "'",
    "&rsquo;": "’",
    "&lsquo;": "‘",
    "&rdquo;": "”",
    "&ldquo;": "“",
    "&ndash;": "–",
    "&mdash;": "—",
  };
  text = text.replace(
    /&(nbsp|amp|lt|gt|quot|#39|apos|rsquo|lsquo|rdquo|ldquo|ndash|mdash);/gi,
    (m) => entities[m.toLowerCase()] ?? m
  );

  return text
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
