import { createApp } from './app.ts';
import type { Env } from './env.ts';
import { gitHubKeys } from './oidc.ts';

export default createApp(gitHubKeys) satisfies ExportedHandler<Env>;
