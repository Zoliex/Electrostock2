import AdmZip from "adm-zip";
import * as archiverPkg from "archiver";
import crypto from "crypto";
import fs from "fs";
import os from "os";
import path from "path";

const archiver: (format: "zip" | "tar", options?: any) => any =
  (archiverPkg as any).default || archiverPkg;

export interface BackupCounts {
  boxes: number;
  components_types: number;
  components_packages: number;
  components: number;
  components_files: number;
  components_files_1: number;
  files: number;
}

export interface BackupImportResult {
  success: boolean;
  mode: "replace" | "merge";
  counts: BackupCounts;
  warnings: string[];
}

export interface ExportJobStatus {
  jobId: string;
  status: "running" | "done" | "error";
  phase: "fetching_db" | "downloading_files" | "finalizing" | "done" | "error";
  message: string;
  processedFiles: number;
  totalFiles: number;
  percent: number;
  bytes: number;
  counts?: BackupCounts;
  error?: string;
}

export interface ImportJobStatus {
  jobId: string;
  status: "running" | "done" | "error";
  phase:
    | "clearing"
    | "restoring_metadata"
    | "uploading_files"
    | "restoring_components"
    | "restoring_relations"
    | "done"
    | "error";
  message: string;
  processedFiles: number;
  totalFiles: number;
  percent: number;
  mode: "replace" | "merge";
  counts?: BackupCounts;
  warnings?: string[];
  error?: string;
}

interface InternalExportJob extends ExportJobStatus {
  filePath: string;
  filename: string;
  createdAt: number;
  cleanupTimer?: NodeJS.Timeout;
}

interface InternalImportJob extends ImportJobStatus {
  createdAt: number;
  cleanupTimer?: NodeJS.Timeout;
}

interface BackupFileEntry {
  id: string;
  filename: string;
  title?: string;
  type?: string;
  zipPath: string;
}

const JOB_TTL_MS = 15 * 60 * 1000;
const EXPORT_CONCURRENCY = 6;
const IMPORT_UPLOAD_CONCURRENCY = 4;

const ALREADY_COMPRESSED_EXTS = new Set([
  ".jpg",
  ".jpeg",
  ".png",
  ".webp",
  ".gif",
  ".pdf",
  ".zip",
  ".gz",
  ".mp4",
  ".mp3",
  ".woff2",
]);

const ALREADY_COMPRESSED_MIMES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "application/pdf",
  "application/zip",
]);

const exportJobs = new Map<string, InternalExportJob>();
const importJobs = new Map<string, InternalImportJob>();

function shouldStoreUncompressed(filename: string, mimeType?: string): boolean {
  const ext = path.extname(filename || "").toLowerCase();
  if (ALREADY_COMPRESSED_EXTS.has(ext)) return true;
  const cleanMime = (mimeType || "").split(";")[0].trim().toLowerCase();
  return ALREADY_COMPRESSED_MIMES.has(cleanMime);
}

function sanitizeFilename(name: string): string {
  const base = path.basename(name || "file.bin").replace(/[^a-zA-Z0-9._-]/g, "_");
  return base || "file.bin";
}

function extractId(val: any): string | number | null {
  if (val === null || val === undefined || val === "") return null;
  if (typeof val === "object") {
    return val.id ?? null;
  }
  return val;
}

async function runWithConcurrency<T>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<void>
): Promise<void> {
  if (items.length === 0) return;
  let nextIndex = 0;
  const workerCount = Math.min(Math.max(1, concurrency), items.length);
  const runners = Array.from({ length: workerCount }, async () => {
    while (true) {
      const idx = nextIndex++;
      if (idx >= items.length) break;
      await worker(items[idx], idx);
    }
  });
  await Promise.all(runners);
}

function scheduleExportCleanup(job: InternalExportJob) {
  if (job.cleanupTimer) clearTimeout(job.cleanupTimer);
  job.cleanupTimer = setTimeout(() => {
    cleanupExportJob(job.jobId);
  }, JOB_TTL_MS);
  job.cleanupTimer.unref?.();
}

function scheduleImportCleanup(job: InternalImportJob) {
  if (job.cleanupTimer) clearTimeout(job.cleanupTimer);
  job.cleanupTimer = setTimeout(() => {
    importJobs.delete(job.jobId);
  }, JOB_TTL_MS);
  job.cleanupTimer.unref?.();
}

export function getExportJobStatus(jobId: string): ExportJobStatus | null {
  const job = exportJobs.get(jobId);
  if (!job) return null;
  return {
    jobId: job.jobId,
    status: job.status,
    phase: job.phase,
    message: job.message,
    processedFiles: job.processedFiles,
    totalFiles: job.totalFiles,
    percent: job.percent,
    bytes: job.bytes,
    counts: job.counts,
    error: job.error,
  };
}

export function getExportJobDownloadInfo(
  jobId: string
): { filePath: string; filename: string; bytes: number } | null {
  const job = exportJobs.get(jobId);
  if (!job || job.status !== "done") return null;
  if (!fs.existsSync(job.filePath)) return null;
  const stat = fs.statSync(job.filePath);
  return { filePath: job.filePath, filename: job.filename, bytes: stat.size };
}

export function cleanupExportJob(jobId: string): void {
  const job = exportJobs.get(jobId);
  if (!job) return;
  if (job.cleanupTimer) clearTimeout(job.cleanupTimer);
  exportJobs.delete(jobId);
  try {
    if (fs.existsSync(job.filePath)) {
      fs.unlinkSync(job.filePath);
    }
  } catch {
    // ignore unlink errors
  }
}

export function cleanupAllExportJobs(): void {
  for (const jobId of Array.from(exportJobs.keys())) {
    cleanupExportJob(jobId);
  }
  for (const job of importJobs.values()) {
    if (job.cleanupTimer) clearTimeout(job.cleanupTimer);
  }
  importJobs.clear();
}

export function getImportJobStatus(jobId: string): ImportJobStatus | null {
  const job = importJobs.get(jobId);
  if (!job) return null;
  return {
    jobId: job.jobId,
    status: job.status,
    phase: job.phase,
    message: job.message,
    processedFiles: job.processedFiles,
    totalFiles: job.totalFiles,
    percent: job.percent,
    mode: job.mode,
    counts: job.counts,
    warnings: job.warnings,
    error: job.error,
  };
}

async function directusFetchJson(
  baseUrl: string,
  token: string,
  endpoint: string,
  init: RequestInit = {}
): Promise<any> {
  const url = `${baseUrl.replace(/\/+$/, "")}${endpoint}`;
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    ...(init.headers as Record<string, string> | undefined),
  };
  if (init.body && typeof init.body === "string" && !headers["Content-Type"]) {
    headers["Content-Type"] = "application/json";
  }

  const res = await fetch(url, { ...init, headers });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(
      `Directus ${init.method || "GET"} ${endpoint} failed (${res.status}): ${text.slice(0, 200)}`
    );
  }
  if (res.status === 204) return null;
  const text = await res.text();
  if (!text) return null;
  return JSON.parse(text);
}

async function fetchCollection(baseUrl: string, token: string, collection: string): Promise<any[]> {
  try {
    const json = await directusFetchJson(baseUrl, token, `/items/${collection}?limit=-1`);
    return Array.isArray(json?.data) ? json.data : [];
  } catch (err: any) {
    console.warn(`[Backup] Could not fetch collection ${collection}:`, err.message);
    return [];
  }
}

async function clearCollection(
  baseUrl: string,
  token: string,
  collection: string,
  warnings: string[]
): Promise<void> {
  const items = await fetchCollection(baseUrl, token, collection);
  if (items.length === 0) return;

  const ids = items.map((item) => item.id).filter((id) => id !== undefined && id !== null);
  if (ids.length === 0) return;

  try {
    await directusFetchJson(baseUrl, token, `/items/${collection}`, {
      method: "DELETE",
      body: JSON.stringify(ids),
    });
    return;
  } catch {
    for (const id of ids) {
      try {
        await directusFetchJson(
          baseUrl,
          token,
          `/items/${collection}/${encodeURIComponent(String(id))}`,
          { method: "DELETE" }
        );
      } catch (err: any) {
        warnings.push(`Failed to delete ${collection}/${id}: ${err.message}`);
      }
    }
  }
}

async function runExportToFile(
  filePath: string,
  directusBaseUrl: string,
  directusToken: string,
  settings: Record<string, any>,
  onProgress?: (update: Partial<ExportJobStatus>) => void
): Promise<{ counts: BackupCounts; bytes: number }> {
  const baseUrl = directusBaseUrl.replace(/\/+$/, "");

  onProgress?.({
    phase: "fetching_db",
    message: "Fetching database tables from Directus...",
    percent: 2,
  });

  const [
    boxes,
    components_types,
    components_packages,
    components,
    components_files,
    components_files_1,
    filesRes,
  ] = await Promise.all([
    fetchCollection(baseUrl, directusToken, "boxes"),
    fetchCollection(baseUrl, directusToken, "components_types"),
    fetchCollection(baseUrl, directusToken, "components_packages"),
    fetchCollection(baseUrl, directusToken, "components"),
    fetchCollection(baseUrl, directusToken, "components_files"),
    fetchCollection(baseUrl, directusToken, "components_files_1"),
    directusFetchJson(baseUrl, directusToken, "/files?limit=-1").catch(() => ({ data: [] })),
  ]);

  const filesMeta: any[] = Array.isArray(filesRes?.data) ? filesRes.data : [];
  const fileMetaById = new Map<string, any>();
  for (const f of filesMeta) {
    if (f?.id) fileMetaById.set(String(f.id), f);
  }

  // Collect all referenced file IDs (even if /files listing omitted any)
  const fileIdsSet = new Set<string>(fileMetaById.keys());
  for (const c of components) {
    const mainImg = extractId(c.main_image);
    const datasheet = extractId(c.datasheet);
    if (mainImg) fileIdsSet.add(String(mainImg));
    if (datasheet) fileIdsSet.add(String(datasheet));
  }
  for (const rel of [...components_files, ...components_files_1]) {
    const fid = extractId(rel.directus_files_id);
    if (fid) fileIdsSet.add(String(fid));
  }

  const fileIds = Array.from(fileIdsSet);
  const totalFiles = fileIds.length;
  let processedFiles = 0;

  onProgress?.({
    phase: "downloading_files",
    message:
      totalFiles > 0
        ? `Downloading & archiving files (0/${totalFiles})...`
        : "Preparing archive...",
    processedFiles: 0,
    totalFiles,
    percent: 5,
  });

  const output = fs.createWriteStream(filePath);
  const archive = archiver("zip", { zlib: { level: 1 } });

  let bytesSoFar = 0;
  output.on("data", () => {});
  archive.on("progress", (prog: any) => {
    bytesSoFar = prog?.fs?.processedBytes || 0;
    onProgress?.({ bytes: bytesSoFar });
  });

  const streamDone = new Promise<number>((resolve, reject) => {
    output.on("close", () => resolve(archive.pointer()));
    output.on("error", reject);
    archive.on("error", reject);
  });

  archive.pipe(output);

  const fileEntries: BackupFileEntry[] = [];

  await runWithConcurrency(fileIds, EXPORT_CONCURRENCY, async (fileId) => {
    const meta = fileMetaById.get(fileId);
    const rawName = meta?.filename_download || meta?.filename || meta?.title || `${fileId}.bin`;
    const safeName = sanitizeFilename(rawName);
    const zipPath = `files/${fileId}/${safeName}`;

    try {
      const assetUrl = `${baseUrl}/assets/${encodeURIComponent(fileId)}`;
      const res = await fetch(assetUrl, {
        headers: { Authorization: `Bearer ${directusToken}` },
      });
      if (!res.ok) {
        console.warn(`[Backup] Skipping asset ${fileId}: HTTP ${res.status}`);
      } else {
        const mimeType =
          meta?.type || meta?.mimeType || res.headers.get("content-type") || "application/octet-stream";
        const arrayBuf = await res.arrayBuffer();
        const buf = Buffer.from(arrayBuf);
        const store = shouldStoreUncompressed(safeName, mimeType);
        archive.append(buf, { name: zipPath, store });

        fileEntries.push({
          id: fileId,
          filename: rawName,
          title: meta?.title || rawName,
          type: mimeType,
          zipPath,
        });
      }
    } catch (err: any) {
      console.warn(`[Backup] Failed to download asset ${fileId}:`, err.message);
    } finally {
      processedFiles++;
      const percent = totalFiles > 0 ? Math.min(90, Math.round(5 + (processedFiles / totalFiles) * 85)) : 90;
      onProgress?.({
        phase: "downloading_files",
        message: `Downloading & archiving files (${processedFiles}/${totalFiles})...`,
        processedFiles,
        totalFiles,
        percent,
      });
    }
  });

  onProgress?.({
    phase: "finalizing",
    message: "Finalizing ZIP archive...",
    processedFiles,
    totalFiles,
    percent: 92,
  });

  const databasePayload = {
    boxes,
    components_types,
    components_packages,
    components,
    components_files,
    components_files_1,
    files: filesMeta,
    fileEntries,
  };

  const counts: BackupCounts = {
    boxes: boxes.length,
    components_types: components_types.length,
    components_packages: components_packages.length,
    components: components.length,
    components_files: components_files.length,
    components_files_1: components_files_1.length,
    files: fileEntries.length,
  };

  const manifest = {
    version: 1,
    app: "ElectroStock",
    exportedAt: new Date().toISOString(),
    counts,
  };

  archive.append(JSON.stringify(manifest, null, 2), { name: "manifest.json" });
  archive.append(JSON.stringify(databasePayload, null, 2), { name: "database.json" });
  archive.append(JSON.stringify(settings, null, 2), { name: "settings.json" });

  await archive.finalize();
  const totalBytes = await streamDone;

  return { counts, bytes: totalBytes };
}

export function startExportBackupJob(
  directusBaseUrl: string,
  directusToken: string,
  settings: Record<string, any>
): string {
  const jobId = crypto.randomUUID();
  const dateStr = new Date().toISOString().slice(0, 10);
  const filePath = path.join(os.tmpdir(), `electrostock-backup-${jobId}.zip`);
  const filename = `electrostock-backup-${dateStr}.zip`;

  const job: InternalExportJob = {
    jobId,
    status: "running",
    phase: "fetching_db",
    message: "Starting backup export...",
    processedFiles: 0,
    totalFiles: 0,
    percent: 0,
    bytes: 0,
    filePath,
    filename,
    createdAt: Date.now(),
  };

  exportJobs.set(jobId, job);
  scheduleExportCleanup(job);

  (async () => {
    try {
      const { counts, bytes } = await runExportToFile(
        filePath,
        directusBaseUrl,
        directusToken,
        settings,
        (update) => {
          Object.assign(job, update);
        }
      );
      job.status = "done";
      job.phase = "done";
      job.percent = 100;
      job.bytes = bytes;
      job.counts = counts;
      job.message = `Backup ready (${counts.components} components, ${counts.files} files)`;
      scheduleExportCleanup(job);
      console.log(`[Backup] Export job ${jobId} complete (${bytes} bytes):`, counts);
    } catch (err: any) {
      job.status = "error";
      job.phase = "error";
      job.error = err?.message || "Failed to export backup";
      job.message = job.error;
      try {
        if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
      } catch {}
      scheduleExportCleanup(job);
      console.error(`[Backup] Export job ${jobId} failed:`, err);
    }
  })();

  return jobId;
}

export async function exportFullBackupZip(
  directusBaseUrl: string,
  directusToken: string,
  settings: Record<string, any>
): Promise<{ buffer: Buffer; counts: BackupCounts }> {
  const tempPath = path.join(os.tmpdir(), `electrostock-backup-sync-${crypto.randomUUID()}.zip`);
  try {
    const { counts } = await runExportToFile(tempPath, directusBaseUrl, directusToken, settings);
    const buffer = fs.readFileSync(tempPath);
    return { buffer, counts };
  } finally {
    try {
      if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
    } catch {}
  }
}

async function runImport(
  zipBuffer: Buffer,
  directusBaseUrl: string,
  directusToken: string,
  mode: "replace" | "merge",
  onRestoreSettings?: (importedSettings: Record<string, any>) => void,
  onProgress?: (update: Partial<ImportJobStatus>) => void
): Promise<BackupImportResult> {
  const baseUrl = directusBaseUrl.replace(/\/+$/, "");
  const zip = new AdmZip(zipBuffer);

  const dbEntry = zip.getEntry("database.json");
  if (!dbEntry) {
    throw new Error("Invalid backup archive: missing database.json");
  }

  const dbData = JSON.parse(dbEntry.getData().toString("utf-8"));
  const boxes: any[] = Array.isArray(dbData.boxes) ? dbData.boxes : [];
  const types: any[] = Array.isArray(dbData.components_types) ? dbData.components_types : [];
  const packages: any[] = Array.isArray(dbData.components_packages) ? dbData.components_packages : [];
  const components: any[] = Array.isArray(dbData.components) ? dbData.components : [];
  const compFiles: any[] = Array.isArray(dbData.components_files) ? dbData.components_files : [];
  const compFiles1: any[] = Array.isArray(dbData.components_files_1) ? dbData.components_files_1 : [];
  const fileEntries: BackupFileEntry[] = Array.isArray(dbData.fileEntries) ? dbData.fileEntries : [];

  const warnings: string[] = [];

  if (mode === "replace") {
    onProgress?.({
      phase: "clearing",
      message: "Clearing existing database records...",
      percent: 5,
    });
    await clearCollection(baseUrl, directusToken, "components_files", warnings);
    await clearCollection(baseUrl, directusToken, "components_files_1", warnings);
    await clearCollection(baseUrl, directusToken, "components", warnings);
    await clearCollection(baseUrl, directusToken, "components_types", warnings);
    await clearCollection(baseUrl, directusToken, "components_packages", warnings);
    await clearCollection(baseUrl, directusToken, "boxes", warnings);

    try {
      const existingFiles = await directusFetchJson(baseUrl, directusToken, "/files?limit=-1");
      const existingIds: string[] = (existingFiles?.data || []).map((f: any) => f.id).filter(Boolean);
      await runWithConcurrency(existingIds, IMPORT_UPLOAD_CONCURRENCY, async (fid) => {
        try {
          await directusFetchJson(baseUrl, directusToken, `/files/${encodeURIComponent(String(fid))}`, {
            method: "DELETE",
          });
        } catch {
          // Ignore file delete errors (some files might be system files)
        }
      });
    } catch {
      // Ignore if /files listing unavailable
    }
  }

  onProgress?.({
    phase: "restoring_metadata",
    message: "Restoring boxes, categories, and packages...",
    percent: 15,
  });

  const existingBoxes = mode === "merge" ? await fetchCollection(baseUrl, directusToken, "boxes") : [];
  const existingTypes = mode === "merge" ? await fetchCollection(baseUrl, directusToken, "components_types") : [];
  const existingPackages = mode === "merge" ? await fetchCollection(baseUrl, directusToken, "components_packages") : [];

  // 1. Restore boxes
  const boxIdMap = new Map<string, string>();
  let restoredBoxes = 0;
  for (const box of boxes) {
    const oldId = String(box.id || "");
    const existing = existingBoxes.find(
      (b) => String(b.id) === oldId || (box.unique_id && b.unique_id === box.unique_id)
    );
    if (existing) {
      boxIdMap.set(oldId, String(existing.id));
      continue;
    }

    try {
      const created = await directusFetchJson(baseUrl, directusToken, "/items/boxes", {
        method: "POST",
        body: JSON.stringify({
          id: box.id,
          name: box.name,
          description: box.description ?? "",
          unique_id: box.unique_id,
        }),
      });
      const newId = String(created?.data?.id ?? oldId);
      boxIdMap.set(oldId, newId);
      restoredBoxes++;
    } catch (err: any) {
      warnings.push(`Box "${box.name || oldId}": ${err.message}`);
    }
  }

  // 2. Restore components_types
  const typeIdMap = new Map<number, number>();
  let restoredTypes = 0;
  for (const t of types) {
    const oldId = Number(t.id);
    const existing = existingTypes.find(
      (et) =>
        String(et.name || "").toLowerCase() === String(t.name || "").toLowerCase() &&
        String(et.subcategory || "").toLowerCase() === String(t.subcategory || "").toLowerCase()
    );
    if (existing) {
      typeIdMap.set(oldId, Number(existing.id));
      continue;
    }

    try {
      const created = await directusFetchJson(baseUrl, directusToken, "/items/components_types", {
        method: "POST",
        body: JSON.stringify({
          name: t.name,
          subcategory: t.subcategory ?? "",
        }),
      });
      const newId = Number(created?.data?.id);
      if (Number.isFinite(newId)) {
        typeIdMap.set(oldId, newId);
        restoredTypes++;
      }
    } catch (err: any) {
      warnings.push(`Category "${t.name}": ${err.message}`);
    }
  }

  // 3. Restore components_packages
  const packageIdMap = new Map<number, number>();
  let restoredPackages = 0;
  for (const pkg of packages) {
    const oldId = Number(pkg.id);
    const existing = existingPackages.find(
      (ep) => String(ep.name || "").toLowerCase() === String(pkg.name || "").toLowerCase()
    );
    if (existing) {
      packageIdMap.set(oldId, Number(existing.id));
      continue;
    }

    try {
      const created = await directusFetchJson(baseUrl, directusToken, "/items/components_packages", {
        method: "POST",
        body: JSON.stringify({ name: pkg.name }),
      });
      const newId = Number(created?.data?.id);
      if (Number.isFinite(newId)) {
        packageIdMap.set(oldId, newId);
        restoredPackages++;
      }
    } catch (err: any) {
      warnings.push(`Package "${pkg.name}": ${err.message}`);
    }
  }

  // 4. Restore files concurrently
  const totalFiles = fileEntries.length;
  let processedFiles = 0;
  let restoredFiles = 0;
  const fileIdMap = new Map<string, string>();

  onProgress?.({
    phase: "uploading_files",
    message:
      totalFiles > 0
        ? `Uploading files & images (0/${totalFiles})...`
        : "No files to upload...",
    processedFiles: 0,
    totalFiles,
    percent: 25,
  });

  await runWithConcurrency(fileEntries, IMPORT_UPLOAD_CONCURRENCY, async (entry) => {
    const zipFile = zip.getEntry(entry.zipPath);
    if (!zipFile) {
      warnings.push(`Missing file binary in archive: ${entry.zipPath}`);
      processedFiles++;
      return;
    }

    try {
      const fileBuf = zipFile.getData();
      const formData = new FormData();
      if (entry.title) {
        formData.append("title", entry.title);
      }
      const blob = new Blob([new Uint8Array(fileBuf)], {
        type: entry.type || "application/octet-stream",
      });
      formData.append("file", blob, entry.filename || path.basename(entry.zipPath));

      const uploadRes = await fetch(`${baseUrl}/files`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${directusToken}`,
        },
        body: formData,
      });

      if (!uploadRes.ok) {
        const errTxt = await uploadRes.text().catch(() => "");
        throw new Error(`HTTP ${uploadRes.status}: ${errTxt.slice(0, 150)}`);
      }
      const uploadJson: any = await uploadRes.json();
      const newFileId = uploadJson?.data?.id;
      if (newFileId) {
        fileIdMap.set(String(entry.id), String(newFileId));
        restoredFiles++;
      }
    } catch (err: any) {
      warnings.push(`File "${entry.filename}": ${err.message}`);
    } finally {
      processedFiles++;
      const percent =
        totalFiles > 0 ? Math.min(75, Math.round(25 + (processedFiles / totalFiles) * 50)) : 75;
      onProgress?.({
        phase: "uploading_files",
        message: `Uploading files & images (${processedFiles}/${totalFiles})...`,
        processedFiles,
        totalFiles,
        percent,
      });
    }
  });

  // 5. Restore components
  onProgress?.({
    phase: "restoring_components",
    message: `Restoring ${components.length} components...`,
    percent: 78,
  });

  const componentIdMap = new Map<number, number>();
  let restoredComponents = 0;
  let processedComponents = 0;
  for (const comp of components) {
    const oldCompId = Number(comp.id);
    const oldLocId = extractId(comp.location);
    const oldTypeId = extractId(comp.type);
    const oldPkgId = extractId(comp.package);
    const oldMainImg = extractId(comp.main_image);
    const oldDatasheet = extractId(comp.datasheet);

    const payload: Record<string, any> = {
      name: comp.name,
      description: comp.description ?? "",
      quantity_available: Number(comp.quantity_available ?? 0),
      location: oldLocId ? (boxIdMap.get(String(oldLocId)) ?? String(oldLocId)) : null,
      package: oldPkgId !== null ? (packageIdMap.get(Number(oldPkgId)) ?? null) : null,
      type: oldTypeId !== null ? (typeIdMap.get(Number(oldTypeId)) ?? null) : null,
      main_image: oldMainImg ? (fileIdMap.get(String(oldMainImg)) ?? null) : null,
      datasheet: oldDatasheet ? (fileIdMap.get(String(oldDatasheet)) ?? null) : null,
      url: comp.url ?? null,
      keywords: comp.keywords ?? null,
      packet_reference: comp.packet_reference ?? null,
      barcode: comp.barcode ?? null,
      price: comp.price ?? null,
      value: comp.value ?? null,
      unit: comp.unit ?? null,
    };

    try {
      const created = await directusFetchJson(baseUrl, directusToken, "/items/components", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      const newCompId = Number(created?.data?.id);
      if (Number.isFinite(newCompId)) {
        componentIdMap.set(oldCompId, newCompId);
        restoredComponents++;
      }
    } catch (err: any) {
      warnings.push(`Component "${comp.name}": ${err.message}`);
    } finally {
      processedComponents++;
      if (components.length > 0 && processedComponents % 5 === 0) {
        onProgress?.({
          percent: Math.min(90, Math.round(78 + (processedComponents / components.length) * 12)),
          message: `Restoring components (${processedComponents}/${components.length})...`,
        });
      }
    }
  }

  // 6. Restore component file relations
  onProgress?.({
    phase: "restoring_relations",
    message: "Linking gallery images and attachments...",
    percent: 92,
  });

  let restoredCompFiles = 0;
  for (const rel of compFiles) {
    const newCompId = componentIdMap.get(Number(extractId(rel.components_id)));
    const newFileId = fileIdMap.get(String(extractId(rel.directus_files_id)));
    if (!newCompId || !newFileId) continue;

    try {
      await directusFetchJson(baseUrl, directusToken, "/items/components_files", {
        method: "POST",
        body: JSON.stringify({
          components_id: newCompId,
          directus_files_id: newFileId,
        }),
      });
      restoredCompFiles++;
    } catch (err: any) {
      warnings.push(`Image relation for component ${newCompId}: ${err.message}`);
    }
  }

  let restoredCompFiles1 = 0;
  for (const rel of compFiles1) {
    const newCompId = componentIdMap.get(Number(extractId(rel.components_id)));
    const newFileId = fileIdMap.get(String(extractId(rel.directus_files_id)));
    if (!newCompId || !newFileId) continue;

    try {
      await directusFetchJson(baseUrl, directusToken, "/items/components_files_1", {
        method: "POST",
        body: JSON.stringify({
          components_id: newCompId,
          directus_files_id: newFileId,
        }),
      });
      restoredCompFiles1++;
    } catch (err: any) {
      warnings.push(`Attachment relation for component ${newCompId}: ${err.message}`);
    }
  }

  // 7. Restore non-connection settings if present
  const settingsEntry = zip.getEntry("settings.json");
  if (settingsEntry && onRestoreSettings) {
    try {
      const parsed = JSON.parse(settingsEntry.getData().toString("utf-8"));
      if (parsed && typeof parsed === "object") {
        onRestoreSettings(parsed);
      }
    } catch {
      // Ignore malformed settings.json
    }
  }

  return {
    success: true,
    mode,
    counts: {
      boxes: restoredBoxes,
      components_types: restoredTypes,
      components_packages: restoredPackages,
      components: restoredComponents,
      components_files: restoredCompFiles,
      components_files_1: restoredCompFiles1,
      files: restoredFiles,
    },
    warnings,
  };
}

export function startImportBackupJob(
  zipBuffer: Buffer,
  directusBaseUrl: string,
  directusToken: string,
  mode: "replace" | "merge",
  onRestoreSettings?: (importedSettings: Record<string, any>) => void
): string {
  const jobId = crypto.randomUUID();
  const job: InternalImportJob = {
    jobId,
    status: "running",
    phase: mode === "replace" ? "clearing" : "restoring_metadata",
    message: "Preparing backup restore...",
    processedFiles: 0,
    totalFiles: 0,
    percent: 1,
    mode,
    createdAt: Date.now(),
  };

  importJobs.set(jobId, job);
  scheduleImportCleanup(job);

  (async () => {
    try {
      const result = await runImport(
        zipBuffer,
        directusBaseUrl,
        directusToken,
        mode,
        onRestoreSettings,
        (update) => {
          Object.assign(job, update);
        }
      );
      job.status = "done";
      job.phase = "done";
      job.percent = 100;
      job.counts = result.counts;
      job.warnings = result.warnings;
      job.message = `Restore complete (${result.counts.components} components, ${result.counts.files} files)`;
      scheduleImportCleanup(job);
      console.log(`[Backup] Import job ${jobId} complete:`, result.counts);
    } catch (err: any) {
      job.status = "error";
      job.phase = "error";
      job.error = err?.message || "Failed to import backup";
      job.message = job.error;
      scheduleImportCleanup(job);
      console.error(`[Backup] Import job ${jobId} failed:`, err);
    }
  })();

  return jobId;
}

export async function importFullBackupZip(
  zipBuffer: Buffer,
  directusBaseUrl: string,
  directusToken: string,
  mode: "replace" | "merge",
  onRestoreSettings?: (importedSettings: Record<string, any>) => void
): Promise<BackupImportResult> {
  return runImport(zipBuffer, directusBaseUrl, directusToken, mode, onRestoreSettings);
}
