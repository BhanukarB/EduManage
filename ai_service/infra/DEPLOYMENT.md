# Document Ingestion Lambda Deployment Guide

## Architecture Overview

- **EC2 (NestJS `ai_service`)**: Handles public APIs, RBAC authentication, presigned S3 uploads, job lifecycle management, question generation, RAG, and all PostgreSQL (`pgvector` + RLS) persistence.
- **SQS Ingestion Queue + DLQ**: Receives `document-ingestion` job messages (`{ "id": "<jobId>" }`). Non-ingestion jobs (`question-generation`, `embedding-generation`, `topic-extraction`) remain on `AI_QUEUE_URL`.
- **AWS Lambda (Node.js 22 ARM64 Container)**: Streams source documents from S3 to `/tmp`, extracts native text and tables locally (PDF, images, DOC/DOCX, CSV, XLS/XLSX, PPT/PPTX, TXT), invokes the configured multimodal LLM only for visual content, generates embeddings, and persists chunks/checkpoints/usage through authenticated `/internal/jobs/*` NestJS endpoints.
- **No Direct Database Access**: Lambda has zero PostgreSQL credentials or network access to RDS.

## Prerequisites

1. Run the Lambda workflow on dev to publish the initial ARM64 image. An absent function completes the bootstrap step after the image is published. Alternatively, build and push the ARM64 Lambda container image (`ai_service/Dockerfile.lambda`) to ECR:
   ```bash
   docker buildx build --platform linux/arm64 \
     -f ai_service/Dockerfile.lambda \
     -t <ECR_REGISTRY>/<REPO>:ai_ingestion_lambda-<TAG> \
     --push ai_service
   ```
2. Configure EC2 `/etc/edumanage/ai.env` with:
   - `AI_INGESTION_QUEUE_URL=<IngestionQueueUrl from CloudFormation outputs>`
   - `AI_INFERENCE_SECRET_ARN=<shared Secrets Manager secret ARN>`
   - `AI_TRUSTED_PROXY_CIDRS=<trusted TLS proxy IPs or CIDRs>`. Restrict network access to that proxy and configure it to overwrite X-Forwarded-Proto.
   - Store three string fields in the shared secret: `AI_INTERNAL_TOKEN` (generate with `openssl rand -hex 32`), `DEEPINFRA_API_KEY`, and `AI_MODEL_REGISTRY` (single-line JSON). Configure the OpenAI-compatible provider with endpoint `https://api.deepinfra.com/v1/openai` and credential reference `DEEPINFRA_API_KEY`. Use the same embedding route, provider, model revision, 512 dimensions and space ID on both runtimes. Include real token pricing.
   - The EC2 deployment reads the fields into a mode-0600 temporary env file under /run. Scope its IAM grant to the exact secret. Grant the CloudFormation execution role read access to the same secret and any customer-managed KMS key. After rotating credentials, refresh both configurations. Lambda dynamic references resolve when its configuration is updated.
3. Grant the EC2 AI role `sqs:SendMessage` on `IngestionQueue` (see `iam/ec2-ai-service-policy.json`).

## Deploy Infrastructure

Deploy `ai_service/infra/template.yaml` with `EnableSqsEventSource=false` initially:

```bash
aws cloudformation deploy \
  --template-file ai_service/infra/template.yaml \
  --stack-name edbook-ai-ingestion-dev \
  --capabilities CAPABILITY_NAMED_IAM \
  --parameter-overrides \
    EnvironmentName=dev \
    ImageUri=<ECR_REGISTRY>/<REPO>:ai_ingestion_lambda-<TAG> \
    AiBucketName=<AI_BUCKET> \
    InternalApiUrl=https://<EC2_OR_ALB_INTERNAL_BASE_URL> \
    InferenceSecretArn=<shared-secret-arn> \
    Ec2AiRoleArn=<EC2_ROLE_ARN> \
    EnableSqsEventSource=false
```

The queue visibility timeout is 5,400 seconds for a 900-second function. The SQS mapping caps ingestion at two concurrent executions, using available regional concurrency. Before live tests check the regional quota and any existing function reservation.

## Verification Before Enabling Event Source

1. Run build, unit tests, and integration tests:
   ```bash
   cd ai_service
   npm run lint
   npm run build
   npm test
   npm run test:e2e
   ```
2. With the mapping disabled, manually invoke the deployed image against a real test job. Verify S3 conversion, authenticated HTTPS callbacks, embeddings, cumulative charges, a checkpoint continuation and duplicate delivery. Manually invoke the continuation and check stored chunks and topics.
3. Only after the live test succeeds, enable the SQS event source mapping:
   ```bash
   aws lambda update-event-source-mapping \
     --uuid <EventSourceMappingId> \
     --enabled
   ```
   Or redeploy the CloudFormation stack with `EnableSqsEventSource=true`.
