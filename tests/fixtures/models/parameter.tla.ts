let value = 0;

export const set = (next: number) => {
  value = next;
};

/** False for set(100), which TLA-ts doesn't try. */
export const isSmall = () => value < 100;
