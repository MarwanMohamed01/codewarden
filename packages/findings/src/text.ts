import { hasHidden, replaceHidden } from '@codewarden/text';

/** Removes control and invisible characters (they can hide text from a reader) and limits the length. */
export function cleanText(text: string, maxLength: number): string {
  // Cut first, so that a huge text costs little work.
  const visible = replaceHidden(text.slice(0, maxLength * 2), () => ' ');
  return visible.replace(/\s+/g, ' ').trim().slice(0, maxLength).toWellFormed();
}

/** Turns a path from a tool into a path inside the repo, or null when it is not a safe one. */
export function repoPath(uri: string, root: string): string | null {
  let path = uri;
  if (/^file:/i.test(path)) {
    if (!path.toLowerCase().startsWith('file:///')) return null;
    path = path.slice('file://'.length);
  }
  try {
    path = decodeURIComponent(path);
  } catch {
    return null;
  }
  if (/[\t\n]/.test(path) || hasHidden(path)) return null;

  const windows = /^[a-z]:/i.test(root);
  if (windows) path = path.replaceAll('\\', '/').replace(/^\/(?=[a-z]:)/i, '');
  if (path.includes('\\')) return null;

  const base = root.replaceAll('\\', '/').replace(/\/+$/, '') + '/';
  if (base !== '/' && path.startsWith(base)) path = path.slice(base.length);
  // What is left must be relative: no "/etc", "C:/" or "https:".
  if (path.startsWith('/') || /^[a-z][a-z0-9+.-]*:/i.test(path)) return null;

  const parts = path.split('/').filter((part) => part !== '.');
  if (parts.some((part) => part === '' || part === '..')) return null;
  return parts.length === 0 ? null : parts.join('/');
}
