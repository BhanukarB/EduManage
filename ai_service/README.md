# EdBook AI Service

Independently deployable NestJS service for document ingestion, topic hierarchy management, question generation & reuse, and grounded student RAG using PostgreSQL (`pgvector` + RLS), configurable inference providers, Amazon S3, and Amazon SQS.

## Architecture

- **Controllers / Services / Repositories**:
  - `documents`: Presigned S3 PDF uploads, SHA-256 deduplication, `document_access` grants.
  - `processing`: Poppler-based PDF text extraction (`pdfinfo`, `pdftotext`, `pdfimages`, `pdftoppm`), selective multimodal page transcription, chunking, and 512-dimensional embeddings.
  - `topics`: Centralised `ai.topics` taxonomy with exact, alias, and semantic equivalence matching.
  - `questions`: Repository-first reuse (including cross-document validation), bounded batch generation, exact content-hash & semantic deduplication, and authorised shared publication.
  - `rag`: Grounded student Q&A (`POST /ai/chat`) with exact + semantic answer reuse before hybrid vector/full-text document retrieval.
  - `jobs`: Persistent `ai.generation_jobs` tracking, SQS dispatch/recovery, lease heartbeats, and token/cost accounting.
  - `providers`: Task-based inference routing, provider adapters, embedding provenance and metering.

## Inference configuration

Set `AI_MODEL_REGISTRY` to single-line JSON in the service environment. The [environment example](.env.example) includes an external-only registry. Replace the endpoint and model IDs with deployed values and inject the named key through your runtime secret store. The registry fully replaces the defaults. Omitting it retains the existing Gemma → Nova generation route and normalized Titan V2 embeddings.

Each provider has a stable key, a type (`runtime`, `mantle` or `openai`) and an optional `enabled` flag. AWS adapters use a region and the AWS credential chain. Their optional `credentialEnv` names a variable containing an AWS profile name. For an OpenAI-compatible endpoint, include the API base path (typically `/v1`), and use `credentialEnv` for a bearer token. S3 and SQS use `AI_STORAGE_REGION` and `AI_QUEUE_REGION`, each defaulting to `AI_REGION`.

Each model declares its provider, provider-side ID, capabilities, and input/output USD per million tokens in `pricing`. Set `inputLimit` and `outputLimit` per model to override the service defaults. Zero rates disable cost metering for those tokens. Configure fallback order with arrays of model keys. For example, with the corresponding models registered:

```json
{
  "defaultGeneration": ["text", "vision"],
  "routes": {
    "transcription": ["vision"],
    "chat": ["text", "vision"],
    "grounding": ["reviewer"],
    "embedding": ["vectors"]
  }
}
```

Generation tasks are `transcription`, `questionGeneration`, `questionValidation`, `duplicateCheck`, `topicExtraction`, `topicMatch`, `chat`, `grounding` and `publication`. Image-bearing prompts require vision capability. The router retries transient failures, skips unavailable or access-denied models and validates structured responses before accepting them. Input, safety and budget errors end the invocation. Three access/transient failures open a model's circuit for 30 seconds in the current process.

Runtime generation uses Converse. Runtime embeddings use the Titan V2 InvokeModel payload. External providers must implement the chat completions or embeddings wire format for the capabilities they advertise, including token usage. Embedding providers must accept a dimensions parameter and return 512 values. A space ID identifies the exact embedding algorithm, revision, normalization and dimensions. Assign a new ID if any of these change. Only configure embedding fallback between deployments known to produce the same space.

## Embedding migration and accounting

Core migrations populate provenance for existing normalized Titan V2 vectors. To switch spaces, configure the new embedding route, then run bounded maintenance batches with the trusted writer connection. After building, run the following for each table until the selected count reaches zero. Each invocation processes up to 50 rows. Concurrent edits leave the row eligible for another batch.

```sh
node dist/scripts/reembed.js document_chunks external-v1-512 50
node dist/scripts/reembed.js questions external-v1-512 50
node dist/scripts/reembed.js topics external-v1-512 50
```

During transition, semantic searches use the query space. Chunk retrieval also retains its lexical component. The maintenance command uses a per-batch budget and writer access across organisations. It incurs provider charges. Run it only for content authorised for the target endpoint.

Authenticated inference and workers reserve estimated input plus maximum output tokens against an organisation's UTC-day limit before each attempt. Completed internal usage rows in the existing jobs table hold daily counters. Provider totals reconcile the reservation. A crash or ambiguous upstream failure can leave the conservative estimate charged. Job usage includes prior failed attempts. Input and image token estimates are approximate, so providers reporting higher usage can exceed a reservation. Jobs started before this release may lack historical cost data.

## Prerequisites

- Node.js 22+
- PostgreSQL 15+ with `pgvector` extension
- `poppler-utils` (`pdfinfo`, `pdftotext`, `pdfimages`, `pdftoppm`)
- AWS credentials for S3, SQS and any enabled AWS inference providers

## Database Migrations & RLS Roles

Run core migrations explicitly using the schema-owner connection configured in the root `.env`. Deployment uses the same migration history through the compiled CLI. Application startup only verifies its tenant connection.

```bash
npm run migrate
```

Build optional cosine HNSW indexes for `ai.document_chunks`, `ai.topics`, and `ai.questions`:

```bash
npm run migrate:vectors
```

For runtime tenant isolation:
- `AI_TENANT_DATABASE_URL`: Non-owner PostgreSQL role **without** `BYPASSRLS`, granted `USAGE` on `ai` and `SELECT` on `ai.*`. `Database.tenant()` verifies active RLS on startup/pool initialization and sets `ai.organisation_id` transaction-locally via `set_config('ai.organisation_id', $1, true)`.
- `AI_WRITER_DATABASE_URL`: Restricted writer role used for document grants, ingestion chunks, job state transitions, and verified writes.

## Running Locally & Docker

```bash
# Merge the required settings from .env.example into ../.env
npm install
npm run start:dev
```

Build and run with Docker (includes `poppler-utils` and `/health` check):

```bash
docker build -t edbook-ai-service .
docker run -p 3004:3004 --env-file .env edbook-ai-service
```

## Testing

```bash
npm run build
npm test
```
