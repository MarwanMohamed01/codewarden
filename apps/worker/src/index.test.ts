import { describe, expect, it } from 'vitest';
import worker from './index';

describe('worker', () => {
  it('answers /health', async () => {
    const res = worker.fetch(new Request('https://x.test/health'));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: 'ok' });
  });

  it('404s unknown paths', () => {
    expect(worker.fetch(new Request('https://x.test/nope')).status).toBe(404);
  });
});
