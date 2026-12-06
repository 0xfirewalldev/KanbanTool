import VerifyEmailForm from "@/components/auth/VerifyEmailForm";
import { Suspense } from "react";

export default function VerifyEmailPage() {
  return (
    <main>
      <Suspense
        fallback={
          <div className="flex min-h-screen items-center justify-center bg-muted/30">
            Loading...
          </div>
        }
      >
        <VerifyEmailForm />
      </Suspense>
    </main>
  );
}
