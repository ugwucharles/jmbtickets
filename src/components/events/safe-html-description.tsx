import React from "react";

/**
 * Safe, zero-dependency HTML sanitizer and renderer for event descriptions.
 * Parses raw HTML, allows only safe formatting elements, and strips any
 * script, iframe, object, style, or event attributes to prevent XSS.
 */

// Safe list of allowed tag names
const ALLOWED_TAGS = new Set([
  "p",
  "br",
  "strong",
  "b",
  "em",
  "i",
  "u",
  "span",
  "div",
  "ul",
  "ol",
  "li",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "blockquote",
  "section",
  "a",
]);

interface SafeHtmlProps {
  html: string | null | undefined;
  className?: string;
}

export function SafeHtmlDescription({ html, className = "" }: SafeHtmlProps) {
  if (!html) return null;

  // Clean common artifacts from SQL dumps like escaped newline literals "\r\n" or "n<p>"
  const cleaned = html
    .replace(/\r\n/g, "\n")
    .replace(/(^|[>\s])n<p/gi, "$1<p")
    .replace(/<\/p>n/gi, "</p>")
    .replace(/(^|[>\s])n<div/gi, "$1<div")
    .replace(/<\/div>n/gi, "</div>");

  // If there are no HTML tags, render clean plain text with whitespace preservation
  if (!/<[a-z][\s\S]*>/i.test(cleaned)) {
    return (
      <div className={`whitespace-pre-wrap ${className}`}>
        {cleaned}
      </div>
    );
  }

  // Tokenize and render safe HTML elements
  const elements = parseSafeHtml(cleaned);

  return (
    <div className={`space-y-3 leading-relaxed text-ink-soft ${className}`}>
      {elements}
    </div>
  );
}

/**
 * Tokenizes HTML string into safe React nodes, discarding any unsafe tags
 * and attributes (e.g., onclick, onerror, script, iframe).
 */
function parseSafeHtml(raw: string): React.ReactNode[] {
  // Regex matches tags: <(/?)(\w+)([^>]*)> or text chunks
  const tagRegex = /<\/?([a-zA-Z0-9]+)([^>]*)>/g;
  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  // Simple stack for hierarchy
  type OpenTag = {
    tag: string;
    children: React.ReactNode[];
    href?: string;
  };
  const stack: OpenTag[] = [{ tag: "root", children: [] }];

  function appendText(text: string) {
    if (!text) return;
    // Decode basic HTML entities
    const decoded = text
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&nbsp;/g, " ");

    const current = stack[stack.length - 1];
    current.children.push(decoded);
  }

  while ((match = tagRegex.exec(raw)) !== null) {
    const textBefore = raw.substring(lastIndex, match.index);
    if (textBefore) {
      appendText(textBefore);
    }
    lastIndex = tagRegex.lastIndex;

    const fullTag = match[0];
    const isClosing = fullTag.startsWith("</");
    const isSelfClosing = fullTag.endsWith("/>") || match[1].toLowerCase() === "br";
    const tagName = match[1].toLowerCase();
    const rawAttrs = match[2] || "";

    if (!ALLOWED_TAGS.has(tagName)) {
      // Discard dangerous or disallowed tags completely
      continue;
    }

    if (tagName === "br") {
      stack[stack.length - 1].children.push(<br key={`br-${lastIndex}`} />);
      continue;
    }

    if (isClosing) {
      // Pop until we find matching tag or root
      for (let i = stack.length - 1; i > 0; i--) {
        if (stack[i].tag === tagName) {
          const popped = stack.splice(i, 1)[0];
          const reactElement = renderElement(
            popped.tag,
            popped.children,
            `node-${i}-${lastIndex}`,
            popped.href
          );
          stack[stack.length - 1].children.push(reactElement);
          break;
        }
      }
    } else if (isSelfClosing) {
      // Self closing allowed tag
      const href = extractSafeHref(rawAttrs);
      const reactElement = renderElement(tagName, [], `sc-${lastIndex}`, href);
      stack[stack.length - 1].children.push(reactElement);
    } else {
      // Opening tag
      const href = tagName === "a" ? extractSafeHref(rawAttrs) : undefined;
      stack.push({
        tag: tagName,
        children: [],
        href,
      });
    }
  }

  // Any trailing text
  if (lastIndex < raw.length) {
    appendText(raw.substring(lastIndex));
  }

  // Unwind unclosed tags safely
  while (stack.length > 1) {
    const popped = stack.pop()!;
    const reactElement = renderElement(
      popped.tag,
      popped.children,
      `unclosed-${stack.length}`,
      popped.href
    );
    stack[stack.length - 1].children.push(reactElement);
  }

  return stack[0].children;
}

function extractSafeHref(attrString: string): string | undefined {
  const hrefMatch = attrString.match(/href\s*=\s*["']([^"']+)["']/i);
  if (!hrefMatch) return undefined;
  const url = hrefMatch[1].trim();
  // Disallow javascript: or data: protocols
  if (/^(https?:\/\/|mailto:|\/)/i.test(url)) {
    return url;
  }
  return undefined;
}

function renderElement(
  tag: string,
  children: React.ReactNode[],
  key: string,
  href?: string
): React.ReactNode {
  switch (tag) {
    case "p":
      return (
        <p key={key} className="mb-3 leading-relaxed">
          {children}
        </p>
      );
    case "strong":
    case "b":
      return (
        <strong key={key} className="font-semibold text-ink">
          {children}
        </strong>
      );
    case "em":
    case "i":
      return (
        <em key={key} className="italic">
          {children}
        </em>
      );
    case "u":
      return (
        <span key={key} className="underline">
          {children}
        </span>
      );
    case "ul":
      return (
        <ul key={key} className="list-disc pl-5 my-2 space-y-1">
          {children}
        </ul>
      );
    case "ol":
      return (
        <ol key={key} className="list-decimal pl-5 my-2 space-y-1">
          {children}
        </ol>
      );
    case "li":
      return <li key={key}>{children}</li>;
    case "h1":
      return (
        <h1 key={key} className="text-xl font-bold text-ink mt-3 mb-2">
          {children}
        </h1>
      );
    case "h2":
      return (
        <h2 key={key} className="text-lg font-bold text-ink mt-3 mb-2">
          {children}
        </h2>
      );
    case "h3":
      return (
        <h3 key={key} className="text-base font-bold text-ink mt-2 mb-1">
          {children}
        </h3>
      );
    case "h4":
      return (
        <h4 key={key} className="text-sm font-bold text-ink mt-2 mb-1">
          {children}
        </h4>
      );
    case "blockquote":
      return (
        <blockquote
          key={key}
          className="border-l-4 border-amber pl-4 italic text-ink-muted my-2"
        >
          {children}
        </blockquote>
      );
    case "a":
      return (
        <a
          key={key}
          href={href || "#"}
          target="_blank"
          rel="noopener noreferrer"
          className="text-amber hover:underline font-medium"
        >
          {children}
        </a>
      );
    case "div":
    case "section":
    case "span":
    default:
      return (
        <div key={key} className="my-1">
          {children}
        </div>
      );
  }
}
