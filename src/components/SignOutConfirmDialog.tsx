import { useId } from "react";
import { LoaderCircle, LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { useCopy } from "@/lib/site-copy";

/**
 * Shared sign-out confirmation for every logout entry point (guest
 * account, staff gate, dashboard sidebar). Radix Dialog provides the
 * focus trap, Escape handling and focus return to the trigger; the safe
 * "stay signed in" action takes initial focus so Enter never signs the
 * user out by accident. While the sign-out runs, dismissal and repeat
 * confirms are blocked.
 */
export function SignOutConfirmDialog({
  open,
  busy = false,
  error = "",
  onCancel,
  onConfirm,
}: {
  open: boolean;
  busy?: boolean;
  error?: string;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const c = useCopy();
  const bodyId = useId();
  const errorId = useId();
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !busy) onCancel();
      }}
    >
      <DialogContent
        role="alertdialog"
        aria-describedby={error ? `${bodyId} ${errorId}` : bodyId}
        className="premium-signout-dialog max-w-md gap-0 overflow-hidden p-0"
      >
        <div className="min-h-0 overflow-y-auto overscroll-contain p-5 pe-16 sm:p-6 sm:pe-16">
          <div className="flex items-start gap-3">
            <span
              aria-hidden
              className="grid size-12 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-destructive to-amber-500 text-white shadow-[0_18px_38px_-20px_rgba(0,0,0,0.9)]"
            >
              <LogOut className="size-6 rtl:-scale-x-100" />
            </span>
            <div className="min-w-0 flex-1">
              <DialogTitle className="text-xl font-extrabold leading-7">
                {c("auth.signOutConfirmTitle")}
              </DialogTitle>
              <p id={bodyId} className="mt-1.5 text-sm font-medium leading-6 text-muted-foreground">
                {c("auth.signOutConfirmBody")}
              </p>
            </div>
          </div>
          {error && (
            <p
              id={errorId}
              role="alert"
              className="mt-4 rounded-2xl border border-destructive/35 bg-destructive/10 px-4 py-3 text-sm font-bold leading-6 text-destructive"
            >
              {error}
            </p>
          )}
          <div className="mt-6 flex flex-wrap justify-end gap-2 border-t border-border/70 pt-4">
            <Button
              type="button"
              variant="outline"
              autoFocus
              disabled={busy}
              onClick={onCancel}
              className="min-h-11 rounded-full border-copper/30 bg-card/80 px-5 font-extrabold shadow-sm transition hover:-translate-y-0.5 hover:border-copper/70 hover:bg-secondary focus-visible:ring-4 focus-visible:ring-copper/25"
            >
              {c("auth.signOutStay")}
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={busy}
              aria-busy={busy || undefined}
              onClick={onConfirm}
              className="min-h-11 rounded-full px-5 font-extrabold shadow-[0_16px_34px_-18px_rgba(0,0,0,0.85)] transition hover:-translate-y-0.5 focus-visible:ring-4 focus-visible:ring-destructive/25"
            >
              {busy ? (
                <LoaderCircle aria-hidden className="size-4 animate-spin" />
              ) : (
                <LogOut aria-hidden className="rtl:-scale-x-100" />
              )}
              {c("auth.signOutConfirmAction")}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
