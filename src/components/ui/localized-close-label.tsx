import { useInterfaceCopy } from "@/lib/interface-copy";

export function LocalizedCloseLabel() {
  const ui = useInterfaceCopy();
  return <span className="sr-only">{ui("Close")}</span>;
}
