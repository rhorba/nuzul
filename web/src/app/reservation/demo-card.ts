/** What the fake payment provider does with a test card: it declines tokens ending in "0002", approves the rest. */
export interface TestCard {
  readonly number: string;
  readonly outcome: 'approved' | 'declined';
}

export const TEST_CARDS: readonly TestCard[] = [
  { number: '4242 4242 4242 4242', outcome: 'approved' },
  { number: '4000 0000 0000 0002', outcome: 'declined' },
];

const digitsOf = (number: string) => number.replace(/[\s-]/g, '');
const KNOWN = new Set(TEST_CARDS.map((card) => digitsOf(card.number)));

/**
 * The payment token for a test card, made here in the browser: `tok_demo_<last 4 digits>`. Only the listed test cards
 * are accepted (spaces and dashes allowed), so a real card number is refused and never leaves the page: the number
 * itself is sent nowhere.
 */
export function paymentTokenFor(input: string): string | undefined {
  const digits = digitsOf(input);
  return KNOWN.has(digits) ? `tok_demo_${digits.slice(-4)}` : undefined;
}
