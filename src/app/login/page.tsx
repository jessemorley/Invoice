import Image from "next/image";
import { LoginForm } from "./login-form";

export default function LoginPage() {
  return (
    <div className="flex min-h-svh flex-col items-center justify-center bg-background p-6 md:p-10">
      <div className="flex w-full max-w-sm flex-col gap-6">
        <div className="flex flex-col items-center gap-3 text-center">
          <Image src="/android-chrome-192x192.png" alt="" width={40} height={40} className="size-10 invert" />
          <h1 className="text-xl font-bold">Welcome back</h1>
          <p className="text-sm text-muted-foreground">Login to your Invoicing account</p>
        </div>
        <LoginForm />
      </div>
    </div>
  );
}
