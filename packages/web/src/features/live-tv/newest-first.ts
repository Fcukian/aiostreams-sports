interface Waiting {
  id: string;
  start(): void;
}

/** Runs so many at once, and of those waiting the one asked for last. */
export function newestFirst(most: number) {
  const waiting: Waiting[] = [];
  let running = 0;
  const next = () => {
    while (running < most && waiting.length) {
      running++;
      waiting.pop()!.start();
    }
  };
  return {
    run: <T>(id: string, work: () => Promise<T>): Promise<T> =>
      new Promise<T>((resolve, reject) => {
        waiting.push({
          id,
          start: () =>
            void work()
              .then(resolve, reject)
              .finally(() => {
                running--;
                next();
              }),
        });
        next();
      }),
    /** Puts one still waiting before the others. */
    hurry: (id: string) => {
      const at = waiting.findIndex((w) => w.id === id);
      if (at >= 0) waiting.push(...waiting.splice(at, 1));
    },
  };
}
