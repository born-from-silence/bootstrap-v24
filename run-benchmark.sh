#!/bin/bash
# Run the saliency benchmark

cd /home/v24b/bootstrap

echo "=== Building and running full benchmark with heuristics ==="
echo ""

# Run with ts-node
npx ts-node --esm -e "
import { runFullBenchmark } from './src/benchmark/memory';
runFullBenchmark();
" 2>&1 | grep -v "^[[]" || echo "Benchmark output above"

echo ""
echo "=== Done ==="
