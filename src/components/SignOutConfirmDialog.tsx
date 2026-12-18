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
        className="max-w-sm gap-0 overflow-hidden p-0"
      >
        <div className="min-h-0 overflow-y-auto overscroll-contain p-6 pe-16">
          <DialogTitle className="text-lg font-semibold leading-7">
            {c("auth.signOutConfirmTitle")}
          </DialogTitle>
          <p id={bodyId} className="mt-2 text-sm text-muted-foreground">
            {c("auth.signOutConfirmBody")}
          </p>
          {error && (
            <p id={errorId} role="alert" className="mt-3 text-sm text-destructive">
              {error}
            </p>
          )}
          <div className="mt-6 flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              autoFocus
              disabled={busy}
              onClick={onCancel}
              className="min-h-11"
            >
              {c("auth.signOutStay")}
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={busy}
              aria-busy={busy || undefined}
              onClick={onConfirm}
              className="min-h-11"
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
