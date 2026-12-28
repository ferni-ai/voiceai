# Infrastructure Configuration

**GCP infrastructure definitions** including Cloud Scheduler, Cloud Armor, Pub/Sub and monitoring Terraform.

## Structure

| Directory/File | Purpose |
|----------------|---------|
| `scripts/` | Infrastructure setup scripts |
| `main.tf` | Terraform main configuration |
| `pubsub-topics.tf` | Pub/Sub topic definitions |

## Cloud Scheduler Jobs

| File | Purpose |
|------|---------|
| `cloud-scheduler-jobs.yaml` | Main scheduled jobs |
| `cloud-scheduler-knowledge-graph.yaml` | Knowledge graph maintenance |
| `cloud-scheduler-landing.yaml` | Landing page jobs |
| `cloud-scheduler-llm-content.yaml` | LLM content generation |
| `cloud-scheduler-marketplace.yaml` | Marketplace jobs |
| `cloud-scheduler-memory.yaml` | Memory-related jobs |
| `cloud-scheduler-retraining.yaml` | Model retraining jobs |

## Deploying services

Services do not deploy from this directory. The voice agent ships to LiveKit
Cloud through the deploy-agent skill (`.claude/skills/deploy-agent/SKILL.md`);
the UI/API server ships to Cloud Run from `main` through
`.github/workflows/deploy-production.yml`. The full table is in
`docs/runbooks/deploy.md`.

## Security

| File | Purpose |
|------|---------|
| `cloud-armor-policy.yaml` | DDoS protection WAF rules |

## Deployment Scripts

```bash
# Deploy Cloud Scheduler jobs
./scripts/setup-pubsub.sh

# Deploy Cloud Armor (requires External Load Balancer)
gcloud compute security-policies create ferni-ddos-policy \
  --file-name=infra/cloud-armor-policy.yaml
```

## Terraform

```bash
# Initialize Terraform
cd infra
terraform init

# Plan changes
terraform plan

# Apply changes
terraform apply
```

## Related

- `infrastructure/` - Additional infrastructure configs
- `monitoring/` - Alerting and observability
- `docker/` - Main Dockerfiles
