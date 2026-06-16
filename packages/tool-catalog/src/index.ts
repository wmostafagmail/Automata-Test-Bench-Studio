import { TestRunnerMetadata } from "@qa-suite/core";

export const toolCatalog: TestRunnerMetadata[] = [
  {
    id: "playwright-web",
    label: "Playwright Web",
    category: "Web Application",
    status: "available",
    description:
      "Cross-browser web test automation with a unified API and strong isolation for Phase 1 execution.",
    strengths: [
      "Superb multi-browser automation with Chromium, Firefox, and WebKit support.",
      "Fast parallel isolation and strong session-state handling for auth-heavy flows.",
      "Unified language API that keeps the plugin contract simple."
    ],
    limitations: [
      "Requires explicit identity and session persistence setup for complex auth flows.",
      "Not a specialized security fuzzer out of the box.",
      "WebKit coverage is useful, but it can miss quirks seen only on real iOS Safari."
    ],
    defaultCommand: "npx playwright test",
    docsUrl: "https://github.com/microsoft/playwright"
  },
  {
    id: "bruno-api",
    label: "Bruno",
    category: "Auth & Security",
    status: "coming-soon",
    description: "Plain-text API workflow runner for token, session, and sequence validation.",
    strengths: [
      "Git-friendly request collections with strong token mutation scripting.",
      "Good fit for auth lifecycle and session audit scenarios."
    ],
    limitations: [
      "Not designed as a security fuzzer.",
      "Best suited to functional API validation rather than attack simulation."
    ],
    docsUrl: "https://github.com/usebruno/bruno"
  },
  {
    id: "k6-load",
    label: "k6",
    category: "Backend (API)",
    status: "coming-soon",
    description: "High-concurrency load and spike testing for API and service workloads.",
    strengths: [
      "Lean Go-based runtime for strong local concurrency testing.",
      "Great fit for sustained and burst API traffic validation."
    ],
    limitations: [
      "Does not validate browser rendering or frontend layout behavior.",
      "Local throughput depends heavily on available hardware threads."
    ],
    docsUrl: "https://github.com/grafana/k6"
  },
  {
    id: "mailpit-mfa",
    label: "Mailpit",
    category: "Auth & Security",
    status: "coming-soon",
    description: "SMTP trap and JSON API for validating email-driven MFA and OTP flows.",
    strengths: [
      "Simple local email capture for automation.",
      "Convenient API assertions around verification codes and mail content."
    ],
    limitations: [
      "Does not cover physical SMS delivery channels.",
      "Often needs external services for full multi-channel verification."
    ],
    docsUrl: "https://github.com/axllent/mailpit"
  },
  {
    id: "loki-visual",
    label: "Loki",
    category: "Web Application",
    status: "coming-soon",
    description: "Visual regression testing for responsive UI and component presentation drift.",
    strengths: [
      "Fast screenshot comparison workflows.",
      "Useful for CSS shift detection in component libraries."
    ],
    limitations: [
      "Prone to environment-specific rendering noise.",
      "Can be flaky across OS, font, and anti-aliasing differences."
    ],
    docsUrl: "https://github.com/irohitb/loki"
  },
  {
    id: "axe-accessibility",
    label: "axe-core",
    category: "Web Application",
    status: "coming-soon",
    description: "Automated accessibility rule engine for WCAG-focused checks.",
    strengths: [
      "Industry-standard automated accessibility scanning.",
      "Easy to integrate into pipelines and browser workflows."
    ],
    limitations: [
      "Catches only part of practical accessibility issues.",
      "Still needs manual review and assistive technology testing."
    ],
    docsUrl: "https://github.com/dequelabs/axe-core"
  },
  {
    id: "owasp-zap",
    label: "OWASP ZAP",
    category: "Security Testing",
    status: "coming-soon",
    description: "Automated vulnerability scanning with spidering and active/passive security checks.",
    strengths: [
      "Industry-standard scanner for common web vulnerabilities.",
      "Strong active and passive scanning coverage."
    ],
    limitations: [
      "Prone to false positives that need human review.",
      "Complex MFA flows often need custom scripting before scans are useful."
    ],
    docsUrl: "https://github.com/zaproxy/zaproxy"
  },
  {
    id: "appium-mobile",
    label: "Appium",
    category: "Mobile App",
    status: "coming-soon",
    description: "Cross-platform mobile UI automation for iOS and Android devices.",
    strengths: [
      "Strong real-device and simulator automation coverage.",
      "W3C WebDriver model aligns well with a plugin architecture."
    ],
    limitations: [
      "Heavy environment setup and slower execution cycles.",
      "Locator fragility rises quickly without stable native test IDs."
    ],
    docsUrl: "https://github.com/appium/appium"
  },
  {
    id: "maestro-mobile",
    label: "Maestro",
    category: "Mobile App",
    status: "coming-soon",
    description: "YAML-driven mobile flow runner for state changes and device interruptions.",
    strengths: [
      "Simple declarative mobile flows.",
      "Useful for hardware and network state scenario control."
    ],
    limitations: [
      "Mobile-only tool with no web support.",
      "iOS hardware workflows often depend on extra bridge setup."
    ],
    docsUrl: "https://github.com/mobile-dev-inc/maestro"
  },
  {
    id: "mobsf-mobile-security",
    label: "MobSF",
    category: "Mobile App",
    status: "coming-soon",
    description: "Static and dynamic mobile binary analysis for storage and package security checks.",
    strengths: [
      "Good binary-level audit coverage for APK and IPA packages.",
      "Finds hardcoded secrets and insecure storage patterns."
    ],
    limitations: [
      "Dynamic scans need rigid emulator or rooted device setups.",
      "Focused on binary security rather than UX automation."
    ],
    docsUrl: "https://github.com/MobSF/Mobile-SecurityFramework-MobSF"
  },
  {
    id: "newman-api",
    label: "Postman / Newman",
    category: "Backend (API)",
    status: "coming-soon",
    description: "CLI execution of Postman collections for API functional integration checks.",
    strengths: [
      "Strong collection-based API contract and environment validation.",
      "Well suited to chained API test flows and response assertions."
    ],
    limitations: [
      "Postman cloud workflows can add pricing and sync friction.",
      "Local variable parsing can become complex in scripted environments."
    ],
    docsUrl: "https://github.com/postmanlabs/newman"
  },
  {
    id: "restler-fuzzing",
    label: "RESTler",
    category: "Backend (API)",
    status: "coming-soon",
    description: "Stateful API fuzzing from OpenAPI specifications.",
    strengths: [
      "Generates realistic stateful API abuse workflows.",
      "Good fit for deeper schema-driven API robustness testing."
    ],
    limitations: [
      "Depends heavily on comprehensive, accurate OpenAPI schemas.",
      "Specification quality strongly limits execution value."
    ],
    docsUrl: "https://github.com/microsoft/restler"
  },
  {
    id: "pgtap-db",
    label: "pgTAP",
    category: "Database (DB)",
    status: "coming-soon",
    description: "In-database assertion framework for schema and database logic validation.",
    strengths: [
      "Runs checks inside the database engine for fast feedback.",
      "Strong fit for schema and constraint regression coverage."
    ],
    limitations: [
      "Tied closely to database dialect specifics.",
      "Portability across engines is limited."
    ],
    docsUrl: "https://github.com/theory/pgtap"
  },
  {
    id: "locust-load",
    label: "Locust",
    category: "Load & Performance",
    status: "coming-soon",
    description: "Python-driven load testing for concurrency, endurance, and stateful backend stress.",
    strengths: [
      "Flexible scripted concurrency scenarios.",
      "Useful for long-running and distributed load patterns."
    ],
    limitations: [
      "Higher resource usage per virtual user than leaner native runners.",
      "Needs external hooks for precise database deadlock insight."
    ],
    docsUrl: "https://github.com/locustio/locust"
  },
  {
    id: "sysbench-db",
    label: "sysbench",
    category: "Load & Performance",
    status: "coming-soon",
    description: "Low-level database and system benchmarking for OLTP stress scenarios.",
    strengths: [
      "Strong raw database benchmark coverage.",
      "Isolates system and engine metrics cleanly."
    ],
    limitations: [
      "Not an API-aware request mapping tool.",
      "Focused on infrastructure benchmarking rather than app workflow validation."
    ],
    docsUrl: "https://github.com/akopytov/sysbench"
  },
  {
    id: "trivy-supply-chain",
    label: "Trivy",
    category: "Security Testing",
    status: "coming-soon",
    description: "Dependency, container, and misconfiguration scanning for supply-chain security.",
    strengths: [
      "Fast scanning across images, packages, and config surfaces.",
      "Strong fit for known-CVE dependency hygiene."
    ],
    limitations: [
      "Focused on known CVEs and misconfigurations only.",
      "Does not reason about logical runtime application bugs."
    ],
    docsUrl: "https://github.com/aquasecurity/trivy"
  }
];

export function getToolById(toolId: string) {
  return toolCatalog.find((tool) => tool.id === toolId);
}
