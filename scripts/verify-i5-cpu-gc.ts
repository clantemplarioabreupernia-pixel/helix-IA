import os from 'node:os';
import { createSoABuffer } from '../src/utils/helixSignal';

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return Number(sorted[idx].toFixed(4));
}

function main(): void {
  const scales = [64, 4096, 65536, 262144, 1_000_000];
  const rows = [];

  for (const cap of scales) {
    const trials = cap <= 65536 ? 25 : 10;
    const memBefore = process.memoryUsage();
    const cpuBefore = process.cpuUsage();

    const buf = createSoABuffer(cap);
    const timesMs: number[] = [];

    for (let t = 0; t < trials; t++) {
      const t0 = performance.now();
      let acc = 0;
      for (let i = 0; i < cap; i++) {
        const x = buf.x[i] + 0.01;
        buf.x[i] = x;
        acc += x;
      }
      if (acc === -1) console.log(acc);
      timesMs.push(performance.now() - t0);
    }

    const cpuDelta = process.cpuUsage(cpuBefore);
    const memAfter = process.memoryUsage();
    timesMs.sort((a, b) => a - b);

    rows.push({
      cells: cap,
      trials,
      soaBufferBytes: buf.backingBuffer.byteLength,
      soaBufferMB: Number((buf.backingBuffer.byteLength / (1024 * 1024)).toFixed(3)),
      rssBeforeMB: Number((memBefore.rss / (1024 * 1024)).toFixed(3)),
      rssAfterMB: Number((memAfter.rss / (1024 * 1024)).toFixed(3)),
      rssDeltaMB: Number(((memAfter.rss - memBefore.rss) / (1024 * 1024)).toFixed(3)),
      heapDeltaMB: Number(((memAfter.heapUsed - memBefore.heapUsed) / (1024 * 1024)).toFixed(3)),
      externalDeltaMB: Number(((memAfter.external - memBefore.external) / (1024 * 1024)).toFixed(3)),
      arrayBuffersDeltaMB: Number(((memAfter.arrayBuffers - memBefore.arrayBuffers) / (1024 * 1024)).toFixed(3)),
      cpuUserMs: Number((cpuDelta.user / 1000).toFixed(3)),
      cpuSysMs: Number((cpuDelta.system / 1000).toFixed(3)),
      p50Ms: percentile(timesMs, 50),
      p95Ms: percentile(timesMs, 95),
      p99Ms: percentile(timesMs, 99),
      wallTotalMs: Number(timesMs.reduce((a, b) => a + b, 0).toFixed(3)),
    });
  }

  console.log(
    JSON.stringify(
      {
        hardware: {
          arch: os.arch(),
          vcpus: os.cpus().length,
          totalMemGiB: Number((os.totalmem() / 1024 ** 3).toFixed(2)),
          platform: os.platform(),
          release: os.release(),
          nodeVersion: process.version,
        },
        perfAvailable: false,
        rows,
      },
      null,
      2,
    ),
  );
}

main();
