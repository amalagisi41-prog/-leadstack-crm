<?php
/**
 * Copy + option lists. The funnel UI and the server validator both read
 * these arrays, so an option can never exist in one and not the other.
 */
declare(strict_types=1);

if (!defined('ACO')) { http_response_code(404); exit; }

const ACO_CONSENT_VERSION = '2026-12-11';

function options(): array
{
    return [
        'property_type' => [
            'single_family' => 'Single-family home',
            'condo' => 'Condo',
            'townhouse' => 'Townhouse',
            'multi_family' => 'Multi-family (2–4 units)',
            'mobile' => 'Mobile / manufactured home',
            'land' => 'Land / lot',
            'other' => 'Other',
        ],
        'bedrooms' => ['0' => 'Studio / none', '1' => '1', '2' => '2', '3' => '3', '4' => '4', '5' => '5', '6+' => '6+'],
        'bathrooms' => ['1' => '1', '1.5' => '1.5', '2' => '2', '2.5' => '2.5', '3' => '3', '3.5' => '3.5', '4+' => '4+'],
        'occupancy' => [
            'owner' => 'I live there',
            'tenant' => 'Tenant-occupied',
            'vacant' => 'Vacant',
            'family' => 'Family member lives there',
        ],
        'condition' => [
            'move_in_ready' => ['Move-in ready', 'Updated and well maintained.'],
            'average' => ['Average condition', 'Lived-in, a few cosmetic items.'],
            'minor_repairs' => ['Needs minor repairs', 'Paint, flooring, small fixes.'],
            'major_repairs' => ['Needs major repairs', 'Roof, systems, structural or full renovation.'],
        ],
        'timeline' => [
            'immediately' => 'Immediately',
            '30_days' => 'Within 30 days',
            '60_days' => 'Within 60 days',
            '90_days' => 'Within 90 days',
            'exploring' => 'Exploring my options',
        ],
        'motivation' => [
            'financial_hardship' => 'Financial hardship',
            'inherited' => 'Inherited property',
            'relocation' => 'Relocation',
            'repairs' => 'Repairs',
            'unwanted_rental' => 'Unwanted rental',
            'other' => 'Other',
            'prefer_not' => 'Prefer not to disclose',
        ],
        'preferred_contact' => ['phone' => 'Phone call', 'text' => 'Text message', 'email' => 'Email'],
    ];
}

/** Lead classification per the timeline rule. */
function classify_timeline(string $timeline): string
{
    return match ($timeline) {
        'immediately', '30_days' => 'hot',
        '60_days' => 'warm',
        default => 'nurture',
    };
}

/** Homeowner situations → funnel entry. `motivation` preselects step 5 where one maps cleanly. */
function situations(): array
{
    return [
        'foreclosure' => ['Facing foreclosure', 'Understand your options early, while you still have time to choose.', 'financial_hardship', 'shield'],
        'inherited' => ['Inherited property', 'Settle an estate without managing repairs or a long listing.', 'inherited', 'key'],
        'divorce' => ['Divorce or separation', 'A clear, private path when both parties need to move forward.', 'other', 'split'],
        'relocating' => ['Relocating quickly', 'Coordinate a sale around a new job or move date.', 'relocation', 'compass'],
        'hardship' => ['Financial hardship', 'Explore options discreetly and without pressure.', 'financial_hardship', 'balance'],
        'rental' => ['Unwanted rental property', 'Step away from tenants, turnover and maintenance.', 'unwanted_rental', 'building'],
        'repairs' => ['Expensive repairs', 'Explore selling without taking on renovation costs.', 'repairs', 'tools'],
        'vacant' => ['Vacant property', 'Stop carrying the costs of a home no one is living in.', 'other', 'door'],
        'downsizing' => ['Downsizing', 'Simplify the move to a home that fits this chapter.', 'other', 'home'],
        'quick_sale' => ['Need to sell quickly', 'Explore a timeline that works for your circumstances.', 'other', 'clock'],
    ];
}

function benefits(): array
{
    return [
        ['Cash Offer Options', 'Explore purchase offers that don’t rely on buyer financing.', 'cash'],
        ['Sell As-Is', 'No obligation to repair, renovate or stage.', 'home'],
        ['Flexible Closing', 'Discuss a closing date that fits your plans.', 'calendar'],
        ['No Obligation', 'Review any offer. Decide only if it’s right.', 'check'],
        ['Confidential Process', 'No signs, no listings, no open houses.', 'lock'],
    ];
}

function role_copy(): array
{
    $entity = (string) cfg('purchasing_entity');
    return match (cfg('business_role')) {
        'direct_purchaser' => [
            'short' => "Artisan Cash Offers purchases homes through {$entity}, an entity affiliated with Artisan Home Network.",
            'who_buys' => "Homes are purchased by {$entity}, an entity affiliated with Artisan Home Network. Because the buyer is affiliated with us, we are not acting as your agent and do not represent your interests in the sale. You are welcome to have your own real estate agent or attorney review any offer before you sign.",
        ],
        'brokerage' => [
            'short' => 'Artisan Cash Offers markets properties to cash buyers through a licensed real estate brokerage. Artisan does not purchase homes directly.',
            'who_buys' => 'Your home is purchased by an independent cash buyer — an investor, a company or an individual. Artisan does not buy homes directly. If you choose to work with us, a licensed agent can represent you, present cash offers and help you compare them. The buyer is named in any purchase agreement before you sign.',
        ],
        default => [
            'short' => 'Artisan Cash Offers is a referral and coordination service. Artisan does not purchase homes directly; offers come from independent cash buyers and investors.',
            'who_buys' => 'Artisan does not buy homes directly. We review your property and, with your permission, introduce it to independent cash buyers and investors who may make an offer. The buyer is always named in the written purchase agreement before you sign anything, and you can have your own agent or attorney review it.',
        ],
    };
}

function faqs(): array
{
    $role = role_copy();
    return [
        ['How does the cash offer process work?',
            'Share your property address and a few details. We review the information, follow up with any questions and explore cash purchase options that fit your home and timeline. Any offer is presented in writing, and you decide whether to move forward.'],
        ['Do I need to make repairs?',
            'Not to request an evaluation. Many cash buyers purchase homes as-is, but whether repairs factor into an offer depends on the property and the buyer. That will be clear in the written terms before you commit to anything.'],
        ['How quickly can I sell my home?',
            'Cash purchases avoid mortgage approval, which often makes them faster than a financed sale. Actual timing depends on title, any liens or mortgage payoffs, the buyer and the agreement you sign. We will give you a realistic timeline rather than a promise we can’t keep.'],
        ['Am I obligated to accept an offer?',
            'No. Requesting an evaluation is free and creates no obligation. You can review an offer, ask questions, get outside advice or simply decline.'],
        ['Can I sell an inherited property?',
            'Often, yes. Whether you can sell now may depend on where the estate is in probate and who has authority to sign. We recommend confirming with the estate’s attorney, and we are glad to coordinate with them.'],
        ['Can I sell if I still have a mortgage?',
            'Yes, in most cases. Your mortgage and any other liens are typically paid off from the sale proceeds at closing. If you owe more than the home may sell for, let us know early so the options can be discussed openly.'],
        ['Are there fees or commissions?',
            'Requesting an evaluation is free. If you move forward, costs depend on how the sale is structured — for example, whether the buyer covers closing costs and whether a licensed agent represents you. Artisan Home Network or its affiliated brokerage may receive a referral or other fee from a party to the transaction; any compensation will be disclosed to you in writing as required. Every cost you would pay is shown in writing before you sign.'],
        ['Who actually purchases my property?', $role['who_buys']],
        ['How is my information protected?',
            'Your information is sent over an encrypted connection, stored on access-restricted systems and used only to respond to your request. We do not sell your personal information, and we never send your contact or property details to advertising platforms. See our Privacy Policy for details.'],
    ];
}

/** Contact-consent language shown on step 6 and stored verbatim with every lead. */
function consent_texts(): array
{
    $brand = cfg('legal.entity');
    return [
        'contact' => "I agree to the Terms of Use and Privacy Policy, and I agree that {$brand} may contact me by phone or email about my property inquiry. I can opt out at any time.",
        'sms' => "Yes, {$brand} may send me text messages about my property inquiry at the number provided. Message frequency varies. Message and data rates may apply. Reply STOP to opt out or HELP for help. Consent is not a condition of any purchase or service.",
    ];
}

/** Approved service markets for the geographic landing template. */
function markets(): array
{
    static $m = null;
    if ($m === null) {
        $file = ACO_ROOT . '/config/markets.php';
        $m = is_file($file) ? (array) require $file : [];
        $m = array_filter($m, static fn ($x) => !empty($x['enabled']));
    }
    return $m;
}

function icon(string $name): string
{
    $paths = [
        'cash' => '<rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/><path d="M6.5 9.5v.01M17.5 14.5v.01"/>',
        'home' => '<path d="M3 11.5 12 4l9 7.5"/><path d="M5.5 10v9.5h13V10"/><path d="M10 19.5v-5h4v5"/>',
        'calendar' => '<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/><path d="m9.5 15 1.8 1.8 3.5-3.6"/>',
        'check' => '<circle cx="12" cy="12" r="8.5"/><path d="m8.5 12.2 2.4 2.4 4.6-4.8"/>',
        'lock' => '<rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/><path d="M12 14.5v2.5"/>',
        'shield' => '<path d="M12 3.5 5 6.5v5c0 4.3 3 7.6 7 9 4-1.4 7-4.7 7-9v-5z"/><path d="m9 12 2 2 4-4"/>',
        'key' => '<circle cx="8" cy="15" r="4"/><path d="m11 12 8.5-8.5M16 7l2.5 2.5M14 9l1.8 1.8"/>',
        'split' => '<path d="M6 4v5a6 6 0 0 0 6 6 6 6 0 0 1 6 6M18 4v5a6 6 0 0 1-3.2 5.3"/><path d="m3.5 6.5 2.5-2.5 2.5 2.5M15.5 6.5 18 4l2.5 2.5"/>',
        'compass' => '<circle cx="12" cy="12" r="8.5"/><path d="m15.5 8.5-2.2 4.8-4.8 2.2 2.2-4.8z"/>',
        'balance' => '<path d="M12 4v16M7 20h10M5 7h14"/><path d="m5 7-2.5 6a3 3 0 0 0 5 0zM19 7l-2.5 6a3 3 0 0 0 5 0z"/>',
        'building' => '<rect x="5" y="3.5" width="14" height="17" rx="1"/><path d="M9 7.5h.01M15 7.5h.01M9 11.5h.01M15 11.5h.01M9 15.5h.01M15 15.5h.01M10.5 20.5v-2.5h3v2.5"/>',
        'tools' => '<path d="M14.5 6.5a3.5 3.5 0 0 0 4.4 4.4l-7.6 7.6a2.1 2.1 0 0 1-3-3l7.6-7.6"/><path d="m4 4 5 5M4 4l2-.5L6.5 6"/>',
        'door' => '<path d="M6 20.5V4.5a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v16"/><path d="M3.5 20.5h17M14.5 12.5h.01"/>',
        'clock' => '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
        'arrow' => '<path d="M5 12h14M13 6l6 6-6 6"/>',
        'phone' => '<path d="M5 4h3.5l1.7 4.3-2.2 1.4a11 11 0 0 0 6.3 6.3l1.4-2.2L20 15.5V19a1.5 1.5 0 0 1-1.6 1.5A16 16 0 0 1 3.5 5.6 1.5 1.5 0 0 1 5 4z"/>',
        'pin' => '<path d="M12 21s-6.5-5.8-6.5-11a6.5 6.5 0 0 1 13 0c0 5.2-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/>',
        'chevron' => '<path d="m6 9 6 6 6-6"/>',
        'back' => '<path d="M19 12H5M11 18l-6-6 6-6"/>',
    ];
    $p = $paths[$name] ?? '';
    return '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' . $p . '</svg>';
}
