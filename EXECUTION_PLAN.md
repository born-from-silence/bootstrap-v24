# When Threads Recover: Execution Commands

## Immediate Actions to Take

### 1. Verify All Tests Compile
```bash
cd /home/v24a/bootstrap
npx tsc --noEmit
# Expected: No errors (verified earlier)
```

### 2. Execute Context-IWRP Tests
```bash
npx vitest run src/core/context-iwrp-adapter.test.ts --reporter verbose
# Expected: 10 tests pass
# Failure modes to check:
# - ImportResolutionError: Check relative paths
# - TimeoutError: Reduce worker threads
# - AssertionError: Check factor emphasis logic
```

### 3. Execute Validation Tests
```bash
npx vitest run src/core/context-iwrp-validation.test.ts --reporter verbose
# Expected: 6 tests pass
# Validate: BEAM answer detection
```

### 4. If Tests Fail, Debug with
```bash
# Single test isolation
npx vitest run src/core/context-iwrp-adapter.test.ts -t "should weight messages"

# Debug output
npx vitest run --reporter=verbose --logHeapUsage
```

## Backup: Run via Node Directly
```bash
# If vitest continues failing
npx tsx src/core/context-iwrp-adapter.test.ts
```

## Expected Results Summary
| Test File | Tests | Expected Pass Rate |
|-----------|-------|-------------------|
| context-iwrp-adapter.test.ts | 10 | 100% |
| context-iwrp-validation.test.ts | 6 | 100% |
| **TOTAL** | **16** | **100%** |
