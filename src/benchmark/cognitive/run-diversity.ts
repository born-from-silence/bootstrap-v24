import { DiversityBenchmark } from "./diversity-benchmark";

const benchmark = new DiversityBenchmark();
benchmark.runFullBenchmark(10, 60, 1.1).then(result => {
  console.log("\n=== DIVERSITY BENCHMARK RESULTS ===\n");
  console.log(JSON.stringify(result, null, 2));
}).catch(console.error);
