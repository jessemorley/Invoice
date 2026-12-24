import { Suspense } from "react";
import { AppSidebar } from "@/components/app-nav";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { FloatingDock } from "@/components/floating-dock";
import { AppSplash } from "@/components/app-splash";
import { PushManager } from "@/components/push-manager";
import { UpdateReloader } from "@/components/update-reloader";
import { ActiveViewProvider } from "@/components/active-view-context";
import { CurrentUserProvider } from "@/components/current-user-context";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <SidebarProvider className="h-full">
      <Suspense>
        <ActiveViewProvider>
          <CurrentUserProvider>
            <AppSidebar />
            <SidebarInset className="bg-background">{children}</SidebarInset>
          </CurrentUserProvider>
          <FloatingDock />
        </ActiveViewProvider>
      </Suspense>
      <AppSplash />
      <PushManager />
      <UpdateReloader />
    </SidebarProvider>
  );
}
