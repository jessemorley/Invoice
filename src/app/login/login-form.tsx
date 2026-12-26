"use client";

import { useActionState, useEffect } from "react";
import { clearCache, clearCachedPages } from "@/lib/view-cache";
import { signIn } from "./actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function LoginForm() {
  const [state, action, pending] = useActionState(signIn, null);

  // Reaching login means no valid session (logout, expiry or a proxy
  // redirect): drop the previous user's saved view data and cached pages.
  useEffect(() => {
    clearCache();
    clearCachedPages();
  }, []);

  return (
    <form action={action} className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <Label htmlFor="email">Email</Label>
        <Input
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          placeholder="you@example.com"
          required
        />
      </div>
      <div className="flex flex-col gap-3">
        <Label htmlFor="password">Password</Label>
        <Input
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
        />
      </div>
      {state?.error && (
        <p role="alert" className="text-center text-sm text-destructive">{state.error}</p>
      )}
      <Button type="submit" disabled={pending} className="w-full">
        {pending ? "Logging in…" : "Login"}
      </Button>
    </form>
  );
}
