import { Toaster as Sonner } from "sonner";

type ToasterProps = React.ComponentProps<typeof Sonner>;

const Toaster = ({ ...props }: ToasterProps) => {
  return (
    <Sonner
      className="toaster group"
      style={{ zIndex: 100 }}
      toastOptions={{
        classNames: {
          toast:
            "group toast !rounded-[1.35rem] !border !border-copper/40 !bg-card/95 !p-4 !text-foreground !shadow-[0_30px_75px_-34px_rgba(0,0,0,0.9)] backdrop-blur-xl",
          title: "!font-extrabold !leading-6",
          description: "group-[.toast]:!leading-6 group-[.toast]:text-muted-foreground",
          actionButton:
            "group-[.toast]:!rounded-full group-[.toast]:bg-primary group-[.toast]:px-4 group-[.toast]:font-extrabold group-[.toast]:text-primary-foreground",
          cancelButton:
            "group-[.toast]:!rounded-full group-[.toast]:bg-muted group-[.toast]:px-4 group-[.toast]:font-bold group-[.toast]:text-muted-foreground",
          closeButton:
            "!border-border !bg-card !text-foreground shadow-md transition hover:!bg-secondary",
        },
      }}
      {...props}
    />
  );
};

export { Toaster };
