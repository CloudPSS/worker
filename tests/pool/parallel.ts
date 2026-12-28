import { jest } from '@jest/globals';
import { WorkerPool, type WorkerInterface } from '../../dist/pool/index.js';
import { type WorkerAPI, WORKER_SOURCE } from './.helper.ts';

describe('should work with correct parallelism', () => {
    const POOL = new WorkerPool<WorkerInterface<WorkerAPI>>(() => WORKER_SOURCE);
    const MAX_WORKERS = POOL.options.maxWorkers;

    afterEach(() => {
        POOL[Symbol.dispose]();
        jest.useRealTimers();
    });

    it('worker count', () => {
        expect(MAX_WORKERS).toBeGreaterThan(0);
    });

    it.each([
        ['some', Math.max(1, MAX_WORKERS - 1), true],
        ['MAX_WORKERS', MAX_WORKERS, false],
        ['over MAX_WORKERS', MAX_WORKERS + 10, false],
    ] as const)('run %s tasks', async (_, count, warm) => {
        if (warm) {
            await POOL.call('echo', [0]);
            expect(POOL.status()).toEqual({ idle: 1, busy: 0, initializing: 0, total: 1 });
        }

        const data = Array.from({ length: count }, (_, i) => i);
        jest.useFakeTimers();
        const calls = Promise.all(data.map((value) => POOL.call('echo', [value])));
        const initial = POOL.status();
        // Trigger expansion before the first reply can make a worker available again.
        jest.runOnlyPendingTimers();
        jest.useRealTimers();

        await expect(calls).resolves.toEqual(data);
        expect(initial).toEqual({ idle: 0, busy: warm ? 1 : 0, initializing: warm ? 0 : 1, total: 1 });
        const total = Math.min(count, MAX_WORKERS);
        expect(POOL.status()).toEqual({ idle: total, busy: 0, initializing: 0, total });
    });
});

describe('worker creation delay', () => {
    const pool = new WorkerPool(() => WORKER_SOURCE, { maxWorkers: 2, creationDelay: 5 });

    afterEach(() => {
        pool.destroy();
        jest.useRealTimers();
    });

    it('reuses a worker returned during the delay', async () => {
        const first = await pool.borrowWorker();
        jest.useFakeTimers();
        const next = pool.borrowWorker();
        await jest.advanceTimersByTimeAsync(4);
        expect(pool.status().total).toBe(1);
        pool.returnWorker(first);
        await jest.advanceTimersByTimeAsync(1);
        await expect(next).resolves.toBe(first);
        expect(pool.status()).toEqual({ idle: 0, busy: 1, initializing: 0, total: 1 });
    });

    it('creates another worker if the first is still busy after the delay', async () => {
        const first = await pool.borrowWorker();
        jest.useFakeTimers();
        const next = pool.borrowWorker();
        await jest.advanceTimersByTimeAsync(4);
        expect(pool.status().total).toBe(1);
        jest.advanceTimersByTime(1);
        jest.useRealTimers();
        await expect(next).resolves.not.toBe(first);
        expect(pool.status()).toEqual({ idle: 0, busy: 2, initializing: 0, total: 2 });
    });
});
