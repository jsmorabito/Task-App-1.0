/**
 * An image in an issue is `![alt](/files/<id>)`; in a note it is Obsidian's embed, `![[file.png|alt]]`.
 * The pure part of going from one to the other: which file is which image is the caller's to say.
 *
 * Both ways leave alone what they can't bring back exactly, or a note would look edited on every sync.
 */

const REFERENCE = /!\[([^[\]\\`\n]*)\]\(\/files\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\)/g;
const EMBED = /!\[\[([^[\]|`\n]+\.(?:png|jpe?g|webp|gif))(?:\|([^[\]`\n]*))?\]\]/gi;
/** After quote and list marks. A line with more backticks is inline code that happens to start it. */
const FENCE = /^\s*(?:(?:>|[-*+]|\d+[.)])\s*)*(`{3,}(?=[^`]*$)|~{3,})/;
const CODE_SPAN = /(?<!`)(`+)(?!`)[^\n]*?(?<!`)\1(?!`)/g;

/** `change` applied to the text that isn't code, where an image is just an example of one. */
function outsideCode(text: string, change: (line: string) => string): string {
  let fence: string | null = null;
  return text
    .split('\n')
    .map((line) => {
      const mark = FENCE.exec(line)?.[1];
      if (fence) {
        const closes = mark && mark[0] === fence[0] && mark.length >= fence.length;
        if (closes && line.trimEnd().endsWith(mark)) fence = null;
        return line;
      }
      if (mark) {
        fence = mark;
        return line;
      }
      let out = '';
      let at = 0;
      for (const code of line.matchAll(CODE_SPAN)) {
        out += change(line.slice(at, code.index)) + code[0];
        at = code.index + code[0].length;
      }
      return out + change(line.slice(at));
    })
    .join('\n');
}

function find(text: string, pattern: RegExp, group: number): string[] {
  const found = new Set<string>();
  outsideCode(text, (part) => {
    for (const match of part.matchAll(pattern)) found.add(match[group]!);
    return part;
  });
  return [...found];
}

/** The ids of the images in an issue's text. */
export const referencedImages = (text: string) => find(text, REFERENCE, 2);
/** The image files a note embeds, as it names them. */
export const embeddedFiles = (text: string) => find(text, EMBED, 1);
/** The same, with those in code: an edit can turn one into an embed. */
export const mentionedFiles = (text: string) => [
  ...new Set([...text.matchAll(EMBED)].map((match) => match[1]!)),
];

/** References as embeds. One whose file isn't known stays a reference. */
export function toNoteImages(text: string, fileOf: (id: string) => string | undefined): string {
  return outsideCode(text, (part) =>
    part.replace(REFERENCE, (reference, alt: string, id: string) => {
      const file = fileOf(id);
      // The bar before the description would end a table's cell.
      const inTable = alt && part.replace(REFERENCE, '').includes('|');
      return file && !inTable ? `![[${file}${alt && `|${alt}`}]]` : reference;
    }),
  );
}

/** Embeds as references. One that isn't an uploaded image stays as it is. */
export function toIssueImages(text: string, idOf: (file: string) => string | undefined): string {
  return outsideCode(text, (part) =>
    part.replace(EMBED, (embed, file: string, alt: string | undefined) => {
      const id = idOf(file);
      return id ? `![${(alt ?? '').replaceAll('\\', '')}](/files/${id})` : embed;
    }),
  );
}
