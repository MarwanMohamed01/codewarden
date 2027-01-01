import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  type Model,
  mostNeurons,
  neurons,
  type Question,
  readResponse,
  toRequest,
} from '@codewarden/review';

interface Saved {
  model: Model;
  neurons: number;
  milliseconds: number;
  value: unknown;
}

/** Sends a request to the real model. */
export type Ask = (model: Model, request: object) => Promise<unknown>;

/**
 * Answers from a folder. Each question is asked only once, because the same question can get another answer
 * next time and every call costs Neurons. Without `ask`, a question without a saved answer is an error, so
 * tests and CI never call a model.
 */
export class ModelStore {
  /** What the saved answers cost when they were new. */
  neurons = 0;
  calls = 0;
  private spent = 0;
  private readonly folder: string;
  private readonly live: { ask: Ask; maxNeurons: number } | undefined;

  constructor(folder: string, live?: { ask: Ask; maxNeurons: number }) {
    this.folder = folder;
    this.live = live;
  }

  async answer(model: Model, question: Question): Promise<unknown> {
    const request = toRequest(model, question);
    const hash = createHash('sha256')
      .update(JSON.stringify([model, request]))
      .digest('hex');
    const file = join(this.folder, `${hash.slice(0, 24)}.json`);
    const saved = existsSync(file)
      ? (JSON.parse(readFileSync(file, 'utf8')) as Saved)
      : await this.askNow(model, question, request, file);
    this.calls++;
    this.neurons += saved.neurons;
    return saved.value;
  }

  private async askNow(
    model: Model,
    question: Question,
    request: object,
    file: string,
  ): Promise<Saved> {
    if (!this.live) throw new Error('No saved answer. Run "npm run review-sample -- --live"');
    // Reserved before the call, so that calls at the same time cannot pass the limit together.
    const most = mostNeurons(model, question);
    if (this.spent + most > this.live.maxNeurons) throw new Error('The Neuron limit is reached');
    this.spent += most;
    const start = Date.now();
    const answer = readResponse(await this.live.ask(model, request));
    const cost = neurons(model, answer.inputTokens, answer.outputTokens);
    this.spent += cost - most;
    const saved: Saved = {
      model,
      neurons: Math.round(cost * 10) / 10,
      milliseconds: Date.now() - start,
      value: answer.value ?? null,
    };
    mkdirSync(this.folder, { recursive: true });
    writeFileSync(file, JSON.stringify(saved, null, 2) + '\n');
    return saved;
  }
}
