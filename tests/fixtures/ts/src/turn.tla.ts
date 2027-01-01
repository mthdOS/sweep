let player = 0;

export const pass = () => {
  player = (player + 1) % 3;
};

export const isValid = () => player < 3;
