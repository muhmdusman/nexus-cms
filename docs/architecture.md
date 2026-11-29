# Architecture

Diagrams are Mermaid and render on GitHub. Design rules are in [ADR-0008](adr/0008-provider-independence.md).

## Ports and adapters

Business logic depends on the ports only. The composition root picks adapters from environment variables.

```mermaid
flowchart LR
  subgraph App[Web app and worker: business logic]
    BL[Content, media, SEO, auth flows]
  end
  BL --> P1[Database port]
  BL --> P2[AuthProvider port]
  BL --> P3[ObjectStorage port]
  BL --> P4[JobQueue port]
  BL --> P5[MalwareScanner port]
  BL --> P6[EmailSender port]
  BL --> P7[AssetDelivery port]
  BL --> P8[Cache port]
  P1 --> A1[Postgres via pg: local, managed, Supabase]
  P2 --> A2[Local password auth / Supabase Auth / OIDC]
  P3 --> A3[S3 API: SeaweedFS default / AWS S3 / R2]
  P4 --> A4[Postgres queue default / SQS]
  P5 --> A5[ClamAV / GuardDuty / Noop dev only]
  P6 --> A6[Console / SMTP]
  P7 --> A7[App-served assets / CDN base URL]
  P8 --> A8[Memory / Redis]
```

## Local system (default)

```mermaid
flowchart LR
  Browser -->|HTTP| Web[Next.js on Node]
  Web -->|SQL, RLS| PG[(PostgreSQL)]
  Browser -->|signed PUT| S3Q[(S3 server: quarantine bucket, private)]
  Web -->|enqueue media.process| PG
  Worker[Worker process: Sharp] -->|claim jobs| PG
  Worker -->|read| S3Q
  Worker -->|scan| Clam[ClamAV, optional]
  Worker -->|write variants| S3P[(S3 server: processed bucket, private)]
  Web -->|serves assets| S3P
  Browser -->|GET assets| Web
```

## Upload and processing sequence

```mermaid
sequenceDiagram
  participant B as Browser
  participant W as Web app
  participant DB as Postgres
  participant Q as Storage: quarantine
  participant K as Worker
  participant S as Scanner
  participant P as Storage: processed
  B->>W: request upload session
  W->>DB: insert media_uploads (user identity, RLS)
  DB-->>W: allowed or denied
  W-->>B: signed upload target (size and type limits, short expiry)
  B->>Q: upload file
  B->>W: upload complete
  W->>Q: head (size check)
  W->>DB: enqueue media.process (idempotent key)
  K->>DB: claim job
  K->>Q: read file
  K->>K: validate (magic bytes, size, pixels, SVG)
  K->>S: scan
  S-->>K: clean / infected / error
  K->>P: write variants
  K->>DB: variants + status READY (one transaction)
  B->>W: poll status
  W-->>B: READY, asset URL
```

If the verdict is `infected` or `error`, the worker writes nothing to `processed/`, marks the asset `REJECTED` or `FAILED`, and a cleanup job deletes the quarantine object. Storage event sources (S3 events to SQS, S3 server notifications) are optional extra triggers for the same `media.process` job.

## Publish flow

```mermaid
flowchart TD
  D[Draft in content_entries] -->|autosave| R[content_revisions]
  D -->|publish_entry RPC| C{permission and media READY?}
  C -- no --> E[error 42501 or 55000]
  C -- yes --> V[content_versions snapshot]
  V --> P[published_version_id updated]
  P --> RV[revalidate cache tag]
  RV --> Pub[Public page reads snapshot]
```

## Entity relationships (core)

```mermaid
erDiagram
  users ||--o| profiles : has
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
