export const isSupported = (): boolean => typeof (window as any).fetch === 'function';

export const fetch = (url: string, options?: any): Promise<any> => {
  throw new Error('TODO');
};
