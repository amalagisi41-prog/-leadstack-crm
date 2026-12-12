<?php
declare(strict_types=1);

if (!defined('ACO')) { http_response_code(404); exit; }

const US_STATES = ['AL','AK','AZ','AR','CA','CO','CT','DE','DC','FL','GA','HI','ID','IL','IN','IA','KS','KY','LA','ME','MD','MA','MI','MN','MS','MO','MT','NE','NV','NH','NJ','NM','NY','NC','ND','OH','OK','OR','PA','RI','SC','SD','TN','TX','UT','VT','VA','WA','WV','WI','WY'];

function clean_text(mixed $v, int $max): string
{
    if (!is_scalar($v)) return '';
    $s = (string) $v;
    $s = preg_replace('/[\x00-\x1F\x7F]+/u', ' ', $s) ?? '';
    $s = trim(preg_replace('/\s+/u', ' ', $s) ?? '');
    return mb_substr($s, 0, $max);
}

/** US phone → 10 digits, or null. */
function normalize_phone(string $raw): ?string
{
    $d = preg_replace('/\D/', '', $raw) ?? '';
    if (strlen($d) === 11 && $d[0] === '1') $d = substr($d, 1);
    if (strlen($d) !== 10) return null;
    // NANP: area code and exchange can't start with 0/1; 555-01xx is fictional.
    if ($d[0] === '0' || $d[0] === '1' || $d[3] === '0' || $d[3] === '1') return null;
    if (preg_match('/^\d{3}55501\d{2}$/', $d)) return null;
    return $d;
}

function address_key(string $street, string $zip): string
{
    $s = strtolower($street);
    $s = preg_replace('/[^a-z0-9 ]/', ' ', $s) ?? '';
    $map = [' street' => ' st', ' avenue' => ' ave', ' road' => ' rd', ' drive' => ' dr', ' lane' => ' ln', ' court' => ' ct',
        ' place' => ' pl', ' boulevard' => ' blvd', ' terrace' => ' ter', ' circle' => ' cir', ' highway' => ' hwy',
        ' apartment' => ' apt', ' unit' => ' apt', ' suite' => ' apt', ' north' => ' n', ' south' => ' s', ' east' => ' e', ' west' => ' w'];
    $s = ' ' . preg_replace('/\s+/', ' ', trim($s)) . ' ';
    foreach ($map as $from => $to) $s = str_replace($from . ' ', $to . ' ', $s);
    return trim(preg_replace('/\s+/', ' ', $s) ?? '') . '|' . substr($zip, 0, 5);
}

/**
 * Validate + normalize the funnel payload.
 * @return array{0: array<string,mixed>, 1: array<string,string>} [clean, errors]
 */
function validate_lead(array $in): array
{
    $o = options();
    $err = [];
    $c = [];

    $c['street'] = clean_text($in['street'] ?? '', 190);
    $c['city'] = clean_text($in['city'] ?? '', 120);
    $c['state'] = strtoupper(clean_text($in['state'] ?? '', 2));
    $c['zip'] = clean_text($in['zip'] ?? '', 10);
    if (mb_strlen($c['street']) < 4 || !preg_match('/\d/', $c['street']) || !preg_match('/\pL/u', $c['street'])) $err['street'] = 'Enter the street address, including the house number.';
    if (mb_strlen($c['city']) < 2) $err['city'] = 'Enter the city or town.';
    if (!in_array($c['state'], US_STATES, true)) $err['state'] = 'Choose a state.';
    if (!preg_match('/^\d{5}(-\d{4})?$/', $c['zip'])) $err['zip'] = 'Enter a 5-digit ZIP code.';

    $pick = static function (string $field, string $listKey, string $msg) use ($in, $o, &$err, &$c): void {
        $v = is_scalar($in[$field] ?? null) ? (string) $in[$field] : '';
        if (!array_key_exists($v, $o[$listKey])) $err[$field] = $msg; else $c[$field] = $v;
    };
    $pick('property_type', 'property_type', 'Choose the property type.');
    $pick('bedrooms', 'bedrooms', 'Choose the number of bedrooms.');
    $pick('bathrooms', 'bathrooms', 'Choose the number of bathrooms.');
    $pick('occupancy', 'occupancy', 'Tell us who lives in the property.');
    $pick('property_condition', 'condition', 'Choose the option closest to the property’s condition.');
    $pick('timeline', 'timeline', 'Choose your selling timeline.');
    $pick('motivation', 'motivation', 'Choose an option, or “Prefer not to disclose”.');
    $pick('preferred_contact', 'preferred_contact', 'Choose how you’d like us to reach you.');

    $sqft = trim((string) ($in['square_feet'] ?? ''));
    $sqft = str_replace(',', '', $sqft);
    if ($sqft === '') {
        $c['square_feet'] = null;
    } elseif (!ctype_digit($sqft) || (int) $sqft < 200 || (int) $sqft > 30000) {
        $err['square_feet'] = 'Enter an approximate size between 200 and 30,000 sq ft, or leave it blank.';
    } else {
        $c['square_feet'] = (int) $sqft;
    }

    $c['first_name'] = clean_text($in['first_name'] ?? '', 80);
    $c['last_name'] = clean_text($in['last_name'] ?? '', 80);
    if ($c['first_name'] === '' || !preg_match("/^[\pL][\pL .'’-]*$/u", $c['first_name'])) $err['first_name'] = 'Enter your first name.';
    if ($c['last_name'] === '' || !preg_match("/^[\pL][\pL .'’-]*$/u", $c['last_name'])) $err['last_name'] = 'Enter your last name.';

    $phone = normalize_phone((string) ($in['phone'] ?? ''));
    if ($phone === null) $err['phone'] = 'Enter a valid 10-digit US phone number.'; else $c['phone'] = $phone;

    $email = strtolower(clean_text($in['email'] ?? '', 190));
    if (!filter_var($email, FILTER_VALIDATE_EMAIL) || !preg_match('/\.[a-z]{2,}$/', $email)) $err['email'] = 'Enter a valid email address.'; else $c['email'] = $email;

    $c['consent_contact'] = !empty($in['consent_contact']) ? 1 : 0;
    $c['consent_sms'] = !empty($in['consent_sms']) ? 1 : 0;
    if (!$c['consent_contact']) $err['consent_contact'] = 'Please agree so we can respond to your request.';
    if (($c['preferred_contact'] ?? '') === 'text' && !$c['consent_sms']) {
        $err['consent_sms'] = 'To be contacted by text, check the text-message consent box — or choose another contact method.';
    }

    // Entry + attribution: optional, sanitized, never trusted for logic.
    $sit = (string) ($in['entry_situation'] ?? '');
    $c['entry_situation'] = array_key_exists($sit, situations()) ? $sit : null;
    $c['entry_point'] = clean_text($in['entry_point'] ?? '', 60) ?: null;
    foreach (['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'] as $k) {
        $c[$k] = clean_text($in['attribution'][$k] ?? '', 190) ?: null;
    }
    foreach (['gclid', 'fbclid'] as $k) {
        $c[$k] = clean_text($in['attribution'][$k] ?? '', 255) ?: null;
    }
    foreach (['referrer', 'landing_page'] as $k) {
        $v = clean_text($in['attribution'][$k] ?? '', 500);
        $c[$k] = ($v !== '' && preg_match('#^https?://#i', $v)) ? $v : null;
    }

    return [$c, $err];
}
