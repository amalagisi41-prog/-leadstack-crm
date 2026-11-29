import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ZackMarkdown } from "./zack-markdown";

const html = (t: string) => renderToStaticMarkup(<ZackMarkdown text={t} />);

describe("ZackMarkdown", () => {
  it("renders bold, lists and headings without literal asterisks", () => {
    const out = html("### Steps\n1. Open **People**\n2. Click **Import CSV**\n- a *note*");
    expect(out).not.toContain("**");
    expect(out).toContain("<strong>People</strong>");
    expect(out).toContain("<ol");
    expect(out).toContain("<ul");
    expect(out).toContain("<em>note</em>");
  });
  it("never renders raw HTML or unsafe links", () => {
    const out = html('<script>x</script> [bad](javascript:alert(1)) [ok](/sa/a/contacts)');
    expect(out).not.toContain("<script>");
    expect(out).not.toContain("javascript:");
    expect(out).toContain('href="/sa/a/contacts"');
  });
});

describe("ordered list numbering", () => {
  it("keeps one list across blank lines so items number 1..4", () => {
    const out = html("Steps:\n\n1. One\n\n2. Two\n\n3. Three\n\n4. Four");
    expect(out.match(/<ol/g)?.length).toBe(1);
    expect(out.match(/<li>/g)?.length).toBe(4);
  });
  it("continues numbering when a list resumes after text", () => {
    const out = html("1. One\n2. Two\n\nNote.\n\n3. Three");
    expect(out).toContain('start="3"');
  });
});
