# AI design drafts

AI generation is optional. The editor can still create, edit and export local designs without a key. The browser requests a draft on an explicit user action. LeadsSync sends the typed brief, width, design mode, output instructions and any attached screenshot to the chosen provider. It does not automatically attach the canvas, project data or user identity. Leave sensitive information out of the prompt and crop or redact screenshots before sending them.

## Server configuration

The Rust API reads the following at startup. Configure either provider or both.

| Provider | systemd credential | Local environment variable | Model |
| --- | --- | --- | --- |
| DeepSeek | `deepseek.key` | `DEEPSEEK_API_KEY` | [deepseek-flash](https://api-docs.deepseek.com/guides/vision/) |
| OpenAI | `openai.key` | `OPENAI_API_KEY` | [gpt-5.4-mini](https://developers.openai.com/api/docs/models/gpt-5.4-mini) |

Use a root-readable secret file for each enabled provider. On Linux add only the matching `LoadCredential` lines to a drop-in for the LeadsSync API service.

```ini
[Service]
LoadCredential=deepseek.key:/etc/leadssync/deepseek.key
LoadCredential=openai.key:/etc/leadssync/openai.key
```

After a unit change run `systemctl daemon-reload` and restart `leadssync-api`. To rotate a key, replace the protected file and restart the API. Keep keys out of source control, command arguments, client-side variables and logs. Each provider uses a fixed HTTPS Chat Completions endpoint. The API supplies the credential and JSON through a private stdin pipe to the system curl executable, disables user curl configuration and does not follow redirects. Allow a proxy timeout over 46 seconds on the generation path. The existing 256 KiB body limit is sufficient.

## API

All routes require an active signed-in customer account. Generation also checks email verification when enabled, plus current file access before and after the provider call. Archived files and projects cannot generate new drafts.

- `GET /api/design/ai` returns `{"openai":true,"deepseek":true}` when both credentials are configured. These booleans do not test billing or provider availability.
- `POST /api/design/files/{id}/motion` accepts `{"provider":"deepseek","prompt":"Bounce up twice and settle."}` with the normal mutation header. This call sends only the text instruction and server-defined output format. The response holds 2–12 keyframes in `keys`. Times run from 0 through 1000 relative to the page duration. The browser previews the suggestion before the user replaces a layer's track. Motion uses the same provider and rate limits as screen generation.
- `POST /api/design/files/{id}/generate` accepts JSON with the normal `X-LeadsSync: 1` header. Both `design` and `wireframe` modes produce an editable layout. Use `openai` or `deepseek` as the provider.

```json
{
  "provider": "deepseek",
  "mode": "wireframe",
  "width": 390,
  "prompt": "Create a mobile booking confirmation with arrival time and a reschedule button."
}
```

The prompt accepts 1–2,000 characters and width must be an integer from 240 to 1,920 px. Optional `image` accepts one inline JPEG data URL of up to 180,000 characters. Remote image URLs are rejected. Both the [DeepSeek vision guide](https://api-docs.deepseek.com/guides/vision/) and [OpenAI image input guide](https://developers.openai.com/api/docs/guides/images-vision) describe this input format.

A successful response contains `name`, `height`, `background` and `layers`. Each layer carries an allowed `kind` (`rect`, `ellipse`, `text`), name, bounds (`x`, `y`, `w`, `h`) and hex fill. Shapes may include a radius. Text carries plain text, font size and numeric weight. The API discards unknown fields, excludes unsupported layer types and bounds coordinates. It rejects empty, truncated or oversized designs. The returned draft has no file identifiers or external actions. Inserting it into a document uses the normal editor save and undo flow.

## Cost and failure handling

Per API process, both providers share limits of 6 attempts per minute and 60 per rolling 24 hours per workspace. Across all workspaces the limits are 20 per minute and 300 per rolling 24 hours. Up to four requests may run concurrently. Each request allows 3,600 completion tokens and a 128 KiB provider reply. Failures after contacting a provider count toward the limits. There is no automatic retry or automatic transfer to another provider.

These limits reset at service restart. Use provider billing controls and enforce shared limits if running multiple API replicas. The service keeps only workspace IDs and timestamps for rate limiting. Provider-side data handling follows the chosen provider's policies.

HTTP 429 signals a rate or concurrency limit. HTTP 503 indicates the provider is disabled. HTTP 502 covers connection failures, refused requests and malformed drafts. The server does not forward provider error bodies. To verify setup with a low-cost request, generate a short synthetic example, review the draft and discard it. Verify each enabled provider separately.
