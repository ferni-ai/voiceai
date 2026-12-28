variable "project_id" {
  description = "Isolated GCP project ID"
  type        = string
}

variable "region" {
  description = "Cloud Run region"
  type        = string
  default     = "us-central1"
}

variable "cloud_run_service_name" {
  description = "Target Cloud Run UI/API service name"
  type        = string
  default     = "john-bogle-ui"
}

variable "domains" {
  description = "TLS domains served by the External HTTPS Load Balancer"
  type        = list(string)
}

variable "environment" {
  description = "Deployment environment (dev or prod)"
  type        = string
}
