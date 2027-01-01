/** The models that we measured. Prices are Neurons for a million tokens (Cloudflare, 2027-01-01). */
const models = {
  '@cf/google/gemma-4-26b-a4b-it': {
    input: 9_091,
    output: 27_273,
    // Otherwise it spends the whole answer on thinking.
    options: { chat_template_kwargs: { enable_thinking: false } },
  },
  '@cf/openai/gpt-oss-120b': {
    input: 31_818,
    output: 68_182,
    options: { reasoning_effort: 'low' },
  },
} as const;
export type Model = keyof typeof models;
export const modelNames = Object.keys(models) as Model[];

/** One question for a model. It has no tools: all it can do is answer. */
export interface Question {
  system: string;
  user: string;
  /** The JSON Schema of the answer. */
  schema: object;
  maxTokens: number;
}

/** The request for Workers AI. */
export function toRequest(model: Model, { system, user, schema, maxTokens }: Question) {
  return {
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
    max_completion_tokens: maxTokens,
    temperature: 0,
    response_format: {
      type: 'json_schema',
      json_schema: { name: 'answer', strict: true, schema },
    },
    // eslint-disable-next-line security/detect-object-injection -- the type allows only our own names
    ...models[model].options,
  };
}

export interface Answer {
  /** The JSON of the model, not checked yet. Undefined when it was no JSON, for example because it was cut off. */
  value: unknown;
  inputTokens: number;
  outputTokens: number;
}

export function readResponse(response: unknown): Answer {
  const r = response as {
    choices?: { message?: { content?: unknown } }[];
    usage?: { prompt_tokens?: unknown; completion_tokens?: unknown };
  } | null;
  const content = r?.choices?.[0]?.message?.content;
  let value: unknown;
  try {
    value = typeof content === 'string' ? JSON.parse(content) : undefined;
  } catch {
    value = undefined;
  }
  return {
    value,
    inputTokens: Number(r?.usage?.prompt_tokens ?? 0),
    outputTokens: Number(r?.usage?.completion_tokens ?? 0),
  };
}

export function neurons(model: Model, inputTokens: number, outputTokens: number): number {
  // eslint-disable-next-line security/detect-object-injection -- the type allows only our own names
  const price = models[model];
  return (inputTokens * price.input + outputTokens * price.output) / 1_000_000;
}

/** The most that a question can cost. Code has about 3 characters for each token; 2 is on the safe side. */
export function mostNeurons(model: Model, { system, user, maxTokens }: Question): number {
  return neurons(model, Math.ceil((system.length + user.length) / 2), maxTokens);
}
