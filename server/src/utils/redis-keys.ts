const ENV = process.env.NODE_ENV || 'dev';

export const rk = (namespace: string, ...parts: string[]): string =>
  `connectai:${ENV}:${namespace}:${parts.join(':')}`;
