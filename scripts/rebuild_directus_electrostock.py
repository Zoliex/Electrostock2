#!/usr/bin/env python3
"""
Rebuilds a clean, virgin Directus schema for ElectroStock via the Directus REST API
(collections, fields, SQL foreign keys, M2O/O2M/Files relations) and imports all
recovered ElectroStock records (boxes, categories, packages, components in SI format,
and additional images/documents junctions) while preserving existing directus_files.
"""

import json
import os
import re
import ssl
import sys
import time
import urllib.error
import urllib.request

DIRECTUS_URL = os.environ.get("DIRECTUS_URL", "https://rpi4.orthrus-betelgeuse.ts.net:3500").rstrip("/")
DIRECTUS_TOKEN = os.environ.get("DIRECTUS_TOKEN", "").strip()
if not DIRECTUS_TOKEN:
    raise SystemExit("Set DIRECTUS_TOKEN environment variable before running this script.")
GOLDEN_JSON_PATH = os.environ.get(
    "GOLDEN_JSON_PATH",
    r"C:\Users\ecoqu\.gemini\antigravity\brain\b341e341-d66e-4f6c-b6cc-27d3bb1cbf2c\scratch\golden_electrostock.json",
)

FOLDER_ROOT = "63db4881-5c3c-45ab-99a9-510b9b66c5f3"
FOLDER_IMAGES = "480899fc-7c5d-4275-949c-c3a96b2eef80"
FOLDER_DATASHEETS = "ee8ba338-e9d3-4920-8603-254c633c1a4b"
FOLDER_DOCUMENTS = "a15d673b-1103-4206-9fb4-fefc2705b660"

SSL_CTX = ssl.create_default_context()
SSL_CTX.check_hostname = False
SSL_CTX.verify_mode = ssl.CERT_NONE


# --- SI Unit Normalization Helper (ensures imported values are strictly in SI base units) ---
UNIT_TO_SI = {
    "µΩ": ("Ω", -6), "mΩ": ("Ω", -3), "Ω": ("Ω", 0), "ohm": ("Ω", 0), "ohms": ("Ω", 0),
    "kΩ": ("Ω", 3), "kohm": ("Ω", 3), "kohms": ("Ω", 3), "MΩ": ("Ω", 6), "GΩ": ("Ω", 9),
    "pF": ("F", -12), "pf": ("F", -12), "nF": ("F", -9), "nf": ("F", -9),
    "µF": ("F", -6), "μF": ("F", -6), "uF": ("F", -6), "uf": ("F", -6),
    "mF": ("F", -3), "F": ("F", 0),
    "nH": ("H", -9), "nh": ("H", -9), "µH": ("H", -6), "μH": ("H", -6), "uH": ("H", -6), "uh": ("H", -6),
    "mH": ("H", -3), "mh": ("H", -3), "H": ("H", 0),
    "µV": ("V", -6), "mV": ("V", -3), "mv": ("V", -3), "V": ("V", 0), "v": ("V", 0), "kV": ("V", 3),
    "µA": ("A", -6), "uA": ("A", -6), "mA": ("A", -3), "ma": ("A", -3), "A": ("A", 0), "a": ("A", 0),
    "mW": ("W", -3), "mw": ("W", -3), "W": ("W", 0), "w": ("W", 0), "kW": ("W", 3),
    "Hz": ("Hz", 0), "hz": ("Hz", 0), "kHz": ("Hz", 3), "khz": ("Hz", 3),
    "MHz": ("Hz", 6), "mhz": ("Hz", 6), "GHz": ("Hz", 9), "ghz": ("Hz", 9),
}


def shift_decimal_str(raw_num: str, exp_shift: int) -> str:
    s = raw_num.strip().replace(",", ".")
    m = re.match(r"^([+-]?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$", s)
    if not m:
        return s
    sign = "-" if m.group(1) == "-" else ""
    int_p = m.group(2)
    frac_p = m.group(3) or ""
    sci = int(m.group(4)) if m.group(4) else 0
    digits = (int_p + frac_p).lstrip("0")
    if not digits:
        return "0"
    lead = int_p.lstrip("0")
    if lead:
        dec_pos = len(lead) + sci + exp_shift
    else:
        first_nz = next((i for i, ch in enumerate(frac_p) if ch != "0"), 0)
        dec_pos = -first_nz + sci + exp_shift

    if dec_pos >= len(digits):
        res = digits + ("0" * (dec_pos - len(digits)))
    elif dec_pos <= 0:
        res = "0." + ("0" * (-dec_pos)) + digits.rstrip("0")
    else:
        left = digits[:dec_pos]
        right = digits[dec_pos:].rstrip("0")
        res = f"{left}.{right}" if right else left
    return "0" if res == "0" else sign + res


def normalize_to_si(val, unit):
    if val is None or str(val).strip() == "":
        return None, None
    v = str(val).strip()
    u = str(unit).strip() if unit not in (None, "") else None
    if u in UNIT_TO_SI:
        base_u, exp = UNIT_TO_SI[u]
        if re.match(r"^[+-]?\d+(?:[.,]\d+)?(?:[eE][+-]?\d+)?$", v):
            return shift_decimal_str(v, exp), base_u
        return v, base_u
    return v, u


def api_request(method: str, path: str, payload=None, allow_404=False):
    url = f"{DIRECTUS_URL}{path}"
    headers = {
        "Authorization": f"Bearer {DIRECTUS_TOKEN}",
        "Accept": "application/json",
    }
    data_bytes = None
    if payload is not None:
        headers["Content-Type"] = "application/json"
        data_bytes = json.dumps(payload, ensure_ascii=False).encode("utf-8")

    req = urllib.request.Request(url, data=data_bytes, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, context=SSL_CTX, timeout=45) as resp:
            raw = resp.read()
            if not raw or resp.status == 204:
                return None
            return json.loads(raw.decode("utf-8"))
    except urllib.error.HTTPError as e:
        err_body = e.read().decode("utf-8", "replace")
        if allow_404 and e.code in (403, 404):
            return None
        raise RuntimeError(f"{method} {path} failed with HTTP {e.code}: {err_body}") from e


def chunked(seq, size):
    for i in range(0, len(seq), size):
        yield seq[i : i + size]


def main():
    print(f"=== Connecting to Directus at {DIRECTUS_URL} ===")
    me = api_request("GET", "/users/me")
    print(f"Authenticated as: {me['data'].get('email')} (id={me['data'].get('id')})")

    with open(GOLDEN_JSON_PATH, "r", encoding="utf-8") as f:
        golden = json.load(f)

    # 1. Drop all existing non-system collections so Directus starts 100% clean
    existing_cols = [
        c["collection"]
        for c in api_request("GET", "/collections")["data"]
        if not c["collection"].startswith("directus_")
    ]
    print(f"\n[1/5] Removing existing user collections ({existing_cols}) for a clean slate...")
    drop_order = [
        "components_files",
        "components_files_1",
        "components",
        "components_packages",
        "components_types",
        "boxes",
    ]
    for col in drop_order + [c for c in existing_cols if c not in drop_order]:
        if col in existing_cols:
            print(f"  - Deleting collection '{col}'...")
            api_request("DELETE", f"/collections/{col}", allow_404=True)

    api_request("POST", "/utils/cache/clear")
    time.sleep(0.5)

    # Verify media folders exist
    existing_folders = {fd["id"] for fd in (api_request("GET", "/folders?limit=-1") or {}).get("data", [])}
    desired_folders = [
        {"id": FOLDER_ROOT, "name": "smart_inventory", "parent": None},
        {"id": FOLDER_IMAGES, "name": "images", "parent": FOLDER_ROOT},
        {"id": FOLDER_DATASHEETS, "name": "datasheets", "parent": FOLDER_ROOT},
        {"id": FOLDER_DOCUMENTS, "name": "documents", "parent": FOLDER_ROOT},
    ]
    for fd in desired_folders:
        if fd["id"] not in existing_folders:
            print(f"  - Creating folder '{fd['name']}'...")
            api_request("POST", "/folders", fd)

    # 2. Create clean ElectroStock collections and fields
    print("\n[2/5] Creating clean ElectroStock collections & fields...")

    # --- boxes ---
    print("  + Creating collection 'boxes'...")
    api_request(
        "POST",
        "/collections",
        {
            "collection": "boxes",
            "meta": {
                "collection": "boxes",
                "icon": "inventory_2",
                "note": "Storage boxes and drawers",
                "display_template": "{{name}} ({{unique_id}})",
                "hidden": False,
                "singleton": False,
                "accountability": "all",
            },
            "schema": {"name": "boxes"},
            "fields": [
                {
                    "field": "id",
                    "type": "uuid",
                    "meta": {"hidden": True, "readonly": True, "interface": "input", "special": ["uuid"]},
                    "schema": {"is_primary_key": True, "length": 36, "is_nullable": False},
                },
                {
                    "field": "name",
                    "type": "string",
                    "meta": {"interface": "input", "required": True, "width": "half", "sort": 1},
                    "schema": {"is_nullable": False},
                },
                {
                    "field": "unique_id",
                    "type": "string",
                    "meta": {"interface": "input", "width": "half", "sort": 2, "note": "NFC UID / Box code"},
                    "schema": {"is_nullable": True},
                },
                {
                    "field": "description",
                    "type": "text",
                    "meta": {"interface": "input-rich-text-md", "width": "full", "sort": 3},
                    "schema": {"is_nullable": True},
                },
                {
                    "field": "date_created",
                    "type": "timestamp",
                    "meta": {"special": ["date-created"], "interface": "datetime", "readonly": True, "hidden": True, "width": "half", "sort": 4},
                    "schema": {"is_nullable": True},
                },
                {
                    "field": "date_updated",
                    "type": "timestamp",
                    "meta": {"special": ["date-updated"], "interface": "datetime", "readonly": True, "hidden": True, "width": "half", "sort": 5},
                    "schema": {"is_nullable": True},
                },
            ],
        },
    )

    # --- components_types ---
    print("  + Creating collection 'components_types'...")
    api_request(
        "POST",
        "/collections",
        {
            "collection": "components_types",
            "meta": {
                "collection": "components_types",
                "icon": "category",
                "note": "Component categories and subcategories",
                "display_template": "{{name}} › {{subcategory}}",
                "hidden": False,
                "singleton": False,
                "accountability": "all",
            },
            "schema": {"name": "components_types"},
            "fields": [
                {
                    "field": "id",
                    "type": "integer",
                    "meta": {"hidden": True, "readonly": True, "interface": "input"},
                    "schema": {"is_primary_key": True, "has_auto_increment": True, "is_nullable": False},
                },
                {
                    "field": "name",
                    "type": "string",
                    "meta": {"interface": "input", "required": True, "width": "half", "sort": 1},
                    "schema": {"is_nullable": False},
                },
                {
                    "field": "subcategory",
                    "type": "string",
                    "meta": {"interface": "input", "width": "half", "sort": 2},
                    "schema": {"is_nullable": True},
                },
                {
                    "field": "date_created",
                    "type": "timestamp",
                    "meta": {"special": ["date-created"], "interface": "datetime", "readonly": True, "hidden": True, "width": "half", "sort": 3},
                    "schema": {"is_nullable": True},
                },
                {
                    "field": "date_updated",
                    "type": "timestamp",
                    "meta": {"special": ["date-updated"], "interface": "datetime", "readonly": True, "hidden": True, "width": "half", "sort": 4},
                    "schema": {"is_nullable": True},
                },
            ],
        },
    )

    # --- components_packages ---
    print("  + Creating collection 'components_packages'...")
    api_request(
        "POST",
        "/collections",
        {
            "collection": "components_packages",
            "meta": {
                "collection": "components_packages",
                "icon": "memory",
                "note": "Electronic footprints and packages",
                "display_template": "{{name}}",
                "hidden": False,
                "singleton": False,
                "accountability": "all",
            },
            "schema": {"name": "components_packages"},
            "fields": [
                {
                    "field": "id",
                    "type": "integer",
                    "meta": {"hidden": True, "readonly": True, "interface": "input"},
                    "schema": {"is_primary_key": True, "has_auto_increment": True, "is_nullable": False},
                },
                {
                    "field": "name",
                    "type": "string",
                    "meta": {"interface": "input", "required": True, "width": "half", "sort": 1},
                    "schema": {"is_nullable": False},
                },
                {
                    "field": "image",
                    "type": "uuid",
                    "meta": {"special": ["file"], "interface": "file-image", "width": "half", "sort": 2},
                    "schema": {"is_nullable": True},
                },
                {
                    "field": "date_created",
                    "type": "timestamp",
                    "meta": {"special": ["date-created"], "interface": "datetime", "readonly": True, "hidden": True, "width": "half", "sort": 3},
                    "schema": {"is_nullable": True},
                },
                {
                    "field": "date_updated",
                    "type": "timestamp",
                    "meta": {"special": ["date-updated"], "interface": "datetime", "readonly": True, "hidden": True, "width": "half", "sort": 4},
                    "schema": {"is_nullable": True},
                },
            ],
        },
    )

    # --- components ---
    print("  + Creating collection 'components'...")
    api_request(
        "POST",
        "/collections",
        {
            "collection": "components",
            "meta": {
                "collection": "components",
                "icon": "developer_board",
                "note": "Electronic components inventory",
                "display_template": "{{name}}",
                "hidden": False,
                "singleton": False,
                "accountability": "all",
            },
            "schema": {"name": "components"},
            "fields": [
                {
                    "field": "id",
                    "type": "integer",
                    "meta": {"hidden": True, "readonly": True, "interface": "input"},
                    "schema": {"is_primary_key": True, "has_auto_increment": True, "is_nullable": False},
                },
                {
                    "field": "name",
                    "type": "string",
                    "meta": {"interface": "input", "required": True, "width": "half", "sort": 1},
                    "schema": {"is_nullable": False},
                },
                {
                    "field": "packet_reference",
                    "type": "string",
                    "meta": {"interface": "input", "width": "half", "sort": 2},
                    "schema": {"is_nullable": True},
                },
                {
                    "field": "type",
                    "type": "integer",
                    "meta": {
                        "special": ["m2o"],
                        "interface": "select-dropdown-m2o",
                        "options": {"template": "{{name}} ({{subcategory}})"},
                        "display": "related-values",
                        "display_options": {"template": "{{name}} › {{subcategory}}"},
                        "width": "half",
                        "sort": 3,
                    },
                    "schema": {"is_nullable": True},
                },
                {
                    "field": "package",
                    "type": "integer",
                    "meta": {
                        "special": ["m2o"],
                        "interface": "select-dropdown-m2o",
                        "options": {"template": "{{name}}"},
                        "display": "related-values",
                        "display_options": {"template": "{{name}}"},
                        "width": "half",
                        "sort": 4,
                    },
                    "schema": {"is_nullable": True},
                },
                {
                    "field": "location",
                    "type": "uuid",
                    "meta": {
                        "special": ["m2o"],
                        "interface": "select-dropdown-m2o",
                        "options": {"template": "{{name}} ({{unique_id}})"},
                        "display": "related-values",
                        "display_options": {"template": "{{name}}"},
                        "width": "half",
                        "sort": 5,
                    },
                    "schema": {"is_nullable": True},
                },
                {
                    "field": "quantity_available",
                    "type": "integer",
                    "meta": {"interface": "input", "width": "half", "sort": 6},
                    "schema": {"default_value": 0, "is_nullable": False},
                },
                {
                    "field": "value",
                    "type": "string",
                    "meta": {"interface": "input", "width": "half", "sort": 7, "note": "SI value"},
                    "schema": {"is_nullable": True},
                },
                {
                    "field": "unit",
                    "type": "string",
                    "meta": {"interface": "input", "width": "half", "sort": 8, "note": "SI base unit (Ω, F, H, V, A, W, Hz)"},
                    "schema": {"is_nullable": True},
                },
                {
                    "field": "price",
                    "type": "float",
                    "meta": {"interface": "input", "width": "half", "sort": 9},
                    "schema": {"is_nullable": True},
                },
                {
                    "field": "barcode",
                    "type": "string",
                    "meta": {"interface": "input", "width": "half", "sort": 10},
                    "schema": {"is_nullable": True},
                },
                {
                    "field": "url",
                    "type": "string",
                    "meta": {"interface": "input", "width": "full", "sort": 11},
                    "schema": {"is_nullable": True},
                },
                {
                    "field": "keywords",
                    "type": "json",
                    "meta": {"special": ["cast-json"], "interface": "tags", "width": "full", "sort": 12},
                    "schema": {"is_nullable": True},
                },
                {
                    "field": "description",
                    "type": "text",
                    "meta": {"interface": "input-rich-text-md", "width": "full", "sort": 13},
                    "schema": {"is_nullable": True},
                },
                {
                    "field": "main_image",
                    "type": "uuid",
                    "meta": {
                        "special": ["file"],
                        "interface": "file-image",
                        "options": {"folder": FOLDER_IMAGES, "crop": False},
                        "width": "half",
                        "sort": 14,
                    },
                    "schema": {"is_nullable": True},
                },
                {
                    "field": "datasheet",
                    "type": "uuid",
                    "meta": {
                        "special": ["file"],
                        "interface": "file",
                        "options": {"folder": FOLDER_DATASHEETS},
                        "width": "half",
                        "sort": 15,
                    },
                    "schema": {"is_nullable": True},
                },
                {
                    "field": "date_created",
                    "type": "timestamp",
                    "meta": {"special": ["date-created"], "interface": "datetime", "readonly": True, "width": "half", "sort": 18},
                    "schema": {"is_nullable": True},
                },
                {
                    "field": "date_updated",
                    "type": "timestamp",
                    "meta": {"special": ["date-updated"], "interface": "datetime", "readonly": True, "width": "half", "sort": 19},
                    "schema": {"is_nullable": True},
                },
            ],
        },
    )

    # --- Junction collections: components_files (other_images) & components_files_1 (other_files) ---
    for jcol, note in [
        ("components_files", "Additional images junction for components.other_images"),
        ("components_files_1", "Additional files junction for components.other_files"),
    ]:
        print(f"  + Creating junction collection '{jcol}'...")
        api_request(
            "POST",
            "/collections",
            {
                "collection": jcol,
                "meta": {
                    "collection": jcol,
                    "icon": "import_export",
                    "note": note,
                    "hidden": True,
                    "singleton": False,
                    "accountability": "all",
                },
                "schema": {"name": jcol},
                "fields": [
                    {
                        "field": "id",
                        "type": "integer",
                        "meta": {"hidden": True, "interface": "input"},
                        "schema": {"is_primary_key": True, "has_auto_increment": True, "is_nullable": False},
                    },
                    {
                        "field": "components_id",
                        "type": "integer",
                        "meta": {"hidden": True},
                        "schema": {"is_nullable": True},
                    },
                    {
                        "field": "directus_files_id",
                        "type": "uuid",
                        "meta": {"hidden": True},
                        "schema": {"is_nullable": True},
                    },
                ],
            },
        )

    # --- Create reverse O2M / Files alias fields before binding relations ---
    print("  + Creating O2M and Files relational alias fields...")
    for parent_col in ("boxes", "components_types", "components_packages"):
        api_request(
            "POST",
            f"/fields/{parent_col}",
            {
                "field": "components",
                "type": "alias",
                "meta": {
                    "special": ["o2m"],
                    "interface": "list-o2m",
                    "options": {"template": "{{name}}"},
                    "display": "related-values",
                    "display_options": {"template": "{{name}}"},
                    "width": "full",
                    "sort": 10,
                },
            },
        )

    api_request(
        "POST",
        "/fields/components",
        {
            "field": "other_images",
            "type": "alias",
            "meta": {
                "special": ["files"],
                "interface": "files",
                "options": {"folder": FOLDER_IMAGES},
                "width": "half",
                "sort": 16,
            },
        },
    )
    api_request(
        "POST",
        "/fields/components",
        {
            "field": "other_files",
            "type": "alias",
            "meta": {
                "special": ["files"],
                "interface": "files",
                "options": {"folder": FOLDER_DOCUMENTS},
                "width": "half",
                "sort": 17,
            },
        },
    )

    # 3. Create all 10 explicit Directus + SQL FK Relations via POST /relations
    print("\n[3/5] Registering all 10 SQL & Directus relations via POST /relations...")
    relations_to_create = [
        {
            "collection": "components_packages",
            "field": "image",
            "related_collection": "directus_files",
            "schema": {"on_delete": "SET NULL"},
            "meta": {"one_deselect_action": "nullify"},
        },
        {
            "collection": "components",
            "field": "type",
            "related_collection": "components_types",
            "schema": {"on_delete": "SET NULL"},
            "meta": {"one_field": "components", "one_deselect_action": "nullify"},
        },
        {
            "collection": "components",
            "field": "package",
            "related_collection": "components_packages",
            "schema": {"on_delete": "SET NULL"},
            "meta": {"one_field": "components", "one_deselect_action": "nullify"},
        },
        {
            "collection": "components",
            "field": "location",
            "related_collection": "boxes",
            "schema": {"on_delete": "SET NULL"},
            "meta": {"one_field": "components", "one_deselect_action": "nullify"},
        },
        {
            "collection": "components",
            "field": "main_image",
            "related_collection": "directus_files",
            "schema": {"on_delete": "SET NULL"},
            "meta": {"one_deselect_action": "nullify"},
        },
        {
            "collection": "components",
            "field": "datasheet",
            "related_collection": "directus_files",
            "schema": {"on_delete": "SET NULL"},
            "meta": {"one_deselect_action": "nullify"},
        },
        {
            "collection": "components_files",
            "field": "components_id",
            "related_collection": "components",
            "schema": {"on_delete": "CASCADE"},
            "meta": {
                "one_field": "other_images",
                "junction_field": "directus_files_id",
                "one_deselect_action": "delete",
            },
        },
        {
            "collection": "components_files",
            "field": "directus_files_id",
            "related_collection": "directus_files",
            "schema": {"on_delete": "SET NULL"},
            "meta": {
                "junction_field": "components_id",
                "one_deselect_action": "nullify",
            },
        },
        {
            "collection": "components_files_1",
            "field": "components_id",
            "related_collection": "components",
            "schema": {"on_delete": "CASCADE"},
            "meta": {
                "one_field": "other_files",
                "junction_field": "directus_files_id",
                "one_deselect_action": "delete",
            },
        },
        {
            "collection": "components_files_1",
            "field": "directus_files_id",
            "related_collection": "directus_files",
            "schema": {"on_delete": "SET NULL"},
            "meta": {
                "junction_field": "components_id",
                "one_deselect_action": "nullify",
            },
        },
    ]

    for rel in relations_to_create:
        print(f"  + Relation: {rel['collection']}.{rel['field']} -> {rel['related_collection']}")
        api_request("POST", "/relations", rel)

    # 4. Import all data in strict parent -> child -> junction order
    print("\n[4/5] Importing ElectroStock data (with SI normalization)...")

    boxes_payload = [
        {
            "id": b["id"],
            "name": b["name"],
            "unique_id": b.get("unique_id"),
            "description": b.get("description"),
            **({"date_created": b["date_created"]} if b.get("date_created") else {}),
            **({"date_updated": b["date_updated"]} if b.get("date_updated") else {}),
        }
        for b in golden["boxes"]
    ]
    api_request("POST", "/items/boxes", boxes_payload)
    print(f"  + Imported {len(boxes_payload)} boxes")

    types_payload = [
        {
            "id": t["id"],
            "name": t["name"],
            "subcategory": t.get("subcategory") or "",
        }
        for t in golden["components_types"]
    ]
    for batch in chunked(types_payload, 50):
        api_request("POST", "/items/components_types", batch)
    print(f"  + Imported {len(types_payload)} components_types")

    pkgs_payload = [
        {
            "id": p["id"],
            "name": p["name"],
            "image": p.get("image"),
        }
        for p in golden["components_packages"]
    ]
    for batch in chunked(pkgs_payload, 50):
        api_request("POST", "/items/components_packages", batch)
    print(f"  + Imported {len(pkgs_payload)} components_packages")

    comps_payload = []
    for c in golden["components"]:
        si_val, si_unit = normalize_to_si(c.get("value"), c.get("unit"))
        row = {
            "id": c["id"],
            "name": c["name"],
            "description": c.get("description") or "",
            "main_image": c.get("main_image"),
            "datasheet": c.get("datasheet"),
            "quantity_available": c.get("quantity_available", 0),
            "location": c.get("location"),
            "url": c.get("url"),
            "keywords": c.get("keywords") or [],
            "packet_reference": c.get("packet_reference"),
            "package": c.get("package"),
            "type": c.get("type"),
            "barcode": c.get("barcode"),
            "price": c.get("price"),
            "value": si_val,
            "unit": si_unit if si_val else None,
        }
        if c.get("date_created"):
            row["date_created"] = c["date_created"]
        if c.get("date_updated"):
            row["date_updated"] = c["date_updated"]
        comps_payload.append(row)

    for idx, batch in enumerate(chunked(comps_payload, 40), start=1):
        api_request("POST", "/items/components", batch)
        print(f"  + Imported components batch {idx} ({len(batch)} items)")

    if golden["components_files"]:
        api_request("POST", "/items/components_files", golden["components_files"])
        print(f"  + Imported {len(golden['components_files'])} components_files (other_images)")

    if golden["components_files_1"]:
        api_request("POST", "/items/components_files_1", golden["components_files_1"])
        print(f"  + Imported {len(golden['components_files_1'])} components_files_1 (other_files)")

    api_request("POST", "/utils/cache/clear")

    # 4b. Restore CRUD permissions for non-admin API user policy (e.g. ElectroStock frontend/agent token)
    print("\n[4b/5] Restoring CRUD permissions on ElectroStock collections for API policies...")
    existing_perms = api_request("GET", "/permissions?limit=-1").get("data", [])
    policies = api_request("GET", "/policies?limit=-1").get("data", [])
    non_admin_policies = [p["id"] for p in policies if not p.get("admin_access")]
    target_collections = [
        "boxes",
        "components_types",
        "components_packages",
        "components",
        "components_files",
        "components_files_1",
        "directus_files",
        "directus_folders",
    ]
    existing_perm_keys = {(p.get("policy"), p.get("collection"), p.get("action")) for p in existing_perms}
    perms_to_create = []
    for pol_id in non_admin_policies:
        for col in target_collections:
            for act in ("create", "read", "update", "delete"):
                if (pol_id, col, act) not in existing_perm_keys:
                    perms_to_create.append(
                        {
                            "policy": pol_id,
                            "collection": col,
                            "action": act,
                            "permissions": {},
                            "validation": {},
                            "presets": None,
                            "fields": ["*"],
                        }
                    )
    if perms_to_create:
        api_request("POST", "/permissions", perms_to_create)
        print(f"  + Granted {len(perms_to_create)} CRUD permissions across {len(non_admin_policies)} policy(ies)")
    api_request("POST", "/utils/cache/clear")

    # 5. Deep relational verification
    print("\n[5/5] Verifying nested relational expansion via Directus API...")
    test_res = api_request(
        "GET",
        "/items/components?fields=id,name,value,unit,barcode,packet_reference,type.id,type.name,type.subcategory,package.id,package.name,location.id,location.name,main_image.id,datasheet.id,other_images.directus_files_id,other_files.directus_files_id&sort=-id&limit=3",
    )
    for item in test_res.get("data", []):
        print("  Verified item:", json.dumps(item, ensure_ascii=False))

    rels = [
        (r["collection"], r["field"], r["related_collection"], bool(r.get("schema")))
        for r in api_request("GET", "/relations")["data"]
        if not str(r.get("collection", "")).startswith("directus_")
    ]
    print(f"\nActive user relations ({len(rels)}):", rels)
    print("\n✅ DIRECTUS ELECTROSTOCK REBUILD COMPLETE!")


if __name__ == "__main__":
    main()
