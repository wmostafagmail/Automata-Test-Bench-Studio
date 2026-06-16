import {
  HealingSuggestion,
  ProviderConfig,
  RunnerInputField,
  TestRunResult,
  TestRunnerMetadata
} from "@qa-suite/core";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4001";

export interface ToolWithInputs extends TestRunnerMetadata {
  requiredInputs: RunnerInputField[];
}

export interface WorkspaceState {
  workspacePath: string;
  recentWorkspaces: string[];
}

export interface RunDetails {
  request: {
    toolId: string;
    workspacePath: string;
    inputs: Record<string, string | undefined>;
  };
  result: TestRunResult | null;
  rawLogs: string;
  report: TestRunResult["report"] | null;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_URL}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {})
    },
    cache: "no-store"
  });

  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body.message ?? `Request failed: ${response.status}`);
  }

  return response.json() as Promise<T>;
}

export const api = {
  apiUrl: API_URL,
  getTools: () => request<ToolWithInputs[]>("/tools"),
  getWorkspace: () => request<WorkspaceState>("/workspace/current"),
  setWorkspace: (workspacePath: string) =>
    request<WorkspaceState>("/workspace/select", {
      method: "POST",
      body: JSON.stringify({ workspacePath })
    }),
  getSettings: () => request<ProviderConfig[]>("/settings/llm"),
  saveProvider: (provider: ProviderConfig, apiKey?: string) =>
    request<ProviderConfig[]>("/settings/llm", {
      method: "PUT",
      body: JSON.stringify({ provider, apiKey })
    }),
  startRun: (payload: {
    toolId: string;
    workspacePath: string;
    inputs: Record<string, string | undefined>;
  }) =>
    request<TestRunResult>("/runs", {
      method: "POST",
      body: JSON.stringify(payload)
    }),
  getRun: (runId: string) => request<RunDetails>(`/runs/${runId}`),
  generateHealing: (
    runId: string,
    provider: ProviderConfig,
    additionalInstructions?: string
  ) =>
    request<HealingSuggestion>(`/runs/${runId}/heal`, {
      method: "POST",
      body: JSON.stringify({ provider, additionalInstructions })
    }),
  applyHealing: (healingId: string, runId: string) =>
    request<{ changedFiles: string[] }>(`/healing/${healingId}/apply`, {
      method: "POST",
      body: JSON.stringify({ runId })
    }),
  rerun: (runId: string) =>
    request<TestRunResult>(`/runs/${runId}/rerun`, {
      method: "POST"
    })
};

