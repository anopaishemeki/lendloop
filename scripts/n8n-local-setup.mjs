// Sets up the local n8n from docker-compose.yml in one step: imports the three
// workflows, links the error workflow and the Resend credential, publishes them
// and prints the public webhook URL. Safe to run again.
//
//   RESEND_API_KEY=re_... npm run n8n:setup
//
// The exports in n8n/workflows stay instance-agnostic: the IDs that tie the
// workflows to each other and to the credential are added to temporary copies.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const WORKFLOW_DIR = path.join(ROOT, "n8n", "workflows");
const STAGING = "/tmp/lendloop-setup";
const CREDENTIAL = { id: "lendloopResendApi01", name: "Resend API" };
const ERROR_HANDLER = "lendloopErrorHandle";
// Imported in this order: the other two point at the error handler.
const WORKFLOWS = [
  { file: "lendloop-error-handler.json", id: ERROR_HANDLER },
  { file: "lendloop-request-notifications.json", id: "lendloopRequestNote" },
  { file: "lendloop-overdue-reminders.json", id: "lendloopOverdueRemi" },
];
const TUNNEL_URL = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/u;
const NOISE =
  /Error tracking disabled|license SDK|restart n8n|will not take effect/u;

function compose(args, { quiet = false } = {}) {
  const out = execFileSync("docker", ["compose", ...args], {
    cwd: ROOT,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  if (!quiet) {
    for (const line of out.split("\n")) {
      if (line.trim() && !NOISE.test(line)) console.log(`  ${line}`);
    }
  }
  return out;
}

const n8n = (...args) => compose(["exec", "-T", "n8n", "n8n", ...args]);
const asRoot = (...args) =>
  compose(["exec", "-T", "-u", "root", "n8n", ...args], { quiet: true });

/** Instance-specific copy of an export: fixed IDs so the pieces link up. */
function prepared({ file, id }) {
  const workflow = JSON.parse(
    readFileSync(path.join(WORKFLOW_DIR, file), "utf8")
  );
  workflow.id = id;
  if (id !== ERROR_HANDLER) workflow.settings.errorWorkflow = ERROR_HANDLER;
  for (const node of workflow.nodes) {
    if (node.credentials?.httpHeaderAuth?.name === CREDENTIAL.name) {
      node.credentials.httpHeaderAuth.id = CREDENTIAL.id;
    }
  }
  return workflow;
}

const apiKey = process.env.RESEND_API_KEY;
if (!apiKey) {
  console.log(
    "No RESEND_API_KEY given: the workflows are set up with a placeholder key, so\n" +
      "sends fail (and show as failed in the app) until you run this again with one.\n"
  );
}

const staging = mkdtempSync(path.join(tmpdir(), "lendloop-n8n-"));
try {
  writeFileSync(
    path.join(staging, "credential.json"),
    JSON.stringify([
      {
        ...CREDENTIAL,
        data: {
          name: "Authorization",
          value: `Bearer ${apiKey ?? "re_not_set"}`,
        },
        type: "httpHeaderAuth",
      },
    ])
  );
  for (const workflow of WORKFLOWS) {
    writeFileSync(
      path.join(staging, workflow.file),
      JSON.stringify(prepared(workflow))
    );
  }

  console.log("Copying the workflows into the n8n container…");
  asRoot("rm", "-rf", STAGING);
  compose(["cp", staging, `n8n:${STAGING}`], { quiet: true });
  // `docker compose cp` keeps the host's owner, which n8n's user can't read.
  asRoot("chown", "-R", "node:node", STAGING);
  // The key is stored encrypted in n8n's volume; the staged copy is removed below.
  n8n("import:credentials", `--input=${STAGING}/credential.json`);
  for (const { file, id } of WORKFLOWS) {
    n8n("import:workflow", `--input=${STAGING}/${file}`);
    n8n("publish:workflow", `--id=${id}`);
  }
} finally {
  rmSync(staging, { force: true, recursive: true });
  asRoot("rm", "-rf", STAGING);
}

console.log("Restarting n8n so the published workflows start listening…");
compose(["restart", "n8n"], { quiet: true });

const tunnel = TUNNEL_URL.exec(
  compose(["logs", "tunnel"], { quiet: true })
)?.[0];
console.log(
  "\nDone. Editor: http://localhost:5678 (create the owner account on first visit)."
);
if (tunnel) {
  console.log(
    `\nPoint Convex at the webhook (the tunnel URL changes when the tunnel restarts):\n\n  npx convex env set N8N_REQUEST_WEBHOOK_URL ${tunnel}/webhook/lendloop/request-events\n`
  );
} else {
  console.log(
    "\nNo tunnel URL yet: run `docker compose logs tunnel` in a moment and look for trycloudflare.com."
  );
}
