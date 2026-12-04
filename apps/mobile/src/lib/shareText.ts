/** The text of a share as one block for `resolveSharedPlace`: the page title (iOS sends it apart) as the first line unless the text already holds it, then the text, then the link when it is not in the text. */
export function shareText(s: { text?: string | null; webUrl?: string | null; meta?: { title?: string | null } | null }): string {
  const text = s.text?.trim() ?? '';
  const title = s.meta?.title?.trim();
  const url = s.webUrl?.trim();
  return [title && !text.includes(title) ? title : '', text, url && !text.includes(url) ? url : ''].filter(Boolean).join('\n');
}
