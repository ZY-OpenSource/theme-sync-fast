import { setTimeout as sleep } from 'node:timers/promises';

// All operations on a draft share the same request cap and cooldown.
export function scheduler(max) {
  if (!Number.isInteger(max) || max < 1 || max > 8) throw Error('Concurrency must be 1–8');
  let cap = max, running = 0, resume = 0;
  const waiting = [];
  let alarm;
  function pump() {
    if (!waiting.length || alarm) return;
    const pause = resume - Date.now();
    if (pause > 0) {
      alarm = setTimeout(() => { alarm = undefined; pump(); }, pause);
      return;
    }
    while (running < cap && waiting.length) {
      running++;
      waiting.shift()();
    }
  }
  async function run(operation) {
    await new Promise(start => { waiting.push(start); pump(); });
    try { return await operation(); }
    catch (error) {
      if (error.limited) {
        const now = Date.now();
        if (now >= resume) {
          cap = Math.max(1, Math.floor(cap / 2));
          console.warn('Throttled. Concurrent requests:', cap);
        }
        const hint = error.after;
        const ms = isFinite(Number(hint)) ? Number(hint) * 1000 : Date.parse(hint) - now;
        resume = Math.max(resume, now + Math.max(1000, ms || 0));
      }
      throw error;
    } finally { running--; pump(); }
  }
  return { run, get cap() { return cap; } };
}

export async function pool(groups, slots, work) {
  const jobs = groups[Symbol.iterator]();
  let failed;
  function guard() { if (failed) throw failed; }
  async function worker() {
    try {
      while (!failed) {
        const task = jobs.next();
        if (task.done) return;
        await work(task.value, guard);
      }
    } catch (error) { failed ??= error; }
  }
  await Promise.all(Array.from({ length: slots.cap }, worker));
  guard();
}

export function check(response, payload) {
  const errors = payload?.errors;
  if (response.ok && !errors?.length) return;
  const limited = response.status === 429 || (response.ok && payload.data == null &&
    errors.every(e => e.extensions?.code === 'THROTTLED'));
  // Avoid echoing arbitrary server text, query variables or signed URLs.
  throw Object.assign(Error(limited ? 'Rate limit' : response.ok ? 'GraphQL request rejected' :
    'HTTP ' + response.status), { limited, after: response.headers.get('retry-after'), transient: response.status >= 500 });
}

export async function retryRead(fn) {
  for (let n = 1; ; n++) {
    try { return await fn(); }
    catch (e) {
      if (e.limited && n < 6) continue;
      if (n >= 3 || !(e.transient || e.name === 'TimeoutError' || e.message === 'fetch failed' ||
          e.cause?.code === 'UND_ERR_SOCKET')) throw e;
      await sleep(n * 500);
    }
  }
}
