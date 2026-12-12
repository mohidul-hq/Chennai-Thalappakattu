import { describe, expect, it } from 'vitest';
import { createDurablePrintIdempotencyKey } from './durablePrintQueue';

describe('durable print queue identity', () => {
  it('uses a stable station and payload key for duplicate protection', () => {
    const first = createDurablePrintIdempotencyKey('NormalKitchen', '<kot>1</kot>');
    const second = createDurablePrintIdempotencyKey('NormalKitchen', '<kot>1</kot>');
    expect(first).toBe(second);
  });

  it('uses different keys for different stations or payloads', () => {
    expect(createDurablePrintIdempotencyKey('NormalKitchen', '<kot>1</kot>'))
      .not.toBe(createDurablePrintIdempotencyKey('Tandoor', '<kot>1</kot>'));
    expect(createDurablePrintIdempotencyKey('FrontDesk', '<bill>1</bill>'))
      .not.toBe(createDurablePrintIdempotencyKey('FrontDesk', '<bill>2</bill>'));
  });
});
