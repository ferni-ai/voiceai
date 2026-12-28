variable "environment" {
  description = "Deployment environment (dev or prod)"
  type        = string
  validation {
    condition     = contains(["dev", "prod"], var.environment)
    error_message = "environment must be either dev or prod."
  }
}

variable "project_id" {
  description = "Isolated GCP project ID (e.g., ferni-prod or ferni-dev)"
  type        = string
}

variable "region" {
  description = "Primary GCP region"
  type        = string
  default     = "us-central1"
}

variable "billing_account" {
  description = "GCP billing account ID (provided via TF_VAR at apply time, never committed)"
  type        = string
  default     = ""
}

variable "org_id" {
  description = "Optional GCP organization ID for isolated project creation"
  type        = string
  default     = ""
}
