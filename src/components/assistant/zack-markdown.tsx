import Link from "next/link";
import { Fragment, type ReactNode } from "react";

/**
 * Minimal, safe Markdown for Zack's bubbles: headings (#–###), bold, italic,
 * inline code, ordered/unordered lists and links. No raw HTML is ever
 * rendered; link targets are limited to in-app paths and https URLs.
 */

function safeHref(href: string): string | null {
  if (href.startsWith("/") && !href.startsWith("//")) return href;
  try {
    const u = new URL(href);
    return u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
}

export function renderInline(text: string, keyPrefix = "i"): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(\*\*([^*]+)\*\*|__([^_]+)__|\*([^*\s][^*]*)\*|`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\))/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let k = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const key = `${keyPrefix}-${k++}`;
    if (m[2] ?? m[3]) out.push(<strong key={key}>{m[2] ?? m[3]}</strong>);
    else if (m[4]) out.push(<em key={key}>{m[4]}</em>);
    else if (m[5]) out.push(<code key={key} className="rounded bg-muted px-1 text-[0.85em]">{m[5]}</code>);
    else if (m[6] && m[7]) {
      const href = safeHref(m[7]);
      if (!href) out.push(m[6]);
      else if (href.startsWith("/"))
        out.push(<Link key={key} href={href} className="text-primary underline underline-offset-2">{m[6]}</Link>);
      else
        out.push(<a key={key} href={href} target="_blank" rel="noopener noreferrer" className="text-primary underline underline-offset-2">{m[6]}</a>);
    }
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function ZackMarkdown({ text }: { text: string }) {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let i = 0;
  let b = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }
    const heading = /^(#{1,3})\s+(.*)$/.exec(line);
    if (heading) {
      blocks.push(<p key={b++} className="font-semibold">{renderInline(heading[2], `h${b}`)}</p>);
      i++;
      continue;
    }
    const ordered = /^\s*\d+[.)]\s+/;
    const bullet = /^\s*[-*•]\s+/;
    if (ordered.test(line) || bullet.test(line)) {
      const isOl = ordered.test(line);
      const re = isOl ? ordered : bullet;
      const items: { text: string; n: number | null }[] = [];
      // Items separated by blank lines (common in model output) stay in one
      // list, so numbering continues instead of restarting at 1.
      while (i < lines.length) {
        if (re.test(lines[i])) {
          const num = /^\s*(\d+)[.)]/.exec(lines[i]);
          items.push({ text: lines[i].replace(re, ""), n: num ? Number(num[1]) : null });
          i++;
          continue;
        }
        let j = i;
        while (j < lines.length && !lines[j].trim()) j++;
        if (j > i && j < lines.length && re.test(lines[j])) {
          i = j;
          continue;
        }
        break;
      }
      const cls = `${isOl ? "list-decimal" : "list-disc"} space-y-1 pl-5`;
      const children = items.map((it, j) => <li key={j}>{renderInline(it.text, `l${b}-${j}`)}</li>);
      const start = isOl && items[0]?.n && items[0].n > 1 ? items[0].n : undefined;
      blocks.push(
        isOl ? (
          <ol key={b++} className={cls} start={start}>{children}</ol>
        ) : (
          <ul key={b++} className={cls}>{children}</ul>
        ),
      );
      continue;
    }
    const para: string[] = [];
    while (i < lines.length && lines[i].trim() && !/^(#{1,3})\s/.test(lines[i]) && !ordered.test(lines[i]) && !bullet.test(lines[i])) {
      para.push(lines[i]);
      i++;
    }
    blocks.push(
      <p key={b++}>
        {para.map((p, j) => (
          <Fragment key={j}>
            {j > 0 ? <br /> : null}
            {renderInline(p, `p${b}-${j}`)}
          </Fragment>
        ))}
      </p>,
    );
  }
  return <div className="space-y-2">{blocks}</div>;
}
