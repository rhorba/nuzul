import { TEST_CARDS, paymentTokenFor } from './demo-card';

describe('demo card', () => {
  it('lists the approved and the declined test card', () => {
    expect(TEST_CARDS.map((card) => [card.number, card.outcome])).toEqual([
      ['4242 4242 4242 4242', 'approved'],
      ['4000 0000 0000 0002', 'declined'],
    ]);
  });

  it('turns a test card into a token naming only its last four digits', () => {
    expect(paymentTokenFor('4242 4242 4242 4242')).toBe('tok_demo_4242');
    expect(paymentTokenFor('4000000000000002')).toBe('tok_demo_0002');
    expect(paymentTokenFor(' 4242-4242-4242-4242 ')).toBe('tok_demo_4242');
  });

  it('never puts the full number in the token', () => {
    for (const card of TEST_CARDS) {
      const token = paymentTokenFor(card.number)!;
      expect(token).not.toContain(card.number.replace(/\s/g, ''));
      expect(token.replace(/\D/g, '')).toHaveLength(4);
    }
  });

  it('refuses anything that is not a test card, real cards included', () => {
    expect(paymentTokenFor('')).toBeUndefined();
    expect(paymentTokenFor('4242')).toBeUndefined();
    expect(paymentTokenFor('4111 1111 1111 1111')).toBeUndefined();
    expect(paymentTokenFor('5555 5555 5555 4444')).toBeUndefined();
    expect(paymentTokenFor('4242 4242 4242 4243')).toBeUndefined();
    expect(paymentTokenFor('4242x4242 4242 4242')).toBeUndefined();
  });
});
