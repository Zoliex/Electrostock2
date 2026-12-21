param(
    [string]$RpiUser = "enzo",
    [string]$RpiHost = "rpi4",
    [string]$Container = "directus-assmat-chrono-directus-1"
)

$ErrorActionPreference = "Stop"

Write-Host "Connexion SSH a $RpiUser@$RpiHost pour diagnostic approfondi & reparation de '$Container'..." -ForegroundColor Green

$remoteBash = @'
#!/usr/bin/env bash
set -euo pipefail

TARGET_NAME="__CONTAINER_NAME__"

echo ""
echo "============================================================"
echo " Diagnostic Approfondi & Reparation Directus SQLite"
echo "============================================================"

CID=$(docker ps -aq --filter "name=^/${TARGET_NAME}$" | head -n 1 || true)
if [ -z "$CID" ]; then
  CID=$(docker ps -aq --filter "id=abe427203d15" | head -n 1 || true)
fi
if [ -z "$CID" ]; then
  echo "[ERREUR] Conteneur $TARGET_NAME introuvable."
  docker ps -a
  exit 1
fi

CNAME=$(docker inspect --format '{{.Name}}' "$CID" | sed 's#^/##')
IMAGE=$(docker inspect --format '{{.Config.Image}}' "$CID")

echo "[1/6] Inspection complete des variables DB_*, Mounts et Docker Compose..."
docker inspect "$CID" | python3 -c '
import json, sys

d = json.load(sys.stdin)[0]
cfg = d.get("Config", {})
env_list = cfg.get("Env", []) or []
print("  Image      :", cfg.get("Image"))
print("  WorkingDir :", cfg.get("WorkingDir"))
print("  User       :", repr(cfg.get("User")))
print("  Variables DB_* / PORT dans le conteneur :")
found_db_filename = False
for e in env_list:
    k = e.split("=", 1)[0]
    if k.startswith("DB_") or k.startswith("DATABASE") or k.startswith("SQLITE") or k == "PORT":
        if k == "DB_FILENAME":
            found_db_filename = True
        # Mask passwords if any, show exact repr() to expose hidden \r or quotes!
        if "PASSWORD" in k or "SECRET" in k or "KEY" in k:
            print(f"    {k} = <masque>")
        else:
            print(f"    {e!r}")
if not found_db_filename:
    print("    [!] ATTENTION : DB_FILENAME N EST PAS DEFINI DANS LE CONTENEUR !")

print("  Mounts du conteneur :")
for m in d.get("Mounts", []) or []:
    print(f"    Type={m.get(\"Type\")} | Src={m.get(\"Source\")} -> Dst={m.get(\"Destination\")} (RW={m.get(\"RW\")})")
'

eval "$(docker inspect "$CID" | python3 -c '
import json, sys, shlex

d = json.load(sys.stdin)[0]
cfg = d.get("Config", {})
env = {}
for item in (cfg.get("Env") or []):
    if "=" in item:
        k, v = item.split("=", 1)
        env[k] = v

has_db_filename = "1" if ("DB_FILENAME" in env and env["DB_FILENAME"].strip() != "") else "0"
raw_db_file = env.get("DB_FILENAME", "")
clean_db_file = raw_db_file.strip().strip("\"").strip("\x27")
if not clean_db_file:
    clean_db_file = "/directus/database/data.db"

labels = cfg.get("Labels", {}) or {}
compose_dir = labels.get("com.docker.compose.project.working_dir", "")
compose_file = labels.get("com.docker.compose.project.config_files", "")
service_name = labels.get("com.docker.compose.service", "directus")

ports = d.get("NetworkSettings", {}).get("Ports", {}) or {}
host_port = ""
for pkey, bindings in ports.items():
    if bindings and isinstance(bindings, list) and bindings[0].get("HostPort"):
        host_port = bindings[0]["HostPort"]
        break

mounts = d.get("Mounts", []) or []
mounts_sorted = sorted(mounts, key=lambda m: len(m.get("Destination", "")), reverse=True)

all_mounts_json = json.dumps([
    {"src": m.get("Source", ""), "dst": (m.get("Destination") or "").rstrip("/"), "rw": bool(m.get("RW", True)), "type": m.get("Type", "")}
    for m in mounts_sorted
])

print(f"HAS_DB_FILENAME={shlex.quote(has_db_filename)}")
print(f"RAW_DB_FILENAME={shlex.quote(raw_db_file)}")
print(f"CLEAN_DB_FILENAME={shlex.quote(clean_db_file)}")
print(f"COMPOSE_DIR={shlex.quote(compose_dir)}")
print(f"COMPOSE_FILE={shlex.quote(compose_file)}")
print(f"SERVICE_NAME={shlex.quote(service_name)}")
print(f"HOST_PORT={shlex.quote(host_port)}")
print(f"ALL_MOUNTS_JSON={shlex.quote(all_mounts_json)}")
')"

if [ -n "$COMPOSE_DIR" ] && [ -d "$COMPOSE_DIR" ]; then
  echo ""
  echo "[2/6] Contenu de docker-compose dans $COMPOSE_DIR (sans secrets) :"
  for cf in ${COMPOSE_FILE//,/ }; do
    if [ -f "$cf" ]; then
      echo "  --- $cf ---"
      grep -vE "KEY|SECRET|PASSWORD|TOKEN" "$cf" || true
    fi
  done
  if [ -f "$COMPOSE_DIR/.env" ]; then
    echo "  --- Variables DB_*/PORT dans $COMPOSE_DIR/.env ---"
    grep -E "^(DB_|DATABASE|SQLITE|PORT)" "$COMPOSE_DIR/.env" | grep -vE "PASSWORD|SECRET|KEY" | cat -A || echo "  (aucune variable DB_* dans .env)"
  fi
fi

echo ""
echo "[3/6] Test direct dans le conteneur pour voir l erreur exacte d ouverture SQLite..."
if [ "$(docker inspect -f '{{.State.Running}}' "$CID" 2>/dev/null || echo false)" = "true" ]; then
  docker exec "$CID" sh -c '
    echo "  whoami/id : $(id)"
    echo "  pwd       : $(pwd)"
    echo "  DB_FILENAME env : [$DB_FILENAME]"
    ls -ld /directus /directus/database 2>&1 || true
    ls -la /directus/database 2>&1 || true
    if [ -n "$DB_FILENAME" ]; then
      DIR=$(dirname "$DB_FILENAME")
      echo "  dirname(DB_FILENAME) = $DIR :"
      ls -ld "$DIR" 2>&1 || true
      ls -la "$DIR" 2>&1 || true
    fi
    node -e "
      const fs = require(\"fs\");
      const path = require(\"path\");
      const f = process.env.DB_FILENAME;
      console.log(\"  Node process.env.DB_FILENAME =\", JSON.stringify(f));
      if (!f) { console.log(\"  -> ERREUR: DB_FILENAME est vide/undefined !\"); process.exit(0); }
      const resolved = path.resolve(f);
      console.log(\"  Node resolved path =\", JSON.stringify(resolved));
      try {
        const fd = fs.openSync(resolved, \"a+\");
        console.log(\"  Node fs.openSync(a+) = OK (fd=\" + fd + \")\");
        fs.closeSync(fd);
      } catch (e) {
        console.log(\"  Node fs.openSync ERROR =\", e.code, e.message);
      }
    " 2>&1 || true
  ' || true
fi

# Determine real UID:GID of node inside Directus image
DETECTED_IDS=$(docker run --rm --entrypoint sh "$IMAGE" -c 'id -u node >/dev/null 2>&1 && echo "$(id -u node):$(id -g node)" || echo "$(id -u):$(id -g)"' 2>/dev/null || echo "1000:1000")
TARGET_UID="${DETECTED_IDS%%:*}"
TARGET_GID="${DETECTED_IDS##*:}"
echo ""
echo "[4/6] Reparation automatique (UID:GID Directus = ${TARGET_UID}:${TARGET_GID})..."

# 4A. Strip Windows CRLF (\r) from .env and docker-compose.yml if present!
NEEDS_COMPOSE_RECREATE=0
if [ -n "$COMPOSE_DIR" ] && [ -d "$COMPOSE_DIR" ]; then
  for f in "$COMPOSE_DIR/.env" ${COMPOSE_FILE//,/ }; do
    if [ -f "$f" ] && grep -q $'\r' "$f" 2>/dev/null; then
      echo "  -> Suppression des retours chariot Windows (CRLF \\r) dans $f !"
      cp "$f" "${f}.bak_crlf"
      sed -i 's/\r$//' "$f"
      NEEDS_COMPOSE_RECREATE=1
    fi
  done
fi

# 4B. Check if RAW_DB_FILENAME had surrounding quotes or \r or was missing, or points outside existing mounts!
python3 - "$HAS_DB_FILENAME" "$RAW_DB_FILENAME" "$CLEAN_DB_FILENAME" "$ALL_MOUNTS_JSON" "$COMPOSE_DIR" "$COMPOSE_FILE" "$SERVICE_NAME" << 'PYEOF'
import sys, json, os, re

has_db, raw_db, clean_db, mounts_json, compose_dir, compose_files, service_name = sys.argv[1:8]
mounts = json.loads(mounts_json)

# Find best database mount if any
db_mount = None
for m in mounts:
    dst = m["dst"]
    if clean_db == dst or clean_db.startswith(dst + "/"):
        db_mount = m
        break
if not db_mount:
    for m in mounts:
        if "database" in m["dst"] or "data" in m["dst"] or "sqlite" in m["dst"]:
            db_mount = m
            break

desired_db_file = clean_db
if raw_db.startswith("/") and not clean_db.startswith("/"):
    desired_db_file = "/" + clean_db

# If clean_db is NOT inside any mounted volume, but container DOES have a database/data mount, align it
if db_mount and not (clean_db == db_mount["dst"] or clean_db.startswith(db_mount["dst"] + "/")):
    # e.g. mount is /directus/database, while DB_FILENAME was missing or wrong like /data/data.db
    base_name = os.path.basename(clean_db) or "data.db"
    # Check if an existing .db/.sqlite file already lives in db_mount["src"]!
    existing_dbs = []
    if os.path.isdir(db_mount["src"]):
        existing_dbs = [x for x in os.listdir(db_mount["src"]) if x.endswith((".db", ".sqlite", ".sqlite3"))]
    chosen_name = existing_dbs[0] if existing_dbs else base_name
    desired_db_file = db_mount["dst"].rstrip("/") + "/" + chosen_name
    print(f"  -> Alignement de DB_FILENAME sur le volume monte : {desired_db_file}")

needs_env_fix = (has_db == "0") or (raw_db != desired_db_file)
with open("/tmp/directus_fix_plan.env", "w") as out:
    out.write(f"DESIRED_DB_FILENAME='{desired_db_file}'\n")
    out.write(f"NEEDS_ENV_FIX={'1' if needs_env_fix else '0'}\n")
    if db_mount:
        out.write(f"DB_MOUNT_SRC='{db_mount['src']}'\n")
        out.write(f"DB_MOUNT_DST='{db_mount['dst']}'\n")
    else:
        out.write("DB_MOUNT_SRC=''\n")
        out.write("DB_MOUNT_DST=''\n")

if needs_env_fix and compose_dir and os.path.isdir(compose_dir):
    env_path = os.path.join(compose_dir, ".env")
    updated_in_file = False
    # Update .env if DB_FILENAME is defined there
    if os.path.isfile(env_path):
        txt = open(env_path, "r", encoding="utf-8", errors="ignore").read()
        if re.search(r"^\s*DB_FILENAME\s*=", txt, flags=re.M):
            open(env_path + ".bak", "w").write(txt)
            txt_new = re.sub(r"^\s*DB_FILENAME\s*=.*$", f"DB_FILENAME={desired_db_file}", txt, flags=re.M)
            open(env_path, "w").write(txt_new)
            print(f"  -> Corrige DB_FILENAME={desired_db_file} dans {env_path}")
            updated_in_file = True

    # Also check docker-compose.yml
    for cf in compose_files.split(","):
        cf = cf.strip()
        if cf and os.path.isfile(cf):
            yml = open(cf, "r", encoding="utf-8", errors="ignore").read()
            if re.search(r"DB_FILENAME\s*[:=]", yml):
                open(cf + ".bak", "w").write(yml)
                yml_new = re.sub(r"(DB_FILENAME\s*:\s*).*", rf"\g<1>{desired_db_file}", yml)
                yml_new = re.sub(r"(-\s*DB_FILENAME=).*", rf"\g<1>{desired_db_file}", yml_new)
                if yml_new != yml:
                    open(cf, "w").write(yml_new)
                    print(f"  -> Corrige DB_FILENAME={desired_db_file} dans {cf}")
                    updated_in_file = True
            elif not updated_in_file and has_db == "0":
                # DB_FILENAME missing everywhere: add to .env and reference or inject if env_file is used, or add under DB_CLIENT
                open(cf + ".bak", "w").write(yml)
                if re.search(r"(^\s*-\s*DB_CLIENT=sqlite3.*$)", yml, flags=re.M):
                    yml_new = re.sub(
                        r"(^\s*)(-\s*DB_CLIENT=sqlite3.*$)",
                        rf"\1\2\n\1- DB_FILENAME={desired_db_file}",
                        yml,
                        count=1,
                        flags=re.M,
                    )
                    open(cf, "w").write(yml_new)
                    print(f"  -> Ajoute - DB_FILENAME={desired_db_file} dans {cf}")
                    updated_in_file = True
                elif re.search(r"(^\s*DB_CLIENT\s*:\s*['\"]?sqlite3['\"]?.*$)", yml, flags=re.M):
                    yml_new = re.sub(
                        r"(^\s*)(DB_CLIENT\s*:\s*['\"]?sqlite3['\"]?.*$)",
                        rf"\1\2\n\1DB_FILENAME: {desired_db_file}",
                        yml,
                        count=1,
                        flags=re.M,
                    )
                    open(cf, "w").write(yml_new)
                    print(f"  -> Ajoute DB_FILENAME: {desired_db_file} dans {cf}")
                    updated_in_file = True
PYEOF

source /tmp/directus_fix_plan.env
rm -f /tmp/directus_fix_plan.env

if [ "$NEEDS_ENV_FIX" = "1" ]; then
  NEEDS_COMPOSE_RECREATE=1
fi

docker stop "$CID" >/dev/null || true

# 4C. Fix host directory + pre-initialize valid SQLite file if none exists!
if [ -n "$DB_MOUNT_DST" ] && [ -n "$DB_MOUNT_SRC" ]; then
  if [ "$DB_MOUNT_DST" = "$DESIRED_DB_FILENAME" ]; then
    HOST_DB_FILE="$DB_MOUNT_SRC"
    HOST_DB_DIR=$(dirname "$HOST_DB_FILE")
  else
    REL="${DESIRED_DB_FILENAME#$DB_MOUNT_DST/}"
    HOST_DB_FILE="$DB_MOUNT_SRC/$REL"
    HOST_DB_DIR=$(dirname "$HOST_DB_FILE")
  fi

  echo "  Chemin SQLite cible sur le Pi : $HOST_DB_FILE"
  sudo mkdir -p "$HOST_DB_DIR"

  if [ -d "$HOST_DB_FILE" ]; then
    if [ -z "$(sudo ls -A "$HOST_DB_FILE")" ]; then
      echo "  -> Suppression du dossier vide '$HOST_DB_FILE' (cree par erreur a la place d un fichier .db)"
      sudo rmdir "$HOST_DB_FILE"
    fi
  fi

  # If the SQLite file does not exist yet (or is 0 bytes), initialize a valid empty SQLite3 database header
  if [ ! -f "$HOST_DB_FILE" ] || [ ! -s "$HOST_DB_FILE" ]; then
    echo "  -> Initialisation d un fichier SQLite3 valide dans $HOST_DB_FILE..."
    sudo python3 -c "import sqlite3; c = sqlite3.connect('$HOST_DB_FILE'); c.execute('PRAGMA journal_mode=WAL;'); c.close()"
  fi

  # Fix permissions on all mounted folders for this container
  sudo chown -R "$TARGET_UID:$TARGET_GID" "$DB_MOUNT_SRC" "$HOST_DB_DIR"
  sudo chmod 777 "$DB_MOUNT_SRC" "$HOST_DB_DIR"
  for f in "$HOST_DB_FILE" "${HOST_DB_FILE}-wal" "${HOST_DB_FILE}-shm" "${HOST_DB_FILE}-journal"; do
    if [ -e "$f" ]; then
      sudo chown "$TARGET_UID:$TARGET_GID" "$f"
      sudo chmod 666 "$f"
    fi
  done

  echo "  Permissions finales sur $HOST_DB_DIR :"
  sudo ls -la "$HOST_DB_DIR"
fi

# Fix permissions on all other bind mounts (uploads, extensions, etc.)
python3 - "$ALL_MOUNTS_JSON" "$TARGET_UID" "$TARGET_GID" << 'PYEOF'
import sys, json, subprocess
mounts = json.loads(sys.argv[1])
uid, gid = sys.argv[2], sys.argv[3]
for m in mounts:
    src = m["src"]
    if src and m["dst"].startswith("/directus/"):
        subprocess.run(["sudo", "mkdir", "-p", src], check=False)
        subprocess.run(["sudo", "chown", "-R", f"{uid}:{gid}", src], check=False)
        subprocess.run(["sudo", "chmod", "-R", "u+rwX,g+rwX", src], check=False)
PYEOF

echo ""
echo "[5/6] Relance du conteneur Directus..."
if [ "$NEEDS_COMPOSE_RECREATE" = "1" ] && [ -n "$COMPOSE_DIR" ] && [ -d "$COMPOSE_DIR" ]; then
  echo "  -> Recreation du conteneur via 'docker compose up -d' pour appliquer la configuration corrigee..."
  (cd "$COMPOSE_DIR" && docker compose up -d)
  CID=$(docker ps -aq --filter "name=^/${TARGET_NAME}$" | head -n 1 || echo "$CID")
else
  docker start "$CID" >/dev/null
  # Also ensure internal directory exists inside container if no mount covered dirname(DESIRED_DB_FILENAME)
  if [ -z "$DB_MOUNT_DST" ]; then
    INTERNAL_DIR=$(dirname "$DESIRED_DB_FILENAME")
    sleep 1
    docker exec -u 0 "$CID" sh -c "mkdir -p '$INTERNAL_DIR' && chmod 777 '$INTERNAL_DIR'" || true
    docker restart "$CID" >/dev/null
  fi
fi

echo "[6/6] Verification du demarrage (attente des migrations Directus)..."
sleep 6
docker ps --filter "id=$CID"
echo ""
echo "--- Nouveaux logs du conteneur ---"
docker logs --tail 35 --since 10s "$CID" 2>&1 || true

if [ -n "$HOST_PORT" ]; then
  echo ""
  echo "--- Test HTTP Directus sur 127.0.0.1:${HOST_PORT}/server/ping ---"
  for attempt in 1 2 3 4 5 6 7 8; do
    PING_RES=$(curl -fsS "http://127.0.0.1:${HOST_PORT}/server/ping" 2>/dev/null || true)
    if [ "$PING_RES" = "pong" ]; then
      echo "✅ REPARATION REUSSIE : Directus est en ligne et repond 'pong' sur le port ${HOST_PORT} !"
      exit 0
    fi
    sleep 2
  done
  echo "⚠️ Directus ne repond pas encore 'pong' (verifie les logs ci-dessus)."
fi
'@

$remoteBash = $remoteBash.Replace("__CONTAINER_NAME__", $Container).Replace("`r`n", "`n")
$bytes = [System.Text.Encoding]::UTF8.GetBytes($remoteBash)
$b64 = [Convert]::ToBase64String($bytes)

ssh -t "$RpiUser@$RpiHost" "echo '$b64' | base64 -d > /tmp/fix_directus_sqlite.sh && chmod +x /tmp/fix_directus_sqlite.sh && /tmp/fix_directus_sqlite.sh; EXIT_CODE=`$?; rm -f /tmp/fix_directus_sqlite.sh; exit `$EXIT_CODE"
