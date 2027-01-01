import type { PullRequestTarget } from '@codewarden/github-tools';
import {
  WorkerEntrypoint,
  WorkflowEntrypoint,
  type WorkflowEvent,
  type WorkflowStep,
} from 'cloudflare:workers';
import type { Env } from './env.ts';
import { cancelReview, deleteOldNotes, startReview } from './limits.ts';
import { runReview } from './review.ts';

const idOf = (t: PullRequestTarget) =>
  `${String(t.repositoryId)}-${String(t.pullNumber)}-${t.headSha}`;

export class ReviewWorkflow extends WorkflowEntrypoint<Env, PullRequestTarget> {
  override run(event: WorkflowEvent<PullRequestTarget>, step: WorkflowStep): Promise<string> {
    return runReview(step, this.env, event.payload, event.timestamp.getTime());
  }
}

/** All that the public Worker can ask for. It cannot read anything here, and it cannot write to GitHub. */
export class Door extends WorkerEntrypoint<Env> {
  /** Starts the review of a commit. Calling it again for the same commit does nothing. */
  async start(target: PullRequestTarget): Promise<string> {
    if (this.env.REVIEWS_ENABLED !== 'true') return 'off';
    const now = Date.now();
    await deleteOldNotes(this.env.DB, now);
    const result = await startReview(this.env.DB, target, now);
    if (result === 'started') {
      try {
        await this.env.REVIEW.create({ id: idOf(target), params: target });
      } catch (error) {
        await cancelReview(this.env.DB, target);
        throw error;
      }
    }
    console.log({ agents: 'start', result, pr: target.pullNumber });
    return result;
  }

  /** Wakes the review that waits for findings. */
  async findingsArrived(target: PullRequestTarget): Promise<void> {
    const instance = await this.env.REVIEW.get(idOf(target));
    await instance.sendEvent({ type: 'findings', payload: {} });
  }
}

// The main entrance is closed: a caller must name the one above.
export default {
  fetch: () => new Response('Not found', { status: 404 }),
} satisfies ExportedHandler<Env>;
