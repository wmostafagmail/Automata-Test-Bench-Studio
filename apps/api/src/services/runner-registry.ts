import { BaseTestRunner } from "@qa-suite/core";

export class RunnerRegistry {
  private readonly runners = new Map<string, BaseTestRunner>();

  register(runner: BaseTestRunner) {
    this.runners.set(runner.getMetadata().id, runner);
  }

  get(toolId: string) {
    return this.runners.get(toolId);
  }
}

