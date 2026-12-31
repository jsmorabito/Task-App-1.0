// "Contact support" in the help menu: a message becomes an issue in Tasker's public repository. The server
// files it when it has a GitHub token; otherwise the web opens GitHub with the same text filled in.

export const REPO = 'jsmorabito/Task-App-1.0';
export const RELEASES_URL = `https://github.com/${REPO}/releases`;
export const SUPPORT_MAX = 4000;

const TITLE_MAX = 80;

/** Breaks up @names: on GitHub they would notify whichever stranger has that name. */
const withoutMentions = (text: string) => text.replace(/@(?=\w)/g, '@\u200b');

/** The first line is the title; the body keeps the whole message. */
export function supportIssue(message: string, version: string) {
  const text = withoutMentions(message.trim());
  const line = text.split('\n')[0]!.trim();
  const chars = [...line];
  const title = chars.length > TITLE_MAX ? `${chars.slice(0, TITLE_MAX - 1).join('')}…` : line;
  return { title, body: `${text}\n\n---\nSent from Tasker ${version}` };
}

/** GitHub's new-issue page with the message filled in. */
export function newIssueUrl(message: string, version: string) {
  return `https://github.com/${REPO}/issues/new?${new URLSearchParams(supportIssue(message, version))}`;
}
