import { loadProject } from "../config/load.ts";
import { exec } from "../exec.ts";
import { plan } from "../runner.ts";

/** Lists the tool behind each check and its version. Returns 2 when one is missing, as `check` would. */
export const doctor = async (cwd: string, config?: string): Promise<number> => {
  const project = loadProject(cwd, config);
  let isMissing = false;
  const lines: string[] = [`config: ${project.configPath ?? "none, so the packages were detected"}`];
  for (const { package: pkg, check, toolName, adapterCheck } of plan(project)) {
    const label = `${pkg.path}  ${check.padEnd(7)}`;
    if (!adapterCheck) {
      lines.push(`  ${label} ${toolName}`);
      continue;
    }
    const path = adapterCheck.tool.find(pkg.dir);
    if (path === undefined) {
      isMissing = true;
      lines.push(`! ${label} ${toolName} is not installed: ${adapterCheck.tool.install}`);
      continue;
    }
    const options = { cwd: pkg.dir, timeoutMs: 30_000 };
    const output = await exec(path, adapterCheck.tool.versionArgs, options).catch(() => undefined);
    const version = /\d+\.\d+[^\s]*/.exec(output?.stdout ?? "")?.[0] ?? "unknown version";
    lines.push(`✓ ${label} ${toolName} ${version}  ${path}`);
  }
  process.stdout.write(`${lines.join("\n")}\n`);
  return isMissing ? 2 : 0;
};
