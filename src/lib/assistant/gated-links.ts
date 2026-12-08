/**
 * Zack's action buttons must never dead-end on a "locked by your agency"
 * page (Prompt 70 A9). For a feature that's off: the agency owner gets a
 * Features & access button instead; anyone else gets no button (Zack's text
 * already says who can turn it on).
 */
export interface ZackLinkLike {
  label: string;
  href: string;
}

const GATED: Array<{ match: RegExp; field: string; name: string }> = [
  { match: /\/marketing\/direct-mail|setup=direct-mail|#direct-mail/, field: "directMailEnabledByAgency", name: "Direct Mail" },
  { match: /\/broadcasts(\/|$|\?|#)/, field: "broadcastsEnabledByAgency", name: "Broadcasts" },
  { match: /\/social(\/|$|\?|#)/, field: "socialPlannerEnabledByAgency", name: "Social Planner" },
  { match: /\/community(\/|$|\?|#)/, field: "communityEnabledByAgency", name: "Community" },
  { match: /\/website(\/|$|\?|#)/, field: "websiteEnabledByAgency", name: "Website" },
  { match: /\/(quotes|products)(\/|$|\?|#)/, field: "quotesEnabledByAgency", name: "Quotes" },
];

export function ungateLinks(
  links: ZackLinkLike[],
  workspace: Record<string, unknown> | undefined,
  subAccountId: string,
  viewerIsOwner: boolean,
): ZackLinkLike[] {
  const out: ZackLinkLike[] = [];
  for (const l of links) {
    const g = GATED.find((x) => x.match.test(l.href));
    if (!g || workspace?.[g.field] === true) {
      out.push(l);
      continue;
    }
    if (viewerIsOwner) {
      const href = `/agency/sub-accounts?manage=${encodeURIComponent(subAccountId)}`;
      if (!out.some((o) => o.href === href)) out.push({ label: `Turn on ${g.name} (Features & access)`, href });
    }
  }
  return out;
}
