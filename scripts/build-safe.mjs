import os from "os";
import { execSync } from "child_process";

const totalMemGB = os.totalmem() / (1024 ** 3);
const isLowRam = totalMemGB <= 5.0;

const env = { ...process.env };
if (isLowRam) {
  const existingOpts = env.NODE_OPTIONS || "";
  if (!existingOpts.includes("--max-old-space-size")) {
    env.NODE_OPTIONS = `${existingOpts} --max-old-space-size=900`.trim();
  }
  env.ELECTROSTOCK_LOW_RAM = "1";
  console.log(`[build-safe] Applying NODE_OPTIONS="${env.NODE_OPTIONS}" and ELECTROSTOCK_LOW_RAM=1`);
}

execSync("npx vite build", { stdio: "inherit", env });
execSync(
  `npx esbuild server.ts --bundle --platform=node --format=cjs --packages=external ${
    isLowRam ? "" : "--sourcemap "
  }--outfile=dist/server.cjs`,
  { stdio: "inherit", env }
);
