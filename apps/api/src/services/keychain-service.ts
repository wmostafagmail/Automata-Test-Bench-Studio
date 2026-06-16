import { execFile } from "node:child_process";

function executeSecurity(args: string[]) {
  return new Promise<string>((resolve, reject) => {
    execFile("/usr/bin/security", args, (error, stdout, stderr) => {
      if (error) {
        reject(new Error(stderr || error.message));
        return;
      }
      resolve(stdout.toString());
    });
  });
}

export class KeychainService {
  async setPassword(account: string, password: string) {
    try {
      await executeSecurity([
        "add-generic-password",
        "-a",
        account,
        "-s",
        "qa-test-bench-suite",
        "-w",
        password,
        "-U"
      ]);
    } catch (error) {
      throw new Error(
        `Could not store the API key in the macOS keychain: ${
          error instanceof Error ? error.message : "unknown error"
        }`
      );
    }
  }

  async getPassword(account: string) {
    try {
      return (
        await executeSecurity([
          "find-generic-password",
          "-a",
          account,
          "-s",
          "qa-test-bench-suite",
          "-w"
        ])
      ).trim();
    } catch {
      return "";
    }
  }
}
