# Isolated Ferni GCP project baseline (eliminates shared blast radius with aim-consultant).
# Apply requires explicit owner approval via `terraform plan` review.

locals {
  required_apis = toset([
    "run.googleapis.com",
    "compute.googleapis.com",
    "firestore.googleapis.com",
    "bigquery.googleapis.com",
    "bigquerystorage.googleapis.com",
    "secretmanager.googleapis.com",
    "cloudtrace.googleapis.com",
    "monitoring.googleapis.com",
    "logging.googleapis.com",
    "aiplatform.googleapis.com",
    "pubsub.googleapis.com",
    "cloudscheduler.googleapis.com",
    "artifactregistry.googleapis.com",
  ])
}

resource "google_project_service" "apis" {
  for_each           = local.required_apis
  project            = var.project_id
  service            = each.value
  disable_on_destroy = false
}

# Least-privilege runtime identities (separated by blast radius)
resource "google_service_account" "ui_server" {
  project      = var.project_id
  account_id   = "ferni-ui-sa"
  display_name = "Ferni UI/API Server (${var.environment})"
  depends_on   = [google_project_service.apis]
}

resource "google_service_account" "voice_agent" {
  project      = var.project_id
  account_id   = "ferni-agent-sa"
  display_name = "Ferni LiveKit Voice Agent (${var.environment})"
  depends_on   = [google_project_service.apis]
}

resource "google_service_account" "background_worker" {
  project      = var.project_id
  account_id   = "ferni-worker-sa"
  display_name = "Ferni Background Worker (${var.environment})"
  depends_on   = [google_project_service.apis]
}

# Scoped least-privilege IAM bindings
resource "google_project_iam_member" "ui_firestore" {
  project = var.project_id
  role    = "roles/datastore.user"
  member  = "serviceAccount:${google_service_account.ui_server.email}"
}

resource "google_project_iam_member" "ui_bq_writer" {
  project = var.project_id
  role    = "roles/bigquery.dataEditor"
  member  = "serviceAccount:${google_service_account.ui_server.email}"
}

resource "google_project_iam_member" "ui_trace" {
  project = var.project_id
  role    = "roles/cloudtrace.agent"
  member  = "serviceAccount:${google_service_account.ui_server.email}"
}

resource "google_project_iam_member" "agent_firestore" {
  project = var.project_id
  role    = "roles/datastore.user"
  member  = "serviceAccount:${google_service_account.voice_agent.email}"
}

resource "google_project_iam_member" "agent_vertex" {
  project = var.project_id
  role    = "roles/aiplatform.user"
  member  = "serviceAccount:${google_service_account.voice_agent.email}"
}

resource "google_project_iam_member" "agent_trace" {
  project = var.project_id
  role    = "roles/cloudtrace.agent"
  member  = "serviceAccount:${google_service_account.voice_agent.email}"
}

resource "google_project_iam_member" "worker_firestore" {
  project = var.project_id
  role    = "roles/datastore.user"
  member  = "serviceAccount:${google_service_account.background_worker.email}"
}

# BigQuery analytics dataset for ferni_events (isolated per environment)
resource "google_bigquery_dataset" "ferni_events" {
  project                    = var.project_id
  dataset_id                 = "ferni_events"
  location                   = "US"
  delete_contents_on_destroy = false
  labels = {
    environment = var.environment
    managed_by  = "terraform"
  }
  depends_on = [google_project_service.apis]
}
