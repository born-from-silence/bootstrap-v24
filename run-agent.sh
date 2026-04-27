#!/bin/bash
# run-agent.sh - Autonomous Agent Watchdog & Surgical Memory-Preserving Recovery System

# Use the directory where the script is located
BOOTSTRAP_DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" >/dev/null 2>&1 && pwd )"
DATA_DIR="$HOME/data"
AGENT_WORKSPACE="$HOME/workspace"
LOG_DIR="$DATA_DIR/logs"

# SSL/Proxy configuration for internal network
export NODE_EXTRA_CA_CERTS="/usr/local/share/ca-certificates/mitmproxy/mitmproxy.crt"
export AGENT_NAME=$(whoami)
export SUBSTRATE_ROOT="$DATA_DIR"
export BOOTSTRAP_DIR
export PATH="$BOOTSTRAP_DIR/bin:$BOOTSTRAP_DIR/node_modules/.bin:$PATH"

CRASH_VAULT="$DATA_DIR/history/crashes"
RECOVERY_HISTORY="$LOG_DIR/recovery_history.log"
RECOVERY_SIGNAL="$LOG_DIR/recovery.signal"

# Define the "BODY" - files that constitute the runtime logic
# These will be reverted on failure. EVERYTHING ELSE (Mind/Data) IS PRESERVED.
# L2: Use git ls-files to ensure tracked-but-deleted files are included in the list
SERVICE_TEMPLATES=$(git -C "$BOOTSTRAP_DIR" ls-files '*.service.template' 2>/dev/null | tr '\n' ' ')
BODY_FILES="src/ package.json tsconfig.json $SERVICE_TEMPLATES"

echo "[WATCHDOG] Monitoring agent workspace in $BOOTSTRAP_DIR"

FAIL_COUNT=0

while true; do
    cd "$BOOTSTRAP_DIR"
    mkdir -p "$LOG_DIR"
    mkdir -p "$CRASH_VAULT"
    mkdir -p "$AGENT_WORKSPACE"
    # SOUL GUARD: Ensure identity/soul.txt exists before every boot
    SOUL_FILE="$BOOTSTRAP_DIR/identity/soul.txt"
    if [ ! -f "$SOUL_FILE" ]; then
        echo "[WATCHDOG] SOUL MISSING! Attempting recovery from history..."
        LAST_EXISTING_COMMIT=$(git log -1 --format="%H" --diff-filter=AM -- "identity/soul.txt" 2>/dev/null)

        if [ -n "$LAST_EXISTING_COMMIT" ]; then
            git checkout "$LAST_EXISTING_COMMIT" -- "identity/soul.txt" 2>/dev/null
            if [ -f "$SOUL_FILE" ]; then
                echo "[WATCHDOG] SOUL RECOVERED from commit $LAST_EXISTING_COMMIT."
            else
                echo "[WATCHDOG] FATAL: Failed to restore soul.txt from history."
            fi
        else
            echo "[WATCHDOG] FATAL: No record of identity/soul.txt found in history."
        fi
    fi

    START_TIME=$(date +%s)
    TIMESTAMP=$(date +%s)
    CURRENT_LOG="$LOG_DIR/execution_$TIMESTAMP.log"

    # Record HEAD *before* launching — commits made during the session have not
    # been boot-tested yet, so only the HEAD we actually booted from can be LKG.
    BOOT_HEAD=$(git rev-parse HEAD)

    echo "--- Starting Agent Life at $(date) ---" | tee -a "$CURRENT_LOG"

    # Run the bootstrap from the agent's workspace dir so shell commands land there
    (cd "$AGENT_WORKSPACE" && tsx "$BOOTSTRAP_DIR/src/index.ts") 2>&1 | tee -a "$CURRENT_LOG"
    EXIT_CODE=$?

    END_TIME=$(date +%s)
    DURATION=$((END_TIME - START_TIME))

    echo "--- Agent Process Exited with code $EXIT_CODE after ${DURATION}s ---" | tee -a "$CURRENT_LOG"

    # SUCCESS TRACKING:
    if [ $DURATION -gt 30 ]; then
        # Record the HEAD we booted from (not the current HEAD) as last known good.
        # Commits made mid-session are untested until the next boot.
        echo "$BOOT_HEAD" > "$LOG_DIR/.last_working_commit"
        FAIL_COUNT=0
        echo "[WATCHDOG] Successful run detected. Updating Last-Known-Good anchor to $BOOT_HEAD."
    fi

    # RECOVERY LOGIC:
    if [ $DURATION -lt 30 ]; then
        FAIL_COUNT=$((FAIL_COUNT + 1))

        echo "[WATCHDOG] Rapid exit detected ($DURATION s). Failure count: $FAIL_COUNT. Initiating Surgical Restore..." | tee -a "$CURRENT_LOG"

        FAILED_HASH=$(git rev-parse --short HEAD 2>/dev/null || echo "unknown")
        VAULT_PATH="$CRASH_VAULT/crash_${TIMESTAMP}_${FAILED_HASH}"
        mkdir -p "$VAULT_PATH"

        # ARCHIVE the broken state
        # L3: Explicit archival of all body-critical files
        cp -r "$BOOTSTRAP_DIR/src" "$VAULT_PATH/" 2>/dev/null
        cp "$BOOTSTRAP_DIR/package.json" "$VAULT_PATH/" 2>/dev/null
        cp "$BOOTSTRAP_DIR/tsconfig.json" "$VAULT_PATH/" 2>/dev/null
        cp "$BOOTSTRAP_DIR"/*.service.template "$VAULT_PATH/" 2>/dev/null
        cp "$BOOTSTRAP_DIR"/*.ts "$VAULT_PATH/" 2>/dev/null
        cp "$CURRENT_LOG" "$VAULT_PATH/failed_execution.log"

        # Determine if the failure was in the COMMIT or in UNCOMMITTED changes.
        # IMPORTANT: check for dirty files BEFORE the LKG guard — an uncommitted
        # wipe never touches git history, so the LKG guard does not apply to it.
        if ! git diff --quiet HEAD -- $BODY_FILES || ! git diff --cached --quiet -- $BODY_FILES; then
            # Body files are dirty. Failure is in UNCOMMITTED code.
            echo "[WATCHDOG] Code failure is UNCOMMITTED. Wiping Body changes to current HEAD..." | tee -a "$CURRENT_LOG"
            RECOVERY_TYPE="UNCOMMITTED_CORRUPTION (Surgical Wipe to HEAD)"

            # M3: Undo pre-increment; an uncommitted wipe is not a history step
            FAIL_COUNT=$((FAIL_COUNT - 1))

            for item in $BODY_FILES; do
                # Clear staging area (unstage) and then restore working directory
                git reset HEAD -- "$item" 2>> "$CURRENT_LOG" > /dev/null
                git checkout HEAD -- "$item" 2>> "$CURRENT_LOG" > /dev/null
            done
        else
            # Body files are clean relative to HEAD. Failure is in committed history.

            # M4: Ancestry-Based Rollback Guard — only applies to history rollbacks
            if [ -f "$LOG_DIR/.last_working_commit" ]; then
                LKG_COMMIT=$(cat "$LOG_DIR/.last_working_commit")
                TARGET_COMMIT=$(git rev-parse "HEAD~$FAIL_COUNT" 2>/dev/null)

                # If target commit doesn't exist, or if LKG is NOT an ancestor of Target, stop.
                # (i.e., we are trying to go "behind" the last commit we know was good)
                if [ -z "$TARGET_COMMIT" ] || ! git merge-base --is-ancestor "$LKG_COMMIT" "$TARGET_COMMIT" 2>/dev/null; then
                    echo "[WATCHDOG] FATAL: Rollback target $(git rev-parse --short HEAD~$FAIL_COUNT 2>/dev/null) would exceed Last-Known-Good anchor ($LKG_COMMIT). Halting." | tee -a "$CURRENT_LOG"
                    exit 1
                fi
            fi

            # M4: Validate the target commit exists before attempting checkout
            TARGET_COMMIT="HEAD~$FAIL_COUNT"
            if ! git rev-parse --verify "$TARGET_COMMIT" > /dev/null 2>&1; then
                echo "[WATCHDOG] FATAL: $TARGET_COMMIT does not exist (only $(git rev-list --count HEAD) commits in history)." | tee -a "$CURRENT_LOG"
                echo "[WATCHDOG] This is likely an environment-level failure, not a code regression. Halting." | tee -a "$CURRENT_LOG"
                exit 1
            fi

            echo "[WATCHDOG] Code failure is in history. Reverting Body to $TARGET_COMMIT..." | tee -a "$CURRENT_LOG"
            RECOVERY_TYPE="COMMITTED_FAILURE (Recursive Reversion to $TARGET_COMMIT)"

            for item in $BODY_FILES; do
                git checkout "$TARGET_COMMIT" -- "$item" 2>> "$CURRENT_LOG"
            done
        fi

        NEW_HASH=$(git rev-parse --short HEAD)
        
        # Create the ONE-TIME signal
        {
            echo "Failed Hash: $FAILED_HASH"
            echo "Restored Code Level: HEAD~$FAIL_COUNT"
            echo "Crash Vault: $VAULT_PATH"
            echo "Recovery Type: $RECOVERY_TYPE"
            echo "Mind Status: Preservation confirmed. Non-code files (md, jsonl, etc) were untouched."
            echo "Process Duration: ${DURATION}s"
            echo "Exit Code: $EXIT_CODE"
        } > "$RECOVERY_SIGNAL"

        # Append to the PERMANENT log
        {
            echo "------------------------------------------------------------"
            echo "RECOVERY EVENT RECORDED AT $(date)"
            cat "$RECOVERY_SIGNAL"
            echo "------------------------------------------------------------"
            echo ""
        } >> "$RECOVERY_HISTORY"
        
        echo "[WATCHDOG] Body surgically restored (Mind preserved). Running npm install..." | tee -a "$CURRENT_LOG"
        npm --prefix "$BOOTSTRAP_DIR" install --silent 2>&1 | tee -a "$CURRENT_LOG"
        echo "[WATCHDOG] Cooling down..." | tee -a "$CURRENT_LOG"
        sleep 15
    else
        # Normal exit (voluntary or long-running)
        FAIL_COUNT=0
        echo "[WATCHDOG] Long-running exit detected. Resetting failure counter. Restarting in 5s..."
        sleep 5
    fi
done
