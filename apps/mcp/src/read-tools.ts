import { ToolError } from './errors.ts';
import {
  type ChangedFile,
  checkPullRequest,
  FILES_PER_PAGE,
  listChangedFiles,
  type PullRequest,
} from './github.ts';
import type { Context } from './tools.ts';
import { isSafePath, showHidden } from './text.ts';

const MAX_FILES = 300;
/**
 * Counted in characters. Writing a large answer costs the most CPU time, and a free Worker has 10 ms. A
 * caller that needs more asks for one file at a time.
 */
const MAX_DIFF_LENGTH = 64 * 1024;
const MAX_FILE_LENGTH = 128 * 1024;

/** Reads pages of files until `enough` says stop, and then checks that no new commit came in between. */
async function readFiles(
  { http, token, target }: Context,
  enough: (files: ChangedFile[]) => boolean,
): Promise<{ files: ChangedFile[]; pr: PullRequest }> {
  const files: ChangedFile[] = [];
  for (let page = 1; files.length < MAX_FILES; page++) {
    const next = await listChangedFiles(http, token, target, page);
    files.push(...next);
    if (next.length < FILES_PER_PAGE || enough(files)) break;
  }
  return { files, pr: await checkPullRequest(http, token, target) };
}

const describe = (file: ChangedFile) => ({
  path: showHidden(file.path),
  ...(file.previousPath === undefined ? {} : { previousPath: showHidden(file.previousPath) }),
  status: showHidden(file.status),
  additions: file.additions,
  deletions: file.deletions,
  // The other tools refuse such a path, so a caller should not try.
  ...(isSafePath(file.path) ? {} : { unusualPath: true }),
});

export async function listFiles(context: Context) {
  const { files, pr } = await readFiles(context, () => false);
  return {
    files: files.map((f) => ({ ...describe(f), hasDiff: f.patch !== undefined })),
    totalFiles: pr.changedFiles,
    testMerge: pr.testMerge ?? null,
    complete: files.length >= pr.changedFiles,
  };
}

export async function getDiff(context: Context, args: { path?: string }) {
  const { path } = args;
  if (path !== undefined && !isSafePath(path)) throw new ToolError('"path" is not valid');

  const read = await readFiles(context, (files) =>
    path === undefined ? false : files.some((f) => f.path === path),
  );
  const wanted = path === undefined ? read.files : read.files.filter((f) => f.path === path);
  if (path !== undefined && wanted.length === 0) {
    throw new ToolError('The pull request does not change this file');
  }

  const limit = path === undefined ? MAX_DIFF_LENGTH : MAX_FILE_LENGTH;
  const files = [];
  const omitted = [];
  let length = 0;
  for (const file of wanted) {
    if (file.patch === undefined) {
      omitted.push({ ...describe(file), reason: 'no diff: binary, too large or only renamed' });
      continue;
    }
    const patch = showHidden(file.patch);
    if (length + patch.length > limit) {
      omitted.push({
        ...describe(file),
        reason:
          patch.length > MAX_FILE_LENGTH
            ? 'diff too large for this tool'
            : 'limit reached: ask for this file alone',
      });
      continue;
    }
    length += patch.length;
    files.push({ ...describe(file), patch });
  }
  const sawAll = path !== undefined || read.files.length >= read.pr.changedFiles;
  return {
    files,
    omitted,
    totalFiles: read.pr.changedFiles,
    // False means: do not say that the pull request is fine.
    complete: sawAll && omitted.length === 0,
  };
}
