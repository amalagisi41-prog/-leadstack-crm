import { ZACK_PRODUCT_KB } from "./zack-kb";

/** The product-guide sections relevant to a question (always the core rules). */
export function productGuideFor(question: string, currentPath: string): string {
  const sections = ZACK_PRODUCT_KB.split(/\n(?=## )/);
  const selected = [
    ...sections.slice(0, 3),
    ...sections.filter((section) => /^## (Answer rules|Questions Zack|General information)/.test(section.trim())),
  ];
  const signal = `${question} ${currentPath}`.toLowerCase();
  const topics: Array<[RegExp, RegExp]> = [
    [
      /domain|dns|nameserver|hosting|website|ssl|cutover/,
      /existing website|nameservers and dns/i,
    ],
    [
      /blueprint|profile|setup|onboard|next|focus/,
      /guided setup|other setup paths/i,
    ],
    [/gohighlevel|highlevel|ghl|import|transfer/, /other setup paths/i],
    [/\bsms\b|text|a2p|10dlc|twilio|phone number|carrier/, /texting \(sms\)/i],
    [/review/, /review requests/i],
    [/direct mail|postcard|mailer|letter|proof|\blob\b|mail campaign|do-not-mail/, /direct mail|vendor roles|connected accounts/i],
    [/api key|secret key|credential/, /connected accounts/i],
    [/lob|twilio|meta|stripe|provider|vendor/i, /vendor roles/i],
    [/compliance|fair housing|legal|tax|financial/, /real-estate compliance/i],
    [
      /contact|lead|form|booking|calendar|follow-up|conversation/,
      /other setup paths/i,
    ],
    [
      /30\s*\/\s*60\s*\/\s*90|re-?promotion|listing boost|stale listing/,
      /other setup paths/i,
    ],
  ];
  for (const [trigger, heading] of topics) {
    if (!trigger.test(signal)) continue;
    selected.push(
      ...sections.filter((section) => heading.test(section.slice(0, 120)))
    );
  }
  return Array.from(new Set(selected)).join("\n").slice(0, 12000);
}
