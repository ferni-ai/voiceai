terraform {
  required_version = ">= 1.8.0"

  backend "gcs" {
    bucket = "ferni-terraform-state-prod"
    prefix = "ferni/prod"
  }

  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "~> 6.0"
    }
  }
}

provider "google" {
  project = "ferni-prod"
  region  = "us-central1"
}

module "project" {
  source      = "../../modules/ferni-project"
  environment = "prod"
  project_id  = "ferni-prod"
  region      = "us-central1"
}

module "edge_waf_lb" {
  source                 = "../../modules/edge-waf-lb"
  environment            = "prod"
  project_id             = "ferni-prod"
  region                 = "us-central1"
  cloud_run_service_name = "john-bogle-ui"
  domains                = ["app.ferni.ai", "api.ferni.ai"]
}

locals {
  # Required Cloud Run ingress setting once edge_waf_lb is cut over (eliminates --ingress all bypass)
  cloud_run_ingress = "INGRESS_TRAFFIC_INTERNAL_LOAD_BALANCER"
}
