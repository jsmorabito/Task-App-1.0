import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type ComponentProps, type FormEvent, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { authErrorText, login, signedIn, useSession } from '../lib/auth';

/** The centered card-less form the signed-out pages share (sign in, join, new password). */
export function SignedOutForm({
  hint,
  error,
  submitLabel,
  pending,
  disabled,
  onSubmit,
  children,
}: {
  hint: ReactNode;
  error: Error | null;
  submitLabel: string;
  pending: boolean;
  disabled: boolean;
  onSubmit: () => void;
  children: ReactNode;
}) {
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!disabled && !pending) onSubmit();
  };
  return (
    <div className="flex h-full items-center justify-center bg-background px-6">
      <form onSubmit={submit} className="w-full max-w-sm">
        <h1 className="mb-1 text-xl font-semibold tracking-tight">Tasker</h1>
        <p className="mb-6 text-sm text-muted-foreground">{hint}</p>
        <div className="flex flex-col gap-4">{children}</div>
        {error && (
          <p role="alert" className="mt-3 text-sm text-destructive">
            {authErrorText(error)}
          </p>
        )}
        <Button type="submit" disabled={disabled || pending} className="mt-4 w-full">
          {pending ? 'One moment…' : submitLabel}
        </Button>
      </form>
    </div>
  );
}

export function LabeledInput({
  id,
  label,
  hint,
  ...props
}: { id: string; label: string; hint?: string } & Omit<ComponentProps<'input'>, 'id'>) {
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-xs font-medium text-muted-foreground">
        {label}
      </label>
      <Input id={id} aria-describedby={hint ? `${id}-hint` : undefined} {...props} />
      {hint && (
        <p id={`${id}-hint`} className="mt-1 text-xs text-muted-foreground">
          {hint}
        </p>
      )}
    </div>
  );
}

export function LoginPage() {
  const queryClient = useQueryClient();
  const passwordOnly = !!useSession()?.passwordOnly;
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  const signIn = useMutation({
    mutationFn: login,
    meta: { errorToast: false }, // shown under the fields
    onSuccess: () => signedIn(queryClient),
  });

  return (
    <SignedOutForm
      hint="Sign in to continue."
      error={signIn.error}
      submitLabel="Sign in"
      pending={signIn.isPending}
      disabled={!password || (!passwordOnly && !email.trim())}
      onSubmit={() => signIn.mutate(passwordOnly ? { password } : { email, password })}
    >
      {passwordOnly ? (
        // Lets password managers file the login under a name; there's only one account.
        <input
          type="text"
          name="username"
          autoComplete="username"
          defaultValue="owner"
          tabIndex={-1}
          aria-hidden
          className="sr-only"
        />
      ) : (
        <LabeledInput
          id="email"
          label="Email"
          type="email"
          name="email"
          autoComplete="username"
          autoFocus
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
      )}
      <LabeledInput
        id="password"
        label="Password"
        type="password"
        name="password"
        autoComplete="current-password"
        autoFocus={passwordOnly}
        value={password}
        onChange={(e) => setPassword(e.target.value)}
      />
    </SignedOutForm>
  );
}
