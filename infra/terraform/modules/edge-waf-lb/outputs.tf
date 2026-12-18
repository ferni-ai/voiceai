output "edge_ip_address" {
  value = google_compute_global_address.ui_ip.address
}

output "waf_policy_id" {
  value = google_compute_security_policy.ferni_waf.id
}

output "backend_service_id" {
  value = google_compute_backend_service.ui_backend.id
}
