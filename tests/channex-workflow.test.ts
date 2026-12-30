import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import test from "node:test";

test("staging workflow gates writes behind an isolated GET and uses step-scoped credentials", () => {
  const workflow = readFileSync(
    ".github/workflows/manual-channex-staging.yml",
    "utf8",
  );
  assert.match(workflow, /branches: \[feat\/channex-real-staging\]/);
  assert.doesNotMatch(
    workflow,
    /pull_request|main'|Hostinger|ADMIN_CHECK|production|workflow_dispatch/i,
  );
  assert.equal(workflow.match(/environment: channex-staging/g)?.length, 2);
  assert.deepEqual(
    workflow.match(/secrets\.\w+/g),
    Array(2).fill("secrets.CHANNEX_STAGING_API_KEY"),
  );
  const [auth, write] = workflow.split("\n  synthetic:");
  assert.doesNotMatch(auth, /npm |postgres|DATABASE_URL/i);
  assert.match(write, /needs: authenticate/);
  assert.match(write, /if: always\(\)/);
  assert.match(write, /Verify Channex synthetic properties/);
});
test("offline authentication probe rejects missing configuration, wrong status and malformed data without logging responses", () => {
  for (const mode of ["missing", "database", "denied", "malformed", "ok"]) {
    const result = spawnSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        `
 globalThis.fetch=async(url,opts)=>{
 if(process.env.MODE==="database"||process.env.MODE==="missing")process.exit(90);
 if(url!=="https://staging.channex.io/api/v1/properties?pagination[limit]=1"||opts.method!=="GET"||opts.redirect!=="error"||opts.headers["user-api-key"]!=="fixture-key")process.exit(91);
 return Response.json(process.env.MODE==="malformed"?{}:{data:[{value:"private-result"}],meta:{total:1}},{status:process.env.MODE==="denied"?401:200});
 };
 await import("./scripts/check-channex-auth.mjs")`,
      ],
      {
        encoding: "utf8",
        env: {
          NODE_ENV: "test",
          MODE: mode,
          CHANNEX_STAGING_API_KEY: mode === "missing" ? "" : "fixture-key",
          ...(mode === "database" ? { DATABASE_URL: "unused" } : {}),
        },
      },
    );
    assert.equal(result.status, mode === "ok" ? 0 : 1);
    assert.doesNotMatch(
      result.stdout + result.stderr,
      /fixture-key|private-result/,
    );
  }
});
