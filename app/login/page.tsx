import Link from "next/link";
import { Brand, PublicFonts } from "../../components/ui";
import { LoginForm } from "../../components/login-form";
import { redirect } from "next/navigation";
import { actor } from "../../lib/security";

export default async function Login() {
  const user = await actor();
  if (user) redirect(user.platform_role === "super_admin" ? "/admin" : "/app");
  return (
    <>
      <PublicFonts />
      <main className="auth-layout">
        <div className="auth-story">
          <Brand />
          <p className="eyebrow">HOSPITALITY WORKSPACE</p>
          <p className="auth-story-title">
            Calm operations.
            <br />
            Memorable stays.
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
          </div>
        </div>
      </main>
    </>
  );
}
