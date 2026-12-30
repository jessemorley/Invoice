import { ClientSquircle } from "@/components/client-squircle";
import { cn } from "@/lib/utils";

// `small` drops the outline and its padding, so the avatar lines up with text above it, and greys the name.
// `label` replaces the text beside the avatar, e.g. an email's recipient address.
export function ClientChip({ name, color, label = name, small = false }: {
  name: string;
  color: string;
  label?: string;
  small?: boolean;
}) {
  return (
    <span className={cn("flex min-w-0 items-center gap-1.5", !small && "rounded-full border py-1 pl-[5px] pr-2.5")}>
      <ClientSquircle name={name} color={color} className={cn("rounded-full", small ? "size-4 text-[7px]" : "size-5 text-[8px]")} />
      <span className={cn("truncate", small ? "text-xs text-muted-foreground" : "text-[13px] text-foreground")}>{label}</span>
    </span>
  );
}
