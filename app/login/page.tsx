import Link from "next/link";
import { Brand, PublicFonts } from "../../components/ui";
import { LoginForm } from "../../components/login-form";
import { redirect } from "next/navigation";
import { actor } from "../../lib/security";

export const metadata = {
  alternates: { canonical: "https://staypunch360.com/login" },
  title: "Log in | StayPunch360",
  description:
    "Access reservations, room availability and daily tasks for your property.",
};
export default async function Login() {
  const user = await actor();
  if (user) redirect(user.platform_role === "super_admin" ? "/admin" : "/app");
  return (
    <>
      <PublicFonts />
      <main className="auth-layout hotel-access">
        <div className="auth-story">
          <Brand />
          <p className="eyebrow">HOSPITALITY WORKSPACE</p>
          <p className="auth-story-title">
            Your property.
            <br />
            Your team.
          </p>
          <p>
            Front desk, direct bookings, rates, housekeeping, restaurant POS,
            and accounting—together in StayPunch360.
          </p>
          <span>Built for hotels, resorts, and homestays.</span>
        </div>
        <div className="auth-content">
          <div className="auth-card">
            <p className="eyebrow">WELCOME BACK</p>
            <h1>Sign in to StayPunch360.</h1>
            <p className="muted">
              Access your property workspace, team tools, and daily operations.
            </p>
            <LoginForm />
            <p className="small">
              New to StayPunch360?{" "}
              <Link href="/register">Register your property ›</Link>
            </p>
            <Link className="muted small" href="/">
              ← Back to website
            </Link>
            <Link className="text-link" href="/request-demo">
              Request demo
            </Link>
          </div>
        </div>
      </main>
    </>
  );
}
