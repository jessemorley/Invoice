import { ViewSwitch } from "@/components/view-switch";

// Static: no user, no view data. Launch must never wait on Supabase, and the
// service worker caches this page, so anything embedded here would be a stale
// copy. ViewSwitch fills views from IndexedDB and the browser loaders instead,
// and sends a signed-out user to /login.
export default function AppPage() {
  return <ViewSwitch />;
}
