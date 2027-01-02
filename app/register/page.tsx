import Link from "next/link";
import { Brand, PublicFonts } from "../../components/ui";
import { Form, Field } from "../../components/forms";

export const metadata = {
  alternates: { canonical: "https://staypunch360.com/register" },
  title: "Register your property | StayPunch360",
  description:
    "Create a hotel, resort or homestay account. No payment details required.",
};
export default function Register() {
  return (
    <>
      <PublicFonts />
      <main className="auth-layout hotel-access">
        <div className="auth-story">
          <Brand />
          <p className="eyebrow">GET STARTED</p>
          <p className="auth-story-title">
            Bring your property
            <br />
            into one workspace.
          </p>
          <p>
            Set up your property profile, rooms, occupancy pricing, direct
            booking engine, and team access.
          </p>
          <span>No payment details required to get started.</span>
        </div>
        <div className="auth-content">
          <div className="auth-card">
            <p className="eyebrow">CREATE ACCOUNT</p>
            <h1>Register your property.</h1>
            <p className="muted">
              Create your StayPunch360 workspace for your hotel, resort, or
              homestay.
            </p>
            <Form endpoint="/api/auth/register" label="Create my workspace →">
              <Field label="Your name" name="name" />
              <Field label="Property name" name="propertyName" />
              <Field label="Email address" name="email" type="email" />
              <Field
                label="Password (12–72 bytes)"
                name="password"
                type="password"
              />
              <label className="honeypot" aria-hidden="true">
                Website
                <input name="website" tabIndex={-1} autoComplete="off" />
              </label>
              <p className="small muted">
                By registering, you accept our <Link href="/terms">terms</Link>{" "}
                and <Link href="/privacy-policy">privacy policy</Link>.
              </p>
            </Form>
            <p className="small">
              Already have an account? <Link href="/login">Sign in ›</Link>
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
