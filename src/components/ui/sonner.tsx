import { CircleAlert, CircleCheck, Info, TriangleAlert } from "lucide-react";
import { Toaster as Sonner } from "sonner";

type ToasterProps = React.ComponentProps<typeof Sonner>;

const Toaster = ({ ...props }: ToasterProps) => {
  return (
    <Sonner
      className="toaster group"
      style={{ zIndex: 100, fontFamily: "var(--font-site)" }}
      closeButton
      expand
      gap={12}
      icons={{
        success: <CircleCheck className="size-5" aria-hidden />,
        error: <CircleAlert className="size-5" aria-hidden />,
        warning: <TriangleAlert className="size-5" aria-hidden />,
        info: <Info className="size-5" aria-hidden />,
      }}
      toastOptions={{
        classNames: {
          toast:
            "premium-toast group toast !rounded-[1.25rem] !border !border-copper/35 !bg-gradient-to-br !from-card !via-background !to-secondary/70 !p-4 !text-foreground !shadow-[0_28px_70px_-30px_rgba(0,0,0,0.9)] !ring-1 !ring-foreground/10 backdrop-blur-xl",
          title: "!text-sm !font-extrabold !leading-5",
          description: "!mt-0.5 !text-sm !font-medium !leading-5 !text-muted-foreground",
          actionButton:
            "!min-h-9 !rounded-full !bg-primary !px-4 !font-extrabold !text-primary-foreground !shadow-md transition hover:-translate-y-0.5",
          cancelButton:
            "!min-h-9 !rounded-full !border !border-border !bg-secondary !px-4 !font-bold !text-secondary-foreground transition hover:-translate-y-0.5",
          closeButton:
            "!size-8 !rounded-full !border-copper/35 !bg-card !text-foreground !shadow-md transition hover:!bg-secondary focus-visible:!ring-4 focus-visible:!ring-copper/25",
          success:
            "!border-emerald-500/50 [&_[data-icon]]:!text-emerald-600 dark:[&_[data-icon]]:!text-emerald-300",
          error: "!border-destructive/55 [&_[data-icon]]:!text-destructive",
          warning:
            "!border-amber-500/55 [&_[data-icon]]:!text-amber-600 dark:[&_[data-icon]]:!text-amber-300",
          info: "!border-primary/50 [&_[data-icon]]:!text-primary",
        },
      }}
      {...props}
    />
  );
};

export { Toaster };
