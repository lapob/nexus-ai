/**
 * @module remote/program-history
 * @description Quali programmi pesavano nell'ultima ora, un punto al minuto, per il segno di Control che si apre con due dita.
 *
 * Riusa i campioni che la scatola nera legge già ogni cinque secondi: nessun processo in più. A riposo quei sensori sono
 * spenti e il minuto manca, perché non pesava nulla. Solo in memoria: i nomi dei programmi non si scrivono mai su disco.
 */
const MINUTE_MS = 60_000;
const MINUTES = 60;
const KEPT = 4;
const LISTS = Object.freeze(['cpu', 'gpu', 'memory']);

function createProgramHistory({ now = Date.now } = {}) {
  const minutes = [];
  let open = null;

  function close() {
    if (!open) return;
    const { minute, samples, gpu, totals } = open;
    open = null;
    const programs = {};
    for (const kind of LISTS) {
      // La media sul minuto intero: chi è comparso un attimo pesa per un attimo.
      programs[kind] = [...totals[kind]].map(([name, value]) => ({ name, value: Math.round((value / samples) * 10) / 10 }))
        .sort((one, two) => two.value - one.value).slice(0, KEPT);
    }
    minutes.push({ at: minute * MINUTE_MS, gpu: Math.round(gpu / samples), cpu: Math.min(100, Math.round(programs.cpu.reduce((sum, { value }) => sum + value, 0))), programs });
    trim();
  }

  function trim() {
    const oldest = Math.floor(now() / MINUTE_MS) - MINUTES;
    while (minutes.length && minutes[0].at / MINUTE_MS < oldest) minutes.shift();
  }

  return Object.freeze({
    note(activity) {
      if (!activity?.programs) return;
      const minute = Math.floor(now() / MINUTE_MS);
      if (open && open.minute !== minute) close();
      open ||= { minute, samples: 0, gpu: 0, totals: Object.fromEntries(LISTS.map((kind) => [kind, new Map()])) };
      open.samples += 1;
      open.gpu += Number(activity.gpuPercent) || 0;
      for (const kind of LISTS) for (const { name, value } of activity.programs[kind] || []) open.totals[kind].set(name, (open.totals[kind].get(name) || 0) + (Number(value) || 0));
    },
    hour() {
      if (open && open.minute !== Math.floor(now() / MINUTE_MS)) close();
      trim();
      return { available: true, minutes: [...minutes] };
    }
  });
}

module.exports = { createProgramHistory };
