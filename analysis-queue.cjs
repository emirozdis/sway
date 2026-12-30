// Re-evaluate priorities at dispatch, including when a deck has just changed.
function createQueue(priority) {
  const pending = [];
  let busy = false;
  async function drain() {
    if (busy) return;
    busy = true;
    while (pending.length) {
      const index = pending.reduce(
        (best, item, i) =>
          priority(item.key) > priority(pending[best].key) ? i : best,
        0,
      );
      const [item] = pending.splice(index, 1);
      try {
        item.resolve(await item.run());
      } catch (error) {
        item.reject(error);
      }
    }
    busy = false;
  }
  return (key, run) =>
    new Promise((resolve, reject) => {
      pending.push({ key, run, resolve, reject });
      void drain();
    });
}

module.exports = { createQueue };
