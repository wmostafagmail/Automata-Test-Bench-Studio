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
  }
];

export function getToolById(toolId: string) {
  return toolCatalog.find((tool) => tool.id === toolId);
}
