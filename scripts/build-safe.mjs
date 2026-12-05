import os from "os";
import { execSync } from "child_process";

const totalMemGB = os.totalmem() / (1024 ** 3);
const isLowRam = totalMemGB <= 5.0;

async function freeOllamaRamIfLow() {
  if (!isLowRam) return;
  const freeMB = Math.round(os.freemem() / (1024 * 1024));
  console.log(`[build-safe] Low-RAM host detected (${totalMemGB.toFixed(1)} GB total, ${freeMB} MB free).`);

  if (freeMB < 650) {
    try {
      const controller = new AbortController();
      const t = setTimeout(() => controller.abort(), 2000);
      const psRes = await fetch("http://127.0.0.1:11434/api/ps", { signal: controller.signal });
      clearTimeout(t);
      if (psRes.ok) {
        const data = await psRes.json();
        const models = Array.isArray(data?.models) ? data.models : [];
        for (const m of models) {
          const name = m?.name || m?.model;
          if (!name) continue;
          console.log(`[build-safe] Unloading Ollama model "${name}" to free RAM before Vite build...`);
          await fetch("http://127.0.0.1:11434/api/generate", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ model: name, keep_alive: 0 }),
          }).catch(() => {});
        }
      }
    } catch {
      // Ollama not running or unreachable
    }
  }
}

await freeOllamaRamIfLow();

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
