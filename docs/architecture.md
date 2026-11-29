# Architecture

Diagrams are Mermaid and render on GitHub.

## System context

```mermaid
flowchart LR
  Browser -->|HTTPS| CF[Cloudflare Worker: Next.js app]
  CF -->|JWT, RLS| SB[(Supabase Postgres + Auth + Realtime)]
  CF -->|presign POST| S3Q[(S3 quarantine, private)]
  Browser -->|direct upload| S3Q
  S3Q -->|ObjectCreated| SQS[[SQS + DLQ]]
  SQS --> L[Lambda media worker]
  L -->|service role: status, variants| SB
  L --> S3P[(S3 processed, private)]
  S3P -->|OAC| CFN[CloudFront]
  Browser -->|public assets| CFN
  EF[Supabase Edge Functions / cron] --> SB
```

## Upload and processing sequence

```mermaid
sequenceDiagram
  participant B as Browser
  participant W as Worker (Next.js)
  participant DB as Supabase
  participant Q as S3 quarantine
  participant S as SQS
  participant L as Lambda
  participant P as S3 processed
  B->>W: request upload session
  W->>DB: insert media_uploads (user JWT, RLS)
  DB-->>W: allowed or denied
  W-->>B: presigned POST (15 min, size and type conditions)
  B->>Q: upload file
  Q->>S: ObjectCreated
  S->>L: message
  L->>DB: claim job (idempotency key)
  L->>L: validate, scan, sharp variants
  L->>P: write all variants
  L->>DB: variants + status READY (single transaction)
  B->>W: poll / realtime
  W-->>B: READY, CDN URL
```

## Publish flow

```mermaid
flowchart TD
  D[Draft in content_entries] -->|autosave| R[content_revisions]
  D -->|publish_entry RPC| C{permission and media READY?}
  C -- no --> E[error 42501 or 55000]
  C -- yes --> V[content_versions snapshot]
  V --> P[published_version_id updated]
  P --> RV[on-demand revalidate]
  RV --> Pub[Public page reads snapshot]
```

## Entity relationships (core)

```mermaid
erDiagram
  organizations ||--o{ organization_members : has
  organizations ||--o{ sites : owns
  sites ||--o{ site_domains : has
  sites ||--o{ content_types : defines
  content_types ||--o{ content_entries : types
  content_entries ||--o{ content_revisions : history
  content_entries ||--o{ content_versions : snapshots
  content_entries ||--o| seo_metadata : has
  sites ||--o{ media_assets : owns
  media_uploads ||--o| media_assets : produces
  media_assets ||--o{ media_variants : has
  media_assets ||--o{ media_usage : used_by
  content_entries ||--o{ media_usage : references
  roles ||--o{ role_permissions : grants
  organization_members }o--|| roles : holds
```
