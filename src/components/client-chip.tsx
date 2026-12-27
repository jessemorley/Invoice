import { ClientSquircle } from "@/components/client-squircle";
import { cn } from "@/lib/utils";

// `small` matches InvoiceStatusBadge's height (26px, not 30px), for when they sit side by side.
// `label` replaces the text beside the avatar, e.g. an email's recipient address.
export function ClientChip({ name, color, label = name, small = false }: {
  name: string;
  color: string;
  label?: string;
  small?: boolean;
}) {
  return (
    <span className={cn("flex min-w-0 items-center rounded-full border py-1", small ? "gap-1 pl-1 pr-2" : "gap-1.5 pl-[5px] pr-2.5")}>
      <ClientSquircle name={name} color={color} className={cn("rounded-full", small ? "size-4 text-[7px]" : "size-5 text-[8px]")} />
      <span className={cn("text-foreground truncate", small ? "text-xs" : "text-[13px]")}>{label}</span>
    </span>
  );
}
