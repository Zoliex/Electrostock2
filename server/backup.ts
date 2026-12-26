import AdmZip from "adm-zip";
import path from "path";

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

interface BackupFileEntry {
  id: string;
  filename: string;
  title?: string;
  type?: string;
  zipPath: string;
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
    throw new Error(`Directus ${init.method || "GET"} ${endpoint} failed (${res.status}): ${text.slice(0, 200)}`);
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

  // Try Directus batch delete first, fall back to item-by-item
  try {
    await directusFetchJson(baseUrl, token, `/items/${collection}`, {
      method: "DELETE",
      body: JSON.stringify(ids),
    });
    return;
  } catch {
    for (const id of ids) {
      try {
        await directusFetchJson(baseUrl, token, `/items/${collection}/${encodeURIComponent(String(id))}`, {
          method: "DELETE",
        });
      } catch (err: any) {
        warnings.push(`Failed to delete ${collection}/${id}: ${err.message}`);
      }
    }
  }
}

export async function exportFullBackupZip(
  directusBaseUrl: string,
  directusToken: string,
  settings: Record<string, any>
): Promise<{ buffer: Buffer; counts: BackupCounts }> {
  const baseUrl = directusBaseUrl.replace(/\/+$/, "");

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
  const fileIds = new Set<string>(fileMetaById.keys());
  for (const c of components) {
    const mainImg = extractId(c.main_image);
    const datasheet = extractId(c.datasheet);
    if (mainImg) fileIds.add(String(mainImg));
    if (datasheet) fileIds.add(String(datasheet));
  }
  for (const rel of [...components_files, ...components_files_1]) {
    const fid = extractId(rel.directus_files_id);
    if (fid) fileIds.add(String(fid));
  }

  const zip = new AdmZip();
  const fileEntries: BackupFileEntry[] = [];

  for (const fileId of fileIds) {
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
        continue;
      }
      const arrayBuf = await res.arrayBuffer();
      const buf = Buffer.from(arrayBuf);
      zip.addFile(zipPath, buf);

      fileEntries.push({
        id: fileId,
        filename: rawName,
        title: meta?.title || rawName,
        type: meta?.type || meta?.mimeType || res.headers.get("content-type") || "application/octet-stream",
        zipPath,
      });
    } catch (err: any) {
      console.warn(`[Backup] Failed to download asset ${fileId}:`, err.message);
    }
  }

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

  zip.addFile("manifest.json", Buffer.from(JSON.stringify(manifest, null, 2), "utf-8"));
  zip.addFile("database.json", Buffer.from(JSON.stringify(databasePayload, null, 2), "utf-8"));
  zip.addFile("settings.json", Buffer.from(JSON.stringify(settings, null, 2), "utf-8"));

  return { buffer: zip.toBuffer(), counts };
}

export async function importFullBackupZip(
  zipBuffer: Buffer,
  directusBaseUrl: string,
  directusToken: string,
  mode: "replace" | "merge",
  onRestoreSettings?: (importedSettings: Record<string, any>) => void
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
    await clearCollection(baseUrl, directusToken, "components_files", warnings);
    await clearCollection(baseUrl, directusToken, "components_files_1", warnings);
    await clearCollection(baseUrl, directusToken, "components", warnings);
    await clearCollection(baseUrl, directusToken, "components_types", warnings);
    await clearCollection(baseUrl, directusToken, "components_packages", warnings);
    await clearCollection(baseUrl, directusToken, "boxes", warnings);

    // Clean up existing files in Directus
    try {
      const existingFiles = await directusFetchJson(baseUrl, directusToken, "/files?limit=-1");
      const existingIds: string[] = (existingFiles?.data || []).map((f: any) => f.id).filter(Boolean);
      for (const fid of existingIds) {
        try {
          await directusFetchJson(baseUrl, directusToken, `/files/${encodeURIComponent(String(fid))}`, {
            method: "DELETE",
          });
        } catch {
          // Ignore file delete errors (some files might be system files)
        }
      }
    } catch {
      // Ignore if /files listing unavailable
    }
  }

  // Load existing lookups when merging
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

  // 4. Restore files (images, datasheets, attachments)
  const fileIdMap = new Map<string, string>();
  let restoredFiles = 0;
  for (const entry of fileEntries) {
    const zipFile = zip.getEntry(entry.zipPath);
    if (!zipFile) {
      warnings.push(`Missing file binary in archive: ${entry.zipPath}`);
      continue;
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
    }
  }

  // 5. Restore components
  const componentIdMap = new Map<number, number>();
  let restoredComponents = 0;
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
    }
  }

  // 6. Restore component file relations (additional images & files)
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
