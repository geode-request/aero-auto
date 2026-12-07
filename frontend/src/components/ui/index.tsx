// shadcn/ui-style primitives (Radix + Tailwind + cva), themed with AERO tokens.
import * as React from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import * as SwitchPrimitive from '@radix-ui/react-switch';
import * as TabsPrimitive from '@radix-ui/react-tabs';
import { cva, type VariantProps } from 'class-variance-authority';
import { Info, Loader2, X, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

// ---- Button -------------------------------------------------------------------
const buttonVariants = cva(
  'inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md text-[13px] font-medium transition-colors disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0 cursor-pointer',
  {
    variants: {
      variant: {
        default: 'bg-accent text-accent-fg hover:opacity-90',
        secondary: 'bg-elev border border-border text-fg hover:bg-sunken hover:border-border-strong',
        ghost: 'text-muted hover:text-fg hover:bg-sunken',
        danger: 'bg-danger text-white hover:opacity-90',
        outline: 'border border-border-strong text-fg hover:bg-sunken',
      },
      size: { default: 'h-8 px-3', sm: 'h-7 px-2.5 text-xs', lg: 'h-10 px-4', icon: 'size-8', 'icon-sm': 'size-7' },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
);
export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> { loading?: boolean }
export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(({ className, variant, size, loading, children, disabled, ...props }, ref) => (
  <button ref={ref} className={cn(buttonVariants({ variant, size }), className)} disabled={disabled || loading} {...props}>
    {loading && <Loader2 className="animate-spin" />}
    {children}
  </button>
));
Button.displayName = 'Button';

// ---- Inputs -------------------------------------------------------------------
const field = 'w-full rounded-md border border-border bg-sunken px-2.5 text-[13px] text-fg placeholder:text-subtle transition-colors focus:border-accent focus:outline-none disabled:opacity-60';
export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(({ className, ...p }, ref) => (
  <input ref={ref} className={cn(field, 'h-8', className)} {...p} />
));
Input.displayName = 'Input';
export const Textarea = React.forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(({ className, ...p }, ref) => (
  <textarea ref={ref} className={cn(field, 'py-2 min-h-20 resize-y leading-relaxed', className)} {...p} />
));
Textarea.displayName = 'Textarea';
export const Select = React.forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement>>(({ className, children, ...p }, ref) => (
  <select ref={ref} className={cn(field, 'h-8 pr-7 appearance-none bg-[url("data:image/svg+xml,%3Csvg%20xmlns%3D%27http%3A//www.w3.org/2000/svg%27%20width%3D%2712%27%20height%3D%2712%27%20fill%3D%27none%27%20stroke%3D%27%23888%27%20stroke-width%3D%272%27%3E%3Cpath%20d%3D%27m3%204.5%203%203%203-3%27/%3E%3C/svg%3E")] bg-no-repeat bg-[right_8px_center]', className)} {...p}>{children}</select>
));
Select.displayName = 'Select';

export function Label({ children, hint, className }: { children: React.ReactNode; hint?: string; className?: string }) {
  return (
    <label className={cn('mb-1 block text-xs font-medium text-muted', className)}>
      {children}{hint && <span className="ml-1 font-normal text-subtle">{hint}</span>}
    </label>
  );
}
export function Field({ label, hint, children, className }: { label: string; hint?: string; children: React.ReactNode; className?: string }) {
  return <div className={className}><Label hint={hint}>{label}</Label>{children}</div>;
}

// ---- Card / Badge ---------------------------------------------------------------
export function Card({ className, ...p }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('rounded-xl border border-border bg-elev', className)} {...p} />;
}
export function CardHeader({ title, description, actions, icon: Icon }: { title: React.ReactNode; description?: React.ReactNode; actions?: React.ReactNode; icon?: LucideIcon }) {
  return (
    <div className="flex items-start justify-between gap-3 border-b border-border px-4 py-3">
      <div className="flex min-w-0 items-center gap-2">
        {Icon && <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent"><Icon className="size-3.5" /></span>}
        <div className="min-w-0">
          <div className="truncate text-[13px] font-semibold">{title}</div>
          {description && <div className="mt-0.5 text-xs text-muted">{description}</div>}
        </div>
      </div>
      {actions && <div className="flex shrink-0 items-center gap-1.5">{actions}</div>}
    </div>
  );
}

const badgeColors: Record<string, string> = {
  default: 'bg-sunken text-muted border-border',
  accent: 'bg-accent-soft text-accent border-transparent',
  success: 'bg-[color-mix(in_oklab,var(--success)_14%,transparent)] text-success border-transparent',
  warn: 'bg-[color-mix(in_oklab,var(--warn)_16%,transparent)] text-warn border-transparent',
  danger: 'bg-[color-mix(in_oklab,var(--danger)_14%,transparent)] text-danger border-transparent',
};
export function Badge({ tone = 'default', children, className, dot }: { tone?: keyof typeof badgeColors; children: React.ReactNode; className?: string; dot?: boolean }) {
  return (
    <span className={cn('inline-flex h-5 items-center gap-1 rounded-md border px-1.5 text-[11px] font-medium whitespace-nowrap', badgeColors[tone], className)}>
      {dot && <span className="size-1.5 rounded-full bg-current" />}{children}
    </span>
  );
}

const STATUS_TONE: Record<string, keyof typeof badgeColors> = {
  completed: 'success', connected: 'success', approved: 'success', idle: 'default', success: 'success',
  running: 'accent', connecting: 'accent', queued: 'default', pending: 'default', info: 'default',
  waiting_approval: 'warn', paused: 'warn', interrupted: 'warn', warn: 'warn', expired: 'default', skipped: 'default',
  failed: 'danger', error: 'danger', cancelled: 'default', rejected: 'danger', disconnected: 'default', disabled: 'default',
};
/** Plain-language names for statuses stored in the database. */
const STATUS_LABEL: Record<string, string> = {
  completed: 'Done', success: 'Done', connected: 'Connected', approved: 'Approved', idle: 'Idle',
  running: 'Running', connecting: 'Connecting', queued: 'Waiting to start', pending: 'Waiting', info: 'Info',
  waiting_approval: 'Needs your OK', paused: 'Paused', interrupted: 'Interrupted', warn: 'Warning', expired: 'Expired', skipped: 'Skipped',
  failed: 'Failed', error: 'Error', cancelled: 'Cancelled', rejected: 'Rejected', disconnected: 'Not connected', disabled: 'Off',
};
export const statusLabel = (status: string) => STATUS_LABEL[status] ?? status.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
export function StatusBadge({ status }: { status: string }) {
  const tone = STATUS_TONE[status] ?? 'default';
  return <Badge tone={tone} dot className={status === 'running' || status === 'connecting' ? '[&>span]:pulse-dot' : ''}>{statusLabel(status)}</Badge>;
}

export function Spinner({ className }: { className?: string }) { return <Loader2 className={cn('size-4 animate-spin text-subtle', className)} />; }

export function Empty({ icon: Icon, title, description, action, tips }: { icon: LucideIcon; title: string; description?: React.ReactNode; action?: React.ReactNode; tips?: string[] }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center animate-in">
      <div className="relative mb-4 grid size-12 place-items-center rounded-2xl bg-accent-soft text-accent ring-8 ring-[color-mix(in_oklab,var(--accent)_6%,transparent)]"><Icon className="size-5" /></div>
      <div className="text-sm font-semibold">{title}</div>
      {description && <div className="mt-1.5 max-w-md text-[13px] leading-relaxed text-muted">{description}</div>}
      {tips && tips.length > 0 && (
        <ul className="mt-4 max-w-md space-y-1.5 text-left text-xs text-muted">
          {tips.map((t) => <li key={t} className="flex gap-2"><span className="mt-1.5 size-1 shrink-0 rounded-full bg-accent" /><span>{t}</span></li>)}
        </ul>
      )}
      {action && <div className="mt-5 flex flex-wrap justify-center gap-2">{action}</div>}
    </div>
  );
}

export function ErrorNote({ children }: { children: React.ReactNode }) {
  return <div className="rounded-md border border-[color-mix(in_oklab,var(--danger)_35%,transparent)] bg-[color-mix(in_oklab,var(--danger)_8%,transparent)] px-3 py-2 text-xs text-danger">{children}</div>;
}
export function Note({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn('flex gap-2 rounded-lg border border-border bg-sunken px-3 py-2.5 text-xs leading-relaxed text-muted', className)}><Info className="mt-px size-3.5 shrink-0 text-accent" /><div className="min-w-0">{children}</div></div>;
}

export function PageHeader({ title, description, actions, icon: Icon }: { title: string; description?: React.ReactNode; actions?: React.ReactNode; icon?: LucideIcon }) {
  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
      <div className="flex min-w-0 items-center gap-3">
        {Icon && <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent"><Icon className="size-5" /></span>}
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
          {description && <p className="mt-0.5 max-w-2xl text-[13px] leading-relaxed text-muted">{description}</p>}
        </div>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

// ---- Dialog ---------------------------------------------------------------------
export function Dialog({ open, onOpenChange, title, description, children, footer, wide }: {
  open: boolean; onOpenChange: (o: boolean) => void; title: string; description?: string; children: React.ReactNode; footer?: React.ReactNode; wide?: boolean;
}) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-40 bg-black/50 backdrop-blur-[2px]" />
        <DialogPrimitive.Content className={cn('fixed left-1/2 top-1/2 z-50 flex max-h-[88vh] w-[calc(100vw-32px)] -translate-x-1/2 -translate-y-1/2 flex-col rounded-xl border border-border bg-elev shadow-2xl animate-in', wide ? 'max-w-3xl' : 'max-w-lg')}>
          <div className="flex items-start justify-between border-b border-border px-5 py-4">
            <div>
              <DialogPrimitive.Title className="text-[15px] font-semibold">{title}</DialogPrimitive.Title>
              {description ? <DialogPrimitive.Description className="mt-1 text-xs text-muted">{description}</DialogPrimitive.Description> : <DialogPrimitive.Description className="sr-only">{title}</DialogPrimitive.Description>}
            </div>
            <DialogPrimitive.Close className="rounded-md p-1 text-subtle hover:bg-sunken hover:text-fg"><X className="size-4" /></DialogPrimitive.Close>
          </div>
          <div className="overflow-y-auto px-5 py-4">{children}</div>
          {footer && <div className="flex justify-end gap-2 border-t border-border px-5 py-3">{footer}</div>}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

// ---- Switch / Tabs ----------------------------------------------------------------
export function Switch({ checked, onCheckedChange, disabled }: { checked: boolean; onCheckedChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <SwitchPrimitive.Root checked={checked} onCheckedChange={onCheckedChange} disabled={disabled}
      className="relative h-[18px] w-8 shrink-0 cursor-pointer rounded-full border border-border-strong bg-sunken transition-colors data-[state=checked]:border-accent data-[state=checked]:bg-accent disabled:opacity-50">
      <SwitchPrimitive.Thumb className="block size-3 translate-x-[2px] rounded-full bg-fg transition-transform data-[state=checked]:translate-x-[15px] data-[state=checked]:bg-accent-fg" />
    </SwitchPrimitive.Root>
  );
}

export const Tabs = TabsPrimitive.Root;
export function TabsList({ children, className }: { children: React.ReactNode; className?: string }) {
  return <TabsPrimitive.List className={cn('inline-flex h-8 items-center gap-0.5 rounded-md border border-border bg-sunken p-0.5', className)}>{children}</TabsPrimitive.List>;
}
export function TabsTrigger({ value, children }: { value: string; children: React.ReactNode }) {
  return <TabsPrimitive.Trigger value={value} className="h-full cursor-pointer rounded px-2.5 text-xs font-medium text-muted transition-colors data-[state=active]:bg-elev data-[state=active]:text-fg data-[state=active]:shadow-sm">{children}</TabsPrimitive.Trigger>;
}
export const TabsContent = TabsPrimitive.Content;

// ---- Table ------------------------------------------------------------------------
export function Table({ children }: { children: React.ReactNode }) {
  return <div className="overflow-x-auto"><table className="w-full text-left text-[13px]">{children}</table></div>;
}
export function Th({ children, className, ...p }: React.ThHTMLAttributes<HTMLTableCellElement>) {
  return <th className={cn('border-b border-border px-4 py-2 text-[11px] font-medium uppercase tracking-wide text-subtle', className)} {...p}>{children}</th>;
}
export function Td({ children, className, ...p }: React.TdHTMLAttributes<HTMLTableCellElement>) {
  return <td className={cn('border-b border-border px-4 py-2.5 align-middle', className)} {...p}>{children}</td>;
}

export function Stat({ label, value, icon: Icon, hint, tone }: { label: string; value: React.ReactNode; icon: LucideIcon; hint?: React.ReactNode; tone?: 'danger' | 'success' }) {
  return (
    <Card className="p-4">
      <div className="flex items-center justify-between gap-2 text-xs text-muted"><span>{label}</span><span className="grid size-7 place-items-center rounded-lg bg-sunken text-subtle"><Icon className="size-3.5" /></span></div>
      <div className={cn('mt-2 text-2xl font-semibold tabular-nums tracking-tight', tone === 'danger' && 'text-danger', tone === 'success' && 'text-success')}>{value ?? <Spinner />}</div>
      {hint && <div className="mt-1 text-xs text-subtle">{hint}</div>}
    </Card>
  );
}

export function Code({ children, className }: { children: React.ReactNode; className?: string }) {
  return <pre className={cn('overflow-auto rounded-md border border-border bg-sunken p-3 font-mono text-xs leading-relaxed text-fg', className)}>{children}</pre>;
}
