# External HTTPS Load Balancer + Cloud Armor WAF in front of john-bogle-ui.
# Meant to pair with Cloud Run ingress = "INGRESS_TRAFFIC_INTERNAL_LOAD_BALANCER"
# so direct Cloud Run URLs cannot bypass Cloud Armor. This module does not set
# that ingress; it is applied by hand at the cutover (see the README).

resource "google_compute_security_policy" "ferni_waf" {
  project     = var.project_id
  name        = "ferni-${var.environment}-waf-policy"
  description = "Cloud Armor WAF and adaptive DDoS protection for Ferni UI/API"

  adaptive_protection_config {
    layer_7_ddos_defense_config {
      enable          = true
      rule_visibility = "STANDARD"
    }
  }

  rule {
    action      = "deny(403)"
    priority    = 500
    description = "Block SQL injection attacks"
    match {
      expr {
        expression = "evaluatePreconfiguredExpr('sqli-v33-stable')"
      }
    }
  }

  rule {
    action      = "deny(403)"
    priority    = 600
    description = "Block XSS attacks"
    match {
      expr {
        expression = "evaluatePreconfiguredExpr('xss-v33-stable')"
      }
    }
  }

  rule {
    action      = "deny(403)"
    priority    = 700
    description = "Block automated vulnerability scanners"
    match {
      expr {
        expression = "request.headers['user-agent'].matches('(?i).*(nmap|nikto|sqlmap|masscan|nuclei|dirbuster|gobuster|wfuzz|feroxbuster).*')"
      }
    }
  }

  # Cloud Armor applies the first matching rule by priority, and a throttle
  # allows a request under its limit outright. So both throttles come after
  # the deny rules, or conforming traffic never reaches them, and the token
  # limit comes before the global throttle so its stricter limit still applies.
  rule {
    action      = "throttle"
    priority    = 800
    description = "Stricter rate limit for token and billing endpoints (20 req/min)"
    match {
      expr {
        expression = "request.path.matches('/token.*') || request.path.matches('/api/subscription.*')"
      }
    }
    rate_limit_options {
      conform_action = "allow"
      exceed_action  = "deny(429)"
      enforce_on_key = "IP"
      rate_limit_threshold {
        count        = 20
        interval_sec = 60
      }
    }
  }

  rule {
    action      = "throttle"
    priority    = 1000
    description = "Global rate limit (100 req/min per IP)"
    match {
      versioned_expr = "SRC_IPS_V1"
      config {
        src_ip_ranges = ["*"]
      }
    }
    rate_limit_options {
      conform_action = "allow"
      exceed_action  = "deny(429)"
      enforce_on_key = "IP"
      rate_limit_threshold {
        count        = 100
        interval_sec = 60
      }
    }
  }

  rule {
    action      = "allow"
    priority    = 2147483647
    description = "Default allow rule"
    match {
      versioned_expr = "SRC_IPS_V1"
      config {
        src_ip_ranges = ["*"]
      }
    }
  }
}

resource "google_compute_region_network_endpoint_group" "ui_neg" {
  project               = var.project_id
  name                  = "ferni-${var.environment}-ui-neg"
  region                = var.region
  network_endpoint_type = "SERVERLESS"

  cloud_run {
    service = var.cloud_run_service_name
  }
}

resource "google_compute_backend_service" "ui_backend" {
  project               = var.project_id
  name                  = "ferni-${var.environment}-ui-backend"
  load_balancing_scheme = "EXTERNAL_MANAGED"
  protocol              = "HTTPS"
  security_policy       = google_compute_security_policy.ferni_waf.id

  backend {
    group = google_compute_region_network_endpoint_group.ui_neg.id
  }

  log_config {
    enable      = true
    sample_rate = 1.0
  }
}

resource "google_compute_url_map" "ui_https" {
  project         = var.project_id
  name            = "ferni-${var.environment}-https-map"
  default_service = google_compute_backend_service.ui_backend.id
}

resource "google_compute_managed_ssl_certificate" "ui_cert" {
  project = var.project_id
  name    = "ferni-${var.environment}-managed-cert"
  managed {
    domains = var.domains
  }
}

resource "google_compute_target_https_proxy" "ui_proxy" {
  project          = var.project_id
  name             = "ferni-${var.environment}-https-proxy"
  url_map          = google_compute_url_map.ui_https.id
  ssl_certificates = [google_compute_managed_ssl_certificate.ui_cert.id]
}

resource "google_compute_global_address" "ui_ip" {
  project = var.project_id
  name    = "ferni-${var.environment}-edge-ip"
}

resource "google_compute_global_forwarding_rule" "ui_https" {
  project               = var.project_id
  name                  = "ferni-${var.environment}-https-rule"
  ip_protocol           = "TCP"
  load_balancing_scheme = "EXTERNAL_MANAGED"
  port_range            = "443"
  target                = google_compute_target_https_proxy.ui_proxy.id
  ip_address            = google_compute_global_address.ui_ip.id
}

# HTTP -> HTTPS permanent redirect
resource "google_compute_url_map" "http_redirect" {
  project = var.project_id
  name    = "ferni-${var.environment}-http-redirect"
  default_url_redirect {
    https_redirect         = true
    redirect_response_code = "MOVED_PERMANENTLY_DEFAULT"
    strip_query            = false
  }
}

resource "google_compute_target_http_proxy" "http_proxy" {
  project = var.project_id
  name    = "ferni-${var.environment}-http-proxy"
  url_map = google_compute_url_map.http_redirect.id
}

resource "google_compute_global_forwarding_rule" "ui_http" {
  project               = var.project_id
  name                  = "ferni-${var.environment}-http-rule"
  ip_protocol           = "TCP"
  load_balancing_scheme = "EXTERNAL_MANAGED"
  port_range            = "80"
  target                = google_compute_target_http_proxy.http_proxy.id
  ip_address            = google_compute_global_address.ui_ip.id
}
