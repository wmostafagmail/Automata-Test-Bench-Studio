import { spawn } from "node:child_process";
import {
  CommandExecutionOptions,
  CommandExecutionResult
} from "@qa-suite/core";

export class ExecutionService {
  async execute(
    command: string,
    args: string[],
    options: CommandExecutionOptions
  ): Promise<CommandExecutionResult> {
    return new Promise((resolve, reject) => {
      let rawLogs = "";
      const child = spawn(command, args, {
        cwd: options.cwd,
        env: {
          ...process.env,
          ...options.env
        }
      });

      child.stdout.on("data", (chunk) => {
        const text = chunk.toString();
        rawLogs += text;
        options.onStdout(text);
      });

      child.stderr.on("data", (chunk) => {
        const text = chunk.toString();
        rawLogs += text;
        options.onStderr(text);
      });

      child.on("error", reject);
      child.on("close", (exitCode) => {
        resolve({ exitCode, rawLogs });
      });
    });
  }
}

