import { describe, expect, it } from 'vitest';
import { isAlreadyGoneDeleteError } from './deleteErrors';

describe('delete error classification', () => {
  it('treats 404 / not-found as already gone and real failures as errors', () => {
    expect(isAlreadyGoneDeleteError(new Error('chat not found: k_d36933b7'))).toBe(true);
    expect(isAlreadyGoneDeleteError(new Error('note not found: n_x'))).toBe(true);
    expect(isAlreadyGoneDeleteError(new Error('Request failed (404)'))).toBe(true);
    expect(isAlreadyGoneDeleteError(new Error('EPERM: operation not permitted'))).toBe(false);
    expect(isAlreadyGoneDeleteError('EACCES')).toBe(false);
  });
});
