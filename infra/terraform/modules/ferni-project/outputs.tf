output "ui_service_account_email" {
  value = google_service_account.ui_server.email
}

output "agent_service_account_email" {
  value = google_service_account.voice_agent.email
}

output "worker_service_account_email" {
  value = google_service_account.background_worker.email
}

output "bq_dataset_id" {
  value = google_bigquery_dataset.ferni_events.dataset_id
}
