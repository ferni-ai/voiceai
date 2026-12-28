# ============================================================================
# FERNI SRE WAVE S4 — CLOUD MONITORING ALERT POLICIES & WATERFALL DASHBOARD
# Complements infra/main.tf with multi-window SLO burn-rate alerts,
# 24/7 synthetic voice canary alerts, and opsAlert log-based alerts.
# ============================================================================

terraform {
  required_version = ">= 1.0"

  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "~> 5.0"
    }
  }
}

# ============================================================================
# VARIABLES (aligned with infra/main.tf)
# ============================================================================

variable "project_id" {
  description = "GCP Project ID"
  type        = string
  default     = "johnb-2025"
}

variable "region" {
  description = "GCP Region"
  type        = string
  default     = "us-central1"
}

variable "environment" {
  description = "Environment (dev, staging, prod)"
  type        = string
  default     = "prod"
}

variable "ui_service_name" {
  description = "Cloud Run UI/API service name monitored for 5xx and p95 latency SLOs"
  type        = string
  default     = "john-bogle-ui"
}

variable "notification_channels" {
  description = "Cloud Monitoring notification channel resource names for SLO alerts"
  type        = list(string)
  default     = ["projects/johnb-2025/notificationChannels/497418305396229287"]
}

variable "alerts_enabled" {
  description = "Enable Cloud Monitoring SLO burn alert policies"
  type        = bool
  default     = true
}

# ============================================================================
# LOCALS
# ============================================================================

locals {
  common_labels = {
    environment = var.environment
    service     = "ferni"
    component   = "sre-slo-monitoring"
    managed_by  = "terraform"
  }

  dashboard_url = "https://console.cloud.google.com/monitoring/dashboards?project=${var.project_id}"
  trace_url     = "https://console.cloud.google.com/traces/list?project=${var.project_id}"
  logs_url      = "https://console.cloud.google.com/logs/query?project=${var.project_id}"
}

# ============================================================================
# LOG-BASED METRIC FOR STRUCTURED opsAlert() EVENTS
# Matches Cloud Run JSON logs (jsonPayload.opsAlert) and LiveKit Cloud voice
# agent text logs (textPayload carrying `"opsAlert":`). Strictly zero PII.
# ============================================================================

resource "google_logging_metric" "ferni_ops_alert" {
  project     = var.project_id
  name        = "ferni_ops_alert_count"
  description = "Count of structured opsAlert() error events across Cloud Run and LiveKit Cloud voice agent logs."
  filter      = "(jsonPayload.opsAlert:* OR textPayload:\"\\\"opsAlert\\\":\") AND (resource.type=\"cloud_run_revision\" OR logName=\"projects/${var.project_id}/logs/cloud-agents\")"

  metric_descriptor {
    metric_kind = "DELTA"
    value_type  = "INT64"
    unit        = "1"

    labels {
      key         = "alert_key"
      value_type  = "STRING"
      description = "Structured opsAlert key identifier (zero PII)"
    }
  }

  label_extractors = {
    alert_key = "REGEXP_EXTRACT(COALESCE(jsonPayload.opsAlert, textPayload), \"opsAlert\\\"?:?\\\"?([A-Za-z0-9:._-]+)\")"
  }
}

# ============================================================================
# ALERT POLICY 1: john-bogle-ui 5xx FAST BURN (14.4x over 5m AND 1h)
# SLO: ui_api_availability = 99.9% (error budget = 0.001 -> 14.4x = 0.0144)
# ============================================================================

resource "google_monitoring_alert_policy" "ui_api_5xx_fast_burn" {
  project               = var.project_id
  display_name          = "Ferni SLO Fast Burn: ${var.ui_service_name} 5xx (14.4x)"
  combiner              = "AND"
  enabled               = var.alerts_enabled
  notification_channels = var.notification_channels
  user_labels           = merge(local.common_labels, { slo = "ui_api_availability", severity = "page" })

  documentation {
    mime_type = "text/markdown"
    content   = <<-EOT
      **SLO Breach (Page / Fast Burn 14.4x):** `${var.ui_service_name}` 5xx error ratio exceeded 1.44% (14.4x of 0.1% 30-day error budget) across BOTH the 5m short window and 1h long window.

      - [Voice Waterfall & SLO Dashboard](${local.dashboard_url})
      - [Cloud Trace Explorer](${local.trace_url})
      - [Cloud Logging](${local.logs_url})
    EOT
  }

  conditions {
    display_name = "${var.ui_service_name} 5xx ratio > 1.44% (5m short window)"

    condition_threshold {
      filter             = "resource.type = \"cloud_run_revision\" AND resource.labels.service_name = \"${var.ui_service_name}\" AND metric.type = \"run.googleapis.com/request_count\" AND metric.labels.response_code_class = \"5xx\""
      denominator_filter = "resource.type = \"cloud_run_revision\" AND resource.labels.service_name = \"${var.ui_service_name}\" AND metric.type = \"run.googleapis.com/request_count\""
      comparison         = "COMPARISON_GT"
      threshold_value    = 0.0144
      duration           = "0s"

      aggregations {
        alignment_period     = "300s"
        per_series_aligner   = "ALIGN_SUM"
        cross_series_reducer = "REDUCE_SUM"
      }

      denominator_aggregations {
        alignment_period     = "300s"
        per_series_aligner   = "ALIGN_SUM"
        cross_series_reducer = "REDUCE_SUM"
      }

      trigger {
        count = 1
      }
    }
  }

  conditions {
    display_name = "${var.ui_service_name} 5xx ratio > 1.44% (1h long window)"

    condition_threshold {
      filter             = "resource.type = \"cloud_run_revision\" AND resource.labels.service_name = \"${var.ui_service_name}\" AND metric.type = \"run.googleapis.com/request_count\" AND metric.labels.response_code_class = \"5xx\""
      denominator_filter = "resource.type = \"cloud_run_revision\" AND resource.labels.service_name = \"${var.ui_service_name}\" AND metric.type = \"run.googleapis.com/request_count\""
      comparison         = "COMPARISON_GT"
      threshold_value    = 0.0144
      duration           = "0s"

      aggregations {
        alignment_period     = "3600s"
        per_series_aligner   = "ALIGN_SUM"
        cross_series_reducer = "REDUCE_SUM"
      }

      denominator_aggregations {
        alignment_period     = "3600s"
        per_series_aligner   = "ALIGN_SUM"
        cross_series_reducer = "REDUCE_SUM"
      }

      trigger {
        count = 1
      }
    }
  }

  alert_strategy {
    auto_close = "1800s"
  }
}

# ============================================================================
# ALERT POLICY 2: john-bogle-ui p95 LATENCY BURN (> 800ms over 5m AND 1h)
# ============================================================================

resource "google_monitoring_alert_policy" "ui_api_p95_latency_burn" {
  project               = var.project_id
  display_name          = "Ferni SLO Latency Burn: ${var.ui_service_name} p95 > 800ms"
  combiner              = "AND"
  enabled               = var.alerts_enabled
  notification_channels = var.notification_channels
  user_labels           = merge(local.common_labels, { slo = "ui_api_availability", severity = "ticket" })

  documentation {
    mime_type = "text/markdown"
    content   = <<-EOT
      **SLO Latency Burn:** `${var.ui_service_name}` p95 request latency exceeded `800ms` across both 5m and 1h windows.

      - [Voice Waterfall & SLO Dashboard](${local.dashboard_url})
      - [Cloud Trace Explorer](${local.trace_url})
    EOT
  }

  conditions {
    display_name = "${var.ui_service_name} p95 latency > 800ms (5m window)"

    condition_threshold {
      filter          = "resource.type = \"cloud_run_revision\" AND resource.labels.service_name = \"${var.ui_service_name}\" AND metric.type = \"run.googleapis.com/request_latencies\""
      comparison      = "COMPARISON_GT"
      threshold_value = 800
      duration        = "0s"

      aggregations {
        alignment_period     = "300s"
        per_series_aligner   = "ALIGN_DELTA"
        cross_series_reducer = "REDUCE_PERCENTILE_95"
      }

      trigger {
        count = 1
      }
    }
  }

  conditions {
    display_name = "${var.ui_service_name} p95 latency > 800ms (1h window)"

    condition_threshold {
      filter          = "resource.type = \"cloud_run_revision\" AND resource.labels.service_name = \"${var.ui_service_name}\" AND metric.type = \"run.googleapis.com/request_latencies\""
      comparison      = "COMPARISON_GT"
      threshold_value = 800
      duration        = "0s"

      aggregations {
        alignment_period     = "3600s"
        per_series_aligner   = "ALIGN_DELTA"
        cross_series_reducer = "REDUCE_PERCENTILE_95"
      }

      trigger {
        count = 1
      }
    }
  }

  alert_strategy {
    auto_close = "3600s"
  }
}

# ============================================================================
# ALERT POLICY 3: SYNTHETIC VOICE CANARY FAILURES & LATENCY BREACHES
# Covers custom.googleapis.com/ferni/voice_canary/{pass,turn1_g2g_ms,barge_in_ms}
# ============================================================================

resource "google_monitoring_alert_policy" "voice_canary_failure" {
  project               = var.project_id
  display_name          = "Ferni Synthetic Voice Canary Failure"
  combiner              = "OR"
  enabled               = var.alerts_enabled
  notification_channels = var.notification_channels
  user_labels           = merge(local.common_labels, { slo = "synthetic_canary_health", severity = "page" })

  documentation {
    mime_type = "text/markdown"
    content   = <<-EOT
      **Synthetic Voice Canary Breach:** 24/7 synthetic real-audio LiveKit canary failed or breached blocking latency targets (`turn1_g2g_ms > 2200ms` or `barge_in_ms > 500ms`).

      - [Voice Waterfall & SLO Dashboard](${local.dashboard_url})
      - [Cloud Trace Explorer](${local.trace_url})
      - [Cloud Logging](${local.logs_url})
    EOT
  }

  conditions {
    display_name = "Synthetic voice canary pass rate < 1.0"

    condition_threshold {
      filter          = "resource.type = \"global\" AND metric.type = \"custom.googleapis.com/ferni/voice_canary/pass\""
      comparison      = "COMPARISON_LT"
      threshold_value = 1.0
      duration        = "60s"

      aggregations {
        alignment_period     = "300s"
        per_series_aligner   = "ALIGN_MIN"
        cross_series_reducer = "REDUCE_MIN"
      }

      trigger {
        count = 1
      }
    }
  }

  conditions {
    display_name = "Synthetic voice canary turn1 G2G latency > 2200ms"

    condition_threshold {
      filter          = "resource.type = \"global\" AND metric.type = \"custom.googleapis.com/ferni/voice_canary/turn1_g2g_ms\""
      comparison      = "COMPARISON_GT"
      threshold_value = 2200
      duration        = "0s"

      aggregations {
        alignment_period     = "300s"
        per_series_aligner   = "ALIGN_MAX"
        cross_series_reducer = "REDUCE_MAX"
      }

      trigger {
        count = 1
      }
    }
  }

  conditions {
    display_name = "Synthetic voice canary barge-in stop latency > 500ms"

    condition_threshold {
      filter          = "resource.type = \"global\" AND metric.type = \"custom.googleapis.com/ferni/voice_canary/barge_in_ms\""
      comparison      = "COMPARISON_GT"
      threshold_value = 500
      duration        = "0s"

      aggregations {
        alignment_period     = "300s"
        per_series_aligner   = "ALIGN_MAX"
        cross_series_reducer = "REDUCE_MAX"
      }

      trigger {
        count = 1
      }
    }
  }

  alert_strategy {
    auto_close = "1800s"
  }
}

# ============================================================================
# ALERT POLICY 4: opsAlert() LOG-BASED METRIC ESCALATION
# ============================================================================

resource "google_monitoring_alert_policy" "ops_alert_log_metric" {
  project               = var.project_id
  display_name          = "Ferni opsAlert Structured Escalation"
  combiner              = "OR"
  enabled               = var.alerts_enabled
  notification_channels = var.notification_channels
  user_labels           = merge(local.common_labels, { component = "ops-alert", severity = "page" })

  documentation {
    mime_type = "text/markdown"
    content   = <<-EOT
      **Ferni opsAlert Escalation:** A structured `opsAlert` error log (including SLO burn breaches or `data_unavailable` fail-loud alerts) was emitted.

      - [Cloud Logging](${local.logs_url})
      - [Voice Waterfall & SLO Dashboard](${local.dashboard_url})
    EOT
  }

  conditions {
    display_name = "opsAlert log metric count >= 1 (5m)"

    condition_threshold {
      filter          = "metric.type = \"logging.googleapis.com/user/${google_logging_metric.ferni_ops_alert.name}\""
      comparison      = "COMPARISON_GT"
      threshold_value = 0
      duration        = "0s"

      aggregations {
        alignment_period     = "300s"
        per_series_aligner   = "ALIGN_SUM"
        cross_series_reducer = "REDUCE_SUM"
        group_by_fields      = ["metric.label.alert_key"]
      }

      trigger {
        count = 1
      }
    }
  }

  alert_strategy {
    auto_close = "1800s"
  }
}

# ============================================================================
# CLOUD MONITORING DASHBOARD: VOICE WATERFALL & 6-SLI ERROR BUDGETS
# ============================================================================

resource "google_monitoring_dashboard" "voice_waterfall" {
  project        = var.project_id
  dashboard_json = file("${path.module}/voice-waterfall-dashboard.json")
}

# ============================================================================
# OUTPUTS
# ============================================================================

output "ops_alert_metric_id" {
  description = "Log-based metric name for structured opsAlert events"
  value       = google_logging_metric.ferni_ops_alert.name
}

output "ui_api_5xx_fast_burn_policy" {
  description = "Cloud Monitoring alert policy ID for john-bogle-ui 5xx fast burn"
  value       = google_monitoring_alert_policy.ui_api_5xx_fast_burn.name
}

output "ui_api_p95_latency_burn_policy" {
  description = "Cloud Monitoring alert policy ID for john-bogle-ui p95 latency burn"
  value       = google_monitoring_alert_policy.ui_api_p95_latency_burn.name
}

output "voice_canary_failure_policy" {
  description = "Cloud Monitoring alert policy ID for synthetic voice canary breaches"
  value       = google_monitoring_alert_policy.voice_canary_failure.name
}

output "ops_alert_policy" {
  description = "Cloud Monitoring alert policy ID for opsAlert structured logs"
  value       = google_monitoring_alert_policy.ops_alert_log_metric.name
}

output "voice_waterfall_dashboard_id" {
  description = "Cloud Monitoring dashboard resource ID for the voice waterfall and SLO error budgets"
  value       = google_monitoring_dashboard.voice_waterfall.id
}
