let isOn = false;

export const toggle = () => {
  isOn = !isOn;
};

export const isValid = () => isOn || !isOn;
