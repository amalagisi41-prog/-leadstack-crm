"use client";

import { captureClientEvent, identifyAnalytics } from "@/lib/analytics/client";
import { useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { signInWithEmail, sendVerificationEmail } from "@/lib/firebase/auth";
import { sendWelcomeEmail } from "@/lib/firestore/mail";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { SocialAuthButtons } from "@/components/auth/social-auth-buttons";
import {
  isMarketingPlanKey,
  type MarketingPlanKey,
} from "@/config/landing";

export function SignupForm({
  planKey: planKeyProp,
}: {
  planKey?: MarketingPlanKey | null;
}) {
  const router = useRouter();
  const signupAction = useRef<string | null>(null);
  function trackSignupStart() {
    signupAction.current ??= crypto.randomUUID();
    captureClientEvent("signup_started", signupAction.current);
  }

  const searchParams = useSearchParams();
  // Pre-fill email when arriving from an invite link (/signup?email=…).
  // Invited users join that workspace; everyone else starts a new Solo
  // workspace.
  const initialEmail = searchParams?.get("email") ?? "";
  const planFromUrl = searchParams?.get("plan");
  const planKey =
    planKeyProp ?? (isMarketingPlanKey(planFromUrl) ? planFromUrl : null);
  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [agreedToTerms, setAgreedToTerms] = useState(false);
  const [error, setError] = useState("");
  const [existingAccount, setExistingAccount] = useState(false);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    setExistingAccount(false);

    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    if (!agreedToTerms) {
      setError("You must agree to the Terms of Service and Privacy Policy.");
      return;
    }

    setLoading(true);

    try {
      // The server creates the Firebase Auth user, tenancy documents, and
      // claims. Invited emails join their assigned workspace; all other
      // registrants receive a new isolated Solo workspace.
      const res = await fetch("/api/auth/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email,
          password,
          displayName: email.split("@")[0],
          ...(planKey ? { planKey } : {}),
        }),
      });

      const payload = (await res.json().catch(() => ({}))) as {
        uid?: string;
        error?: string;
        redirectTo?: string;
        requiresBilling?: boolean;
      };
      if (!res.ok) {
        // 409 = email already has a Firebase Auth user. Common case:
        // already-signed-up user clicked a NEW invite link for a 2nd
        // sub-account. They need to sign in (not sign up); after that
        // the auth context's claim-pending-invites call picks up the
        // new invite + attaches the membership automatically.
        if (res.status === 409) {
          setExistingAccount(true);
          return;
        }
        throw new Error(payload.error ?? "Could not create account.");
      }

      if (payload.uid) identifyAnalytics(payload.uid);

      // Sign in client-side to mint the Firebase ID token, then exchange it
      // for the __session cookie middleware reads.
      const credential = await signInWithEmail(email, password);

      void sendVerificationEmail(credential.user).catch((err) =>
        console.warn("sendVerificationEmail failed", err),
      );

      void sendWelcomeEmail(credential.user).catch((err) =>
        console.warn("sendWelcomeEmail failed", err),
      );

      if (payload.requiresBilling) {
        const idToken = await credential.user.getIdToken();
        const checkout = await fetch("/api/checkout/subscribe", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            planKey: planKey ?? "starter",
            billingInterval: "month",
          }),
        });
        const checkoutPayload = (await checkout.json().catch(() => ({}))) as {
          url?: string;
          error?: string;
        };
        if (!checkout.ok || !checkoutPayload.url) {
          throw new Error(
            checkoutPayload.error ?? "Could not start secure checkout.",
          );
        }
        window.location.assign(checkoutPayload.url);
        return;
      }

      router.push(payload.redirectTo ?? "/dashboard");
      router.refresh();
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Failed to create account.";
      setError(message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Create Account</CardTitle>
        <CardDescription>
          Create your workspace and begin the onboarding tour.
        </CardDescription>
      </CardHeader>
      <form onSubmit={handleSubmit} onFocusCapture={trackSignupStart} onPointerDownCapture={trackSignupStart}>
        <CardContent className="space-y-4">
          <SocialAuthButtons mode="signup" onError={setError} />
          <div className="space-y-2">
            <Label htmlFor="email">Email</Label>
            <Input
              id="email"
              type="email"
              placeholder="name@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="password">Password</Label>
            <Input
              id="password"
              type="password"
              placeholder="Create a password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="confirm-password">Confirm Password</Label>
            <Input
              id="confirm-password"
              type="password"
              placeholder="Confirm your password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              required
            />
          </div>
          <div className="flex items-start space-x-2">
            <Checkbox
              id="terms"
              checked={agreedToTerms}
              onCheckedChange={(checked) =>
                setAgreedToTerms(checked === true)
              }
            />
            <Label htmlFor="terms" className="text-sm leading-snug">
              I agree to the{" "}
              <Link href="/terms" className="text-primary underline">
                Terms of Service
              </Link>{" "}
              and{" "}
              <Link href="/privacy" className="text-primary underline">
                Privacy Policy
              </Link>
            </Label>
          </div>
          {error && (
            <p className="text-sm text-destructive">{error}</p>
          )}
          {existingAccount && (
            <div className="rounded-md border border-amber-500/30 bg-amber-500/10 p-3 text-sm">
              <p className="font-medium text-amber-700 dark:text-amber-400">
                You already have an AgentStack account.
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Sign in with{" "}
                <span className="font-mono">{email}</span> instead. Any
                pending invites (including the one that brought you here)
                will attach to your account automatically.
              </p>
              <Link
                href={`/login?email=${encodeURIComponent(email)}`}
                className="mt-2 inline-block text-sm font-medium text-primary underline-offset-4 hover:underline"
              >
                Go to sign in →
              </Link>
            </div>
          )}
        </CardContent>
        <CardFooter className="flex flex-col gap-4">
          <Button type="submit" className="w-full" disabled={loading}>
            {loading ? "Creating account..." : "Create Account"}
          </Button>
          <p className="text-sm text-muted-foreground text-center">
            Already have an account?{" "}
            <Link href="/login" className="text-primary underline">
              Log in
            </Link>
          </p>
        </CardFooter>
      </form>
    </Card>
  );
}
