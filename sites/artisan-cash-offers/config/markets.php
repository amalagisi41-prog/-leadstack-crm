<?php
/**
 * Geographic landing pages — one entry per APPROVED service market.
 * Each enabled entry publishes /sell-my-house-fast/{slug} and is added to
 * the sitemap. Set 'enabled' => false to unpublish without deleting.
 *
 * Only list markets Artisan actually serves and is licensed to work in.
 * Do not add town names, statistics or claims that are not true.
 */
declare(strict_types=1);

return [
    'connecticut' => [
        'enabled' => true,
        'name' => 'Connecticut',
        'state' => 'CT',
        'headline' => 'Sell Your Connecticut Home for Cash',
        'title' => 'Sell My House Fast in Connecticut | Cash Offer Options | Artisan Cash Offers',
        'description' => 'Explore a cash offer for your Connecticut home. Sell as-is, skip the showings and choose a closing timeline that works for you. Free and no obligation.',
        'intro' => 'From the Gold Coast to the Quiet Corner, Connecticut homeowners sell for every kind of reason — an estate to settle, a move across the country, a house that needs more work than it’s worth. Artisan Cash Offers gives you a private, straightforward way to see what a cash sale could look like before you decide anything.',
        'areas' => ['Fairfield County', 'New Haven County', 'Hartford County', 'Litchfield County', 'Middlesex County', 'New London County', 'Tolland County', 'Windham County'],
    ],
    'fairfield-county-ct' => [
        'enabled' => true,
        'name' => 'Fairfield County',
        'state' => 'CT',
        'headline' => 'Sell Your Fairfield County Home Fast, As-Is',
        'title' => 'Sell My House Fast in Fairfield County, CT | Artisan Cash Offers',
        'description' => 'Fairfield County homeowners: explore a cash offer without repairs, showings or listing delays. Free, confidential and no obligation.',
        'intro' => 'Fairfield County is home to one of the most active housing markets in the Northeast — but a traditional listing isn’t right for every home or every situation. If you would rather skip repairs, showings and an uncertain timeline, explore what a cash sale could look like first.',
        'areas' => ['Bethel', 'Bridgeport', 'Brookfield', 'Danbury', 'Darien', 'Easton', 'Fairfield', 'Greenwich', 'Monroe', 'New Canaan', 'New Fairfield', 'Newtown', 'Norwalk', 'Redding', 'Ridgefield', 'Shelton', 'Sherman', 'Stamford', 'Stratford', 'Trumbull', 'Weston', 'Westport', 'Wilton'],
    ],
];
