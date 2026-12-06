<div align="center">
  <img src="apps/vulseek/public/icon.svg" alt="Vulseek Logo" width="120" />
  <h1>Vulseek</h1>
  <p><strong>AI-Powered Multi-Stage Vulnerability Scanning & Self-Hostable Application Platform</strong></p>
</div>

Vulseek is a self-hostable platform that combines an AI-powered multi-stage vulnerability scanning pipeline (sandboxed LLM agents for repository profiling, attack-surface modeling, target discovery, adversarial critique, verification, and CVSS/EPSS triage) with application and database deployment management.

## ✨ Features

- **Multi-Stage AI Security Scanning**: Built-in `full`, `fast-scan`, `delta`, `research`, and `tob-goal` pipelines executed inside isolated Docker sandbox containers.
- **Visual Pipeline Workbench**: Draft, edit, validate, and publish declarative YAML v3 pipelines with per-stage model profiles and concurrency controls.
- **Automated Verification & Triage**: Independent critique/verification stages, candidate clustering deduplication, PoC validation, and CVSS/EPSS scoring.
- **Incremental & Auto-Delta Scans**: Poll repositories for new commits and automatically re-scan modified modules and functions.
- **Self-Hosted Deployment & Management**: Deploy applications and databases (PostgreSQL, Redis, MySQL, MongoDB, MariaDB) with Docker Compose, backups, real-time monitoring, and notifications.

## 🚀 Getting Started

### Server Deployment (Docker Compose)

```bash
cp deploy/.env.example deploy/.env
# Configure POSTGRES_PASSWORD, VULSEEK_RUNTIME_API_SECRET, and VULSEEK_RUNTIME_API_URL
docker compose -f deploy/docker-compose.yml up -d --build
```

See the [Server Deployment Guide](DEPLOY.md) for initial setup, firewall/URL requirements, and building the agent `scan-tools` image.

### Local Development

```bash
./dev.sh up
```

To set up a development environment from source, see the [Contributing Guide](CONTRIBUTING.md).

## 🤝 Contributing

Check out the [Contributing Guide](CONTRIBUTING.md) for more information.

## License

Vulseek is distributed under the terms described in [LICENSE](LICENSE). Upstream notices and third-party license files are retained where required.
