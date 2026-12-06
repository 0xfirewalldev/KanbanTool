"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, CheckCircle2, MailWarning } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  resendVerification,
  verifyEmail,
  type VerificationState,
} from "@/app/actions/email-verification";

type Status = "verifying" | "success" | "error" | "idle";

export default function VerifyEmailForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const token = searchParams.get("token");

  const [status, setStatus] = useState<Status>(token ? "verifying" : "idle");
  const [result, setResult] = useState<VerificationState | null>(null);
  const [email, setEmail] = useState("");
  const [resent, setResent] = useState<VerificationState | null>(null);
  const [isResending, setIsResending] = useState(false);
  const started = useRef(false);

  useEffect(() => {
    if (!token || started.current) return;
    started.current = true;

    verifyEmail(token)
      .then((state) => {
        setResult(state);
        setStatus(state.status === "success" ? "success" : "error");
        if (state.status === "success") {
          setTimeout(() => {
            router.push("/home");
            router.refresh();
          }, 1800);
        }
      })
      .catch(() => {
        setResult({
          status: "error",
          message: "Something went wrong while verifying. Please try again.",
        });
        setStatus("error");
      });
  }, [token, router]);

  async function handleResend(e: React.FormEvent) {
    e.preventDefault();
    setIsResending(true);
    try {
      setResent(await resendVerification(email));
    } finally {
      setIsResending(false);
    }
  }

  if (status === "verifying") {
    return (
      <div className="flex min-h-screen items-center justify-center bg-muted/30">
        <p className="text-sm text-muted-foreground">Verifying your email…</p>
      </div>
    );
  }

  if (status === "success") {
    return (
      <div className="flex min-h-screen items-center justify-center bg-muted/30 px-4">
        <Card className="w-full max-w-sm shadow-sm text-center">
          <CardHeader>
            <div className="mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50">
              <CheckCircle2 className="h-6 w-6 text-emerald-600" />
            </div>
            <CardTitle>Email verified</CardTitle>
            <CardDescription>
              {result?.message} Redirecting you to your workspace…
            </CardDescription>
          </CardHeader>
        </Card>
      </div>
    );
  }

  return (
    <div className="relative flex min-h-screen items-center justify-center bg-muted/30 px-4">
      <Button
        asChild
        variant="ghost"
        className="absolute left-4 top-4 md:left-8 md:top-8"
      >
        <Link href="/signIn">
          <ArrowLeft />
          Back to sign in
        </Link>
      </Button>
      <Card className="w-full max-w-sm shadow-sm">
        <CardHeader>
          <div className="mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-full bg-amber-50">
            <MailWarning className="h-6 w-6 text-amber-600" />
          </div>
          <CardTitle>Verify your email</CardTitle>
          <CardDescription>
            {status === "error"
              ? result?.message
              : "Enter the address you signed up with and we'll send a fresh verification link."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleResend}>
            <div className="grid gap-2">
              <Label htmlFor="email">Email</Label>
              <Input
                id="email"
                type="email"
                autoComplete="email"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>
            {resent && (
              <p
                className={`mt-4 text-sm ${
                  resent.status === "success"
                    ? "text-emerald-600"
                    : "text-red-600"
                }`}
              >
                {resent.message}
              </p>
            )}
            <Button
              type="submit"
              disabled={isResending}
              className="w-full mt-4 uppercase tracking-wider"
            >
              {isResending ? "Sending…" : "Send verification link"}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
