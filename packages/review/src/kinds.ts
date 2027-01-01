/** The kinds of problems a review can name. A fixed list, so a model cannot invent text here. */
export const kinds = [
  'injection',
  'xss',
  'path-traversal',
  'ssrf',
  'csrf',
  'open-redirect',
  'deserialization',
  'prototype-pollution',
  'redos',
  'rate-limit',
  'weak-crypto',
  'weak-random',
  'timing',
  'authentication',
  'authorization',
  'cookie',
  'tls',
  'secret',
  'information-leak',
  'dependency',
  'supply-chain',
  'container-user',
  'container-version',
  'race-condition',
  'logic',
  'error-handling',
  'reliability',
  'memory',
  'performance',
  'duplication',
  'dead-code',
  'style',
  'other',
] as const;
export type Kind = (typeof kinds)[number];

/** From the worst to the least bad. */
export const severities = ['critical', 'high', 'medium', 'low'] as const;
export type Severity = (typeof severities)[number];

export const isKind = (value: unknown): value is Kind => kinds.includes(value as Kind);
export const isSeverity = (value: unknown): value is Severity =>
  severities.includes(value as Severity);
