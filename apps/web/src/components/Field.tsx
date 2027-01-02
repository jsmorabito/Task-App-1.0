export function Field({
  label,
  alert,
  children,
}: {
  label: string;
  /** A problem with the value ("Overdue"), in red at the end of the label's line. */
  alert?: string | false;
  children: React.ReactNode;
}) {
  return (
    <div>
      <div className="mb-1 flex items-center justify-between gap-2 text-xs font-medium text-muted-foreground">
        {label}
        {alert && <span className="text-destructive">{alert}</span>}
      </div>
      {children}
    </div>
  );
}
