import type { MailFormat, MailTemplateKey } from "@/types/direct-mail";

/**
 * The three v1 realtor templates (four keys: the letter has a general-seller
 * and an estate version of one layout). All copy is AgentStack's own — no
 * vendor template copy — written as Lob HTML with simple `{{var}}` merge
 * fields, which Lob renders with Handlebars (HTML-escaped) and which
 * `renderPreview` reproduces exactly for the in-app proof.
 *
 * Sizes: a 4x6 postcard is printed 6.25in x 4.25in including bleed. Lob
 * prints the recipient address, postage, and IMb barcode in the lower-right
 * ink-free zone of the back (4in x 2.375in), so nothing is placed there.
 * Letters print the recipient address at the top of page one, so the
 * letter leaves the top 3.6in clear.
 *
 * The QR code is NOT in the HTML: Lob generates one per piece from the
 * `qr_code` request parameter (see `qrPlacement`), pointing at that piece's
 * own tracked AgentStack URL.
 */

export interface MailTemplate {
  key: MailTemplateKey;
  name: string;
  description: string;
  format: MailFormat;
  /** Merge fields the template requires before it can be sent. */
  requires: Array<keyof MailMergeVars>;
  front?: string; // postcards
  back?: string; // postcards
  file?: string; // letters
}

export interface MailMergeVars {
  recipient_name: string;
  property_address: string;
  sold_price: string;
  photo_url: string;
  agent_name: string;
  brokerage: string;
  agent_phone: string;
  agent_website: string;
  offer_line: string;
  brokerage_disclosure: string;
}

const BASE_STYLE = `
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: Helvetica, Arial, sans-serif; color: #1a1a1a; }
  .serif { font-family: Georgia, 'Times New Roman', serif; }
  .muted { color: #555; }
`;

const POSTCARD_PAGE = `@page { size: 6.25in 4.25in; margin: 0; } html, body { width: 6.25in; height: 4.25in; }`;

/** Back-of-postcard frame: content lives in the left 2.1in column and the
 *  top band; the lower-right 4in x 2.375in stays ink-free for Lob. */
function postcardBack(body: string): string {
  return `<html><head><meta charset="UTF-8"><style>${BASE_STYLE}${POSTCARD_PAGE}
  .col { position: absolute; left: 0.25in; top: 0.25in; width: 1.95in; bottom: 0.25in; }
  .top { position: absolute; left: 2.4in; top: 0.25in; right: 0.25in; height: 1.35in; }
  .sig { font-size: 9pt; line-height: 1.35; }
  .disc { position: absolute; left: 0.25in; bottom: 0.2in; width: 1.95in; font-size: 6pt; }
  </style></head><body>${body}</body></html>`;
}

const JUST_SOLD_FRONT = `<html><head><meta charset="UTF-8"><style>${BASE_STYLE}${POSTCARD_PAGE}
  .photo { position: absolute; top: 0; left: 0; width: 6.25in; height: 4.25in;
          background-color: #ddd; background-image: url('{{photo_url}}');
          background-position: center center; background-repeat: no-repeat;
          -webkit-background-size: cover; background-size: cover; }
  .band { position: absolute; left: 0; right: 0; bottom: 0; padding: 0.22in 0.35in 0.3in;
          background-color: rgba(0,0,0,0.55); color: #fff; }
  .kicker { font-size: 10pt; letter-spacing: 0.22em; text-transform: uppercase; }
  .addr { font-size: 20pt; margin-top: 0.06in; }
  .price { font-size: 11pt; margin-top: 0.05in; opacity: 0.9; }
</style></head><body>
  <div class="photo"></div>
  <div class="band">
    <div class="kicker">Just Sold</div>
    <div class="addr serif">{{property_address}}</div>
    <div class="price">Sold for {{sold_price}}</div>
  </div>
</body></html>`;

const JUST_SOLD_BACK = postcardBack(`
  <div class="top">
    <div class="serif" style="font-size:15pt;line-height:1.2">Another home sold in your neighborhood.</div>
    <div class="muted" style="font-size:9pt;margin-top:0.08in;line-height:1.4">
      {{property_address}} just sold. Curious what the market means for your home?
      Scan the code for a no-obligation look at recent sales near you.
    </div>
  </div>
  <div class="col">
    <div style="height:1.15in"></div>
    <div class="sig"><strong>{{agent_name}}</strong><br>{{brokerage}}<br>{{agent_phone}}<br>{{agent_website}}</div>
  </div>
  <div class="disc muted">{{brokerage_disclosure}}</div>
`);

const SELLER_FRONT = `<html><head><meta charset="UTF-8"><style>${BASE_STYLE}${POSTCARD_PAGE}
  body { background: #f4f1ea; }
  .wrap { position: absolute; top: 0.45in; right: 0.5in; bottom: 0.45in; left: 0.5in;
         display: -webkit-box; -webkit-box-orient: vertical; -webkit-box-pack: center;
         display: flex; flex-direction: column; justify-content: center; }
  .kicker { font-size: 9pt; letter-spacing: 0.22em; text-transform: uppercase; color: #6b5d45; }
  .h { font-size: 24pt; line-height: 1.12; margin-top: 0.1in; }
  .sub { font-size: 11pt; margin-top: 0.14in; line-height: 1.4; }
</style></head><body><div class="wrap">
  <div class="kicker">Thinking about your options?</div>
  <div class="h serif">What is your home worth today?</div>
  <div class="sub muted">{{offer_line}}</div>
</div></body></html>`;

const SELLER_BACK = postcardBack(`
  <div class="top">
    <div class="serif" style="font-size:14pt;line-height:1.2">A clear, no-pressure options review.</div>
    <div class="muted" style="font-size:9pt;margin-top:0.08in;line-height:1.4">
      Recent sales, current demand, and what selling now or later could look like.
      Scan the code to request yours.
    </div>
  </div>
  <div class="col">
    <div style="height:1.15in"></div>
    <div class="sig"><strong>{{agent_name}}</strong><br>{{brokerage}}<br>{{agent_phone}}<br>{{agent_website}}</div>
  </div>
  <div class="disc muted">{{brokerage_disclosure}}</div>
`);

function letter(opening: string, bodyHtml: string): string {
  return `<html><head><meta charset="UTF-8"><style>${BASE_STYLE}
  @page { size: 8.5in 11in; margin: 0; }
  .page { position: relative; width: 8.5in; height: 11in; padding: 3.6in 1in 1in; }
  .letterhead { position: absolute; top: 0.6in; right: 1in; text-align: right; font-size: 9pt; line-height: 1.4; }
  .letterhead .b { font-size: 13pt; font-family: Georgia, serif; }
  p { font-size: 11pt; line-height: 1.55; margin-bottom: 0.14in; }
  .qr-note { font-size: 9pt; color: #555; margin-top: 0.1in; }
  .disc { position: absolute; left: 1in; right: 1in; bottom: 0.5in; font-size: 7pt; color: #555; }
  </style></head><body><div class="page">
    <div class="letterhead"><div class="b">{{brokerage}}</div>{{agent_name}}<br>{{agent_phone}}<br>{{agent_website}}</div>
    <p>Dear {{recipient_name}},</p>
    <p>${opening}</p>
    ${bodyHtml}
    <p>Warm regards,<br><strong>{{agent_name}}</strong><br>{{brokerage}} &middot; {{agent_phone}}</p>
    <div class="qr-note">Scan the code below to request your review online.</div>
    <div class="disc">{{brokerage_disclosure}}</div>
  </div></body></html>`;
}

const LETTER_GENERAL = letter(
  "I work with homeowners in your area and wanted to reach out personally.",
  `<p>{{offer_line}}</p>
   <p>If you have been wondering what your home could sell for, or whether now is the right time,
   I would be glad to prepare a straightforward options review: recent comparable sales, current
   demand, and what selling now or later could look like. There is no cost and no obligation.</p>`,
);

const LETTER_ESTATE = letter(
  "I am writing because handling a family property during a transition can bring a lot of decisions at once.",
  `<p>{{offer_line}}</p>
   <p>If it would help, I can walk you through the options for the property, at your pace:
   what it could sell for as is, what preparing it might involve, and how timing can work around
   the estate process. There is no cost and no obligation, and you are welcome to simply keep this letter for later.</p>`,
);

export const MAIL_TEMPLATES: Record<MailTemplateKey, MailTemplate> = {
  just_sold_postcard: {
    key: "just_sold_postcard",
    name: "Just Sold postcard",
    description: "Sold property photo and price, your identity, and a QR code to your sold/landing page.",
    format: "postcard_4x6",
    requires: ["property_address", "sold_price", "photo_url", "agent_name", "brokerage"],
    front: JUST_SOLD_FRONT,
    back: JUST_SOLD_BACK,
  },
  seller_farm_postcard: {
    key: "seller_farm_postcard",
    name: "Seller / farm postcard",
    description: "A valuation and options-review offer with a QR code to your seller landing page.",
    format: "postcard_4x6",
    requires: ["offer_line", "agent_name", "brokerage"],
    front: SELLER_FRONT,
    back: SELLER_BACK,
  },
  seller_letter_general: {
    key: "seller_letter_general",
    name: "Seller letter (general)",
    description: "One-page letter on your letterhead offering an options review.",
    format: "letter_bw",
    requires: ["recipient_name", "offer_line", "agent_name", "brokerage"],
    file: LETTER_GENERAL,
  },
  seller_letter_estate: {
    key: "seller_letter_estate",
    name: "Seller letter (probate / estate)",
    description: "The same letter layout, written for a family managing an estate property.",
    format: "letter_bw",
    requires: ["recipient_name", "offer_line", "agent_name", "brokerage"],
    file: LETTER_ESTATE,
  },
};

export const MAIL_TEMPLATE_KEYS = Object.keys(MAIL_TEMPLATES) as MailTemplateKey[];

/** Lob `qr_code` placement per format (inches). Postcard: back, left column,
 *  well clear of the ink-free zone. Letter: page 1, below the signature. */
export function qrPlacement(format: MailFormat): Record<string, string> {
  if (format === "postcard_4x6") {
    return { position: "relative", top: "0.25", left: "0.35", width: "1" };
  }
  return { position: "relative", top: "8.6", left: "1", width: "1", pages: "1" };
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#x27;")
    .replace(/`/g, "&#x60;")
    .replace(/=/g, "&#x3D;");
}

/** `{{var}}` substitution with Handlebars' default HTML escaping, so the
 *  in-app proof matches what Lob renders. */
export function renderPreview(html: string, vars: Partial<MailMergeVars>): string {
  return html.replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (_m, key: string) =>
    escapeHtml(String((vars as Record<string, string>)[key] ?? "")),
  );
}

/** Every merge key a template's HTML references. */
export function templateVariables(t: MailTemplate): string[] {
  const html = [t.front, t.back, t.file].filter(Boolean).join("\n");
  return Array.from(new Set(Array.from(html.matchAll(/\{\{\s*([a-z_]+)\s*\}\}/g), (m) => m[1])));
}

export function missingRequired(t: MailTemplate, vars: Partial<MailMergeVars>): string[] {
  return t.requires.filter((k) => !String(vars[k] ?? "").trim());
}

/** Visible text of a rendered piece (tags stripped) for the copy screen. */
export function visibleText(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&[a-z#0-9]+;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}
