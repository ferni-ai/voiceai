# Ferni Terraform Infrastructure-as-Code

Declarative Terraform modules isolating Ferni (`ferni-prod` and `ferni-dev`) from the legacy shared `johnb-2025` GCP project and fronting `john-bogle-ui` with an External HTTPS Load Balancer + Cloud Armor WAF.

## Structure
- `modules/ferni-project/`: Per-environment API enablement, least-privilege service accounts (`ferni-ui-sa`, `ferni-agent-sa`, `ferni-worker-sa` — zero `roles/owner` or `roles/editor`), and isolated `ferni_events` BigQuery dataset.
- `modules/edge-waf-lb/`: Global External Managed HTTPS Load Balancer, Serverless NEG targeting `john-bogle-ui`, Managed SSL cert, HTTP→HTTPS redirect, and Cloud Armor WAF (`sqli-v33-stable`, `xss-v33-stable`, scanner block, global & token rate limits, Layer 7 Adaptive Protection).
- `environments/dev/` and `environments/prod/`: Isolated GCS remote state backends (`ferni-terraform-state-{dev,prod}`) and `INGRESS_TRAFFIC_INTERNAL_LOAD_BALANCER` Cloud Run ingress contract.

## Rollout Guardrail
> **IMPORTANT**: Never run `terraform apply`, IAM changes, billing mutations, or Cloud Run `--ingress` cutover without explicit owner review of `terraform plan` output.
