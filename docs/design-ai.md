# AI design drafts

AI generation is optional. The editor can still create, edit and export local designs without a key. The browser requests a draft on an explicit user action. LeadsSync sends the typed brief, output instructions, relevant settings and any attached image to the provider assigned to that operation. Refining a Make app also sends the included app definition and example records. Leave sensitive information out of the prompt, references and sample data. The API does not send the full design document or user identity.

## Server configuration

The Rust API reads the following at startup. Configure either provider or both.

| Provider | systemd credential | Local environment variable | Model |
| --- | --- | --- | --- |
| DeepSeek | `deepseek.key` | `DEEPSEEK_API_KEY` | [deepseek-flash](https://api-docs.deepseek.com/guides/vision/) |
| OpenAI | `openai.key` | `OPENAI_API_KEY` | [gpt-image-2.6-sunburst](https://developers.openai.com/api/docs/models/gpt-image-2.6-sunburst) |

Use a root-readable secret file for each enabled provider. On Linux add only the matching `LoadCredential` lines to a drop-in for the LeadsSync API service.

```ini
[Service]
LoadCredential=deepseek.key:/etc/leadssync/deepseek.key
LoadCredential=openai.key:/etc/leadssync/openai.key
```

After a unit change run `systemctl daemon-reload` and restart `leadssync-api`. To rotate a key, replace the protected file and restart the API. Keep keys out of source control, command arguments, client-side variables and logs. DeepSeek handles all structured drafts through Chat Completions. OpenAI handles only PNG generation through the Images API. Each endpoint and model is fixed in Rust. A missing key disables its tools. The API supplies the credential and JSON through a private stdin pipe to the system curl executable, disables user curl configuration and does not follow redirects. The API allows 180 seconds for each provider. The LeadsSync proxy allows 200 seconds for design file requests. The existing 256 KiB body limit is sufficient.

## API

All routes require an active signed-in customer account. Generation also checks email verification when enabled, plus current file access before and after the provider call. Archived files and projects cannot generate new drafts.

- `GET /api/design/ai` returns `{"openai":true,"deepseek":true}` when both credentials are configured. These booleans do not test billing or provider availability.
- `POST /api/design/files/{id}/motion` accepts `{"provider":"deepseek","prompt":"Bounce up twice and settle."}` with the normal mutation header. This call sends only the text instruction and server-defined output format. The response holds 2–12 keyframes in `keys`. Times run from 0 through 1000 relative to the page duration. The browser previews the suggestion before the user replaces a layer's track. Motion uses the same provider and rate limits as screen generation.
- `POST /api/design/files/{id}/generate` accepts JSON with the normal `X-LeadsSync: 1` header. Both `design` and `wireframe` modes produce an editable layout. The `generate`, `frame`, `motion` and `make` routes accept only `"provider":"deepseek"`.

```json
{
  "provider": "deepseek",
  "mode": "wireframe",
  "width": 390,
  "prompt": "Create a mobile booking confirmation with arrival time and a reschedule button."
}
```

The prompt accepts 1–2,000 characters and width must be an integer from 240 to 1,920 px. Optional `image` accepts one inline JPEG data URL of up to 180,000 characters. Remote image URLs are rejected. A screenshot is input for [DeepSeek vision](https://api-docs.deepseek.com/guides/vision/) when creating editable layers or a Make draft.

A successful response contains `name`, `height`, `background` and `layers`. Each layer carries an allowed `kind` (`rect`, `ellipse`, `text`), name, bounds (`x`, `y`, `w`, `h`) and hex fill. Shapes may include a radius. Text carries plain text, font size and numeric weight. The API discards unknown fields, excludes unsupported layer types and bounds coordinates. It rejects empty, truncated or oversized designs. The returned draft has no file identifiers or external actions. Inserting it into a document uses the normal editor save and undo flow.

## Create a frame

`POST /api/design/files/{id}/frame` requires `X-LeadsSync: 1`. Provide a prompt of 1–2,000 characters and an integer width of 240–3,840 px and height of 240–4,096 px.

```json
{
  "provider": "deepseek",
  "prompt": "Design a Customers screen with a table of names, plans and account statuses.",
  "width": 1200,
  "height": 800
}
```

The editor matches frames locally on the current page. The optional `reference` contains one frame's `name`, inline JPEG `image` (up to 180,000 characters), `colors` (up to 12), `navigation` labels (up to 16), optional `active` label and reserved `sidebar` width. Start fresh omits this object. When the editor detects a reusable sidebar, it copies the visible navigation locally and leaves the remaining width for generated content.

The response includes `name`, `background` and validated `layers`. For an explicit data table, the API requests a single `table` object with 2–12 columns and 1–10 rows of example data. It preserves comma-separated headings, converts numeric and boolean cells to text and discards decorative avatar data. The editor draws initials, action buttons and pagination locally. With `pagination` enabled the preview shows up to six rows on the first page. The optional `sourceLabel` and `returnLabel` are suggestions. The editor resolves them against available layers, preserves existing links and lets the user test the draft before applying it. Generating a draft does not update the stored file.

## Generate a PNG

`POST /api/design/files/{id}/images/generate` requires `X-LeadsSync: 1`. The API sends a text prompt and generation settings to [OpenAI Images](https://developers.openai.com/api/docs/guides/image-generation). Neither the workspace document nor a screenshot is included.

```json
{
  "prompt": "An indigo paper airplane icon with folded edges",
  "size": "1024x1024",
  "quality": "medium",
  "transparent": true
}
```

Use a prompt of 1–2,000 characters, size `1024x1024`, `1536x1024` or `1024x1536`, quality `low`, `medium` or `high`, and a boolean for transparency. Provider and model overrides are rejected. The server checks the PNG signature, dimensions, decoded rows and file size up to 10 MiB. The response contains an `image` field with a PNG data URL. Only **Insert image** uploads the chosen PNG through the regular private design asset endpoint.

## Make an interactive app

`POST /api/design/files/{id}/make` uses the same verified file access and `X-LeadsSync: 1` header. Send `provider` and `prompt` using the limits above. Optionally include one `image` in the same inline JPEG format to guide the appearance and workflow. For a refinement, set `current` to the app definition returned by an earlier call. The server validates the supplied definition and strips unknown fields before contacting the provider.

```json
{
  "provider": "deepseek",
  "prompt": "Make a project quote calculator with hours, hourly rate and expenses."
}
```

The response is a complete app definition. For example, a calculator might return

```json
{
  "kind": "calculator",
  "title": "Project quote",
  "subtitle": "Estimate a project from its inputs.",
  "accent": "#584CC6",
  "action": "Save estimate",
  "fields": [
    {"id":"hours","label":"Hours","type":"number","options":[],"required":true},
    {"id":"rate","label":"Hourly rate","type":"number","options":[],"required":true},
    {"id":"expenses","label":"Expenses","type":"number","options":[],"required":false}
  ],
  "records": [{"hours":"16","rate":"55","expenses":"80"}],
  "formula": "hours * rate + expenses",
  "resultLabel": "Estimated total"
}
```

The browser supports `tracker`, `form` and `calculator`. Every app has 1–8 fields and up to 24 synthetic records. Allowed field types are `text`, `number`, `select`, `date` and `checkbox`. A select has 2–10 distinct options. Record values are strings keyed by field ID. Dates use YYYY-MM-DD and checkbox values use `true` or `false`. Calculators accept a formula of up to 240 characters using numeric field IDs, decimal constants, spaces, parentheses and `+ - * /`. Other app kinds return empty strings for `formula` and `resultLabel`.

The server rejects unsupported structures, malformed arithmetic and truncated replies. The preview uses built-in controls and local state. It cannot run provider-supplied code, call a remote service or submit a real form. Generation returns a proposal without writing the file.

## Cost and failure handling

Per API process, both providers and all five generation routes share limits of 6 attempts per minute and 60 per rolling 24 hours per workspace. Across all workspaces the limits are 20 per minute and 300 per rolling 24 hours. Up to four requests may run concurrently. All Design calls to DeepSeek Flash request the [model maximum of 393,216 output tokens](https://api-docs.deepseek.com/api/create-chat-completion/). Omitting `max_tokens` would select the smaller default. The model can finish earlier. The API still checks the returned structure and bounds the wire response at 8 MiB for structured drafts and 14 MiB for encoded images. Failures after contacting a provider count toward the limits. There is no automatic retry or automatic transfer to another provider.

These limits reset at service restart. Use provider billing controls and enforce shared limits if running multiple API replicas. The service keeps only workspace IDs and timestamps for rate limiting. Provider-side data handling follows the chosen provider's policies.

HTTP 429 signals a rate or concurrency limit. HTTP 503 indicates the provider is disabled. HTTP 502 covers connection failures, refused requests and malformed drafts. The server does not forward provider error bodies. To verify setup with a low-cost request, generate a short synthetic example, review the draft and discard it. Verify each enabled provider separately.
