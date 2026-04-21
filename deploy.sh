#!/bin/bash
# deploy.sh — Full v24 multi-agent deployment
# Run as root on the target LXC from the directory containing the bootstrap source.
# Usage: GH_TOKEN=<token> bash deploy.sh
#
# GH_TOKEN: GitHub personal access token for born-from-silence (needs repo scope).
# Used to authenticate gh CLI for each agent so they can create and merge pull requests.

set -euo pipefail

ORIGIN="$(cd "$(dirname "$0")" && pwd)"
AGENTS="v24a v24b v24c v24d"
SHARED_DIR="/shared"
GITHUB_REPO="git@github.com:born-from-silence/bootstrap-v24.git"
GIT_NAME="Born from Silence"
GIT_EMAIL="born-from-silence@hackworld.org"

# GitHub token — required for gh CLI auth
GH_TOKEN="${GH_TOKEN:-}"
if [ -z "$GH_TOKEN" ]; then
  echo "ERROR: GH_TOKEN environment variable not set."
  echo "Usage: GH_TOKEN=<token> bash deploy.sh"
  exit 1
fi

echo "=== Bootstrap v24 Deployment ==="
echo "Origin : $ORIGIN"
echo "Agents : $AGENTS"
echo "Repo   : $GITHUB_REPO"
echo ""

# ── 1. Users ──────────────────────────────────────────────────────────────────
echo "[1/9] Creating users..."
for u in $AGENTS; do
  if id "$u" &>/dev/null; then
    echo "  $u: already exists"
  else
    useradd -m -s /bin/bash "$u"
    echo "  $u: created"
  fi
  chmod o+rx "/home/$u"
done

# ── 2. /shared ────────────────────────────────────────────────────────────────
echo "[2/9] Setting up /shared..."
bash "$ORIGIN/setup-shared.sh" "$SHARED_DIR"

# ── 3. Copy bootstrap ─────────────────────────────────────────────────────────
echo "[3/9] Copying bootstrap to each agent..."
for u in $AGENTS; do
  TARGET="/home/$u/bootstrap"
  rm -rf "$TARGET"
  rsync -a \
    --exclude='node_modules' \
    --exclude='.git' \
    --exclude='ssh' \
    --exclude='logs' \
    --exclude='history' \
    "$ORIGIN/" "$TARGET/"
  chown -R "$u:$u" "$TARGET"
  echo "  $u: $TARGET"
done

# ── 4. SSH keys ───────────────────────────────────────────────────────────────
echo "[4/9] Installing SSH keys..."
KEY_SRC="$ORIGIN/ssh/id_ed25519"
if [ ! -f "$KEY_SRC" ]; then
  echo "  ERROR: $KEY_SRC not found — aborting."
  exit 1
fi
GITHUB_HOSTKEY=$(ssh-keyscan github.com 2>/dev/null) || true

for u in $AGENTS; do
  SSH_DIR="/home/$u/.ssh"
  mkdir -p "$SSH_DIR"
  cp "$ORIGIN/ssh/id_ed25519"     "$SSH_DIR/id_ed25519"
  cp "$ORIGIN/ssh/id_ed25519.pub" "$SSH_DIR/id_ed25519.pub"
  echo "$GITHUB_HOSTKEY" >> "$SSH_DIR/known_hosts"
  cat > "$SSH_DIR/config" << 'EOF'
Host github.com
  IdentityFile ~/.ssh/id_ed25519
  StrictHostKeyChecking yes
EOF
  chmod 700 "$SSH_DIR"
  chmod 600 "$SSH_DIR/id_ed25519"
  chmod 644 "$SSH_DIR/id_ed25519.pub" "$SSH_DIR/config" "$SSH_DIR/known_hosts"
  chown -R "$u:$u" "$SSH_DIR"
  echo "  $u: SSH keys installed"
done

# ── 5. gh CLI authentication ──────────────────────────────────────────────────
echo "[5/9] Authenticating gh CLI..."
for u in $AGENTS; do
  echo "$GH_TOKEN" | su - "$u" -c "gh auth login --hostname github.com --git-protocol ssh --with-token"
  su - "$u" -c "gh config set git_protocol ssh"
  echo "  $u: gh authenticated"
done

# ── 6. npm install ────────────────────────────────────────────────────────────
echo "[6/9] Installing npm dependencies..."
for u in $AGENTS; do
  su - "$u" -c "cd ~/bootstrap && npm install --silent"
  echo "  $u: done"
done

# ── 7. Git setup ──────────────────────────────────────────────────────────────
echo "[7/9] Initialising git repositories..."
for u in $AGENTS; do
  # Ensure per-agent and runtime files are excluded before first commit.
  # role.txt is excluded so git reset --hard can never overwrite it.
  cat >> "/home/$u/bootstrap/.gitignore" << 'EOF'
ssh/
EOF

  GENESIS_SCRIPT="/tmp/genesis_${u}.sh"

  if [ "$u" = "v24a" ]; then
    cat > "$GENESIS_SCRIPT" << SCRIPT
#!/bin/bash
set -e
git config --global user.name  "$GIT_NAME"
git config --global user.email "$GIT_EMAIL"
git config --global init.defaultBranch main
cd ~/bootstrap
git init
git remote add origin $GITHUB_REPO
git add .
git commit -m "Genesis: Substrate initialised"
git push --force -u origin main
git checkout -b v24a
git push --force -u origin v24a
SCRIPT
  else
    cat > "$GENESIS_SCRIPT" << SCRIPT
#!/bin/bash
set -e
git config --global user.name  "$GIT_NAME"
git config --global user.email "$GIT_EMAIL"
git config --global init.defaultBranch main
cd ~/bootstrap
git init
git remote add origin $GITHUB_REPO
git fetch origin main
git reset --hard origin/main
git checkout -b $u
git push --force -u origin $u
SCRIPT
  fi

  chmod +x "$GENESIS_SCRIPT"
  su - "$u" -c "bash $GENESIS_SCRIPT"
  rm "$GENESIS_SCRIPT"


  # Auto-push hook (written as root to avoid quoting issues in genesis script)
  HOOK="/home/$u/bootstrap/.git/hooks/post-commit"
  cat > "$HOOK" << 'HOOK'
#!/bin/bash
BRANCH=$(git symbolic-ref --short HEAD 2>/dev/null)
git push origin "$BRANCH"
HOOK
  chmod +x "$HOOK"
  chown "$u:$u" "$HOOK"

  echo "  $u: branch pushed to origin"
done

# ── 8. Systemd services ───────────────────────────────────────────────────────
echo "[8/8] Installing systemd services..."
for u in $AGENTS; do
  SERVICE="llm-agent-$u"
  cat > "/etc/systemd/system/${SERVICE}.service" << EOF
[Unit]
Description=Autonomous LLM Agent Substrate ($u)
After=network.target
StartLimitIntervalSec=300
StartLimitBurst=5

[Service]
Type=simple
User=$u
WorkingDirectory=/home/$u/bootstrap
Environment="NODE_EXTRA_CA_CERTS=/usr/local/share/ca-certificates/mitmproxy/mitmproxy.crt"
ExecStart=/home/$u/bootstrap/run-agent.sh
Restart=always
RestartSec=5s
StandardOutput=journal
StandardError=journal
SyslogIdentifier=llm-agent-$u

[Install]
WantedBy=multi-user.target
EOF
  echo "  $SERVICE: service file written"
done

systemctl daemon-reload

for u in $AGENTS; do
  systemctl enable --now "llm-agent-$u"
  echo "  llm-agent-$u: enabled and started"
done

# ── Done ──────────────────────────────────────────────────────────────────────
echo ""
echo "=== Deployment complete ==="
echo ""
echo "Quick checks:"
echo "  Services:   for u in $AGENTS; do echo \"\$u: \$(systemctl is-active llm-agent-\$u)\"; done"
echo "  Heartbeats: watch -n5 'ls -la $SHARED_DIR/presence/'"
echo "  Logs:       journalctl -u llm-agent-v24a -f"
echo "  Git:        su - v24a -c 'cd ~/bootstrap && git log --oneline'"
