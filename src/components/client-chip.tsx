import { ClientSquircle } from "@/components/client-squircle";

// `label` replaces the text beside the avatar, e.g. an email's recipient address.
export function ClientChip({ name, color, label = name }: { name: string; color: string; label?: string }) {
  return (
    <span className="flex min-w-0 items-center gap-1.5 rounded-full border py-1 pl-[5px] pr-2.5">
      <ClientSquircle name={name} color={color} className="size-5 rounded-full text-[8px]" />
      <span className="text-[13px] text-foreground truncate">{label}</span>
    </span>
  );
}
