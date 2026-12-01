// Sets up the local n8n from docker-compose.yml in one step: imports the
// workflows, links the error workflow and the Resend credential, publishes them
// and prints the public webhook URL. Safe to run again.
//
//   RESEND_API_KEY=re_... npm run setup:n8n
//
// The exports in n8n/workflows stay instance-agnostic: the IDs that tie the
// workflows to each other and to the credential are added to temporary copies.
// Needs the pinned n8n 2.x image (`publish:workflow` is a 2.x command).
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { workflowFiles } from "./sync-n8n-snippets.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const STAGING = "/tmp/lendloop-setup";
const CREDENTIAL = { id: "lendloopResendApi01", name: "Resend API" };
const ERROR_HANDLER = "lendloopErrorHandle";
const WORKFLOW_IDS = {
  "lendloop-error-handler.json": ERROR_HANDLER,
  "lendloop-overdue-reminders.json": "lendloopOverdueRemi",
  "lendloop-request-notifications.json": "lendloopRequestNote",
};
// cloudflared also logs https://api.trycloudflare.com when a request fails.
const TUNNEL_URL = /https:\/\/(?!api\.)[a-z0-9-]+\.trycloudflare\.com/gu;
// A new quick-tunnel name takes a minute or more to appear in DNS.
const WEBHOOK_WAIT_MS = 180_000;
const WEBHOOK_RETRY_MS = 3000;
const WEBHOOK_TIMEOUT_MS = 10_000;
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

function credentialExists() {
  try {
    const out = compose(
      [
        "exec",
        "-T",
        "n8n",
        "n8n",
        "export:credentials",
        `--id=${CREDENTIAL.id}`,
      ],
      { quiet: true }
    );
    return out.includes(CREDENTIAL.id);
  } catch {
    return false;
  }
}

/** Instance-specific copy of an export: fixed IDs so the pieces link up. */
function prepared(filePath) {
  const file = path.basename(filePath);
  const id = WORKFLOW_IDS[file];
  if (!id) throw new Error(`${file} has no ID in WORKFLOW_IDS; add one.`);
  const workflow = JSON.parse(readFileSync(filePath, "utf8"));
  workflow.id = id;
  if (id !== ERROR_HANDLER) workflow.settings.errorWorkflow = ERROR_HANDLER;
  for (const node of workflow.nodes) {
    if (node.credentials?.httpHeaderAuth?.name === CREDENTIAL.name) {
      node.credentials.httpHeaderAuth.id = CREDENTIAL.id;
    }
  }
  return { file, id, workflow };
}

/**
 * Posts unsigned until the workflow answers 401: by then the tunnel's DNS name
 * resolves, the gateway forwards, and the published workflow is listening.
 * Returns the last status seen (null if nothing ever answered).
 */
async function unsignedStatus(url, deadline = Date.now() + WEBHOOK_WAIT_MS) {
  // A rejected fetch means DNS for a new quick tunnel is not live yet, or the
  // request timed out.
  const status = await fetch(url, {
    body: "{}",
    method: "POST",
    signal: AbortSignal.timeout(WEBHOOK_TIMEOUT_MS),
  }).then(
    (res) => res.status,
    () => null
  );
  if (status === 401 || Date.now() >= deadline) return status;
  await sleep(WEBHOOK_RETRY_MS);
  return unsignedStatus(url, deadline);
}

function webhookVerdict(status) {
  if (status === 401) {
    return "  It is reachable, and turns away unsigned requests (401).";
  }
  if (status === null) {
    return "  No answer after three minutes. Check `docker compose logs tunnel`; Convex retries meanwhile.";
  }
  return `  It answered ${status}, not the expected 401. Check n8n/.env and \`docker compose logs n8n\`.`;
}

const workflows = workflowFiles().map(prepared);
const apiKey = process.env.RESEND_API_KEY;
// Without a key, a credential from an earlier run is left as it is.
const writeCredential = Boolean(apiKey) || !credentialExists();
if (!apiKey) {
  console.log(
    writeCredential
      ? "No RESEND_API_KEY given: the workflows get a placeholder key, so sends fail\n(and show as failed in the app) until you run this again with one.\n"
      : "No RESEND_API_KEY given: keeping the Resend credential already in n8n.\n"
  );
}

const staging = mkdtempSync(path.join(tmpdir(), "lendloop-n8n-"));
try {
  if (writeCredential) {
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
  }
  for (const { file, workflow } of workflows) {
    writeFileSync(path.join(staging, file), JSON.stringify(workflow));
  }

  console.log("Copying the workflows into the n8n container…");
  asRoot("rm", "-rf", STAGING);
  compose(["cp", staging, `n8n:${STAGING}`], { quiet: true });
  // `docker compose cp` keeps the host's owner, which n8n's user can't read.
  asRoot("chown", "-R", "node:node", STAGING);
  // The key is stored encrypted in n8n's volume; the staged copy is removed below.
  if (writeCredential) {
    n8n("import:credentials", `--input=${STAGING}/credential.json`);
  }
  for (const { file, id } of workflows) {
    n8n("import:workflow", `--input=${STAGING}/${file}`);
    n8n("publish:workflow", `--id=${id}`);
  }
} finally {
  rmSync(staging, { force: true, recursive: true });
  try {
    asRoot("rm", "-rf", STAGING);
  } catch {
    // The container is gone or Docker is unreachable; the error above says so.
  }
}

console.log("Restarting n8n so the published workflows start listening…");
compose(["restart", "n8n"], { quiet: true });

// Logs outlive tunnel restarts, so the newest URL is the live one.
const tunnel = compose(["logs", "tunnel"], { quiet: true })
  .match(TUNNEL_URL)
  ?.at(-1);
console.log(
  "\nDone. Editor: http://localhost:5678 (create the owner account on first visit)."
);
if (tunnel) {
  const webhook = `${tunnel}/webhook/lendloop/request-events`;
  console.log(
    "Waiting for the public webhook to answer (a new tunnel name takes about a minute)…"
  );
  console.log(webhookVerdict(await unsignedStatus(webhook)));
  console.log(
    `\nPoint Convex at the webhook (the tunnel URL changes when the tunnel restarts):\n\n  npx convex env set N8N_REQUEST_WEBHOOK_URL ${webhook}\n`
  );
} else {
  console.log(
    "\nNo tunnel URL yet: run `docker compose logs tunnel` in a moment and look for trycloudflare.com."
  );
}
