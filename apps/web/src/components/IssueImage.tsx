import { cn } from 'cn';
import { ImagePlus } from 'lucide-react';
import { splitMentions } from '@task-app/shared/mentions';
import { Fragment, useState } from 'react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { openLightbox, useLightbox } from '../lib/lightbox';
import { splitImages } from '../lib/markdown/images';

/** The one lightbox: a clicked image as large as the window allows. Esc or a click closes it. */
export function LightboxHost() {
  const image = useLightbox();
  return (
    <Dialog open={!!image} onOpenChange={(open) => !open && openLightbox(null)}>
      <DialogContent
        aria-describedby={undefined}
        // `w-max`: `auto` would stop at half the window, because the dialog is placed from its middle.
        className="w-max max-w-[calc(100vw-2rem)] p-2 sm:max-w-[calc(100vw-4rem)]"
      >
        <DialogTitle className="sr-only">{image?.alt || 'Image'}</DialogTitle>
        {image && <LargeImage key={image.src} {...image} />}
      </DialogContent>
    </Dialog>
  );
}

/** Fits the window, except a long, narrow one (a screenshot of a whole page), which scrolls: fitted, it
 * would be a sliver. */
function LargeImage({ src, alt }: { src: string; alt: string }) {
  const [long, setLong] = useState<'tall' | 'wide' | null>(null);
  return (
    <div className="max-h-[calc(100dvh-5rem)] min-w-0 overflow-auto overscroll-contain rounded-lg">
      <img
        src={src}
        alt={alt}
        onLoad={({ currentTarget: { naturalWidth: w, naturalHeight: h } }) =>
          setLong(h > w * 2.5 ? 'tall' : w > h * 2.5 ? 'wide' : null)
        }
        onClick={() => openLightbox(null)}
        className={cn(
          'cursor-pointer object-contain',
          long === 'wide' ? 'max-w-none' : 'max-w-full',
          long !== 'tall' && 'max-h-[calc(100dvh-5rem)]',
        )}
      />
    </div>
  );
}

/** An image in text shown outside the editor; its alt text if it is gone. */
function IssueImage({ src, alt }: { src: string; alt: string }) {
  const [missing, setMissing] = useState(false);
  if (missing) {
    return <span className="text-muted-foreground">Image not available: {alt || 'image'}</span>;
  }
  return (
    <Button
      type="button"
      variant="ghost"
      aria-label={`Open image: ${alt || 'image'}`}
      onClick={() => openLightbox({ src, alt })}
      className="my-1 block h-auto max-w-full p-0"
    >
      <img
        src={src}
        alt={alt}
        onError={() => setMissing(true)}
        className="max-h-96 max-w-full rounded-md border border-border"
      />
    </Button>
  );
}

/** Beside a desktop editor that takes images; pasting and dropping work too. */
export function AddImageButton({ onClick }: { onClick: () => void }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Add image"
          // Doesn't take focus from the editor, so the image goes to the cursor.
          onMouseDown={(e) => e.preventDefault()}
          onClick={onClick}
        >
          <ImagePlus />
        </Button>
      </TooltipTrigger>
      <TooltipContent>Add image (or paste or drop one)</TooltipContent>
    </Tooltip>
  );
}

/** Text with its mentions: a link to the page, or a person's name (they have no page). */
function MentionText({ text }: { text: string }) {
  return splitMentions(text).map((part, i) =>
    'text' in part ? (
      <Fragment key={i}>{part.text}</Fragment>
    ) : part.kind === 'person' ? (
      <span key={i} className="font-medium">
        {part.label}
      </span>
    ) : (
      <Link
        key={i}
        to={`/${part.kind}/${part.ref}`}
        className="font-medium underline decoration-muted-foreground/50 underline-offset-2 hover:decoration-foreground"
      >
        {part.label}
      </Link>
    ),
  );
}

/** A posted comment: plain text, with its images and mentions shown. */
export function CommentBody({ body, className }: { body: string; className?: string }) {
  return (
    <div className={className}>
      {splitImages(body).map((part, i) =>
        'text' in part ? (
          <span key={i}>
            <MentionText text={part.text} />
          </span>
        ) : (
          <IssueImage key={i} {...part} />
        ),
      )}
    </div>
  );
}
