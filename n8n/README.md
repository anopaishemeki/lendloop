# n8n workflows

Three workflows live in [`workflows/`](workflows). They are exported without credential IDs, instance IDs or pinned data, and `npm run check:n8n` (also run in CI) fails if a secret or credential ID ever creeps back in.

| File | Workflow | Trigger |
|---|---|---|
| `lendloop-request-notifications.json` | LendLoop - Request notifications | Webhook from Convex on every request and status change |
| `lendloop-overdue-reminders.json` | LendLoop - Overdue reminders | Schedule, hourly 08:00-17:00 UTC |
| `lendloop-error-handler.json` | LendLoop - Error handler | Error Trigger, set as the error workflow of the other two |

The workflows are instance-agnostic. Moving between n8n Cloud, another Cloud workspace or a self-hosted instance changes only:
- the webhook base URL
- the "Resend API" credential
- five settings values

Everything else is in the JSON.

## What you enter by hand

With Docker, you only fill in the five values below in `n8n/.env`; [`npm run setup:n8n`](#run-n8n-with-docker) does the rest of this section. On n8n Cloud you do all of it in the editor.

### Values to set in n8n

With Docker these go in `n8n/.env` (start from `n8n/.env.example`). On n8n Cloud they are **n8n Variables** (the **Variables** page), with the same names. Every Code node reads a setting through the same small `setting()` helper: Variables first, then the environment. A missing setting fails the node with a message naming it.

| Name | Value | Must match |
|---|---|---|
| `LENDLOOP_CONVEX_SITE_URL` | `https://<deployment>.convex.site` (no trailing slash) | Convex dashboard → Settings → URL & Deploy Key → HTTP Actions URL |
| `LENDLOOP_OUTBOUND_SECRET` | 32+ random bytes, hex | Convex env `N8N_OUTBOUND_SECRET` |
| `LENDLOOP_INBOUND_SECRET` | 32+ random bytes, hex, different from the outbound one | Convex env `N8N_INBOUND_SECRET` |
| `RESEND_FROM` | e.g. `LendLoop <onboarding@resend.dev>` | A sender Resend accepts for your account |
| `OPS_ALERT_EMAIL` | Where failure alerts go | n/a |

Generate each secret with:

```
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

### Credential

Create one credential: **Credentials → Add credential → Header Auth**.
- Name: `Resend API` (the workflows reference it by this name)
- Header name: `Authorization`
- Header value: `Bearer re_...` (your Resend API key)

When you import a workflow, open each Resend HTTP Request node and pick this credential if n8n hasn't matched it automatically.

### Production webhook URL

1. Activate **LendLoop - Request notifications**.
2. Open the **Request event** node and copy the **Production URL**. It looks like `https://<instance>.app.n8n.cloud/webhook/lendloop/request-events`. Don't use the `/webhook-test/` URL: it only works while the editor is listening.
3. Set it in Convex:

   ```
   npx convex env set N8N_REQUEST_WEBHOOK_URL https://<instance>.app.n8n.cloud/webhook/lendloop/request-events
   ```

### Error workflow

Error-workflow IDs are specific to each instance, so they can't be stored in the export. After importing all three workflows:
1. Open **Request notifications**, then **Overdue reminders**.
2. In each, go to **Settings → Error workflow** and choose **LendLoop - Error handler**.
3. Save.

## Run n8n with Docker

`docker-compose.yml` at the repo root runs a pinned n8n, and one script sets it up:

```bash
cp n8n/.env.example n8n/.env              # the five settings from the table above
docker compose up -d                      # editor at http://localhost:5678 (loopback only)
RESEND_API_KEY=re_... npm run setup:n8n   # import, link and publish the workflows
```

`npm run setup:n8n` (`scripts/n8n-local-setup.mjs`) does what the sections above describe by hand, and can be run again at any time:
- creates the `Resend API` credential from `RESEND_API_KEY` (n8n stores it encrypted in its data volume; the key is not written to `n8n/.env`, because Code nodes can read the container environment)
- imports the three workflows, links the credential and sets **LendLoop - Error handler** as the error workflow of the other two
- publishes all three and restarts n8n so they start listening
- prints the `npx convex env set N8N_REQUEST_WEBHOOK_URL …` command with the public webhook URL

Without `RESEND_API_KEY` it still sets everything up, with a placeholder key: signatures are verified and events flow, but Resend rejects the send, so deliveries show as failed in the app. Run it again with a key to fix that.

The exports in `workflows/` are untouched. The script adds the IDs that tie the workflows to each other and to the credential to temporary copies.

**How Convex reaches the webhook.** Convex runs in the cloud, so the compose file adds two small services:
- `tunnel` is a Cloudflare quick tunnel. It needs no account and gets a new `*.trycloudflare.com` URL each time it starts, so after a restart run `npm run setup:n8n` (or `docker compose logs tunnel`) and set `N8N_REQUEST_WEBHOOK_URL` again. It is for development only.
- `gateway` (Caddy, `n8n/Caddyfile`) sits between the tunnel and n8n and forwards only `/webhook/*`. The editor, the REST API and test webhooks answer 404 from the internet and stay on the loopback port.

The reminders workflow only makes outbound calls, so it needs neither.

Points to know:
- **No Variables on community edition.** The settings come from the environment instead. To allow that, the compose file sets `N8N_BLOCK_ENV_ACCESS_IN_NODE=false`, so it deliberately doesn't set n8n's own encryption key in the environment.
- **Code nodes need `crypto`.** The compose file sets `NODE_FUNCTION_ALLOW_BUILTIN=crypto`.
- **The setup script needs the pinned n8n 2.x image:** it uses the `publish:workflow` CLI command. The workflows themselves also run on 1.x (see [Compatibility](#compatibility)).

## Use n8n Cloud instead

1. Create the Variables and the `Resend API` credential described under [What you enter by hand](#what-you-enter-by-hand).
2. Go to **Workflows → Add workflow → ⋯ → Import from File**. Import `lendloop-error-handler.json` first, then the other two.
3. In each imported workflow, check that the Resend HTTP Request nodes use the `Resend API` credential.
4. Set the error workflow on Request notifications and Overdue reminders.
5. Activate all three workflows. Copy the production webhook URL into Convex as described above.

## Compatibility

The workflows run on n8n 1.x as well as newer releases (tested on n8n Cloud 2.45 and 3.4, the pinned 2.43.8 image and self-hosted 1.123):
- Code nodes lack several Node globals, including `URL`, `URLSearchParams`, `fetch` and `structuredClone`, so the Code nodes don't use them. `tests/unit/n8n-workflows.test.ts` runs each node in a sandbox with only the globals n8n provides, and `require` limited to `NODE_FUNCTION_ALLOW_BUILTIN`, so a node that relies on anything else fails its tests.
- A full text HTTP response goes to `data` by default on 1.x, so **Fetch overdue loans** names its output field `body` explicitly.

## Node-by-node configuration

The JSON is the source of truth. This section is for building the workflows by hand in the editor, or for checking an import.

Code nodes use the default **Run Once for All Items** mode unless noted, and their JavaScript is in the export: copy it from the JSON's `jsCode` field. Settings are read only inside Code nodes. HTTP nodes take URLs and sender addresses from the previous node's output (`$json.url`, `$json.from`), so expressions never touch `$vars` or `$env`. "Retry" means the node's **Settings → Retry On Fail** is on, with **Max Tries 3** and **Wait Between Tries 2000 ms**.

**Shared code.** Code nodes can't import files, so code they share lives once in `n8n/snippets/`: `settings.js` (the `setting()`/`required()` helpers every node uses) and `email-layout.js` (the HTML and plain-text email layout). `npm run sync:n8n` copies each one between its `// <snippet:name>` markers in the nodes, and the unit tests fail if a copy is out of date. Edit the snippet, never the copies in the JSON.

**Emails.** Build email, Build reminder and Format alert each send a plain-text and a styled HTML version, so the Resend nodes post both `text` and `html`.

### 1. LendLoop - Request notifications

Workflow settings:
- **Save successful production executions:** off, so recipient emails don't pile up in execution history.
- **Save failed executions:** on.
- **Error workflow:** LendLoop - Error handler.

**Request event** (Webhook)
- HTTP Method: POST
- Path: `lendloop/request-events`
- Respond: Using 'Respond to Webhook' Node
- Options → Raw Body: on. This is required: the signature covers the exact bytes Convex sent.

**Verify signature** (Code)
- Recomputes `HMAC-SHA256(LENDLOOP_OUTBOUND_SECRET, "<ts>.POST.<webhook path>.<raw body>")` with `require('crypto')`.
- Compares it to `X-LendLoop-Signature` with `timingSafeEqual`.
- Rejects timestamps more than 300 s old or ahead.
- Outputs only `{ valid, reason }` or `{ valid: true, payload }`. Headers and raw body go no further.

**Signature valid?** (If): `{{ $json.valid }}` is true.
- false → **Respond 401** (Respond to Webhook, JSON, response code 401, `{ "error": "invalid signature" }`).

**Build email** (Code): builds the subject, plain text and HTML for the event from the minimized payload. Output: `{ eventId, from, to, subject, text, html }`.

**Send email (Resend)** (HTTP Request)
- POST `https://api.resend.com/emails`
- Authentication: Generic Credential Type → Header Auth → `Resend API`
- Send Headers: `Idempotency-Key` = `{{ 'lendloop-' + $json.eventId }}`
- Body: JSON, `{{ JSON.stringify({ from: $json.from, to: [$json.to], subject: $json.subject, text: $json.text, html: $json.html }) }}`
- Timeout: 10000
- Retry: on
- Settings → On Error: Continue (using error output)

Its outputs:
- success → **Respond 200** (JSON, 200, `{ "received": true }`)
- error → **Classify failure**

**Classify failure** (Code): marks an error as retryable when the status is 5xx, 408 or 429, or there is no status at all (a network failure).

**Worth retrying?** (If): `{{ $json.retryable }}` is true.
- true → **Respond 502 (Convex retries)**
- false → **Respond 422 (do not retry)**

Both of those then go to **Fail execution** (Stop and Error), so the error workflow raises an alert.

Convex retries 5xx, 408 and 429 responses (and network errors), for up to 6 attempts over about 20 minutes. Other responses are final. Resend's idempotency key means a retry after an email was actually sent doesn't send it twice.

### 2. LendLoop - Overdue reminders

Workflow settings: as above, plus **Timezone: UTC**, because reminder dates are UTC days.

**Hourly 08:00-17:00 UTC** (Schedule Trigger): Custom (Cron), `0 8-17 * * *`. Each run takes the next 200 overdue loans not yet sent a reminder today, loans not yet tried today first, so ten runs a day work through a backlog of up to 2,000 and retry failed sends with any room left.

**Sign request** (Code): signs `"<ts>.GET./n8n/overdue-loans."` with `LENDLOOP_INBOUND_SECRET`. Output: `{ url, timestamp, signature }`.

**Fetch overdue loans** (HTTP Request)
- GET `{{ $json.url }}`
- Send Headers: `X-LendLoop-Timestamp` = `{{ $json.timestamp }}`, `X-LendLoop-Signature` = `{{ $json.signature }}`
- Options → Response: Include Response Headers and Status on, Response Format Text, Put Output in Field `body`
- Timeout: 15000
- Retry: **off**. Convex accepts this signature only once, to stop replays that would hand out borrower emails, so a retry would reuse a spent signature. A failed fetch fails the run and alerts ops; re-running the workflow is safe.

**Verify response** (Code)
- Convex signs its response with the method `RESPONSE`. This node checks that signature and its freshness, and throws if either is wrong, which fails the run and alerts ops.
- Outputs one item per overdue loan. When nothing is overdue the run simply ends here.

**Build reminder** (Code, Run Once for Each Item): `{ loanId, reminderDate, idempotencyKey, from, to, subject, text, html }`.

**Send reminder (Resend)** (HTTP Request)
- Configured like *Send email* above, with `Idempotency-Key` = `{{ 'lendloop-reminder-' + $json.idempotencyKey }}`
- On Error: Continue (using error output)
- Both outputs go to **Record outcome**.

**Record outcome** (Code, Run Once for Each Item): `{ loanId, reminderDate, status: 'sent' | 'failed', error? }`.

**Sign write-back** (Code, Run Once for Each Item): signs `"<ts>.POST./n8n/reminders.<body>"`. Output: `{ url, body, timestamp, signature }`.

**Write back to Convex** (HTTP Request)
- POST `{{ $json.url }}`
- Signature headers as above
- Body: Raw, content type `application/json`, `{{ $json.body }}`
- Retry: on

Convex stores at most one reminder per loan per day, so retries and re-runs are safe. If the run fails after the retries, the error workflow alerts ops. Re-running the workflow the same day skips loans that already got a reminder.

### 3. LendLoop - Error handler

**Error Trigger** → **Format alert** (Code; outputs `from` = `RESEND_FROM` and `to` = `OPS_ALERT_EMAIL`) → **Email ops (Resend)** (HTTP Request, retry on).

The alert contains:
- the workflow name
- the failed node
- the error message
- the execution link

It never includes payload data.

## Testing an import

1. **Signature path:** in Convex, request a tool as one user. The owner should get an email. Check `notificationOutbox` in the Convex dashboard: the row should be `sent`.
2. **Rejection path:** temporarily change `LENDLOOP_OUTBOUND_SECRET` in n8n and request again. n8n answers 401, the failed execution shows `mismatch`, and Convex marks the event `failed` without retrying. Restore the secret, then run `npx convex run notifications:redriveFailed`.
3. **Reminders:** in the Convex dashboard, create (or edit) an approved loan with an `endDate` in the past. Run **Overdue reminders** manually. The borrower gets one email and a `reminders` row appears. Run it again: no second email, no second row.
4. **Error workflow:** n8n only runs error workflows for production executions, not for manual runs from the editor. To test it:
   1. Set `LENDLOOP_CONVEX_SITE_URL` to a wrong URL.
   2. Change the schedule to every minute and activate the workflow.
   3. Wait for the next run. It fails after its retries, and `OPS_ALERT_EMAIL` receives an alert.
   4. Restore both settings.
