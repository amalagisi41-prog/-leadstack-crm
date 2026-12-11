/** A company can publish schema.org RealEstateAgent data without naming a person. */
export function isLikelyOrganizationName(value: string): boolean {
  return /\b(?:network|realty|real estate|group|team|properties|property|homes?|brokerage|company|llc|inc|corp|associates|partners|collective)\b/i.test(value);
}
